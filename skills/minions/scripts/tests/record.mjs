// What a board was told, asked of either form of its record: the entries of its past in event files, or what stands now with the acts beside it (present.mjs).
// A test that asks a command needs none of this. It is for a test that counts the acts of a command, and for one that needs an older record no command makes.
import fs from 'node:fs';
import path from 'node:path';
import { isPresent } from '../lib/trial.mjs';
import { actsGiven, standAfter } from './present.mjs';

const eventFiles = (dir) => {
  const folder = path.join(dir, '.minions', 'events');
  return fs.readdirSync(folder).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(folder, name));
};

// a writer appends under the lock of the record and this read takes none, so the last line can be cut short while it is written; a line that does not parse is skipped
function parsed(line) {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
}

export function actsOf(dir) {
  if (isPresent(dir)) return actsGiven(dir);
  return eventFiles(dir).flatMap((file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap(parsed));
}

export const recordText = (dir) => actsOf(dir).map((act) => `${JSON.stringify(act)}\n`).join('');

// the clone that made the board
export const firstWriter = (dir) => actsOf(dir)[0].id.split('.')[0];

// adds an act as a tool of another time wrote it, numbered after the last one
export function actOfOldTool(dir, fields, writer = 'older') {
  const acts = actsOf(dir);
  const last = acts.reduce((a, x) => (x.n > a.n ? x : a));
  const n = last.n + 1;
  const act = { id: `${writer}.${n}`, n, at: last.at, by: 'lead', ...fields };
  if (isPresent(dir)) standAfter(dir, [...acts, act]);
  else fs.appendFileSync(path.join(dir, '.minions', 'events', `${writer}.jsonl`), `${JSON.stringify(act)}\n`);
  return act;
}

// rewrites the past: change(act) gives the act as it should have been, or null for one that never was
export function changeActs(dir, change) {
  if (isPresent(dir)) return standAfter(dir, actsGiven(dir).map(change).filter(Boolean));
  for (const file of eventFiles(dir)) {
    const text = fs.readFileSync(file, 'utf8');
    const next = text.split('\n').flatMap((line) => {
      if (!line.trim()) return [line];
      const act = change(JSON.parse(line));
      return act ? [JSON.stringify(act)] : [];
    }).join('\n');
    if (next === text) continue;
    const was = fs.statSync(file).mtimeMs;
    fs.writeFileSync(file, next);
    // the rewrite can keep the size; a new time tells a process that keeps the record it read that the file changed
    const at = new Date(Math.max(Date.now(), was + 1000));
    fs.utimesSync(file, at, at);
  }
}
