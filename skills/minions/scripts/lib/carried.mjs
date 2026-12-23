import { findLog } from './logs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { localDir, writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { sha256File } from './util.mjs';
import { clockMs } from './clock.mjs';

export const CARRY_MAX = 4 * 1024 * 1024;

export function sharedFile(root, sha) {
  return localDir(root, 'shared', 'files', sha);
}

function holds(file, sha) {
  try {
    return fs.statSync(file).isFile() && (!sha || sha256File(file) === sha);
  } catch {
    return false;
  }
}

function small(file) {
  try {
    return fs.statSync(file).size <= CARRY_MAX;
  } catch {
    return false;
  }
}

export function runLogName(r) {
  return `R${r.firstNo ?? r.no}.log`;
}

export function exhibitFile(root, x) {
  const own = localDir(root, 'exhibits', ...x.file.split('/'));
  if (holds(own, x.sha)) return own;
  if (x.sha && holds(sharedFile(root, x.sha), null)) return sharedFile(root, x.sha);
  return null;
}

export function runLogFile(root, r) {
  const own = findLog(root, runLogName(r));
  return own && splitId(r.id)[0] === writerId(root) && holds(own, r.log) ? own : null;
}

export function carriedFiles(root, b) {
  const me = writerId(root);
  const out = [];
  const add = (sha, file) => {
    if (sha && small(file)) out.push({ sha, file });
  };
  for (const c of b.cards.values()) {
    for (const x of c.exhibits) if (x.sha && !x.board && x.writer === me) add(x.sha, localDir(root, 'exhibits', ...x.file.split('/')));
  }
  return out;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function spentFiles(b, now = clockMs()) {
  const keep = b.config.get('sync.keep') * DAY_MS;
  const old = (at) => !!at && now - Date.parse(at) >= keep;
  const live = new Set();
  const spent = new Set();
  const name = (sha, isSpent) => {
    if (sha) (isSpent ? spent : live).add(sha);
  };
  for (const c of b.cards.values()) {
    if (!c.exhibits.length) continue;
    const ended = c.mark === 'dropped' ? c.markAt : b.isDone(c) ? c.landed?.at ?? c.done?.at : null;
    for (const x of c.exhibits) name(x.sha, old(ended) && old(x.at));
  }
  for (const sha of live) spent.delete(sha);
  return spent;
}

export { holds as holdsFile };
