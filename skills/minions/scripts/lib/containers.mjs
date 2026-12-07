import { spawnSync } from 'node:child_process';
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
