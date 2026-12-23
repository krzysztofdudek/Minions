import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { proposals } from '../lib/moves.mjs';
import { markLanding } from '../lib/store.mjs';

// a live process holds the engine's lock, as a hub driving the engine here does
function drive(e) {
  const dir = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner'), `${process.pid}\n${new Date().toISOString()}\nengine\n`);
  fs.writeFileSync(path.join(dir, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: null, parent: null }));
}

function board(e, check = 'process.exit(0)\n') {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', check)}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  drive(e);
}

function handBatch(e, no, file, text = `${file}\n`, area = `a${no}`) {
  e.ok(['add', '--tag', 'feature:work', `card ${no}`, '--c', '[run] green', '--area', area, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, text, `${no}: ${file}`);
  return wt;
}

test('group landing: while a landing of a batch runs, every board holds its area and proposes no card of it', withEnv({}, (e) => {
  board(e);
  const wt = handBatch(e, 1, 'one.txt', 'one\n', 'x');
  e.ok(['add', '--tag', 'feature:work', 'card 2', '--c', '[run] green', '--area', 'x', '--words', 'w']);
  e.ok(['run', 'fast'], { cwd: wt });
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const view = () => {
    const b = engineCtx(e.dir, e.env()).board();
    return { b, b1: [...b.batches.values()][0], proposed: proposals(b, { every: true }).flatMap((p) => p.cards.map((c) => c.no)) };
  };
  assert.deepEqual(view().proposed, [2]);
  const unmark = markLanding(e.dir, [view().b1.id]);
  try {
    const v = view();
    assert.equal(v.b.holdsArea(v.b1), true);
    assert.deepEqual(v.proposed, []);
  } finally {
    unmark();
  }
  const after = view();
  assert.equal(after.b.holdsArea(after.b1), false);
  assert.deepEqual(after.proposed, [2]);
}));
