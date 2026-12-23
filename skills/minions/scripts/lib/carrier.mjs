// The git repository around a board's folder, whose remote carries the record of a shared board: which one it is, and why it may not be one.
import fs from 'node:fs';
import path from 'node:path';
import { REC } from './root.mjs';
import { git as plainGit, topLevel, currentBranch, commonDir } from './git.mjs';
import { readJson, samePath } from './util.mjs';

export const PLAIN_C = { LC_ALL: 'C', LANG: 'C', LANGUAGE: undefined };
const git = (cwd, args) => plainGit(cwd, args, { allowFail: true, env: PLAIN_C });

// why the repository that holds the record is one the board works on: a repository registered to the board
export function workedOn(root, top) {
  const own = commonDir(top);
  if (!own) return null;
  const repos = readJson(path.join(root, REC, 'local', 'repos.json'), {});
  for (const [name, dir] of Object.entries(repos)) {
    const c = typeof dir === 'string' && fs.existsSync(dir) ? commonDir(dir) : null;
    if (c && samePath(c, own)) return `the repository ${name} the board works on`;
  }
  return null;
}

export function ownTop(root, top) {
  return samePath(root, top) ? 'the repository the board\'s cards land in when they name none' : null;
}

export const codeRepository = (root, top) => workedOn(root, top) ?? ownTop(root, top);

// deliver.remote names a remote of the code repository, which the workspace holding the record may lack, so the record never reads it
export function pickRemote(top) {
  const branch = currentBranch(top);
  const up = branch ? git(top, ['config', '--get', `branch.${branch}.remote`]).out : '';
  if (up && up !== '.') return up;
  const all = git(top, ['remote']).out.split('\n').filter(Boolean);
  return all.includes('origin') ? 'origin' : all.length === 1 ? all[0] : null;
}

export const quoted = (p) => (/\s/.test(p) ? `"${p}"` : p);

// What a record that is a repository of its own needs to reach the place its machines meet in: { top, remote, place, settings }, or { missing, move } with what is not there.
// place is the remote's name, whose settings the record takes in, or its address when it is a path, since git reads a path from the folder it runs in.
export function carrierAround(root) {
  const top = topLevel(root);
  if (!top) return { missing: 'the folder of the board is in no git repository', move: 'put its folder in a repository that has a remote' };
  const worked = codeRepository(root, top);
  if (worked) return { missing: `the record sits in ${top}, ${worked}, and a repository the board works on never carries its record`, move: 'keep the shared board in a folder of a repository the board does not work on, such as a workspace' };
  const remote = pickRemote(top);
  if (!remote) return { missing: `${top} has no remote to carry the record through`, move: `git -C ${quoted(top)} remote add origin <address>` };
  const address = git(top, ['config', '--get', `remote.${remote}.url`]).out;
  const byPath = /^\.{1,2}(\/|\\|$)/.test(address) || (address && !address.includes(':') && !path.isAbsolute(address));
  return { top, remote, place: byPath ? path.resolve(top, address) : remote, settings: path.join(commonDir(top), 'config') };
}

// the one line of git that says what went wrong
export function gist(text) {
  const ls = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return ls.find((l) => /^(fatal|error):/.test(l)) ?? ls.pop() ?? 'no answer';
}

// a host that lets nothing in says why on the line before git's own, which reads the same for every reason
export function atTheDoor(text) {
  const ls = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const own = ls.findIndex((l) => l.startsWith('fatal:'));
  return own > 0 ? `${ls[own - 1]} · ${ls[own]}` : gist(text);
}
