import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';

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
  assert.match(e.run(['run', 'fast']).all, /^filed card \d+ for "menu"\nfiled card \d+ for "stray"$/m);
  commitFile(e.dir, 'change.txt', 'x\n', 'a change to land');
  const card = e.card('a change', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'other.txt', 'x\n', 'other work');
  const out = e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all;
  assert.match(out, /not charged, known red on main and being fixed: fast/);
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

const landing = (e, title, change) => {
  const out = e.ok(['dispatch', String(e.card(title, '[see] ok', ['--area', title]))]);
  const wt = wtOf(out);
  change(wt);
  return e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt }).all;
};

test('the release gate files the defect of each failed result of a check no landing runs, and files nothing again', withEnv({}, (e) => {
  board(e, [['fast', 'node -e 0'], ['whole', script(e, 'suite.mjs', SUITE)]]);
  e.ok(['set', 'checks.whole.when', 'release', ...words]);
  commitFile(e.dir, 'cases.txt', 'failed menu\nfailed stray\n', 'red');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the suite passes']);
  nameOn(e, pages, 1, 'menu', 'whole');
  nameOn(e, pages, 2, 'whole', 'whole');
  assert.match(e.run(['gate']).all, /whole \(before a release\): RED at \w+ \(R\d+\)\n\s*filed card \d+ for "menu"/);
  assert.deepEqual(defects(e).map(about).sort(), ['menu', 'stray']);
  commitFile(e.dir, 'other.txt', 'x\n', 'the tip moves');
  e.run(['gate']);
  assert.equal(defects(e).length, 2);
}));

test('a check known red files the defect of a further result that fails on the target, while the first is open', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  commitFile(e.dir, 'cases.txt', 'failed menu\npassed till\n', 'the menu breaks');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the till opens']);
  nameOn(e, pages, 1, 'menu');
  nameOn(e, pages, 2, 'till');
  landing(e, 'one', (wt) => commitFile(wt, 'one.txt', 'x\n', 'one'));
  assert.deepEqual(defects(e).map(about), ['menu']);
  commitFile(e.dir, 'cases.txt', 'failed menu\nfailed till\n', 'the till breaks too');
  assert.match(landing(e, 'two', (wt) => commitFile(wt, 'two.txt', 'x\n', 'two')), /B2 landed at/);
  assert.deepEqual(defects(e).map(about).sort(), ['menu', 'till']);
}));

test('a check known red with no failed result listed files the defect of a result it lists later', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  commitFile(e.dir, 'broken.txt', 'x\n', 'the suite breaks');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the suite passes']);
  nameOn(e, pages, 1, 'menu');
  nameOn(e, pages, 2, 'fast');
  landing(e, 'one', (wt) => commitFile(wt, 'one.txt', 'x\n', 'one'));
  assert.deepEqual(defects(e).map(under), [['(criterion 2)']]);
  commitFile(e.dir, 'cases.txt', 'failed menu\n', 'the menu breaks too');
  assert.match(landing(e, 'two', (wt) => commitFile(wt, 'two.txt', 'x\n', 'two')), /B2 landed at/);
  assert.deepEqual(defects(e).map(under).sort(), [['(criterion 1)'], ['(criterion 2)']]);
}));

test('the fix of one failed result lands while another that a run on the target filed still fails', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  commitFile(e.dir, 'cases.txt', 'failed menu\nfailed till\n', 'red');
  const pages = e.leaf('the pages open', ['[run] the menu opens', '[run] the till opens']);
  nameOn(e, pages, 1, 'menu');
  nameOn(e, pages, 2, 'till');
  e.run(['run', 'fast']);
  for (const [name, cases] of [['till', 'failed menu\npassed till\n'], ['menu', 'passed menu\npassed till\n']]) {
    const out = e.ok(['dispatch', String(defects(e).find((c) => about(c) === name).no)]);
    const wt = wtOf(out);
    commitFile(wt, 'cases.txt', cases, `mend ${name}`);
    assert.match(e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt }).all, /landed at/);
  }
}));

test('a red result that a criterion is named for after the run waits for the lead, and the next run on the target files it', withEnv({}, (e) => {
  board(e, [['fast', script(e, 'suite.mjs', SUITE)]]);
  commitFile(e.dir, 'broken.txt', 'x\n', 'red with no failed result');
  const pages = e.leaf('the pages open', '[run] the suite passes');
  e.run(['run', 'fast']);
  nameOn(e, pages, 1, 'fast');
  const owed = /check fast is red on main at \w+ \(R\d+\) and no open defect holds the result of check fast itself: its next run on the target files it/;
  assert.match(e.ok(['next']), owed);
  e.run(['run', 'fast']);
  assert.equal(defects(e).length, 1);
  assert.doesNotMatch(e.ok(['next']), owed);
}));

test('an interval run names the landing that broke a result whose defect another run on the target filed', withEnv({}, (e) => {
  board(e, [['fast', 'node -e 0'], ['slow', script(e, 'suite.mjs', SUITE)]]);
  e.ok(['set', 'checks.slow.when', '2', ...words]);
  commitFile(e.dir, 'cases.txt', 'passed menu\n', 'green');
  nameOn(e, e.leaf('the pages open', '[run] the menu opens'), 1, 'menu', 'slow');
  e.ok(['run', 'slow']);
  const breaks = e.card('breaks', '[see] ok', ['--area', 'breaks']);
  const other = e.card('other', '[see] ok', ['--area', 'other']);
  const wts = [breaks, other].map((no) => wtOf(e.ok(['dispatch', String(no)])));
  commitFile(wts[0], 'cases.txt', 'failed menu\n', 'breaks');
  commitFile(wts[1], 'other.txt', 'x\n', 'other');
  e.ok(['set', 'land.auto', 'false', ...words]);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wts[1] });
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wts[0] });
  e.ok(['land', 'B1']);
  e.run(['run', 'slow']);
  const [filed] = defects(e);
  assert.ok(filed, 'the run files it');
  e.ok(['land', 'B2']);
  assert.equal(defects(e).length, 1);
  assert.match(e.ok(['show', String(filed.no)]), new RegExp(`^caused by: ${breaks}$`, 'm'));
}));

// a check in the hands of a file: what cases.txt lists, then how.sh ends it, with 124 as a command stopped at its time limit does
const HANDED = 'sh ./how.sh';
function handed(e, how, cases) {
  board(e, [['fast', HANDED]]);
  e.ok(['set', 'checks.fast.outcomes', 'command cat cases.txt', ...words]);
  commitFile(e.dir, 'cases.txt', cases, 'cases');
  commitFile(e.dir, 'how.sh', how, 'how it ends');
  nameOn(e, e.leaf('the pages open', '[run] the menu opens'), 1, 'menu');
}
const breaks = (wt) => {
  commitFile(wt, 'cases.txt', 'failed menu\n', 'the menu breaks');
  commitFile(wt, 'how.sh', 'exit 1\n', 'and the check with it');
};

for (const [why, how, said] of [
  ['cut off at its time limit', 'exit 124\n', /not run: stopped at its time limit/],
  ['whose command could not start', 'exit 127\n', /not run: its command could not start/],
]) {
  test(`a run ${why} files nothing for the results it listed, makes no check known red, and a batch that breaks the check goes back`, withEnv({}, (e) => {
    handed(e, how, 'failed menu\n');
    assert.match(e.run(['run', 'fast']).all, said);
    assert.deepEqual(defects(e), []);
    assert.doesNotMatch(e.ok(['next']), /known red|check fast is red/);
    commitFile(e.dir, 'cases.txt', 'passed menu\n', 'the menu opens');
    commitFile(e.dir, 'how.sh', 'exit 0\n', 'the check ends');
    assert.match(landing(e, 'one', breaks), /B1 back to you: landing check fast RED/);
  }));

  test(`a batch red in a check waits when the run on the target is one ${why}, and nothing is filed`, withEnv({}, (e) => {
    handed(e, how, 'passed menu\n');
    const out = landing(e, 'one', breaks);
    assert.match(out, /^B1 waits: landing check fast RED \(R\d+\), and on main fast not run, .*: nothing says whose the red is; main was not touched; the check runs again at the next landing$/m);
    assert.deepEqual([defects(e), e.thing('B1').fails, e.thing('B1').state], [[], [], 'reported']);
  }));
}

test('a run of chosen tests files nothing and makes no check known red', withEnv({}, (e) => {
  handed(e, 'exit 1\n', 'failed menu\n');
  e.ok(['set', 'checks.fast.only', 'sh ./how.sh # {tests}', ...words]);
  assert.match(e.run(['run', 'fast', '--test', 'menu']).all, /RED/);
  assert.deepEqual(defects(e), []);
  assert.doesNotMatch(e.ok(['next']), /known red|check fast is red/);
}));

test('changes not committed in the target\'s checkout file nothing and make no check known red', withEnv({}, (e) => {
  handed(e, 'exit 0\n', 'passed menu\n');
  fs.writeFileSync(path.join(e.dir, 'cases.txt'), 'failed menu\n');
  fs.writeFileSync(path.join(e.dir, 'how.sh'), 'exit 1\n');
  e.run(['run', 'fast']);
  assert.deepEqual(defects(e), []);
  assert.doesNotMatch(e.ok(['next']), /known red|check fast is red/);
}));

test('a red run at an older commit than the last verdict files nothing, and a green one there leaves the check known red', withEnv({}, (e) => {
  handed(e, 'exit 0\n', 'passed menu\n');
  const before = git(e.dir, 'rev-parse', 'HEAD');
  breaks(e.dir);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  const runAt = (commit) => {
    git(e.dir, 'reset', '-q', '--hard', commit);
    e.run(['run', 'fast']);
    git(e.dir, 'reset', '-q', '--hard', tip);
  };
  runAt(tip);
  assert.deepEqual(defects(e).map(about), ['menu']);
  runAt(before);
  assert.match(e.ok(['next']), /known red, being fixed.*fast/);
  e.ok(['drop', String(defects(e)[0].no), '--why', 'mended by hand', ...words]);
  commitFile(e.dir, 'cases.txt', 'passed menu\n', 'mended');
  commitFile(e.dir, 'how.sh', 'exit 0\n', 'green');
  e.ok(['run', 'fast']);
  runAt(tip);
  assert.deepEqual(defects(e).filter((c) => c.column !== 'dropped').map(about), []);
}));
