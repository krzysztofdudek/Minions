import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, SCRIPT, stopServer, commitFile, git, PATIENCE, track } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { computeMoves } from '../lib/moves.mjs';
import { DIES, LEAD, runner, setup, tick, of, settle, coming } from './engine-kit.mjs';

test('engine: a ready card is dispatched, worked, reported and landed by the running server with no other command', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const srv = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() }));
  try {
    const end = Date.now() + PATIENCE;
    for (;;) {
      const ends = of(e, 'agent.end');
      if (ends.length && e.json(['show', '1']).column === 'done') break;
      if (Date.now() > end) throw new Error(`not landed: ${e.ok(['next'])}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    await stopServer(e, srv);
  }
  const start = of(e, 'agent.start')[0];
  assert.deepEqual([start.by, start.role, start.attempt], ['engine', 'worker', 1]);
  assert.equal(of(e, 'batch.open')[0].by, 'engine');
  assert.equal(of(e, 'batch.report')[0].by, 'w1');
  assert.equal(of(e, 'batch.land').length, 1);
  assert.equal(of(e, 'batch.land')[0].by, 'engine');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log'), 'utf8'), /B1 reported: the engine lands it with the other batches that are ready\. Your part is done\./);
}));

test('engine: a reported batch that nothing lands is landed on the next round, once its worker has ended', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card\n.*A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.equal(fs.existsSync(path.join(e.dir, '.minions', 'local', 'reports', of(e, 'batch.open')[0].id)), false);
  assert.match(e.ok(['next']), /B1 is reported and ready to land/);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  assert.doesNotMatch(computeMoves(engineCtx(e.dir, e.env()), { engineOn: true }).map((x) => x.text).join('\n'), /is reported and ready to land/);
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(of(e, 'batch.land')[0].auto, true);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a reported batch waits while another landing holds the lock, and lands on the first round after the lock is free', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  const lock = path.join(path.resolve(e.dir, git(e.dir, 'rev-parse', '--git-common-dir')), 'minions-land.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nheld\n`);
  assert.doesNotMatch(tick(e), /landed/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  fs.rmSync(lock, { recursive: true, force: true });
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a batch whose report is still being made is left to that report, and the engine lands it once the report has ended', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  const marker = path.join(e.dir, '.minions', 'local', 'reports', of(e, 'batch.open')[0].id);
  fs.mkdirSync(marker, { recursive: true });
  fs.writeFileSync(path.join(marker, 'owner'), `${process.pid}\n${new Date().toISOString()}\nmade\n`);
  assert.doesNotMatch(tick(e), /landed/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  fs.rmSync(marker, { recursive: true, force: true });
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a landing its worker records while a round of the engine runs is recorded once, not found again as a landing nobody recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const branch = git(wt, 'branch', '--show-current');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', 'Land B1: 1 make it', '-m', `Minions-Batch: B1\nMinions-Loop: ${of(e, 'init')[0].loop}`, branch);
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', git(wt, 'rev-parse', 'HEAD'));
  const round = new Tick(engineCtx(e.dir, e.env()));
  assert.equal(round.b.find('batch', 1).state, 'reported');
  assert.match(e.ok(['land', 'B1']), /^found a landing of B1 that was not recorded: recorded it$/m);
  round.reconcile();
  assert.ok(!round.done.some((l) => /found a landing/.test(l)), round.done.join('\n'));
  assert.equal(of(e, 'batch.land').length, 1);
}));

test('engine: a worker that dies is started again, then the batch escalates; without a lead runner its call waits for whoever leads the board, and the owner is not asked', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card\n.*A1 worker w1 started on B1/);
  await settle(e);
  const t2 = tick(e);
  assert.match(t2, /A1 ended: failed/);
  assert.match(t2, /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 2);
  await settle(e);
  const t3 = tick(e);
  assert.match(t3, /L1 escalated on B1/);
  assert.doesNotMatch(t3, /to the owner/);
  tick(e);
  assert.deepEqual([of(e, 'question').length, of(e, 'agent.start').length, e.json(['show', 'L1']).state], [0, 2, 'open']);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'L1'), [['lead', 'L1', 'whoever leads the board']]);
}));

test('engine: a batch that comes back after its last allowed takeover waits for whoever leads the board: no lead call and no question to the owner', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  e.ok(['takeover', 'B1', '--why', 'one']);
  e.ok(['takeover', 'B1', '--why', 'two']);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
  assert.doesNotMatch(tick(e), /to the owner|escalated/);
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length, of(e, 'agent.start').length], [0, 0, 2]);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['lead', 'B1', 'whoever leads the board']]);
}));
