import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, codeOf, handedIn } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { asNamed } from '../../lib/bring.mjs';

const TAG = 'feature:work';

function read(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx.board();
}

// every card that is no requirement, as what it names: "<requirement>.<criteria>" and where it stands
function cards(e) {
  const b = read(e);
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement').map((c) => ({
    no: c.no, column: b.column(c), finding: c.finding, by: c.accepted?.by ?? null,
    names: asNamed(c.brings).map((x) => `${b.cards.get(x.ref).no}.${x.criteria.join(',')}`).join(' '),
  }));
}
const open = (e) => cards(e).filter((c) => c.column !== 'dropped').map((c) => c.names);

function board(e, flags = []) {
  e.board('the goal', flags);
  e.ok(['tag', TAG, '--title', 'The work', '--words', 'w']);
  e.ok(['set', 'engine.tags', TAG, '--words', 'the work is on']);
  drive(e);
}

// a runner that does nothing and no seat for a batch, so that what the engine opens stays in Ready
function drive(e) {
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a stand-in']);
  e.ok(['set', 'wip', '0', '--words', 'none at work']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

const tagged = ['--tag', TAG];
const results = (e) => path.join(e.base, 'scripts', 'passed tests.txt');
const say = (e, from, to) => fs.writeFileSync(results(e), fs.readFileSync(results(e), 'utf8').replace(from, to));
const check = (e) => e.run(['run', 'fast']);

test('In each round the engine opens a card for each criterion proven by a test of an agreed leaf in force that carries a tag on the engine\'s list, or stands under a requirement that does, when the target does not meet it: a test named on it failed on the target, or no test of its own proves it; it opens none for a criterion an unfinished card already names, nor for a leaf that is proposed, stale or pruned.', withEnv({}, (e) => {
  board(e, e.passing());
  const own = e.leaf('tagged', '[run] it works', tagged);
  const area = e.leaf('an area', [], tagged);
  const under = Number(e.ok(['add', 'under the area', '--kind', 'requirement', '--from', String(area), '--plain', 'p.', '--c', '[run] it holds', '--words', 'w']).match(/^(\d+) /m)[1]);
  const untagged = e.leaf('untagged', '[run] it works');
  const seen = e.leaf('looked at', '[see] it reads well', tagged);
  const named = e.leaf('already cut', '[run] it works', tagged);
  e.ok(['add', '--under', `${named}.1`, '--words', 'w']);
  e.ok(['add', 'proposed', '--kind', 'requirement', '--from', String(area), '--plain', 'p.', '--c', '[run] it will', ...tagged]);
  const stale = e.leaf('a holder', [], tagged);
  e.ok(['add', 'under the holder', '--kind', 'requirement', '--from', String(stale), '--plain', 'p.', '--c', '[run] it stays', '--words', 'w']);
  e.ok(['edit', String(stale), '--plain', 'The holder says something else.', '--words', 'w']);
  const gone = e.leaf('pruned', '[run] it works', tagged);
  e.ok(['prune', '--branch', String(gone), 'the whole of it', '--why', 'not wanted', '--words', 'w']);
  say(e, 'passed pruned: it works\n', '');
  const reworded = e.leaf('being reworded', ['[run] first words', '[run] second words'], tagged);
  const carrier = e.ok(['add', '--under', `${reworded}.2`, '--words', 'w']).match(/^(\d+) /m)[1];
  e.ok(['edit', String(reworded), '--replace-c', '[run] other words', '--replace-c', '[run] second words', '--with', carrier, '--words', 'w']);
  say(e, 'passed being reworded: first words\n', '');
  check(e);
  e.round();
  assert.deepEqual(open(e).sort(), [`${named}.1`, `${under}.1`, `${reworded}.2`].sort(), 'a leaf proven by a passed test gets none, one with no test of its own does');
  say(e, 'passed tagged: it works', 'failed tagged: it works');
  check(e);
  e.round();
  assert.deepEqual(open(e).sort(), [`${named}.1`, `${under}.1`, `${reworded}.2`, `${own}.1`].sort(), 'a failed named test on the target');
  assert.ok(!open(e).some((x) => x.startsWith(`${untagged}.`) || x.startsWith(`${seen}.`) || x.startsWith(`${gone}.`)));
  e.round();
  assert.equal(open(e).length, 4, 'the next round files nothing more');
}));

test('A card the engine opens names its leaf and at most two of its criteria, in their order, enters Ready without anyone\'s words and is no finding; with no list set the engine opens no such card.', withEnv({}, (e) => {
  e.board('the goal');
  e.ok(['tag', TAG, '--title', 'The work', '--words', 'w']);
  drive(e);
  const leaf = e.leaf('three of them', ['[run] one', '[run] two', '[run] three'], tagged);
  e.round();
  assert.deepEqual(cards(e), [], 'no list, no card');
  e.ok(['set', 'engine.tags', TAG, '--words', 'the work is on']);
  e.round();
  const made = cards(e);
  assert.deepEqual(made.map((c) => c.names), [`${leaf}.1,2`, `${leaf}.3`]);
  assert.deepEqual(made.map((c) => [c.column, c.finding, c.by]), [['ready', false, 'engine'], ['ready', false, 'engine']]);
  e.round();
  assert.equal(cards(e).length, 2, 'the second round files nothing more');
}));

test('a check that could not run says nothing of the work, so the engine opens no card for the criterion its test is named on', withEnv({}, (e) => {
  board(e, ['--check', `fast=${script(e, 'cannot.mjs', 'process.exit(126);\n')}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit report.xml', '--words', 'w']);
  const leaf = e.leaf('named', '[run] it works', tagged);
  e.ok(['probe', String(leaf), '--test', 'it works', '--criterion', '1']);
  check(e);
  e.round();
  assert.deepEqual(cards(e), []);
}));

test('a criterion whose engine card was dropped has no unfinished card, so the next round opens one again', withEnv({}, (e) => {
  board(e);
  const leaf = e.leaf('a leaf', '[run] it works', tagged);
  e.round();
  const [first] = cards(e);
  e.ok(['drop', String(first.no), '--why', 'not now', '--words', 'w']);
  e.round();
  assert.deepEqual(open(e), [`${leaf}.1`]);
}));

test('the engine opens no second card for a criterion that an unfinished defect says it breaks', withEnv({}, (e) => {
  board(e, e.passing());
  const leaf = e.leaf('tagged', '[run] it works', tagged);
  e.round();
  const count = () => e.json(['list', 'cards']).cards.filter((c) => c.kind !== 'requirement').length;
  const other = e.card('the other thing', '[run] it holds');
  const wt = wtOf(e.ok(['dispatch', String(other), '--force']));
  commitFile(wt, 'other.txt', 'x\n', 'the other thing');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: handedIn([other]) });
  const code = codeOf(e.ok(['review', '--debt']));
  const verdict = { findings: [{ title: 'it fails at night', plain: 'Anyone sees it fail.', why: 'a fault', blocks: true, about: other, breaks: { requirement: leaf, quote: 'it works' }, probe: 'node -e "process.exit(1)"' }], covered: 'all' };
  e.ok(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify(verdict) });
  const found = e.json(['list', 'cards']).cards.find((c) => c.kind === 'defect');
  e.ok(['accept', String(found.no), '--words', 'mend it']);
  assert.match(e.ok(['show', String(leaf)]), /not met while defect/);
  const before = count();
  e.round();
  assert.equal(count(), before, 'the card the review filed says which criterion it breaks');
}));
