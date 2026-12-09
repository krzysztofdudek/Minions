import os from 'node:os';
import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { createHash } from 'node:crypto';
import { dirLock, realpath } from './util.mjs';
import { launchSpec } from './runners.mjs';

// docker is started the way the other tools are: on Windows a command kept as a .cmd script runs through the command line
export function dockerSync(args, opts) {
  const launch = launchSpec(['docker', ...args], process.env);
  return spawnSync(launch.argv[0], launch.argv.slice(1), { ...opts, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
}

export function devcontainerSync(args, opts) {
  const launch = launchSpec(['devcontainer', ...args], process.env);
  return spawnSync(launch.argv[0], launch.argv.slice(1), { ...opts, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
}

const boxesChecked = new Map();
// the dev container of a probe box holds the folders the box mounts at their own paths. One that lacks them is never removed or made again:
// a test may be running in it. False tells the caller that the probe cannot run there
export function ensureDevBox(box) {
  const key = JSON.stringify([box.top, box.mounts]);
  if (boxesChecked.has(key)) return boxesChecked.get(key);
  const mounts = box.mounts.flatMap((m) => ['--mount', `type=bind,source=${m},target=${m}`]);
  devcontainerSync(['up', '--workspace-folder', box.top, ...mounts], { stdio: 'ignore', timeout: 600000 });
  const [id] = devContainersOf(box.top);
  let ok = true;
  if (id) {
    const seen = dockerSync(['inspect', '-f', '{{range .Mounts}}{{.Destination}}\n{{end}}', id], { encoding: 'utf8', timeout: 60000 });
    const have = String(seen.stdout ?? '').split('\n');
    ok = box.mounts.every((m) => have.includes(m));
  }
  boxesChecked.set(key, ok);
  return ok;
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

export function removeImages(refs) {
  if (refs.length) dockerSync(['rmi', ...refs], { stdio: 'ignore', timeout: 120000 });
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
