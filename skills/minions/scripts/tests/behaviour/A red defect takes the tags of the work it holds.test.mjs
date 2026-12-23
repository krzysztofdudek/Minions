import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from '../board.mjs';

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
