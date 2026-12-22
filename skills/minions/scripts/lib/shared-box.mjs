import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setsCheckoutUp, settingsAllow } from './box-settings.mjs';
import { dockerSync, noteDevBox, userRunning } from './containers.mjs';
import { devContent, devImage, ensureImage, span } from './dev-image.mjs';
import { commonDir, topLevel, worktreeList } from './git.mjs';
import { FAMILY, ownerLives, ownerOf } from './marks.mjs';
import { outsideFolders, startLimited, takeTurn } from './runs.mjs';
import { insidePath, pidAlive, readJson, realpath } from './util.mjs';

// one dev container serves every working copy of a repository that lies in the same folder. It is labelled as the dev container of that
// folder, which outlives each copy: what removes the containers of a copy, or of a folder that is gone, leaves it alone. A checkout that
// cannot share (a clone, a copy in a folder that holds more than copies, a project whose settings need the single checkout: box-settings.mjs)
// has one of its own, labelled with its folder and brought up in it
const FOLDER = 'devcontainer.local_folder';
const MAIN = 'minions.dev-box.main';
const CONTENT = 'minions.dev-box.content';

const FIND_MS = 60000;
// how long a dev container may take to start, its setup commands included, and how long another run waits for its turn
const startMs = () => (Number(process.env.DEV_BOX_START_SECONDS) || 600) * 1000;
const waitMs = () => (Number(process.env.DEV_BOX_WAIT_SECONDS) || 1800) * 1000;

// a folder is mounted whole, so one that holds more than working copies (the home folder, the main checkout with its neighbours, the temporary folder) is not shared
function copiesFolder(main, copy) {
  const folder = path.dirname(copy);
  return [main, os.homedir(), os.tmpdir(), '/tmp'].some((x) => insidePath(x, folder)) ? null : folder;
}

// null for a checkout that keeps a container of its own: a clone with no working copies, or a copy in a folder that is not shared
function sharedPlace(dir) {
  const top = topLevel(dir);
  const [main, ...copies] = top ? worktreeList(dir).filter((x) => fs.existsSync(x.path)) : [];
  if (!main || main.bare) return null;
  const here = realpath(top);
  const folder = here === main.path
    ? copies.map((x) => copiesFolder(main.path, x.path)).filter(Boolean).sort()[0]
    : copies.some((x) => x.path === here) && copiesFolder(main.path, here);
  return folder ? { here, main: main.path, folder, checkouts: [main.path, ...copies.map((x) => x.path)] } : null;
}

function placeOf(dir, here, shared) {
  const place = shared ? sharedPlace(dir) : null;
  return place ?? { here, main: (topLevel(dir) && worktreeList(dir)[0]?.path) || here, folder: here, checkouts: [here] };
}

const nameOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

// where the notes and the lock of a repository's containers lie: its git folder, shared by its working copies; a folder with no git has one in the temporary folder
const stateDir = (main) => commonDir(main) ?? path.join(os.tmpdir(), `minions-dev-box-${nameOf(main)}`);

const ask = (args) => {
  const r = dockerSync(args, { encoding: 'utf8', timeout: FIND_MS });
  if (r.error || r.status !== 0) throw new Error(`docker ${args[0]} failed: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim()}`);
  return r.stdout.split('\n').map((x) => x.trim()).filter(Boolean);
};

// every container this code made for the repository; those of a place are the ones labelled with its folder
function boxesOf(place) {
  const format = `{{.ID}}\t{{.State}}\t{{.Label "${CONTENT}"}}\t{{.Label "${FOLDER}"}}`;
  return ask(['ps', '-a', '--no-trunc', '--filter', `label=${MAIN}=${place.main}`, '--format', format])
    .map((line) => line.split('\t'))
    .map(([id, state, content, folder]) => ({ id, running: state === 'running', content, folder }));
}

const boxesAt = (place) => boxesOf(place).filter((x) => x.folder === place.folder);

// a run notes the container it is in, one note for each run, since one process can have several: between two commands of a run no process of
// it is there, and the user of its processes may be root, whom the container's own system has too. While the note of a living run stands,
// the container is not removed
const usesDir = (place) => path.join(stateDir(place.main), 'minions-dev-box-uses');

function notedRun(file, pid) {
  const { run, owner } = readJson(file, null) ?? {};
  return { run, owner, lives: owner ? ownerLives(owner) : pidAlive(Number(pid)) || null };
}

// whether a run noted in the container may still go, for what removes containers on the word of their folder alone
export function usedByRun(main, id) {
  const dir = fs.existsSync(main) ? usesDir({ main }) : null;
  if (!dir || !fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((n) => n.startsWith(`${id}.`) && notedRun(path.join(dir, n), n.split('.')[1]).lives !== false);
}

function noteUse(place, id, pid, run) {
  const file = path.join(usesDir(place), `${id}.${pid}.${run}`);
  fs.mkdirSync(usesDir(place), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ run, owner: ownerOf(pid) })}\n`);
  return file;
}

// Ends what a run left in the container: its processes, a new one included that one of them starts meanwhile, then what it made in the Docker
// there and its folders. It runs as root: a test can leave a folder closed to writing, and a command started through sudo is root's and has
// lost the run's variable, so what descends from a process that has it counts as well
const END_RUN = `${FAMILY}
i=0
while :; do
  found=
  for f in /proc/[0-9]*/environ; do
    grep -qazxF -e "SUITE_RUN=$1" -e "MINIONS_RUN=$1" "$f" 2>/dev/null || continue
    p=\${f#/proc/}
    found="$found \${p%/environ}"
  done
  [ -n "$found" ] || break
  for p in $found $(family $found); do kill -9 "$p" 2>/dev/null; done
  i=$((i + 1))
  [ "$i" -lt 50 ] || exit 1
  sleep 0.1
done
made=$(docker ps -a -q --filter "label=suite-run=$1" 2>/dev/null)
[ -z "$made" ] || docker rm -f -v $made >/dev/null 2>&1
made=$(docker images -a -q --filter "label=suite-run=$1" 2>/dev/null)
[ -z "$made" ] || docker rmi -f $made >/dev/null 2>&1
rm -rf "/tmp/minions-suite-$1" "/tmp/minions-machine-$1" "/tmp/minions-probe-$1" || exit 2`;

export const endRunIn = (id, run) => dockerSync(['exec', '-u', '0', id, 'sh', '-c', END_RUN, 'sh', run], { encoding: 'utf8', timeout: FIND_MS });

const say = (line) => process.stderr.write(`${line}\n`);

// whether the note of the run can go: its processes have ended. What cannot be removed besides is said and stops nobody
function endRun(box, run) {
  const r = endRunIn(box.id, run);
  if (r.status === 2) say(`the folder /tmp/minions-suite-${run} of a killed run could not be removed: remove it by hand`);
  else if (r.status !== 0) say(`the processes of run ${run}, which was killed, could not all be ended in the shared dev container; the next run tries again`);
  return r.status === 0 || r.status === 2;
}

// A run that was killed outright could end nothing it had started: the next one does, told by the note the run left. Only a run that is
// certainly gone is ended; where that cannot be told, its processes are left alone, and its note keeps the container as long as that runs
function dropEndedUses(place, boxes) {
  if (!fs.existsSync(usesDir(place))) return;
  for (const n of fs.readdirSync(usesDir(place))) {
    const file = path.join(usesDir(place), n);
    const [id, pid] = n.split('.');
    const box = boxes.find((x) => x.id === id && x.running);
    const { run, owner, lives } = notedRun(file, pid);
    if (lives) continue;
    if (box && lives === null) {
      say(`cannot tell whether run ${run ?? `with the process number ${pid}`} still goes in the shared dev container: its processes are left alone`);
      if (owner) continue;
    }
    // a test run's number, or the tag of a command that shows a defect
    if (box && lives === false && /^(\d+-\d+|[a-z0-9]{12})$/.test(run ?? '') && !endRun(box, run)) continue;
    fs.rmSync(file, { force: true });
  }
}

function inUse(place, box) {
  const noted = fs.existsSync(usesDir(place)) && fs.readdirSync(usesDir(place)).some((n) => n.startsWith(`${box.id}.`));
  return noted || (box.running && userRunning(box.id));
}

function remove(box) {
  // with its unnamed volumes, which hold the images of its own Docker
  ask(['rm', '-f', '-v', box.id]);
}

function dropUnwanted(place, boxes) {
  const wanted = new Set(place.checkouts.map(devContent));
  for (const box of boxes) {
    if (wanted.has(box.content) || inUse(place, box)) continue;
    const image = dockerSync(['inspect', '-f', '{{.Image}}', box.id], { encoding: 'utf8', timeout: FIND_MS });
    if (place.folder === place.here) say('the dev container was made before the files that set it changed: making it again');
    remove(box);
    // the container's own image is built on the named one; docker keeps an image another container uses
    for (const ref of [image.status === 0 && image.stdout.trim(), devImage(box.content)]) if (ref) dockerSync(['rmi', ref], { stdio: 'ignore', timeout: 120000 });
  }
}

function sees(box, paths) {
  const r = dockerSync(['exec', box.id, 'sh', '-c', 'for p; do [ -e "$p" ] || exit 1; done', 'sh', ...paths], { stdio: 'ignore', timeout: FIND_MS });
  return r.status === 0;
}

// Brings a container up and gives it only when all of it, its setup commands included, went well. A failed one is removed at once: it would
// run on as if it were ready. The file it leaves while it works tells the next run of one that was killed with its starter
async function bringUp(place, content, folders, { fromImage, gone, lock }) {
  const dir = fromImage ? fs.mkdtempSync(path.join(os.tmpdir(), 'minions-dev-box-')) : null;
  const begun = begunFile(place, content);
  // from the checkout's own settings the start builds the image as well
  const limitMs = fromImage ? startMs() : Math.max(startMs(), waitMs());
  fs.writeFileSync(begun, '');
  try {
    const override = [];
    if (dir) {
      const config = path.join(dir, 'devcontainer.json');
      fs.writeFileSync(config, `${JSON.stringify({ image: devImage(content) })}\n`);
      override.push('--override-config', config);
    }
    const labels = [[FOLDER, place.folder], [MAIN, place.main], [CONTENT, content]].flatMap(([k, v]) => ['--id-label', `${k}=${v}`]);
    const mounts = folders.flatMap((f) => ['--mount', `type=bind,source=${f},target=${f}`]);
    const r = await startLimited(['devcontainer', 'up', '--workspace-folder', place.folder, ...override, ...labels, ...mounts], { limitMs, gone, of: lock });
    if (r.status !== 0) {
      dropUnfinished(place, content);
      throw new Error(`the dev container could not be brought up${r.ended === 'limit' ? ` in ${span(limitMs)}` : r.error ? `: ${r.error}` : ''}`);
    }
    fs.rmSync(begun, { force: true });
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

const begunFile = (place, content) => path.join(stateDir(place.main), `minions-dev-box-begun-${nameOf(place.folder)}-${content}`);

function dropUnfinished(place, content) {
  const begun = begunFile(place, content);
  if (!fs.existsSync(begun)) return;
  for (const box of boxesAt(place)) if (box.content === content) remove(box);
  fs.rmSync(begun, { force: true });
}

const outermost = (folders) => folders.filter((f, i) => folders.indexOf(f) === i && !folders.some((g) => g !== f && insidePath(f, g)));

// Finds, starts or makes the dev container of a checkout, and notes that `run`, whose process is `pid`, uses it; null when the checkout has no
// settings of one. `extra` are folders it must hold besides the board's, `image` off brings it up from the checkout's own settings, and
// `gone` says whether the one it is wanted for has ended: then what was begun ends too. The caller removes the note when it is done.
export async function enterBox({ dir, root, pid, run, extra = [], image = true, gone = () => false }) {
  const here = realpath(topLevel(dir) ?? dir);
  const content = devContent(here);
  if (!content) return null;
  const { fromImage, shared } = image ? settingsAllow(here) : { fromImage: false, shared: false };
  const setsUp = fromImage && setsCheckoutUp(await ensureImage(here, content, gone));
  const place = placeOf(dir, here, shared && !setsUp);
  const own = place.folder === here;
  const folders = outermost([place.folder, ...(own ? [] : [place.main]), ...outsideFolders(root, here), ...extra]);
  const needed = [path.join(here, '.git'), ...folders].filter((f) => fs.existsSync(f));
  fs.mkdirSync(stateDir(place.main), { recursive: true });
  // a container of one checkout is no concern of the others, so nobody else waits while it is set up
  const lock = path.join(stateDir(place.main), own ? `minions-dev-box-${nameOf(here)}.lock` : 'minions-dev-box.lock');
  const release = await takeTurn(lock, {
    waitMs: waitMs(), gone,
    onWait: (pid) => say(`waiting for the dev container, which another run brings up${pid ? ` (pid ${pid})` : ''}, for at most ${span(waitMs())}`),
    late: (pid) => `the dev container is still being brought up after ${span(waitMs())}${pid ? ` by the process ${pid}` : ''}: ${lock} is held`,
  });
  try {
    if (own) noteDevBox(root, here);
    dropUnfinished(place, content);
    const boxes = boxesOf(place);
    dropEndedUses(place, boxes);
    dropUnwanted(place, boxes.filter((x) => x.folder === place.folder));
    const find = () => {
      const same = boxesAt(place).filter((x) => x.content === content);
      return same.find((x) => x.running) ?? same[0] ?? null;
    };
    let box = find();
    // a checkout's own container of an earlier content that is still there is one in use: nothing runs beside it in a second one
    if (own && !box && boxesAt(place).length) throw new Error("the dev container was made before the files that set it changed, but a run or a process of the dev container's user is in it: it is not made again until that ends");
    if (box && !box.running) {
      // the commands a checkout runs at each start of its container are the devcontainer command's to run
      if (own) {
        await bringUp(place, content, folders, { fromImage, gone, lock });
        box.running = true;
      } else box.running = dockerSync(['start', box.id], { stdio: 'ignore', timeout: 120000 }).status === 0;
    }
    if (box && !(box.running && sees(box, needed))) {
      if (inUse(place, box)) throw new Error(`the dev container does not hold ${here} or a folder it needs, but a run or a process of the dev container's user is in it: it is not made again until that ends`);
      say(`the dev container does not hold ${here} or a folder it needs: making it again`);
      remove(box);
      box = null;
    }
    if (!box) {
      await bringUp(place, content, folders, { fromImage, gone, lock });
      box = find();
      if (!box?.running || !sees(box, needed)) throw new Error(`no running dev container holds this checkout, ${here}: what runs there would work on another folder's copy of the code, so it does not run`);
    }
    return { id: box.id, here, note: noteUse(place, box.id, pid, run) };
  } finally {
    release();
  }
}
