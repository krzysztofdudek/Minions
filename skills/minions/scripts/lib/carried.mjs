import fs from 'node:fs';
import path from 'node:path';
import { localDir, writerId } from './store.mjs';
import { probesDir } from './runs.mjs';
import { splitId } from './ids.mjs';
import { sha256File, ensureDir } from './util.mjs';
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
  const own = localDir(root, 'runs', runLogName(r));
  if (holds(own, r.log)) return own;
  if (r.log && holds(sharedFile(root, r.log), null)) return sharedFile(root, r.log);
  return null;
}

export function probeRoot(root, probe) {
  const files = probe.files ?? [];
  const here = probesDir(root);
  const local = files.map((f) => path.join(here, ...f.path.split('/')));
  if (files.every((f, i) => holds(local[i], f.sha256))) return here;
  if (files.some((f, i) => holds(local[i], null) && !holds(local[i], f.sha256))) return here;
  if (!files.every((f) => holds(sharedFile(root, f.sha256), null))) return here;
  const there = localDir(root, 'shared', 'probes', probeFolder(probe));
  for (const f of files) {
    const file = path.join(there, ...f.path.split('/'));
    if (holds(file, f.sha256)) continue;
    ensureDir(path.dirname(file));
    fs.copyFileSync(sharedFile(root, f.sha256), file);
  }
  return there;
}

function probeFolder(probe) {
  return probe.id.replace(/[^A-Za-z0-9_.-]/g, '_');
}

export function carriedFiles(root, b) {
  const me = writerId(root);
  const out = [];
  const add = (sha, file) => {
    if (sha && small(file)) out.push({ sha, file });
  };
  for (const p of b.probes.values()) for (const f of p.files ?? []) add(f.sha256, path.join(probesDir(root), ...f.path.split('/')));
  for (const c of b.cards.values()) {
    for (const x of c.exhibits) if (x.sha && !x.board && x.writer === me) add(x.sha, localDir(root, 'exhibits', ...x.file.split('/')));
  }
  for (const r of b.runs.values()) if (r.log && splitId(r.id)[0] === me) add(r.log, localDir(root, 'runs', runLogName(r)));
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
  for (const p of b.probes.values()) for (const f of p.files ?? []) name(f.sha256, old(p.retired?.at));
  for (const c of b.cards.values()) {
    if (!c.exhibits.length) continue;
    const ended = c.mark === 'dropped' ? c.markAt : b.isDone(c) ? c.landed?.at ?? c.done?.at : null;
    for (const x of c.exhibits) name(x.sha, old(ended) && old(x.at));
  }
  for (const r of b.runs.values()) {
    const busy = r.state === 'running' || (r.batch && b.batches.has(r.batch) && b.isOpenBatch(b.batches.get(r.batch)));
    name(r.log, !busy && old(r.endAt ?? r.at));
  }
  for (const sha of live) spent.delete(sha);
  return spent;
}

export { holds as holdsFile };
