import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { script, commitFile, wtOf } from '../helpers.mjs';

const words = ['--words', 'yes'];
const column = (e, no) => e.thing(no).column;
const run = (e, name, ...args) => {
  const r = e.run(['run', name, ...args, '--json']);
  return JSON.parse(r.out);
};

// lists what cases.txt holds as a JUnit report, and exits with the number in exit.txt
const SUITE = `import fs from 'node:fs';
const text = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '');
const cases = text('cases.txt').split('\\n').filter(Boolean).map((l) => l.split(' ')).map(([how, name]) => '<testcase name="' + name + '">' + (how === 'failed' ? '<failure/>' : how === 'skipped' ? '<skipped/>' : '') + '</testcase>');
fs.writeFileSync('report.xml', '<testsuite>' + cases.join('') + '</testsuite>');
process.exitCode = Number(text('exit.txt') || 0);
`;

function board(e, flags = []) {
  const suite = script(e, 'suite.mjs', SUITE);
  e.board('a shop', ['--check', `fast=${suite}`, ...flags]);
  e.ok(['set', 'checks.fast.outcomes', 'junit report.xml', ...words]);
  commitFile(e.dir, '.gitignore', 'report.xml\n', 'reports stay out of git');
}

test('a run of a check records each result its reader lists as passed, failed or skipped, and one under the name of the check: passed at exit 0, failed at any other', withEnv({}, (e) => {
  board(e);
  commitFile(e.dir, 'cases.txt', 'passed opens\nfailed closes\nskipped sings\n', 'cases');
  const green = run(e, 'fast');
  assert.deepEqual(green.tests, [{ name: 'opens', outcome: 'passed' }, { name: 'closes', outcome: 'failed' }, { name: 'sings', outcome: 'skipped' }]);
  assert.deepEqual(green.own, { name: 'fast', outcome: 'passed' }, 'the check ended green, whatever its reader lists');
  commitFile(e.dir, 'exit.txt', '3\n', 'red');
  assert.deepEqual(run(e, 'fast').own, { name: 'fast', outcome: 'failed' });
  assert.match(e.ok(['show', 'R2']), /^result fast: failed$/m);
}));

test('a check that could not start or was cut off at its time limit has no result under its own name', { skip: process.platform === 'win32' && 'cmd.exe exits 1 for a missing program, as a failed check does' }, withEnv({}, (e) => {
  board(e, ['--check', 'gone=no-such-program-here --all', '--check', 'long=node -e "setTimeout(() => {}, 60000)"']);
  e.ok(['set', 'checks.long.timeout', '1', ...words]);
  assert.equal(run(e, 'gone').own, undefined);
  assert.equal(run(e, 'long').own, undefined);
  assert.match(e.ok(['show', 'R1']), /^R1 gone not run: its command could not start: .*no-such-program-here.*not found/m);
}));

test('a criterion that names the check itself is met by its own result alone, and a green run proves no criterion that does not name it', withEnv({}, (e) => {
  board(e, ['--check', 'law=node -e "process.exit(require(\'fs\').existsSync(\'broken.txt\') ? 1 : 0)"']);
  const lawful = e.leaf('the code keeps the law', '[run] the law holds');
  const other = e.leaf('the page opens', '[run] it opens');
  assert.match(e.ok(['probe', String(lawful), '--test', 'law']), /^\[run\] 1 of requirement \d+ is proven by the result of check law itself/m);
  assert.equal(column(e, lawful), 'agreed');
  e.ok(['run', 'law']);
  assert.equal(column(e, lawful), 'delivered');
  assert.equal(column(e, other), 'agreed');
  commitFile(e.dir, 'broken.txt', 'x\n', 'break the law');
  e.run(['run', 'law']);
  assert.match(e.ok(['show', String(lawful)]), /^ {2}1\. pending: \[run\] the law holds: the result of check law itself: failed in R2 .* · not met while defect \d+ is open on it$/m);
  assert.match(e.ok(['show', String(lawful)]), /^met on the target: 0 of 1/m);
}));

test('a command kept in the record is refused as the proof of a requirement, and what the board offers names a result', withEnv({}, (e) => {
  board(e);
  const no = e.leaf('the page opens', '[run] it opens');
  assert.equal(e.wrote(() => {
    const r = e.run(['probe', String(no), 'node -e 0', '--criterion', '1']);
    assert.equal(r.code, 1);
    assert.match(r.err, /a command kept in the board's record proves no criterion of requirement \d+/);
    assert.match(r.err, new RegExp(`probe ${no} --test "<[^"]+>" --criterion 1`));
  }), false);
  const shown = e.ok(['show', String(no)]);
  assert.match(shown, new RegExp(`no test of its own: .*probe ${no} --test "<test name>" --criterion 1`));
  assert.doesNotMatch(shown, /command that runs only/);
}));

test('a check whose command cannot start holds the work as not run with its reason and sends no batch back, and the work lands once it can', { skip: process.platform === 'win32' && 'cmd.exe exits 1 for a missing program, as a failed check does' }, withEnv({}, (e) => {
  const tool = path.join(e.base, 'the-checker');
  e.board('a shop', ['--check', `fast="${tool}"`]);
  const no = e.card('the page opens');
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'page.txt', 'x\n', 'the page');
  const out = e.ok(['report', 'B1', '--done', 'all', '--note', 'page.txt'], { cwd: wt });
  assert.match(out, /B1 waits: fast not run, its command could not start: .*the-checker.* \(R\d+\); main was not touched; the check runs again at the next landing/);
  assert.equal(e.thing('B1').state, 'reported');
  assert.deepEqual(e.thing('B1').fails, []);
  fs.writeFileSync(tool, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  e.ok(['land', 'B1']);
  assert.equal(e.thing('B1').state, 'landed');
}));
