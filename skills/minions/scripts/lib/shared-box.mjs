import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { devcontainerSync, dockerSync, noteDevBox, userRunning } from './containers.mjs';
import { commonDir, topLevel, worktreeList } from './git.mjs';
import { RUN_MARK, ownerLives, ownerOf, runMarkFor, signalMarked } from './marks.mjs';
import { outsideFolders } from './runs.mjs';
import { dirLock, insidePath, pidAlive, readJson, realpath } from './util.mjs';

// one dev container serves every working copy of a repository that lies in the same folder. It is labelled as the dev container of that
// folder, which outlives each copy: what removes the containers of a copy, or of a folder that is gone, leaves it alone. A checkout that
// cannot share (a clone, a copy in a folder that holds more than copies) has one of its own, labelled with its folder
const FOLDER = 'devcontainer.local_folder';
const MAIN = 'minions.dev-box.main';
const CONTENT = 'minions.dev-box.content';

const IMAGE = 'minions-dev-box';

export const devImage = (content) => `${IMAGE}:${content}`;

const FIND_MS = 60000;

// a folder is mounted whole, so one that holds more than working copies (the home folder, the main checkout with its neighbours, the temporary folder) is not shared
function copiesFolder(main, copy) {
  const folder = path.dirname(copy);
  return [main, os.homedir(), os.tmpdir(), '/tmp'].some((x) => insidePath(x, folder)) ? null : folder;
}

// null for a checkout that keeps a container of its own: a clone with no working copies, or a copy in a folder that is not shared
export function sharedPlace(dir) {
  const top = topLevel(dir);
  const [main, ...copies] = top ? worktreeList(dir).filter((x) => fs.existsSync(x.path)) : [];
  if (!main || main.bare) return null;
  const here = realpath(top);
  const folder = here === main.path
    ? copies.map((x) => copiesFolder(main.path, x.path)).filter(Boolean).sort()[0]
    : copies.some((x) => x.path === here) && copiesFolder(main.path, here);
  return folder ? { here, main: main.path, folder, checkouts: [main.path, ...copies.map((x) => x.path)] } : null;
}

const SETTINGS = '.devcontainer';

export function devContent(checkout) {
  const top = path.join(checkout, SETTINGS);
  const file = path.join(checkout, `${SETTINGS}.json`);
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((p, q) => (p.name < q.name ? -1 : 1))) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) walk(at);
      else hash.update(JSON.stringify([path.relative(top, at).split(path.sep).join('/'), (fs.statSync(at).mode & 0o111) !== 0, fs.readFileSync(at, 'base64')]));
    }
  };
  if (fs.existsSync(top)) walk(top);
  else if (fs.existsSync(file)) hash.update(fs.readFileSync(file));
  else return null;
  return hash.digest('hex').slice(0, 32);
}

// an image holds no trace of these settings, so a checkout that names one is brought up from its own settings, in a container of its own
const OUTSIDE_IMAGE = /"(dockerComposeFile|runArgs|workspaceMount)"\s*:/;

function imageCarriesSettings(checkout) {
  return [path.join(checkout, SETTINGS, 'devcontainer.json'), path.join(checkout, `${SETTINGS}.json`)]
    .every((f) => !fs.existsSync(f) || !OUTSIDE_IMAGE.test(fs.readFileSync(f, 'utf8')));
}

function placeOf(dir, image) {
  const here = realpath(topLevel(dir) ?? dir);
  const shared = image && imageCarriesSettings(here) ? sharedPlace(dir) : null;
  if (shared) return shared;
  return { here, main: (topLevel(dir) && worktreeList(dir)[0]?.path) || here, folder: here, checkouts: [here] };
}

// where the notes and the lock of a repository's containers lie: its git folder, shared by its working copies; a folder with no git has one in the temporary folder
const stateDir = (main) => commonDir(main) ?? path.join(os.tmpdir(), `minions-dev-box-${createHash('sha256').update(main).digest('hex').slice(0, 16)}`);

const ask = (args) => {
  const r = dockerSync(args, { encoding: 'utf8', timeout: FIND_MS });
  if (r.error || r.status !== 0) throw new Error(`docker ${args[0]} failed: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim()}`);
  return r.stdout.split('\n').map((x) => x.trim()).filter(Boolean);
};

function boxesOf(place) {
  const format = `{{.ID}}\t{{.State}}\t{{.Label "${CONTENT}"}}`;
  return ask(['ps', '-a', '--no-trunc', '--filter', `label=${FOLDER}=${place.folder}`, '--filter', `label=${MAIN}=${place.main}`, '--format', format])
    .map((line) => line.split('\t'))
    .map(([id, state, content]) => ({ id, running: state === 'running', content }));
}

// a run notes the container it is in under its own process number: between two of its commands no process of it runs there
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
  const file = path.join(usesDir(place), `${id}.${pid}`);
  fs.mkdirSync(usesDir(place), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ run, owner: ownerOf(pid) })}\n`);
  return file;
}

// what a run left in the container: its processes, a new one included that one of them starts meanwhile, then what it made in the Docker there and its folder. The folder goes here,
// where the command runs as root: a test can leave a folder closed to writing, which the machine's user cannot empty
const END_RUN = `i=0
while :; do
  found=
  for f in /proc/[0-9]*/environ; do
    grep -qazxF -e "SUITE_RUN=$1" -e "MINIONS_RUN=$1" "$f" 2>/dev/null || continue
    p=\${f#/proc/}
    kill -9 "\${p%/environ}" 2>/dev/null
    found=1
  done
  [ -n "$found" ] || break
  i=$((i + 1))
  [ "$i" -lt 50 ] || exit 1
  sleep 0.1
done
made=$(docker ps -a -q --filter "label=suite-run=$1" 2>/dev/null)
[ -z "$made" ] || docker rm -f -v $made >/dev/null 2>&1
made=$(docker images -a -q --filter "label=suite-run=$1" 2>/dev/null)
[ -z "$made" ] || docker rmi -f $made >/dev/null 2>&1
rm -rf "/tmp/minions-suite-$1" "/tmp/minions-machine-$1" "/tmp/minions-probe-$1" || exit 2`;

const say = (line) => process.stderr.write(`${line}\n`);

// whether the note of the run can go: its processes have ended. What cannot be removed besides is said and stops nobody
function endRun(box, run) {
  const r = dockerSync(['exec', box.id, 'sh', '-c', END_RUN, 'sh', run], { stdio: 'ignore', timeout: FIND_MS });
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

// devcontainer up leaves the docker client that started the container, which only passes on its output: the container runs on without it, and the client ends by no other signal
export function endClients(mark) {
  signalMarked(mark, 'SIGKILL');
}

function devcontainer(args) {
  const mark = runMarkFor('');
  const r = devcontainerSync(args, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, [RUN_MARK]: mark } });
  endClients(mark);
  if (r.error || r.status !== 0) throw new Error(`the dev container could not be brought up${r.error ? `: ${r.error.message}` : ''}`);
}

// the devcontainer command takes a feature kept beside the settings only from the folder it starts the container for, so the image is
// built for the checkout, and the container starts from that image, which carries the settings
function bringUp(place, content, folders, fromImage) {
  const image = devImage(content);
  if (fromImage && dockerSync(['image', 'inspect', image], { stdio: 'ignore', timeout: FIND_MS }).status !== 0) devcontainer(['build', '--workspace-folder', place.here, '--image-name', image]);
  const dir = fromImage ? fs.mkdtempSync(path.join(os.tmpdir(), 'minions-dev-box-')) : null;
  try {
    const override = [];
    if (dir) {
      const config = path.join(dir, 'devcontainer.json');
      fs.writeFileSync(config, `${JSON.stringify({ image })}\n`);
      override.push('--override-config', config);
    }
    const labels = [[FOLDER, place.folder], [MAIN, place.main], [CONTENT, content]].flatMap(([k, v]) => ['--id-label', `${k}=${v}`]);
    const mounts = folders.flatMap((f) => ['--mount', `type=bind,source=${f},target=${f}`]);
    devcontainer(['up', '--workspace-folder', place.folder, ...override, ...labels, ...mounts]);
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

const outermost = (folders) => folders.filter((f, i) => folders.indexOf(f) === i && !folders.some((g) => g !== f && insidePath(f, g)));

// Finds, starts or makes the dev container of a checkout, and notes that `run`, whose process is `pid`, uses it; null when the checkout has no
// settings of one. `extra` are folders it must hold besides the board's, and `image` off brings it up from the checkout's own settings.
// The caller removes the note when it is done.
export function enterBox({ dir, root, pid, run, extra = [], image = true }) {
  const place = placeOf(dir, image);
  const content = devContent(place.here);
  if (!content) return null;
  const own = place.folder === place.here;
  const fromImage = image && imageCarriesSettings(place.here);
  const folders = outermost([place.folder, ...(own ? [] : [place.main]), ...outsideFolders(root, place.here), ...extra]);
  const needed = [path.join(place.here, '.git'), ...folders].filter((f) => fs.existsSync(f));
  fs.mkdirSync(stateDir(place.main), { recursive: true });
  const release = dirLock(path.join(stateDir(place.main), 'minions-dev-box.lock'), {
    waitMs: null, staleMs: null, pidCheck: true,
    onWait: (holder) => process.stderr.write(`waiting for the dev container, which another run brings up${holder ? ` (pid ${holder})` : ''}\n`),
  });
  try {
    if (own) noteDevBox(root, place.here);
    const boxes = boxesOf(place);
    dropEndedUses(place, boxes);
    dropUnwanted(place, boxes);
    const find = () => {
      const same = boxesOf(place).filter((x) => x.content === content);
      return same.find((x) => x.running) ?? same[0] ?? null;
    };
    let box = find();
    // a checkout's own container of an earlier content that is still there is one in use: nothing runs beside it in a second one
    if (own && !box && boxesOf(place).length) throw new Error("the dev container was made before the files that set it changed, but a run or a process of the dev container's user is in it: it is not made again until that ends");
    if (box && !box.running) box.running = dockerSync(['start', box.id], { stdio: 'ignore', timeout: 120000 }).status === 0;
    if (box && !(box.running && sees(box, needed))) {
      if (inUse(place, box)) throw new Error(`the dev container does not hold ${place.here} or a folder it needs, but a run or a process of the dev container's user is in it: it is not made again until that ends`);
      process.stderr.write(`the dev container does not hold ${place.here} or a folder it needs: making it again\n`);
      remove(box);
      box = null;
    }
    if (!box) {
      bringUp(place, content, folders, fromImage);
      box = find();
      if (!box?.running || !sees(box, needed)) throw new Error(`no running dev container holds this checkout, ${place.here}: what runs there would work on another folder's copy of the code, so it does not run`);
    }
    return { id: box.id, here: place.here, note: noteUse(place, box.id, pid, run) };
  } finally {
    release();
  }
}
