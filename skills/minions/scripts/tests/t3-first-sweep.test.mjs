import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { engineSweep } from '../lib/leftovers.mjs';
import { writerId } from '../lib/store.mjs';
import { logPath } from '../lib/logs.mjs';

const HOUR = 60 * 60 * 1000;
const TEN_MIN = 10 * 60 * 1000;

// stands in for T3's command line: `thread show <id> --json` answers the thread that the map names, with its checkout
function fakeT3(e, threads) {
  const bin = path.join(e.base, 't3-bin');
  const map = path.join(e.base, 'threads.json');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(map, JSON.stringify(threads));
  fs.writeFileSync(path.join(bin, 't3'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const threads = JSON.parse(fs.readFileSync(${JSON.stringify(map)}, 'utf8'));
if (args[0] === 'thread' && args[1] === 'show') {
  const wt = threads[args[2]];
  if (!wt) { console.log('thread ' + args[2] + ' is no longer available'); process.exit(1); }
  console.log(JSON.stringify({ thread: { id: args[2], status: 'completed', worktreePath: wt } }));
} else {
  console.log('the stand-in does not know ' + args.join(' '));
  process.exit(1);
}
`, { mode: 0o755 });
  return {
    run: (fn) => {
      const was = process.env.PATH;
      process.env.PATH = `${bin}${path.delimiter}${was}`;
      try {
        return fn();
      } finally {
        process.env.PATH = was;
      }
    },
  };
}

// an agent of this board that ran in a T3 checkout and ended: its log names its thread, as a finished T3 agent's log does
function endedAgent(e, no, thread) {
  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  fs.writeFileSync(logPath(e.dir, `A${no}.log`), `${JSON.stringify({ threadId: thread, status: 'completed' })}\n`);
  return { id: `${writerId(e.dir)}.${no}`, no, first: no, ref: `B${no}`, state: 'done', runner: 't3', checkout: null };
}

function checkoutOf(e, name) {
  const dir = path.join(e.base, 'Worktrees', name);
  git(e.dir, 'worktree', 'add', '-q', '--detach', dir, 'main');
  return fs.realpathSync.native(dir);
}

test('the first sweep of an engine process removes the T3 checkout of an ended agent, and the next T3 pass waits an hour', { skip: process.platform === 'win32' && 'a sh script' }, withEnv({}, (e) => {
  const first = checkoutOf(e, 't3-aaaaaaaa-0000000000000001');
  const second = checkoutOf(e, 't3-aaaaaaaa-0000000000000002');
  const threads = { 'thread-1': first, 'thread-2': second };
  const agents = [endedAgent(e, 1, 'thread-1'), endedAgent(e, 2, 'thread-2')];
  const ctx = engineCtx(e.dir);
  const board = { agents: new Map([[agents[0].id, agents[0]]]), batches: new Map(), reviews: new Map(), leads: new Map(), events: [], openBatches: () => [], openReviews: () => [], isOpenBatch: () => false };
  ctx.board = () => board;
  const t0 = 1_900_000_000_000;

  const said = fakeT3(e, threads).run(() => engineSweep(ctx, t0));
  assert.ok(!fs.existsSync(first), `the first sweep removes the checkout of the ended agent without an hour passing: ${JSON.stringify(said)} ${fs.readFileSync(logPath(e.dir, 'A1.log'), 'utf8')}`);

  board.agents = new Map([[agents[1].id, agents[1]]]);
  fakeT3(e, threads).run(() => engineSweep(ctx, t0 + TEN_MIN));
  assert.ok(fs.existsSync(second), 'a later sweep within the hour leaves the next T3 checkout alone');

  fakeT3(e, threads).run(() => engineSweep(ctx, t0 + HOUR + TEN_MIN));
  assert.ok(!fs.existsSync(second), 'the T3 pass runs again once an hour has passed in this engine process');
}));
