// The landings asked for in one repository wait here, for every board that shares it: one process lands at a time and takes what the others asked for.
import fs from 'node:fs';
import path from 'node:path';
import { commonDir } from './git.mjs';
import { dirLock, lockHolder, LockHeld, randomBase36, readJson, writeJson, ensureDir } from './util.mjs';

const turnDir = (repoDir) => path.join(commonDir(repoDir), 'minions-land.turn');
const askedDir = (repoDir) => path.join(commonDir(repoDir), 'minions-land.asked');

// written before the turn is tried, so whoever holds it finds it after the last landing; a new name each time, so ending the ones read leaves a later one
export function askLanding(repoDir, entry) {
  ensureDir(askedDir(repoDir));
  const file = path.join(askedDir(repoDir), `${randomBase36(12)}.json`);
  writeJson(file, entry);
  return file;
}

export function askedLandings(repoDir) {
  let names = [];
  try {
    names = fs.readdirSync(askedDir(repoDir));
  } catch {
    return [];
  }
  return names.filter((n) => n.endsWith('.json')).sort().flatMap((n) => {
    const file = path.join(askedDir(repoDir), n);
    const entry = readJson(file, null);
    return entry?.root && entry.batch ? [{ ...entry, file }] : [];
  });
}

export function endAsked(files) {
  for (const f of files) fs.rmSync(f, { force: true });
}

// the turn, or null when another process has it; it is apart from the landing lock, which a revert and a gate hold for moments that are no landing
export function takeTurn(repoDir, what) {
  let release;
  try {
    release = dirLock(turnDir(repoDir), { waitMs: 0, staleMs: null, pidCheck: true });
  } catch (e) {
    if (e instanceof LockHeld) return null;
    throw e;
  }
  writeJson(path.join(turnDir(repoDir), 'landing.json'), what);
  return release;
}

export function turnHeld(repoDir) {
  return new LockHeld(turnDir(repoDir));
}

export function turnText(repoDir) {
  const pid = lockHolder(turnDir(repoDir));
  const what = readJson(path.join(turnDir(repoDir), 'landing.json'), null);
  const by = [what?.batches, pid ? `pid ${pid}` : null].filter(Boolean).join(', ');
  return `a landing runs in this repository${by ? ` (${by})` : ''}`;
}
