// What a board was told, act by act. A test that asks a command needs none of this. It is for a test that counts the acts of a command, and for one that needs a
// record no command makes any more.
import fs from 'node:fs';
import path from 'node:path';
import { sharedLoop } from '../lib/root.mjs';
import { hearActs } from '../lib/store.mjs';
import { fold } from '../lib/state.mjs';
import { realMs } from '../lib/clock.mjs';
import { forgetProcessCaches, sleepSync, writeJson } from '../lib/util.mjs';
import { goOnWaiting } from '../lib/kept-waits.mjs';
import { leadOf } from '../lib/watch.mjs';
import { act as writeOne } from '../lib/record/use-cases/act.mjs';
import { settled, writesFrom } from '../lib/record/use-cases/standing.mjs';
import { namesOn } from '../lib/record/domain/board.mjs';
import { lineOf } from '../lib/record/domain/lines.mjs';
import { gitStore, newRecord } from '../lib/record/adapters/store/git.mjs';
import { actsFile, asLines, writeActs } from './Acts heard.mjs';

hearActs(writeActs);

// a writer appends while this reads, so the last line can be cut short; a line that does not parse is skipped
function parsed(line) {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
}

export function actsOf(dir) {
  const file = actsFile(dir);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap(parsed) : [];
}

export const recordText = (dir) => asLines(actsOf(dir));

// the clone that made the board
export const firstWriter = (dir) => actsOf(dir)[0].id.split('.')[0];

// The board as these acts would have left it. Its history is that of these acts too; of a shared board the others have the history already, and it goes on from there.
export function standAfter(dir, acts) {
  const alone = !sharedLoop(dir);
  const record = path.join(dir, '.minions', 'record');
  const ownDir = path.join(dir, '.minions', 'local', 'own');
  if (alone) {
    for (const old of [record, ownDir]) fs.rmSync(old, { recursive: true, force: true });
    newRecord(record);
  }
  const ownFile = (tip) => path.join(ownDir, `${tip}.json`);
  const stands = settled(goOnWaiting(fold([]), acts.map((one) => JSON.parse(JSON.stringify(one))), leadOf(dir)?.title ?? null));
  const { isAgent } = namesOn(stands.board);
  const lines = (alone ? acts : acts.slice(-1)).map((e) => lineOf(e, { person: null, machine: 'test', isAgent, work: stands.board.isItsWork(e) }));
  const held = gitStore(record);
  let from = null;
  const store = {
    ...held,
    read: () => (from = held.tip() === null ? { tip: null, files: new Map() } : held.read()),
    move(was, tip) {
      writeJson(ownFile(tip), Object.fromEntries(stands.first.own));
      return held.move(was, tip);
    },
  };
  const { gaveUp } = writeOne({ store, now: realMs, pause: sleepSync, chance: Math.random }, () => ({ ...writesFrom(from.files, stands), lines }));
  if (gaveUp) throw new Error(gaveUp);
  forgetProcessCaches();
  fs.writeFileSync(actsFile(dir), asLines(acts));
}

// adds an act as a tool of another time wrote it, numbered after the last one
export function actOfOldTool(dir, fields, writer = 'older') {
  const acts = actsOf(dir);
  const last = acts.reduce((a, x) => (x.n > a.n ? x : a));
  const n = last.n + 1;
  const act = { id: `${writer}.${n}`, n, at: last.at, by: 'lead', ...fields };
  standAfter(dir, [...acts, act]);
  return act;
}

// rewrites the past: change(act) gives the act as it should have been, or null for one that never was
export const changeActs = (dir, change) => standAfter(dir, actsOf(dir).map(change).filter(Boolean));
