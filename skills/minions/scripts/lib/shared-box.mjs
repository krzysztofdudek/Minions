import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { devcontainerSync, dockerSync, userRunning } from './containers.mjs';
import { commonDir, topLevel, worktreeList } from './git.mjs';
import { outsideFolders } from './runs.mjs';
import { dirLock, insidePath, pidAlive, realpath } from './util.mjs';

// one dev container serves every working copy of a repository that lies in the same folder. It is labelled as the dev container of that
// folder, which outlives each copy: what removes the containers of a copy, or of a folder that is gone, leaves it alone
const FOLDER = 'devcontainer.local_folder';
const MAIN = 'minions.dev-box.main';
const CONTENT = 'minions.dev-box.content';

const IMAGE = 'minions-dev-box';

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

export function devContent(checkout) {
  const top = path.join(checkout, '.devcontainer');
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((p, q) => (p.name < q.name ? -1 : 1))) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else hash.update(JSON.stringify([path.relative(top, file).split(path.sep).join('/'), (fs.statSync(file).mode & 0o111) !== 0, fs.readFileSync(file, 'base64')]));
    }
  };
  if (!fs.existsSync(top)) return null;
  walk(top);
  return hash.digest('hex').slice(0, 32);
}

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
const usesDir = (place) => path.join(commonDir(place.main), 'minions-dev-box-uses');

function noteUse(place, id, pid) {
  const file = path.join(usesDir(place), `${id}.${pid}`);
  fs.mkdirSync(usesDir(place), { recursive: true });
  fs.writeFileSync(file, '');
  return file;
}

function dropEndedUses(place) {
  if (!fs.existsSync(usesDir(place))) return;
  for (const n of fs.readdirSync(usesDir(place))) if (!pidAlive(Number(n.split('.')[1]))) fs.rmSync(path.join(usesDir(place), n), { force: true });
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
    remove(box);
    // the container's own image is built on the named one; docker keeps an image another container uses
    for (const ref of [image.status === 0 && image.stdout.trim(), `${IMAGE}:${box.content}`]) if (ref) dockerSync(['rmi', ref], { stdio: 'ignore', timeout: 120000 });
  }
}

function sees(box, paths) {
  const r = dockerSync(['exec', box.id, 'sh', '-c', 'for p; do [ -e "$p" ] || exit 1; done', 'sh', ...paths], { stdio: 'ignore', timeout: FIND_MS });
  return r.status === 0;
}

function devcontainer(args) {
  const r = devcontainerSync(args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.error || r.status !== 0) throw new Error(`the shared dev container could not be brought up${r.error ? `: ${r.error.message}` : ''}`);
}

// the devcontainer command takes a feature kept beside the settings only from the folder it starts the container for, so the image is
// built for the checkout, and the container of the shared folder starts from that image, which carries the settings
function bringUp(place, content, folders) {
  const image = `${IMAGE}:${content}`;
  if (dockerSync(['image', 'inspect', image], { stdio: 'ignore', timeout: FIND_MS }).status !== 0) devcontainer(['build', '--workspace-folder', place.here, '--image-name', image]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-dev-box-'));
  try {
    const config = path.join(dir, 'devcontainer.json');
    fs.writeFileSync(config, `${JSON.stringify({ image })}\n`);
    const labels = [[FOLDER, place.folder], [MAIN, place.main], [CONTENT, content]].flatMap(([k, v]) => ['--id-label', `${k}=${v}`]);
    const mounts = folders.flatMap((f) => ['--mount', `type=bind,source=${f},target=${f}`]);
    devcontainer(['up', '--workspace-folder', place.folder, '--override-config', config, ...labels, ...mounts]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const outermost = (folders) => folders.filter((f, i) => folders.indexOf(f) === i && !folders.some((g) => g !== f && insidePath(f, g)));

// Finds, starts or makes the dev container a checkout shares, and notes that the process `pid` uses it; null when the checkout has its own.
// The caller removes the note when it is done.
export function enterSharedBox({ dir, root, pid }) {
  const place = sharedPlace(dir);
  if (!place) return null;
  const content = devContent(place.here);
  if (!content) return null;
  const folders = outermost([place.folder, place.main, ...outsideFolders(root, place.here)]);
  const needed = [path.join(place.here, '.git'), ...folders];
  const release = dirLock(path.join(commonDir(place.main), 'minions-dev-box.lock'), {
    waitMs: null, staleMs: null, pidCheck: true,
    onWait: (holder) => process.stderr.write(`waiting for the shared dev container, which another run brings up${holder ? ` (pid ${holder})` : ''}\n`),
  });
  try {
    dropEndedUses(place);
    dropUnwanted(place, boxesOf(place));
    const find = () => {
      const same = boxesOf(place).filter((x) => x.content === content);
      return same.find((x) => x.running) ?? same[0] ?? null;
    };
    let box = find();
    if (box && !box.running) box.running = dockerSync(['start', box.id], { stdio: 'ignore', timeout: 120000 }).status === 0;
    if (box && !(box.running && sees(box, needed))) {
      if (inUse(place, box)) throw new Error(`the shared dev container does not hold ${place.here} or a folder its tests need, but a run or a process of the dev container's user is in it: it is not made again until that ends`);
      process.stderr.write(`the shared dev container does not hold ${place.here} or a folder its tests need: making it again\n`);
      remove(box);
      box = null;
    }
    if (!box) {
      bringUp(place, content, folders);
      box = find();
      if (!box?.running || !sees(box, needed)) throw new Error(`no running dev container holds this checkout, ${place.here}: its tests would run on another folder's copy of the code, so they do not run`);
    }
    return { id: box.id, here: place.here, note: noteUse(place, box.id, pid) };
  } finally {
    release();
  }
}
