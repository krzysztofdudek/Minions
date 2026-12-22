import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { createHash } from 'node:crypto';
import { dirLock, insidePath, processCache, realpath } from './util.mjs';
import { launchSpec } from './runners.mjs';
import { localDir } from './store.mjs';

// docker is started the way the other tools are: on Windows a command kept as a .cmd script runs through the command line
export function dockerSync(args, opts) {
  const launch = launchSpec(['docker', ...args], process.env);
  return spawnSync(launch.argv[0], launch.argv.slice(1), { ...opts, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
}

export function devcontainerSync(args, opts) {
  const launch = launchSpec(['devcontainer', ...args], process.env);
  return spawnSync(launch.argv[0], launch.argv.slice(1), { ...opts, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
}

const boxesChecked = processCache();
// a check never stops a process of the dev container's user (a test, a probe, an agent or a shell). A container that lacks a folder the box
// mounts, or was made before the files that set it changed, is made again only when no such process runs in it. False tells the caller that
// the probe cannot run there; when a process of the user is the reason, the answer is not kept, so a later check asks again
export function ensureDevBox(box) {
  // no probe runs in a container on Windows (see windowsRefusal), so none is made there
  if (process.platform === 'win32') return false;
  const key = JSON.stringify([box.top, box.mounts, settingsChangedAt(box.top)]);
  if (boxesChecked.has(key)) return boxesChecked.get(key);
  noteDevBox(box);
  devcontainerSync(['up', ...upArgs(box)], { stdio: 'ignore', timeout: 600000 });
  let ids = devContainersOf(box.top);
  let ok = true;
  if (ids.length && !devBoxCurrent(box, ids[0])) {
    if (userRunning(ids[0])) return false;
    removeDevContainers(ids);
    devcontainerSync(['up', ...upArgs(box)], { stdio: 'ignore', timeout: 600000 });
    ids = devContainersOf(box.top);
    ok = ids.length > 0 && devBoxHolds(box, ids[0]);
  }
  boxesChecked.set(key, ok);
  return ok;
}

// every folder the tool brings a dev container up for is noted on this machine, so that its container and images go once the folder is gone,
// also a folder an agent made by hand and removed: the devcontainer CLI names an image after a hash of its folder, which cannot be read back
function devBoxesDir(root) {
  return localDir(root, 'dev-boxes');
}

function noteDevBox(box) {
  // a board that is gone gets no note again: writing one would bring its folders back after the removal
  if (!box.root || !fs.existsSync(box.root)) return;
  const file = path.join(devBoxesDir(box.root), `${createHash('sha256').update(box.top).digest('hex').slice(0, 32)}.json`);
  if (fs.existsSync(file)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ folder: box.top })}\n`);
  } catch {}
}

// the folders noted for a board, each with the file that notes it
export function notedDevBoxes(root) {
  const dir = devBoxesDir(root);
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    try {
      const folder = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))?.folder;
      return typeof folder === 'string' && folder ? [{ folder, file: path.join(dir, n) }] : [];
    } catch {
      return [];
    }
  });
}

function upArgs(box) {
  return ['--workspace-folder', box.top, ...box.mounts.flatMap((m) => ['--mount', `type=bind,source=${m},target=${m}`])];
}

function devBoxHolds(box, id) {
  const seen = dockerSync(['inspect', '-f', '{{range .Mounts}}{{.Destination}}\n{{end}}', id], { encoding: 'utf8', timeout: 60000 });
  const have = String(seen.stdout ?? '').split('\n');
  return box.mounts.every((m) => have.includes(m));
}

function devBoxCurrent(box, id) {
  if (!devBoxHolds(box, id)) return false;
  const made = madeAt(id);
  return made === null || made >= settingsChangedAt(box.top);
}

function madeAt(id) {
  const r = dockerSync(['inspect', '-f', '{{.Created}}', id], { encoding: 'utf8', timeout: 60000 });
  const t = Date.parse(String(r.stdout ?? '').trim().replace(/(\.\d{3})\d+Z$/, '$1Z'));
  return Number.isNaN(t) ? null : t;
}

function settingsChangedAt(top) {
  let newest = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  if (fs.existsSync(path.join(top, '.devcontainer'))) walk(path.join(top, '.devcontainer'));
  if (fs.existsSync(path.join(top, '.devcontainer.json'))) newest = Math.max(newest, fs.statSync(path.join(top, '.devcontainer.json')).mtimeMs);
  return newest;
}

// the container's own system (its init and its Docker) runs as root; the processes of its user do not
export function userRunning(id) {
  const r = dockerSync(['top', id], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) return true;
  return String(r.stdout).split('\n').slice(1).some((row) => row.trim() && !/^(root|0)\s/.test(row.trim()));
}

// a dev container is found by the folder it was started for, and keeps running once git has removed that folder, so its ids are read
// before the removal; the label may hold the folder's real path rather than the one given
export function devContainersOf(dir) {
  const ids = [...new Set([dir, realpath(dir)])].flatMap((folder) => {
    const r = dockerSync(['ps', '-aq', '--filter', `label=devcontainer.local_folder=${folder}`], { encoding: 'utf8', timeout: 60000 });
    return r.status === 0 ? r.stdout.split('\n').map((x) => x.trim()).filter(Boolean) : [];
  });
  return [...new Set(ids)];
}

export function removeDevContainers(ids) {
  if (ids.length) dockerSync(['rm', '-f', '-v', ...ids], { stdio: 'ignore', timeout: 120000 });
}

export function containersOf() {
  const ps = dockerSync(['ps', '-aq'], { encoding: 'utf8', timeout: 60000 });
  if (ps.status !== 0) return [];
  const ids = String(ps.stdout).split('\n').map((x) => x.trim()).filter(Boolean);
  if (!ids.length) return [];
  const r = dockerSync(['inspect', '-f', '{{.Id}}\t{{json .Config.Labels}}\t{{json .Mounts}}', ...ids], { encoding: 'utf8', timeout: 60000 });
  const out = [];
  for (const line of String(r.stdout ?? '').split('\n')) {
    const [id, labels, mounts] = line.split('\t');
    if (!id || !mounts) continue;
    try {
      out.push({
        id,
        folder: JSON.parse(labels)?.['devcontainer.local_folder'] ?? null,
        binds: (JSON.parse(mounts) ?? []).filter((m) => m.Type === 'bind' && m.Source).map((m) => m.Source),
      });
    } catch {}
  }
  return out;
}

// a container a command starts with the checkout mounted has no dev container label, so its mount is what ties it to the checkout
export function containersHolding(dirs) {
  return containersOf()
    .filter((c) => dirs.some((d) => (c.folder && insidePath(c.folder, d)) || c.binds.some((s) => insidePath(s, d))))
    .map((c) => c.id);
}

export function devImageRefs() {
  const r = dockerSync(['images', '--format', '{{.Repository}}:{{.Tag}}'], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) return [];
  return r.stdout.split('\n').map((x) => x.trim()).filter(Boolean);
}

// the name comes from the devcontainer CLI: vsc-<folder name>-<sha256 of the folder path>, then -features or -uid for the layers built on top
export function devImagesOf(dirs) {
  const hashes = [...new Set(dirs.flatMap((dir) => [dir, realpath(dir)]))].map((folder) => createHash('sha256').update(folder).digest('hex'));
  return devImageRefs().filter((ref) => hashes.some((hash) => new RegExp(`^vsc-.+-${hash}(-[a-z]+)?:`).test(ref)));
}

export function removeDevImages(dirs) {
  removeImages(devImagesOf(dirs));
}

// an image built on top of another (its -uid or -features layer) goes first, so the one below has nothing built on it when its turn comes
export function removeImages(refs) {
  const layered = (ref) => (/-[0-9a-f]{64}-[a-z]+:/.test(ref) ? 0 : 1);
  if (refs.length) dockerSync(['rmi', ...[...refs].sort((p, q) => layered(p) - layered(q))], { stdio: 'ignore', timeout: 120000 });
}

export function imageTagsOf(cmd) {
  const tags = new Set();
  for (const part of String(cmd).split(/[;&|\n]/)) {
    if (!/\bdocker (?:buildx )?build\b/.test(part)) continue;
    for (const m of part.matchAll(/(?:^|\s)(?:-t|--tag)(?:=|\s+)([^\s"'$`]+)/g)) tags.add(m[1]);
  }
  return [...tags].filter((tag) => !tag.startsWith('vsc-'));
}

// probes that build the same tag wait for each other, so no probe removes an image another probe is still using
export function lockImageTags(tags) {
  const releases = tags.map((tag) => dirLock(path.join(os.tmpdir(), `minions-image-${tag.replace(/[^A-Za-z0-9_-]/g, '_')}.lock`), { waitMs: null, staleMs: null, pidCheck: true }));
  return () => {
    for (const release of releases.reverse()) release();
  };
}
