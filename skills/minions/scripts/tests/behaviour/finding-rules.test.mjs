import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf, inlineScript } from '../board.mjs';

const RELEASE = 'release:1.0';

const WHAT = '[see] the total adds up every line';
const titled = (e, test) => e.json(['list', 'cards']).cards.find((c) => c.title === `invoice totals (criterion 1): the test "${test}" fails`);
// a finding a worker or a reviewer files: a defect under the criterion of requirement 2, caused by the card built to it, shown by a failing test
const finding = (e, test, ...more) => e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', test, '--caused-by', '3', '--tag', RELEASE, ...more]);

test('a decision recorded with the owner\'s words whose selector picks findings lets a matching finding into Ready by itself; without one a finding waits in Ideas for his word', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['tag', RELEASE, '--title', 'One', '--words', 'w']);
  e.card('invoice totals', WHAT, ['--area', 'a', '--tag', RELEASE]);

  finding(e, 'a total drops its last line', '--by', 'w9');
  let c = titled(e, 'a total drops its last line');
  assert.equal(c.column, 'ideas', 'no rule selects it: it waits for his word');
  assert.ok(!c.tags.includes(RELEASE));

  const unspoken = e.run(['decide', 'findings of workers on the release go into work', '--scope', 'worker', '--accepts', `by:w* tag:${RELEASE}`]);
  assert.match(unspoken.all, /a rule of the board is the owner's: it needs his exact words/);
  finding(e, 'a total rounds the wrong way', '--by', 'w9');
  assert.equal(titled(e, 'a total rounds the wrong way').column, 'ideas', 'a rule of the lead lets no finding in');

  e.ok(['decide', 'findings workers file against the release go into work', '--scope', 'worker', '--accepts', `by:w* tag:${RELEASE}`, '--words', 'let them in']);
  finding(e, 'a total skips a discount', '--by', 'w9');
  assert.equal(titled(e, 'a total skips a discount').column, 'ideas', 'w9 is a name the caller gave itself, not a worker the tool raised: his rule does not select it');

  finding(e, 'a reviewer sees a total off by one', '--by', 'r4');
  assert.equal(titled(e, 'a reviewer sees a total off by one').column, 'ideas', 'a finding his rule does not select still waits');
  assert.equal(titled(e, 'a total drops its last line').column, 'ideas', 'a rule recorded later takes in no finding that waited before it');

  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'totals.txt' } }, found: [
    { under: '2.1', test: 'a total ignores a credit note', difficulty: 'ordinary' },
  ] }) });
  c = titled(e, 'a total ignores a credit note');
  assert.equal(c.column, 'ready', 'a found entry of a worker the tool raised, which his rule selects, goes into Ready by itself');
  assert.ok(c.tags.includes(RELEASE), 'with the release of the batch it was found in');
  assert.match(e.ok(['show', 'D1']), new RegExp(`^let in 1 card:\\n {2}${c.no} · `, 'm'));
}));

test('the console may accept a finding whose named test is red at the tip of the target without the owner\'s words; any other finding needs them', withEnv({}, (e) => {
  const suite = script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
  e.board('the goal', ['--check', `fast=${suite}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', 'tax failed\nrounding passed\n', 'results');
  e.card('invoice totals', WHAT);
  const filed = (...shown) => e.json(['show', e.ok(['add', '--kind', 'defect', '--under', '2.1', '--caused-by', '3', '--by', 'w9', ...shown]).match(/^(\d+) /m)[1]]);
  const red = filed('--test', 'tax');
  const green = filed('--test', 'rounding');
  const plain = filed('--probe', inlineScript('process.exit(1)\n'));
  e.run(['run', 'fast']);

  e.ok(['accept', String(red.no), '--note', 'its test fails on the target']);
  assert.equal(e.json(['show', String(red.no)]).column, 'ready', 'the red test at the tip is proof enough');
  for (const c of [green, plain]) {
    const r = e.run(['accept', String(c.no), '--note', 'take it']);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`card ${c.no} is a finding an agent filed: .*only the owner's words take it in, or the lead when a named test of it fails at the tip of the target; nothing is recorded`));
    assert.equal(e.json(['show', String(c.no)]).column, 'ideas');
  }

  const late = filed('--test', 'tax', '--again');
  commitFile(e.dir, 'readme.txt', 'x\n', 'the target moves on');
  const moved = e.run(['accept', String(late.no), '--note', 'take it']);
  assert.equal(moved.code, 1, 'a red run at an older commit is no proof at the tip');
  assert.equal(e.json(['show', String(late.no)]).column, 'ideas');
  e.ok(['accept', String(green.no), '--words', 'yes, that one']);
  assert.equal(e.json(['show', String(green.no)]).column, 'ready', 'his words still take any finding in');
}));
