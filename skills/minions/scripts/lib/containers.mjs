import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpath } from './util.mjs';

// a dev container is found by the folder it was started for, and keeps running once git has removed that folder, so its ids are read
// before the removal; the label may hold the folder's real path rather than the one given
export function devContainersOf(dir) {
  const ids = [...new Set([dir, realpath(dir)])].flatMap((folder) => {
    const r = spawnSync('docker', ['ps', '-aq', '--filter', `label=devcontainer.local_folder=${folder}`], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    return r.status === 0 ? r.stdout.split('\n').map((x) => x.trim()).filter(Boolean) : [];
  });
  return [...new Set(ids)];
}

export function removeDevContainers(ids) {
  if (ids.length) spawnSync('docker', ['rm', '-f', '-v', ...ids], { stdio: 'ignore', timeout: 120000, windowsHide: true });
}

// the name comes from the devcontainer CLI: vsc-<folder name>-<sha256 of the folder path>, then -features or -uid for the layers built on top
export function devImagesOf(dirs) {
  const hashes = [...new Set(dirs.flatMap((dir) => [dir, realpath(dir)]))].map((folder) => createHash('sha256').update(folder).digest('hex'));
  const r = spawnSync('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}'], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (r.status !== 0) return [];
  return r.stdout.split('\n').map((x) => x.trim()).filter((ref) => hashes.some((hash) => new RegExp(`^vsc-.+-${hash}(-[a-z]+)?:`).test(ref)));
}

export function removeDevImages(dirs) {
  const refs = devImagesOf(dirs);
  if (refs.length) spawnSync('docker', ['rmi', ...refs], { stdio: 'ignore', timeout: 120000, windowsHide: true });
}
