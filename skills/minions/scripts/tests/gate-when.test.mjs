import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from './helpers.mjs';
import { engineTick, engineCtx } from '../lib/engine.mjs';
import { absent, add, drop, work, gates, runsOf, tip } from './gate-when-kit.mjs';

test('every named check takes one setting of when it runs, with N set per gate, and the standing probes have none', withEnv({}, (e) => {
  const init = e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', 'lint=node -e 0', '--check', 'full=node -e 0']);
  assert.match(init, /^checks fast \(before a landing\), lint \(before a release\), full \(before a release\) · land\.auto /m);
  assert.doesNotMatch(init, /standing probes/);
  let c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], c['checks.lint.when'], c['checks.full.when'], 'probes.when' in c], ['landing', 'release', 'release', false]);
  e.ok(['set', 'checks.lint.when', 'landing', '--words', 'lint before each landing too']);
  e.ok(['set', 'checks.full.when', '3', '--words', 'full every third landing']);
  assert.equal(e.run(['set', 'probes.when', 'every 7', '--words', 'probes every seventh landing']).code, 1);
  c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], c['checks.lint.when'], c['checks.full.when'], 'probes.when' in c], ['landing', 'landing', 3, false]);
  assert.equal(c['land.check'], 'fast', 'the first check before a landing proves a [run] criterion');
  const bad = e.run(['set', 'checks.full.when', 'sometimes', '--words', 'w']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /checks\.full\.when is landing \(before every landing\), release \(only before a release\) or a number N \(every N landings\)/);
  const agent = e.run(['set', 'checks.fast.when', 'release'], { env: { MINIONS_BY: 'w9' } });
  assert.notEqual(agent.code, 0, 'when a gate runs is the owner\'s to change');
  assert.equal(e.json(['config'])['checks.fast.when'], 'landing');
}));

test('a gate set to run before a landing blocks the landing and sends a red batch back; a gate left to the release does not run there', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', `lint=${absent('bad.txt')}`, '--check', 'full=node -e "process.exit(1)"']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.lint.when', 'landing', '--words', 'w']);
  const before = tip(e);
  const { wt, out } = work(e, 1, 'B1', add('bad.txt'));
  assert.match(out, /^B1 back to you: landing check lint RED \(R\d+\); main was not touched$/m);
  assert.equal(tip(e), before);
  drop('bad.txt')(wt);
  const again = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(again, /^B1 landed at \S+ · fast green in \d+ s \(R\d+\) · lint green in \d+ s \(R\d+\) · /m);
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 0, 'full runs only before a release');
}));

test('an interval gate runs on the target\'s tip after every N landings, and when no reported batch is left to land', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', 'slow=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.slow.when', '2', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  for (const n of [1, 2, 3]) work(e, n, `B${n}`, add(`f${n}.txt`));
  const first = e.ok(['land', 'B1']);
  assert.doesNotMatch(first, /check slow/, 'one landing, and two more wait to land');
  assert.equal(gates(e, 'slow').length, 0);
  const second = e.ok(['land', 'B2']);
  assert.match(second, /^check slow \(every 2 landings\) at \S+ after 2 landings: green \(R\d+\)$/m);
  const third = e.ok(['land', 'B3']);
  assert.match(third, /^check slow \(every 2 landings\) at \S+ after 1 landing: green \(R\d+\)$/m, 'the queue is empty: the one landing not yet checked is checked now');
  const g = gates(e, 'slow');
  assert.deepEqual(g.map((x) => [x.landings, x.state]), [[2, 'green'], [1, 'green']]);
  assert.equal(g[1].commit, tip(e));
  const runs = runsOf(e, (r) => r.check === 'slow');
  assert.deepEqual(runs.map((r) => [r.where, r.commit]), g.map((x) => ['target', x.commit]));
}));

test('the engine runs a due interval gate once nothing is left to land, and not while a landing holds the target', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', 'slow=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.slow.when', '3', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  for (const n of [1, 2]) work(e, n, `B${n}`, add(`f${n}.txt`));
  e.ok(['land', 'B1']);
  assert.equal(gates(e).length, 0);
  e.ok(['cancel', 'B2', '--why', 'not needed']);
  e.ok(['drop', '2', '--why', 'not needed', '--words', 'w']);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const lock = path.join(path.resolve(e.dir, git(e.dir, 'rev-parse', '--git-common-dir')), 'minions-land.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nheld\n`);
  engineTick(engineCtx(e.dir));
  assert.equal(gates(e).length, 0, 'a landing holds the target: the gate waits for the next pass');
  fs.rmSync(lock, { recursive: true, force: true });
  engineTick(engineCtx(e.dir));
  const g = gates(e, 'slow');
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].by, g[0].state, g[0].landings, g[0].commit], ['engine', 'green', 1, tip(e)]);
  engineTick(engineCtx(e.dir));
  assert.equal(gates(e, 'slow').length, 1, 'nothing landed since, so it does not run again');
}));
