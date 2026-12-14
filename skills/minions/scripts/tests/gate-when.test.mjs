import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, commitFile, withEnv } from './helpers.mjs';
import { engineTick, engineCtx } from '../lib/engine.mjs';
import { short } from '../lib/util.mjs';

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

test('every named check and the standing probes take one setting of when they run, with N set per gate', withEnv({}, (e) => {
  const init = e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0', '--check', 'lint=node -e 0', '--check', 'full=node -e 0']);
  assert.match(init, /^checks fast \(before a landing\), lint \(before a release\), full \(before a release\) · standing probes every 5 landings · /m);
  let c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], c['checks.lint.when'], c['checks.full.when'], c['probes.when']], ['landing', 'release', 'release', 5]);
  e.ok(['set', 'checks.lint.when', 'landing', '--words', 'lint before each landing too']);
  e.ok(['set', 'checks.full.when', '3', '--words', 'full every third landing']);
  e.ok(['set', 'probes.when', 'every 7', '--words', 'probes every seventh landing']);
  c = e.json(['config']);
  assert.deepEqual([c['checks.fast.when'], c['checks.lint.when'], c['checks.full.when'], c['probes.when']], ['landing', 'landing', 3, 7]);
  assert.equal(c['land.check'], 'fast', 'the first check before a landing proves a [run] criterion');
  const bad = e.run(['set', 'checks.full.when', 'sometimes', '--words', 'w']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /checks\.full\.when is landing \(before every landing\), release \(only before a release\) or a number N \(every N landings\)/);
  assert.equal(e.run(['set', 'probes.when', '0', '--words', 'w']).code, 1);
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
  e.ok(['set', 'probes.when', 'release', '--words', 'w']);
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

test('a red interval gate stops no landing: halving finds the landing that broke it, files a defect at the top on its cards, and other briefs name it as known', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'probes.when', '3', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  e.ok(['add', '--tag', 'feature:work', 'waiting in ready', '--c', '[run] green', '--area', 'r', '--words', 'w']);
  work(e, 2, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  assert.match(e.ok(['land', 'B1']), /^the standing probes \(every 3 landings\) at \S+ after 1 landing: green 1\/1$/m);
  const marks = [];
  for (const [n, batch, change] of [[3, 'B2', add('three.txt')], [4, 'B3', drop('keep.txt')], [5, 'B4', add('five.txt')]]) work(e, n, batch, change);
  for (const batch of ['B2', 'B3', 'B4']) {
    const out = e.ok(['land', batch]);
    assert.match(out, new RegExp(`^${batch} landed at `, 'm'), 'no landing is stopped');
    marks.push(tip(e));
  }
  const g = gates(e, 'probes').at(-1);
  assert.equal(g.state, 'red');
  assert.equal(g.landings, 3);
  assert.equal(g.filed.length, 1);
  const filed = e.events().find((x) => x.id === g.filed[0].card);
  const defect = { no: filed.no };
  assert.equal(filed.title, 'Standing probe P1 of card 2 is red on main since B3 landed');
  const plainCall = e.events().find((x) => x.do === 'lead.open' && x.ref === filed.id);
  const plainBrief = e.ok(['brief', `L${plainCall.no}`]);
  assert.match(plainBrief, /is a check the tool filed itself, because it went red/);
  assert.match(plainBrief, /whether the problem it guards came back is still being checked/);
  assert.doesNotMatch(plainBrief, /is a defect the tool filed itself/);
  const shown = e.ok(['show', String(defect.no)]);
  assert.match(shown, /^ready · priority 0 · routine · defect · /m);
  assert.match(shown, /^caused by: 4$/m, 'charged to the cards of the batch that broke it');
  assert.match(shown, /^  1\. pending: probe P\d+: `node -e /m, 'its fix lands only once the probe\'s command passes');
  const first = e.ok(['list', 'cards']).split('\n').find((l) => / · ready$/.test(l));
  assert.match(first, new RegExp(`^${defect.no} · Standing probe P1`), 'the defect stands first in Ready');
  const p1 = e.events().find((x) => x.do === 'probe.add' && x.no === 1).id;
  const atLanding = (commit) => runsOf(e, (r) => r.probe === p1 && r.commit === commit && r.where === 'target').map((r) => r.exit);
  assert.deepEqual(atLanding(marks[0]), [0], 'the probe passes where B2 landed');
  assert.deepEqual(atLanding(marks[1]), [1], 'and fails where B3 landed');
  const wt = open(e, 6);
  const brief = e.ok(['brief', 'B5'], { cwd: wt });
  assert.match(brief, new RegExp(`^## Red on the target, known and being fixed\\nstanding probe P1 is red on main since B3 landed: card ${defect.no} fixes it\\. What it fails on main is not yours: it is not charged to you and not filed again; a test in it that fails with your work and not on main is yours\\.$`, 'm'));
  add('six.txt')(wt);
  e.ok(['report', 'B5', '--done', 'all'], { cwd: wt });
  const next = e.ok(['land', 'B5']);
  assert.match(next, /^B5 landed at /m);
  assert.match(next, new RegExp(`^known and being fixed: P1 by card ${defect.no}$`, 'm'));
  assert.equal(e.events().filter((x) => x.do === 'card.add' && x.kind === 'defect').length, 1, 'filed once');
  const fix = wtOf(e.ok(['dispatch', String(defect.no)]));
  assert.doesNotMatch(e.ok(['brief', 'B6'], { cwd: fix }), /Red on the target, known and being fixed/, 'the batch that fixes it is not told it is not its own');
}));

test('two standing probes broken at two landings of one interval are each charged to the landing that broke them', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'probes.when', '4', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', add('one.txt'), { probe: has('one.txt') });
  e.ok(['land', 'B1']);
  work(e, 2, 'B2', add('two.txt'), { probe: has('two.txt') });
  e.ok(['land', 'B2']);
  for (const [n, batch, change] of [[3, 'B3', drop('one.txt')], [4, 'B4', add('four.txt')], [5, 'B5', drop('two.txt')], [6, 'B6', add('six.txt')]]) work(e, n, batch, change);
  for (const batch of ['B3', 'B4', 'B5', 'B6']) assert.match(e.ok(['land', batch]), new RegExp(`^${batch} landed at `, 'm'));
  const g = gates(e, 'probes').at(-1);
  assert.equal(g.state, 'red');
  assert.equal(g.filed.length, 2);
  const titles = g.filed.map((f) => e.events().find((x) => x.id === f.card).title).sort();
  assert.deepEqual(titles, ['Standing probe P1 of card 1 is red on main since B3 landed', 'Standing probe P2 of card 2 is red on main since B5 landed']);
  const byNo = Object.fromEntries(g.filed.map((f) => [e.events().find((x) => x.id === f.card).title.match(/P(\d)/)[1], e.events().find((x) => x.id === f.card).no]));
  assert.match(e.ok(['show', String(byNo[1])]), /^caused by: 3$/m);
  assert.match(e.ok(['show', String(byNo[2])]), /^caused by: 5$/m);
  const wt = open(e, 9);
  const brief = e.ok(['brief', 'B7'], { cwd: wt });
  assert.match(brief, /^standing probe P1 is red on main since B3 landed: /m);
  assert.match(brief, /^standing probe P2 is red on main since B5 landed: /m);
}));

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
