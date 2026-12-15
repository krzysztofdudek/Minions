import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from './helpers.mjs';
import { absent, open, add, drop, work, gates, runsOf, tip } from './gate-when-kit.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
// the record's own line of one setting turned into the line of another, as an older version wrote it: the board reads a changed file again whole
function oldSetting(e, from, key, value) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
      if (!l) return l;
      const x = JSON.parse(l);
      return JSON.stringify(x.do === 'config' && x.key === from ? { ...x, key, value } : x);
    });
    fs.writeFileSync(file, lines.join('\n'));
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  }
}

test('the release gate runs every gate whatever its setting, and a red one holds the release', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--mode', 'fast', '--check', 'fast=node -e 0', '--check', `full=${absent('bad.txt')}`, '--check', 'mid=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.mid.when', '4', '--words', 'w']);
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
  e.ok(['set', 'land.parallel', '3', '--words', 'w']);
  e.ok(['set', 'checkpoint.check', 'full', '--words', 'w']);
  // land.probes is no setting now: a record an older version wrote holds it, so the line is put there by hand
  oldSetting(e, 'land.parallel', 'land.probes', 'all');
  const written = e.events().length;
  const c = e.json(['config']);
  assert.deepEqual([c['land.check'], c['checks.full.when'], c['checks.fast.when'], 'land.probes' in c, 'probes.when' in c], ['full', 'landing', 'release', false, false]);
  assert.equal(e.events().length, written, 'reading the old settings writes nothing');
  assert.equal(e.events().filter((x) => x.do === 'config' && /when$/.test(x.key)).length, 0);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  const { out } = work(e, 2, 'B2', drop('keep.txt'));
  assert.match(out, /^B2 landed at /m, 'land.probes all: the probe of a done card guards no landing');
  assert.equal(runsOf(e, (r) => r.check === 'fast').length, 0, 'land.check full: fast does not run before a landing');
  assert.equal(gates(e).length, 0);
  e.ok(['set', 'land.check', 'none', '--words', 'w']);
  const d = e.json(['config']);
  assert.deepEqual([d['land.check'], d['checks.full.when'], d['checks.fast.when']], [null, 'release', 'release']);
}));

test('a board set up as this one, with a fast and a full check and no landing settings, runs fast before a landing, no probe of a done card at any landing, and full before a release', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'w']);
  const c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], 'probes.when' in c, c['checks.full.when']], ['landing', false, 'release']);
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
  const afterOwn = runsOf(e, (r) => r.probe === p1).length;
  assert.doesNotMatch(e.ok(['land', 'B5']), /standing probes/);
  assert.doesNotMatch(e.ok(['land', 'B6']), /standing probes/);
  assert.equal(runsOf(e, (r) => r.probe === p1).length, afterOwn, 'after its own landing P1 runs no more');
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 0);
  e.run(['gate']);
  assert.equal(runsOf(e, (r) => r.check === 'full').length, 1, 'full runs before a release');
}));
