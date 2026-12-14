import test from 'node:test';
import assert from 'node:assert/strict';
import { git, withEnv } from './helpers.mjs';
import { short } from '../lib/util.mjs';
import { has, absent, open, add, drop, work, gates, runsOf, tip } from './gate-when-kit.mjs';

test('a standing probe broken by a commit pushed straight to the target between two landings is charged to that commit, not to the landing after it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'probes.when', '2', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  assert.match(e.ok(['land', 'B1']), /^the standing probes \(every 2 landings\) at \S+ after 1 landing: green 1\/1$/m);
  drop('keep.txt')(e.dir);
  const broke = tip(e);
  work(e, 3, 'B2', add('two.txt'));
  const out = e.ok(['land', 'B2']);
  assert.match(out, /^B2 landed at /m, 'no landing is stopped');
  assert.match(out, /^the standing probes \(every 2 landings\) at \S+ after 1 landing: RED P1 \(R\d+\)$/m);
  assert.match(out, new RegExp(`^${short(broke)} pushed straight to main and broke P1: filed card \\d+ at the top of Ready; landings go on$`, 'm'));
  assert.doesNotMatch(out, /B2 landed and broke P1/);
  const p1 = e.events().find((x) => x.do === 'probe.add' && x.no === 1).id;
  assert.deepEqual(runsOf(e, (r) => r.probe === p1 && r.commit === broke && r.where === 'target').map((r) => r.exit), [1], 'the probe fails at the commit pushed straight to the target');
  const filed = e.events().find((x) => x.id === gates(e, 'probes').at(-1).filed[0].card);
  assert.equal(filed.title, `Standing probe P1 of card 1 is red on main since ${short(broke)} pushed straight to main`);
}));

test('the release gate runs every gate whatever its setting, and a red one holds the release', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--mode', 'fast', '--check', 'fast=node -e 0', '--check', `full=${absent('bad.txt')}`, '--check', 'mid=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.mid.when', '4', '--words', 'w']);
  e.ok(['set', 'probes.when', '9', '--words', 'w']);
  work(e, 1, 'B1', add('bad.txt'));
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 0);
  const red = e.run(['gate']);
  assert.equal(red.code, 1);
  assert.match(red.out, /^fast \(before a landing\): green at \S+ \(R\d+\)$/m);
  assert.match(red.out, /^full \(before a release\): RED at \S+ \(R\d+\)$/m);
  assert.match(red.out, /^mid \(every 4 landings\): green at \S+ \(R\d+\)$/m);
  assert.match(red.out, /^not ready: full red at the tip$/m);
  git(e.dir, 'rm', '-q', 'bad.txt');
  git(e.dir, 'commit', '-q', '-m', 'take it out by hand');
  const green = e.run(['gate']);
  assert.match(green.out, /^full \(before a release\): green at \S+ \(R\d+\)$/m);
  assert.match(green.out, /^mid \(every 4 landings\): green at \S+ \(R\d+\)$/m);
  assert.equal(green.code, 0, green.out);
  assert.deepEqual(runsOf(e, (r) => ['full', 'mid'].includes(r.check) && r.commit === tip(e)).map((r) => [r.check, r.where]).sort(), [['full', 'target'], ['mid', 'target']]);
}));

test('a board configured with land.check, land.probes or checkpoint.check works as before, with nothing written to its record', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', 'full=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'land.check', 'full', '--words', 'w']);
  e.ok(['set', 'land.probes', 'all', '--words', 'w']);
  e.ok(['set', 'checkpoint.check', 'full', '--words', 'w']);
  const written = e.events().length;
  const c = e.json(['config']);
  assert.deepEqual([c['land.check'], c['checks.full.when'], c['checks.fast.when'], c['probes.when']], ['full', 'landing', 'release', 'landing']);
  assert.equal(e.events().length, written, 'reading the old settings writes nothing');
  assert.equal(e.events().filter((x) => x.do === 'config' && /when$/.test(x.key)).length, 0);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  const { out } = work(e, 2, 'B2', drop('keep.txt'));
  assert.match(out, /^B2 back to you: P1 \(card 1: card 1\) fails after this change; main was not touched$/m, 'land.probes all: the standing probes still run before every landing');
  assert.equal(runsOf(e, (r) => r.check === 'fast').length, 0, 'land.check full: fast does not run before a landing');
  assert.equal(gates(e).length, 0);
  e.ok(['set', 'land.probes', 'batch', '--words', 'w']);
  e.ok(['set', 'land.check', 'none', '--words', 'w']);
  const d = e.json(['config']);
  assert.deepEqual([d['land.check'], d['checks.full.when'], d['checks.fast.when'], d['probes.when']], [null, 'release', 'release', 'release']);
}));

test('a board set up as this one, with a fast and a full check and no landing settings, runs fast before a landing, the standing probes every 5 landings and full before a release', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'w']);
  const c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], c['probes.when'], c['checks.full.when']], ['landing', 5, 'release']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  const wt = open(e, 1, { probe: has('keep.txt') });
  add('keep.txt')(wt);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  for (const n of [2, 3, 4, 5, 6]) work(e, n, `B${n}`, add(`f${n}.txt`));
  const p1 = e.events().find((x) => x.do === 'probe.add').id;
  for (const n of [1, 2, 3, 4]) {
    assert.match(e.ok(['land', `B${n}`]), /· fast green in /);
    assert.equal(gates(e).length, 0, `after ${n} landing(s) with more waiting no gate runs`);
  }
  assert.match(e.ok(['land', 'B5']), /^the standing probes \(every 5 landings\) at \S+ after 5 landings: green 1\/1$/m);
  assert.match(e.ok(['land', 'B6']), /^the standing probes \(every 5 landings\) at \S+ after 1 landing: green 1\/1$/m);
  const p1runs = runsOf(e, (r) => r.probe === p1);
  const own = p1runs.findIndex((r) => r.where === 'landing');
  assert.deepEqual(p1runs.slice(own).map((r) => r.where), ['landing', 'target', 'target'], 'after its own landing P1 ran only at the two interval runs');
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 0);
  e.run(['gate']);
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 1, 'full runs before a release');
}));
