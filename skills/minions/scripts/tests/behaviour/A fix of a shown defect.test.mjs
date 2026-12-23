import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';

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

function board(e) {
  commitFile(e.dir, 'app.txt', 'broken\n', 'the app');
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', '')}`]);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'results.mjs', READ)}`, '--words', 'its results are read from files']);
  // the menu is built and its requirement met before the defect is found
  const first = e.card('the menu', '[run] it opens');
  const wt = wtOf(e.ok(['dispatch', String(first)]));
  commitFile(wt, 'tests/shown.case', 'e the menu is shown\n', 'the menu');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [first]: { state: 'done', tests: ['the menu is shown'] } } }) });
  const leaf = e.json(['show', String(first)]).breaks?.ref ?? e.json(['list', 'cards']).cards.find((c) => c.kind === 'requirement' && c.title.startsWith('the menu')).no;
  const out = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--probe', SHOWS, '--words', 'mend it']);
  const card = out.match(/^(\d+) /m)[1];
  return { leaf, card };
}

const report = (e, wt, card, entry) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', ...entry } } }) });
const column = (e, card) => e.json(['show', card]).column;

test('a fix whose defect was shown by a command is reported with a result that fails before it and passes on it, named on the criterion, and the command then leaves the record', withEnv({}, (e) => {
  const { leaf, card } = board(e);
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'app.txt', 'mended\n', 'mend the menu');

  const bare = report(e, wt, card, {});
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.all, /names no result that shows the fix and no reason why there can be none/);
  assert.match(bare.all, /"tests":\["<test name>"\]/);
  assert.match(bare.all, /"no_test":"<one sentence why no test can show it>"/);

  commitFile(wt, 'tests/always.case', 'e the menu is there\n', 'a test that passes either way');
  const passing = report(e, wt, card, { tests: ['the menu is there'] });
  assert.equal(passing.code, 1, passing.all);
  assert.match(passing.all, /passes at [0-9a-f]{7}, the commit before the fix/);

  commitFile(wt, 'tests/menu.case', 'mended the menu opens\n', 'the test of the fix');
  const out = report(e, wt, card, { tests: ['the menu opens'] });
  assert.equal(out.code, 0, out.all);
  assert.match(out.all, /"the menu opens" fails at [0-9a-f]{7} \(R\d+, [\d.]+ s\) and passes on your tip/);
  assert.match(out.all, /B2 landed at/);
  assert.equal(column(e, card), 'done');
  assert.match(e.ok(['show', String(leaf)]), /the menu opens/);

  assert.match(e.ok(['show', 'P1']), /the defect was shown by a command and is mended/);
  assert.match(e.ok(['show', card]), /^a command showed this defect, and it is mended \(B2\)$/m);
  assert.deepEqual(e.json(['show', card]).shownByCommand, { mended: true, batch: 'B2' });
  for (const args of [['show', 'P1'], ['show', card], ['list', 'probes']]) assert.doesNotMatch(e.ok(args), /readFileSync/, args.join(' '));
}));

test('one result on a broken criterion that fails before the fix and passes on it is enough, whatever else the report names', withEnv({}, (e) => {
  const { card } = board(e);
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'app.txt', 'mended\n', 'mend the menu');
  commitFile(wt, 'tests/always.case', 'e the menu is there\n', 'a test that passes either way');
  commitFile(wt, 'tests/menu.case', 'mended the menu opens\n', 'the test of the fix');
  // the fix starts from the target as it stands now: the only run made there is the one look before the fix
  const from = git(e.dir, 'rev-parse', 'HEAD');
  const there = () => e.json(['list', 'runs']).runs.filter((r) => r.check === 'fast' && r.commit === from).length;
  const before = there();
  const out = report(e, wt, card, { tests: ['the menu is there', 'the menu opens'] });
  assert.equal(out.code, 0, out.all);
  assert.match(out.all, /"the menu opens" fails at [0-9a-f]{7}/);
  assert.equal(there(), before + 1);
}));

test('a fix of a shown defect is taken with the reason why no result can show it, and one that leaves the command red is kept out with the command and what it printed', withEnv({}, (e) => {
  const { card } = board(e);
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'app.txt', 'still broken\n', 'try');
  const red = report(e, wt, card, { no_test: 'the menu is drawn by hand' });
  assert.match(red.all, /P1 still fails \(R\d+\)\n  command: `node -e .*readFileSync.*\n  it printed: /);
  assert.equal(column(e, card), 'doing');

  commitFile(wt, 'app.txt', 'mended\n', 'mend');
  const out = report(e, wt, card, { no_test: 'the menu is drawn by hand' });
  assert.match(out.all, /B2 landed at/);
  assert.match(e.ok(['show', 'P1']), /is mended/);

  e.ok(['revert', 'B2', '--why', 'not wanted']);
  assert.match(e.ok(['show', 'P1']), /readFileSync/);
}));

test('a command that passes, or ends any other way than exit 1, is refused on filing and says what it did, and nothing is recorded', withEnv({}, (e) => {
  const { leaf } = board(e);
  const file = (probe) => ['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--probe', probe, '--words', 'w'];
  const cases = [
    ['node -e "process.exit(0)"', /passes already/],
    ['node -e "process.exit(2)"', /it exits 2, not 1/],
    ['exit 126', /it exits 126, not 1/],
    ['no-such-program-of-anybody', /it exits 127, not 1/],
    ['node -e "process.kill(process.pid, \'SIGKILL\')"', /it exits \d+, not 1/],
    ['node -e "throw new Error(1)"', /an error it does not catch/],
  ];
  for (const [cmd, said] of cases) {
    const before = e.json(['list', 'cards']).cards.length;
    const r = e.run(file(cmd));
    assert.equal(r.code, 1, `${cmd}\n${r.all}`);
    assert.match(r.all, said, cmd);
    assert.equal(e.json(['list', 'cards']).cards.length, before, cmd);
  }
  assert.equal(e.json(['list', 'probes']).probes.length, 1);
}));

test('a command that makes a board of its own writes into that board and not into this one', withEnv({}, (e) => {
  const { leaf } = board(e);
  const made = path.join(e.base, 'made');
  fs.mkdirSync(made);
  const cards = () => e.json(['list', 'cards']).cards.length;
  const before = cards();
  const cmd = `cd "${made.split(path.sep).join('/')}" && minions init "a board of the run" --words go && minions add "seen" --plain p --words w && exit 1`;
  const out = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--probe', cmd, '--words', 'w']);
  assert.match(out, /red now/);
  assert.equal(cards(), before + 1);
  assert.ok(e.json(['list', 'cards', '--root', made]).cards.some((c) => c.title === 'seen'));
}));

test('a defect edited to name another criterion says it breaks that one and no longer the first', withEnv({}, (e) => {
  e.board('a shop');
  const leaf = e.leaf('the menu', ['[see] it opens', '[see] it closes']);
  const card = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the menu stays shut', '--words', 'mend it']).match(/^(\d+) /m)[1];
  e.ok(['edit', card, '--under', `${leaf}.2`]);
  const shown = e.ok(['show', card]);
  assert.match(shown, new RegExp(`^breaks criterion 2 of requirement ${leaf}: "it closes"`, 'm'));
  assert.doesNotMatch(shown, /breaks criterion 1\b/);
}));
