import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'yes'];
const defects = (e) => e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect').map((c) => e.thing(c.no));
// a defect reads as the criteria it stands under do, and names the failed result
const about = (card) => card.title.match(/the test "([^"]+)" fails/)?.[1];
const under = (card) => card.title.match(/\(criterion [^)]+\)/g);

// lists what cases.txt holds as a JUnit report; red when a listed case failed, or when broken.txt is there
const SUITE = `import fs from 'node:fs';
const lines = fs.existsSync('cases.txt') ? fs.readFileSync('cases.txt', 'utf8').split('\\n').filter(Boolean) : [];
const cases = lines.map((l) => l.split(' ')).map(([how, name]) => '<testcase name="' + name + '">' + (how === 'failed' ? '<failure/>' : '') + '</testcase>');
fs.writeFileSync('report.xml', '<testsuite>' + cases.join('') + '</testsuite>');
process.exitCode = lines.some((l) => l.startsWith('failed')) || fs.existsSync('broken.txt') ? 1 : 0;
`;

function board(e, checks) {
  e.board('a shop', checks.flatMap(([name, cmd]) => ['--check', `${name}=${cmd}`]));
  for (const [name] of checks) e.ok(['set', `checks.${name}.outcomes`, 'junit report.xml', ...words]);
  commitFile(e.dir, '.gitignore', 'report.xml\n', 'reports stay out of git');
}
const nameOn = (e, no, criterion, test, check = 'fast') => e.run(['probe', String(no), '--test', test, '--check', check, '--criterion', String(criterion)]);

test('next and health name each check whose own result no agreed requirement names, with the command that names it', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)], ['law', 'node -e 0']]);
  const lawful = e.leaf('the code keeps the law', '[run] the law holds');
  const named = /names the result of check law itself[\s\S]*probe <requirement> --test "law" --criterion <n>/;
  assert.match(e.ok(['next']), named);
  assert.match(e.ok(['health']), /^checks whose own result no requirement names: fast, law · .*--test "fast".*--test "law"/m);
  e.ok(['probe', String(lawful), '--test', 'law']);
  assert.doesNotMatch(e.ok(['next']), named);
  assert.match(e.ok(['health']), /^checks whose own result no requirement names: fast · /m);
}));

test('a red check files one defect for each failed result, under every criterion that names it or else the one that names the check', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the suite passes']);
  const till = e.leaf('the till opens', '[run] it opens');
  commitFile(e.dir, 'cases.txt', 'passed menu\npassed till\n', 'green');
  nameOn(e, pages, 1, 'menu');
  nameOn(e, pages, 2, 'fast');
  nameOn(e, till, 1, 'menu');
  commitFile(e.dir, 'cases.txt', 'failed menu\nfailed stray\npassed till\n', 'red');
  e.run(['run', 'fast']);
  commitFile(e.dir, 'change.txt', 'x\n', 'a change to land');
  const card = e.card('a change', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'other.txt', 'x\n', 'other work');
  const out = e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all;
  assert.match(out, /not charged for fast/);
  const filed = defects(e);
  assert.deepEqual(filed.map(about).sort(), ['menu', 'stray']);
  assert.deepEqual(filed.find((c) => about(c) === 'menu').brings.length, 2);
  assert.deepEqual(under(filed.find((c) => about(c) === 'stray')), ['(criterion 2)']);
}));

test('a red check that no criterion names files nothing and waits for the lead', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  e.leaf('the pages open', '[run] the menu opens');
  commitFile(e.dir, 'broken.txt', 'x\n', 'red with no failed result');
  e.run(['run', 'fast']);
  const card = e.card('a change', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'other.txt', 'x\n', 'other work');
  const out = e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all;
  assert.match(out, /no criterion of an agreed requirement names the result of check fast itself, so no defect is filed/);
  assert.deepEqual(defects(e), []);
  assert.match(e.ok(['next']), /check fast is red on main at \w+ \(R\d+\) and no criterion of an agreed requirement names the result of check fast itself/);
}));

test('a check red then green on one commit files one defect marked flaky for each result that changed, while none is open', withEnv({}, (e) => {
  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';
const f = ${JSON.stringify(counter)};
const n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;
fs.writeFileSync(f, String(n + 1));
const red = n % 2 === 0;
const cases = ['menu', 'till', 'bell'].map((name) => '<testcase name="' + name + '">' + (red && name !== 'bell' ? '<failure/>' : '') + '</testcase>');
fs.writeFileSync('report.xml', '<testsuite>' + cases.join('') + '</testsuite>');
process.exitCode = red ? 1 : 0;
`);
  board(e, [['fast', flaky]]);
  e.ok(['set', 'checks.fast.retries', '1', ...words]);
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the suite passes']);
  nameOn(e, pages, 1, 'menu');
  nameOn(e, pages, 2, 'fast');
  e.ok(['run', 'fast']);
  const filed = defects(e);
  assert.deepEqual(filed.map((c) => [about(c), c.tags, under(c)]).sort(), [['menu', ['flaky'], ['(criterion 1)']], ['till', ['flaky'], ['(criterion 2)']]]);
  e.ok(['run', 'fast']);
  assert.equal(defects(e).length, 2);
}));

test('a red interval run files the defect of each failed result, and each names the landing that broke the result', withEnv({}, (e) => {
  board(e, [['fast', 'node -e 0'], ['slow', script(e, 'suite.mjs', SUITE)]]);
  e.ok(['set', 'checks.slow.when', '3', ...words]);
  commitFile(e.dir, 'cases.txt', 'passed menu\npassed till\n', 'green');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the till opens']);
  nameOn(e, pages, 1, 'menu', 'slow');
  nameOn(e, pages, 2, 'till', 'slow');
  e.ok(['run', 'slow']);
  const land = (title, cases) => {
    const card = e.card(title, '[see] ok', ['--area', title]);
    const out = e.ok(['dispatch', String(card)]);
    const wt = wtOf(out);
    commitFile(wt, cases ? 'cases.txt' : `${title}.txt`, cases ?? 'x\n', title);
    e.ok(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt });
    return card;
  };
  const first = land('menu', 'failed menu\npassed till\n');
  const second = land('till', 'failed menu\nfailed till\n');
  land('bell', null);
  const filed = defects(e);
  assert.deepEqual(filed.map(about).sort(), ['menu', 'till']);
  const causes = (name) => e.ok(['show', String(filed.find((c) => about(c) === name).no)]).match(/^caused by: (.*)$/m)[1];
  assert.equal(causes('menu'), String(first));
  assert.equal(causes('till'), String(second));
}));
