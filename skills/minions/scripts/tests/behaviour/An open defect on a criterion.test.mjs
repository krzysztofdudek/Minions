import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf, codeOf, handedIn } from '../board.mjs';

// the command exits 1 while app.txt says nothing of a mend
const SHOWS = `node -e "process.exit(require('fs').readFileSync('app.txt','utf8').includes('mended')?0:1)"`;

// the check fast lists one result for each tests/<name>.case: passed when app.txt holds the word the file gives
const READ = `import fs from 'node:fs';
const app = fs.readFileSync('app.txt', 'utf8');
for (const f of fs.existsSync('tests') ? fs.readdirSync('tests') : []) {
  const [word, ...name] = fs.readFileSync('tests/' + f, 'utf8').trim().split(' ');
  process.stdout.write((app.includes(word) ? 'passed ' : 'failed ') + name.join(' ') + '\\n');
}
`;

const met = (e, leaf) => e.ok(['show', leaf]).match(/^met on the target: (\d+) of 1/m)?.[1];

// a requirement whose one criterion is met by a passing result, landed by its first card
function board(e) {
  commitFile(e.dir, 'app.txt', 'broken\n', 'the app');
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', '')}`]);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'results.mjs', READ)}`, '--words', 'its results are read from files']);
  const first = e.card('the menu', '[run] it opens');
  const wt = wtOf(e.ok(['dispatch', String(first)]));
  commitFile(wt, 'tests/shown.case', 'e the menu is shown\n', 'the menu');
  commitFile(wt, 'tests/closes.case', 'mended the menu closes\n', 'a test the app fails');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [first]: { state: 'done', tests: ['the menu is shown'] } } }) });
  const leaf = String(e.json(['list', 'cards']).cards.find((c) => c.kind === 'requirement' && c.title.startsWith('the menu')).no);
  const defect = (...shows) => e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', ...shows, '--words', 'mend it']).match(/^(\d+) /m)[1];
  return { leaf, defect };
}

test('A defect names the criterion it breaks and what shows it: a named result that fails, or a command that fails now; from the moment the defect enters work that criterion of the requirement reads not met, also when its named results pass, until the result or the command that shows the defect passes on the target.', withEnv({}, (e) => {
  const { leaf, defect } = board(e);
  assert.equal(met(e, leaf), '1');

  const card = defect('--probe', SHOWS);
  assert.equal(met(e, leaf), '0');
  assert.match(e.ok(['show', leaf]), new RegExp(`not met while defect ${card} is open on it`));

  e.ok(['defer', card, '--why', 'not now', '--words', 'put it away']);
  assert.equal(met(e, leaf), '1', 'a parked defect takes nothing away');
  e.ok(['reopen', card, '--words', 'take it up']);
  assert.equal(met(e, leaf), '0');

  const second = defect('--probe', SHOWS);
  e.ok(['drop', card, '--why', 'told twice', '--words', 'drop it']);
  assert.equal(met(e, leaf), '0', 'the other defect still holds it');

  const wt = wtOf(e.ok(['dispatch', second]));
  commitFile(wt, 'app.txt', 'mended\n', 'mend the menu');
  commitFile(wt, 'tests/menu.case', 'mended the menu opens\n', 'the test of the fix');
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { [second]: { state: 'done', tests: ['the menu opens'] } } }) });
  assert.equal(met(e, leaf), '1', 'the landing that mends it gives it back');
}));

test('a defect shown by a named result holds its criterion until that result passes on the target', withEnv({}, (e) => {
  const { leaf, defect } = board(e);
  defect('--test', 'the menu closes');
  assert.equal(met(e, leaf), '0');
  commitFile(e.dir, 'app.txt', 'mended\n', 'mended by other work');
  e.ok(['run', 'fast']);
  assert.equal(met(e, leaf), '1');
}));

test('Filing a defect with a result that the last run on the target does not list is taken, and the answer says that no run has shown it yet and names the likeliest results of that run.', withEnv({}, (e) => {
  const { leaf } = board(e);
  const add = (name) => e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--test', name, '--words', 'mend it']);
  const out = add('the menu closed');
  assert.match(out, /^\d+ /m);
  assert.match(out, /no run has shown the test "the menu closed" yet: R\d+, the last run of fast on main, does not list it; the likeliest of its results: "the menu closes", /);
  assert.doesNotMatch(add('the menu closes'), /no run has shown/);
}));

const gate = (e, ...over) => e.run(['gate', ...over]).all;
const holds = (e) => /^not ready: .*not proven/m.test(gate(e));
const app = (e, text) => {
  commitFile(e.dir, 'app.txt', `${text}\n`, 'the app changes');
  e.ok(['run', 'fast']);
};

test('after his words over a criterion with an open defect, a named result of that criterion that fails on the target holds the release again', withEnv({}, (e) => {
  const { leaf, defect } = board(e);
  const card = defect('--probe', SHOWS);
  assert.ok(holds(e), gate(e));
  gate(e, '--over', '--words', 'ship it with that fault');
  assert.ok(!holds(e), gate(e));

  app(e, 'bad');
  assert.ok(holds(e), `a second fault does not ship under the words over the first: ${gate(e)}`);
  assert.equal(met(e, leaf), '0');
}));

test('a defect he let out and mended leaves the rest of the gap standing', withEnv({}, (e) => {
  const { defect } = board(e);
  const card = defect('--probe', SHOWS);
  app(e, 'bad');
  gate(e, '--over', '--words', 'ship both faults');
  assert.ok(!holds(e), gate(e));

  e.ok(['drop', card, '--why', 'not a fault', '--words', 'drop it']);
  assert.ok(!holds(e), gate(e));
}));

test('a defect that only quotes its criterion follows it to its new place and holds none once it is gone', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const leaf = String(e.leaf('the menu', ['[run] it turns', '[run] it opens', '[run] it closes']));
  e.run(['run', 'fast']);
  const line = () => e.ok(['show', leaf]).match(/^met on the target.*/m)[0];
  const other = e.card('the other thing', '[run] it holds');
  const wt = wtOf(e.ok(['dispatch', String(other)]));
  commitFile(wt, 'other.txt', 'x\n', 'the other thing');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: handedIn([other]) });
  const code = codeOf(e.ok(['review', '--debt']));
  const finding = { title: 'the menu sticks', plain: 'Anyone sees it.', why: 'a fault', blocks: true, about: other, breaks: { requirement: leaf, quote: 'it opens' }, probe: 'node -e "process.exit(1)"' };
  e.ok(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [finding], covered: 'all' }) });
  const found = e.json(['list', 'cards']).cards.find((c) => c.kind === 'defect');
  e.ok(['accept', String(found.no), '--words', 'mend it']);
  assert.match(line(), /1 met · 2 not met · 3 met/);

  e.ok(['edit', leaf, '--replace-c', '[run] it opens', '--replace-c', '[run] it closes', '--words', 'w']);
  assert.match(line(), /1 not met · 2 met/);
  e.ok(['edit', leaf, '--replace-c', '[run] it closes', '--words', 'w']);
  assert.match(line(), /1 of 1/);
}));
