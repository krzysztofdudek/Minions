import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome
function board(e) {
  const cmd = script(e, 'suite.mjs', `import fs from 'node:fs';
const cases = fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => l.split(' '));
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map(([n, o]) => '<testcase classname="s" name="' + n + '">' + (o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some(([, o]) => o === 'failed') ? 1 : 0;
`);
  e.board('g', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  for (const tag of ['go', 'billing', 'mobile']) e.ok(['tag', tag, '--title', tag, '--words', 'w']);
  e.ok(['set', 'engine.tags', 'go', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

const results = (e, line) => commitFile(e.dir, 'results.txt', `${line}\n`, line);

function failingTax(e) {
  results(e, 'tax passed');
  const no = e.leaf('invoices show the tax', '[run] the tax is shown', ['--words', 'agreed']);
  e.ok(['probe', String(no), '--test', 'tax', '--criterion', '1']);
  results(e, 'tax failed');
}

const card = (e, area, tags) => e.card(area, '[see] green', ['--area', area, '--words', area, ...tags.flatMap((t) => ['--tag', t])]);
const defect = (e) => e.json(['list', 'cards']).cards.filter((c) => c.title.includes('the test "s > tax"'));
const tagsOf = (e) => defect(e).map((c) => [...e.thing(c.no).tags].sort());

test('A defect filed for a red result carries the tags of the cards whose landing brought it and of every Ready or open card of that repository it holds up, so at least one engine that has work in the repository takes it.', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  card(e, 'menu', ['go', 'billing']);
  e.run(['run', 'fast']);
  assert.deepEqual(tagsOf(e), [['billing', 'go']]);
}));

test('a defect open already gains the tags of work that comes to wait for it and loses none', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  const menu = card(e, 'menu', ['billing']);
  e.run(['run', 'fast']);
  e.ok(['edit', String(menu), '--tag', 'go']);
  card(e, 'search', ['mobile']);
  e.run(['run', 'fast']);
  assert.deepEqual(tagsOf(e), [['billing', 'go', 'mobile']]);
}));

test('a defect for a red result that holds up no work carries only what its criteria give any card', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  e.run(['run', 'fast']);
  assert.deepEqual(tagsOf(e), [['go']]);
}));

const column = (e) => e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect').map((c) => c.column);
const atWork = (e, area, tags) => wtOf(e.ok(['dispatch', String(card(e, area, tags))]));
const park = (e, ...args) => e.ok(['tag', ...args, '--words', 'w']);

test('a put away tag of work still in a batch is not given to a defect filed for a red result', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  atWork(e, 'search', ['go', 'mobile']);
  park(e, 'mobile', '--park');
  e.run(['run', 'fast']);
  assert.deepEqual(tagsOf(e), [['go']]);
  assert.deepEqual(column(e), ['ready']);
}));

test('a red run and a gate do not stop on a put away tag while the defect stands open, one under a put away tag included', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  e.ok(['tag', 'phones', '--title', 'phones', '--words', 'w']);
  e.ok(['tag', 'phones', '--parent', 'mobile', '--words', 'w']);
  e.run(['run', 'fast']);
  atWork(e, 'search', ['go', 'phones']);
  park(e, 'mobile', '--park');
  for (const out of [e.run(['run', 'fast']), e.run(['gate'])]) assert.doesNotMatch(out.all, /putting away card/);
  assert.deepEqual(tagsOf(e), [['go']]);
  assert.deepEqual(column(e), ['ready']);
}));

test('the landing of another batch beside a put away tag sends the batch back for its own failure', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  e.run(['run', 'fast']);
  atWork(e, 'search', ['go', 'mobile']);
  const wt = atWork(e, 'menu', ['go']);
  park(e, 'mobile', '--park');
  commitFile(wt, 'results.txt', 'tax failed\nmenu failed\n', 'break the menu');
  const out = e.run(['report', 'B2', '--done', 'all'], { cwd: wt }).all;
  assert.doesNotMatch(out, /putting away card/);
  assert.equal(e.json(['show', 'B2']).state, 'back');
}));

test('the defect of a red result stays in work while one of its tags is not put away, goes when all are and comes back with them', withEnv({}, (e) => {
  board(e);
  failingTax(e);
  atWork(e, 'search', ['go', 'mobile']);
  e.run(['run', 'fast']);
  park(e, 'mobile', '--park');
  assert.deepEqual(column(e), ['ready']);
  park(e, 'go', '--park');
  assert.deepEqual(column(e), ['parked']);
  park(e, 'mobile', '--unpark');
  assert.deepEqual(column(e), ['ready']);
  park(e, 'mobile', '--park');
  card(e, 'bills', ['billing']);
  assert.doesNotMatch(e.run(['run', 'fast']).all, /bringing back/);
  assert.deepEqual(column(e), ['ready']);
}));

test('a card somebody filed is put away by one put away tag', withEnv({}, (e) => {
  board(e);
  const no = card(e, 'menu', ['go', 'mobile']);
  park(e, 'mobile', '--park');
  assert.equal(e.thing(no).column, 'parked');
}));
