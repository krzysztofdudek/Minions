import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, commitFile, withEnv } from './helpers.mjs';
import { engineTick, engineCtx } from '../lib/engine.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
const absent = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?1:0)"`;
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function open(e, card, { probe = null } = {}) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  return wtOf(e.ok(['dispatch', no]));
}

const add = (file) => (wt) => commitFile(wt, file, 'x\n', `add ${file}`);
const drop = (file) => (wt) => {
  git(wt, 'rm', '-q', file);
  git(wt, 'commit', '-q', '-m', `drop ${file}`);
};

function work(e, card, batch, change, opts) {
  const wt = open(e, card, opts);
  change(wt);
  return { wt, out: e.ok(['report', batch, '--done', 'all'], { cwd: wt }) };
}

const gates = (e, name) => e.events().filter((x) => x.do === 'gate' && (!name || x.gate === name));
const runsOf = (e, pred) => e.events().filter((x) => x.do === 'run' && pred(x));
const tip = (e) => git(e.dir, 'rev-parse', 'main');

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
