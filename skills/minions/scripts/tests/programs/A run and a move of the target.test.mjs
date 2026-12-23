import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { OTHERS_ENV, SCRIPT, script, git, commitFile } from '../helpers.mjs';

const words = ['--words', 'yes'];
const column = (e) => e.json(['show', '2']).column;

// the check lists the test "export" as passed when export.txt was in its folder as it began; the steps left for it run while it is still going
function board(e) {
  const steps = path.join(e.base, 'steps.json');
  const cmd = script(e, 'slow.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const cases = ['other', ...(fs.existsSync('export.txt') ? ['export'] : [])];
const file = ${JSON.stringify(steps)};
const steps = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
fs.rmSync(file, { force: true });
for (const [program, ...args] of steps) {
  const r = spawnSync(program, args, { cwd: ${JSON.stringify(e.dir)}, env: ${OTHERS_ENV}, encoding: 'utf8' });
  if (r.status !== 0) { fs.writeFileSync(${JSON.stringify(`${steps}.failed`)}, args.join(' ') + ': ' + r.stdout + r.stderr); break; }
}
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`);
  e.ok(['init', 'a shop', ...words, '--check', 'fast=node -e 0', '--check', `slow=${cmd}`]);
  e.ok(['set', 'checks.slow.outcomes', 'junit out/junit.xml', ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'the list exports', '--kind', 'requirement', '--from', '1', '--plain', 'The list exports.', '--c', '[run:slow] the export passes', ...words]);
  e.ok(['probe', '2', '--test', 'export', '--criterion', '1']);
  e.ok(['add', '--under', '2.1', ...words]);
  const tool = (...args) => [process.execPath, SCRIPT, ...args];
  // the check runs, and these steps while it does
  return (...list) => {
    fs.writeFileSync(steps, JSON.stringify(list.map((x) => (['git', process.execPath].includes(x[0]) ? x : tool(...x)))));
    e.run(['run', 'slow']);
    assert.equal(fs.existsSync(`${steps}.failed`), false, fs.existsSync(`${steps}.failed`) ? fs.readFileSync(`${steps}.failed`, 'utf8') : '');
  };
}

// the file is made while the check runs, so the check began at code without it
const commit = (file) => [[process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(file)}, 'x')`], ['git', 'add', file], ['git', 'commit', '-q', '-m', `work of ${file}`]];

function land(e, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, 'x\n', `work of ${file}`);
  e.ok(['land', '--here', '3', '--since', start]);
}

test('a check that began before a revert and ended after it proves nothing of the work taken back', withEnv({}, (e) => {
  const during = board(e);
  land(e, 'export.txt');
  e.ok(['run', 'slow']);
  assert.equal(column(e), 'delivered');
  during(['revert', 'B1', '--why', 'not this way', ...words]);
  assert.equal(fs.existsSync(path.join(e.dir, 'export.txt')), false);
  assert.equal(column(e), 'agreed');
}));

test('a check that began at the code of a card the owner returned, and ended after the card landed again, proves nothing of the new work', withEnv({}, (e) => {
  const during = board(e);
  land(e, 'export.txt');
  e.ok(['run', 'slow']);
  e.ok(['return', '3', '--words', 'the file is empty']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  during(...commit('export-2.txt'), ['land', '--here', '3', '--since', start]);
  assert.equal(column(e), 'agreed');
  e.ok(['run', 'slow']);
  assert.equal(column(e), 'delivered');
}));

test('a check that began before a landing and ended after the check of that landing takes nothing from what the newer code proved', withEnv({}, (e) => {
  const during = board(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  during(...commit('export.txt'), ['land', '--here', '3', '--since', start], ['run', 'slow']);
  assert.equal(column(e), 'delivered');
  assert.match(e.ok(['show', '2']), /^met on the target: 1 of 1/m);
}));

test('a check that began before the landing that brought a new text into force proves nothing of that text', withEnv({}, (e) => {
  const during = board(e);
  e.ok(['edit', '2', '--replace-c', '[run:slow] every list exports', '--with', '3', ...words]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  during(...commit('export.txt'), ['land', '--here', '3', '--since', start], ['probe', '2', '--test', 'other', '--criterion', '1']);
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  assert.equal(column(e), 'agreed');
  e.ok(['run', 'slow']);
  assert.equal(column(e), 'delivered');
}));

test('a check that began at a commit made by hand on a landing, and ended after that landing was reverted, brings no change into force', withEnv({}, (e) => {
  const during = board(e);
  for (let i = 0; i < 2; i++) e.ok(['add', '--under', '2.1', '--again', ...words]);
  e.ok(['add', 'the export', '--kind', 'requirement', '--from', '1', '--plain', 'It exports.', '--c', '[run:slow] the export passes', '--c', '[see] the list prints', '--with', '4', '--with', '5', ...words]);
  e.ok(['edit', '4', '--under', '6.1']);
  e.ok(['edit', '5', '--under', '6.2']);
  e.ok(['probe', '6', '--test', 'export', '--criterion', '1']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'export.txt', 'x\n', 'the export');
  e.ok(['land', '--here', '4', '--since', start]);
  commitFile(e.dir, 'hand.txt', 'x\n', 'by hand');
  during(['revert', 'B1', '--why', 'no', ...words], ['drop', '4', '--why', 'no', ...words], ['done', '5', '--note', 'there']);
  assert.equal(e.json(['show', 'C1']).state, 'on its way');
}));
