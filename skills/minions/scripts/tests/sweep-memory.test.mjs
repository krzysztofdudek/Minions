import test from 'node:test';
import assert from 'node:assert/strict';
import { git, commitFile, withEnv } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { runGate } from '../lib/gates.mjs';
import { forgetEvents, readEvents } from '../lib/store.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function work(e, card, batch, change, probe) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', no]));
  change(wt);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

// the references are read, not the heap: on Node 20 a heap reading came out at zero or below for a board that holds tens of megabytes, so it cannot tell a held board from a freed one
function sweepWaits(e, check) {
  const ctx = engineCtx(e.dir, e.env());
  forgetEvents(e.dir);
  ctx.freeWhileWaiting = true;
  const waited = [];
  const before = ctx.beforeWait.bind(ctx);
  ctx.beforeWait = () => {
    const board = ctx.board();
    const read = readEvents(e.dir)[0];
    before();
    waited.push({ board, read, rebuilt: ctx.board() });
  };
  const gate = ctx.board().config.gates().find((g) => g.probes);
  const lines = runGate(ctx, null, gate);
  check(lines);
  assert.ok(waited.length > 0, 'the sweep waited on its probes');
  const record = readEvents(e.dir)[0];
  for (const w of waited) {
    assert.notStrictEqual(w.rebuilt, w.board, 'a wait lets go of the board the sweep held');
    assert.notStrictEqual(record, w.read, 'a wait lets go of the record the sweep read');
  }
  return waited.length;
}

test('while its standing probes run, a sweep holds neither the board nor its read of the record', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '9', '--words', 'standing probes every nine landings']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', (wt) => commitFile(wt, 'keep.txt', 'x\n', 'add keep.txt'), has('keep.txt'));
  e.ok(['land', 'B1']);
  work(e, 2, 'B2', (wt) => commitFile(wt, 'keep2.txt', 'x\n', 'add keep2.txt'), has('keep2.txt'));
  e.ok(['land', 'B2']);
  sweepWaits(e, (lines) => assert.match(lines.join('\n'), /^the standing probes \(every 9 landings\) at \S+ after \d+ landings?: green 2\/2$/m));
}));

test('a sweep that finds a probe red holds no board while it halves the commits and files the card', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '9', '--words', 'standing probes every nine landings']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', (wt) => commitFile(wt, 'keep.txt', 'x\n', 'add keep.txt'), has('keep.txt'));
  e.ok(['land', 'B1']);
  e.run(['gate']);
  work(e, 2, 'B2', (wt) => commitFile(wt, 'other.txt', 'x\n', 'add other.txt'));
  e.ok(['land', 'B2']);
  commitFile(e.dir, 'third.txt', 'x\n', 'add third.txt');
  git(e.dir, 'rm', '-q', 'keep.txt');
  git(e.dir, 'commit', '-q', '-m', 'drop keep.txt');
  const waits = sweepWaits(e, (lines) => assert.match(lines.join('\n'), /pushed straight to main and broke P1: filed card \d+ at the top of Ready/));
  assert.ok(waits >= 3, `the sweep, the halving and the filing each waited on the probe (${waits} waits)`);
}));
