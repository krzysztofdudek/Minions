import fs from 'node:fs';
import path from 'node:path';
import { Refusal, realpath } from './util.mjs';
import { readRootPointer, gitDir, commonDir, mainCheckout, topLevel } from './git.mjs';

export const REC = '.minions';
const NAMES = 'minions-records';

export function nameRecord(repoDir, id, root) {
  const cd = repoDir && commonDir(repoDir);
  if (!cd) return false;
  fs.mkdirSync(path.join(cd, NAMES), { recursive: true });
  fs.writeFileSync(path.join(cd, NAMES, id), root + '\n');
  return true;
}

function namedRecord(cwd, id) {
  const cd = /^[\w-]+$/.test(id) ? commonDir(cwd) : null;
  try {
    if (cd) return fs.readFileSync(path.join(cd, NAMES, id), 'utf8').trim();
  } catch {}
  throw new Refusal(`this folder knows no record named ${id}`, 'do: run the command in a checkout of the repository your prompt names, or name the folder with --root');
}

export function loopFile(root) {
  return path.join(root, REC, 'loop');
}

export function sharedLoop(root) {
  try {
    return fs.readFileSync(loopFile(root), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

const isFolder = (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false;

// a clone of a shared board brings no record with it, and the list of what git leaves out names one
function awaitsRecord(root) {
  try {
    return fs.readFileSync(path.join(root, REC, '.gitignore'), 'utf8').split(/\r?\n/).includes('/record/');
  } catch {
    return false;
  }
}

// a board that an earlier version made keeps a file of entries for each clone, which nothing here reads
export function refuseEarlier(root) {
  if (!isRecord(root) || isFolder(path.join(root, REC, 'record')) || awaitsRecord(root)) return;
  throw new Refusal(`the board at ${root} was made by an earlier version of Minions, which this version does not read; nothing is read and nothing is written`, 'do: start a new board in another folder with minions init, or go on with this one with the version that made it');
}

export function isRecord(dir) {
  // the record itself is not in git, so a fresh clone of a shared board holds only the loop file until its first sync
  const stat = (name) => fs.statSync(path.join(dir, REC, name), { throwIfNoEntry: false });
  try {
    return !!(stat('record')?.isDirectory() || stat('loop')?.isFile() || stat('events')?.isDirectory());
  } catch {
    return false;
  }
}

function normalize(dir, base) {
  let d = path.resolve(base, dir);
  if (path.basename(d) === REC) d = path.dirname(d);
  return realpath(d);
}

function twinIn(main, top, dir) {
  const rel = path.relative(top, dir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const twin = path.join(main, rel);
  return twin !== dir && isRecord(twin) ? realpath(twin) : null;
}

export function boardInForce(dir) {
  let there = dir;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  const gd = gitDir(there);
  const top = gd && realpath(gd) !== commonDir(there) ? topLevel(there) : null;
  const twin = top ? twinIn(mainCheckout(there), top, path.join(realpath(there), path.relative(there, dir))) : null;
  const pointer = twin && readRootPointer(there);
  return pointer && isRecord(pointer) ? realpath(pointer) : twin;
}

export function locateRoot({ cwd, flagRoot, flagRecord, env }) {
  if (flagRoot) return { root: normalize(flagRoot, cwd), how: '--root' };
  if (flagRecord) return { root: normalize(namedRecord(cwd, flagRecord), cwd), how: '--record' };
  const named = env.MINIONS_ROOT ? { root: normalize(env.MINIONS_ROOT, cwd), how: 'MINIONS_ROOT' } : null;
  // MINIONS_DIR marks a check's process: a board the check built for itself must win there, or it writes into the owner's.
  if (named && !env.MINIONS_DIR) return named;
  return fromDir(cwd) ?? named;
}

function fromDir(cwd) {
  const pointer = readRootPointer(cwd);
  if (pointer && isRecord(pointer)) return { root: realpath(pointer), how: 'minions-root' };
  const gd = gitDir(cwd);
  const cd = commonDir(cwd);
  const main = gd && cd && realpath(gd) !== cd ? mainCheckout(cwd) : null;
  const top = main ? topLevel(cwd) : null;
  let d = realpath(cwd);
  for (;;) {
    if (isRecord(d)) {
      const twin = top ? twinIn(main, top, d) : null;
      return twin ? { root: twin, how: 'main checkout' } : { root: d, how: 'parent' };
    }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  if (main && isRecord(main)) return { root: main, how: 'main checkout' };
  return null;
}

function recordsBelow(cwd, depth = 4) {
  const found = [];
  const walk = (d, level) => {
    if (level > depth) return;
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (e.name === REC) {
        if (isRecord(d)) found.push(d);
        continue;
      }
      if (e.name === '.git' || e.name === 'node_modules') continue;
      walk(path.join(d, e.name), level + 1);
    }
  };
  walk(cwd, 0);
  return found;
}

export function requireRoot(opts, retry, m = 'minions') {
  const init = `${m} init "<goal>" --words "<the owner's exact words>"`;
  const r = locateRoot(opts);
  if (r) {
    if (!isRecord(r.root)) throw new Refusal(`no record at ${r.root} (found through ${r.how})`, init);
    refuseEarlier(r.root);
    return r.root;
  }
  const below = recordsBelow(opts.cwd);
  if (below.length) {
    const rel = below.map((b) => path.relative(opts.cwd, b) || '.');
    throw new Refusal(`no record here; records below: ${rel.join(', ')}`, retry(`--root ${rel[0]}`));
  }
  throw new Refusal('no record here or above', init);
}
