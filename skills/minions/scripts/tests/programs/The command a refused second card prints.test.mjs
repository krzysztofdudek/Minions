import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { withEnv, commitFile, git } from '../board.mjs';

const WORDS = ['--words', 'w'];
const under = (...at) => at.flatMap((x) => ['--under', x]);
const filed = (out) => Number(out.match(/^(\d+) /m)[1]);

function runPrinted(e, r) {
  assert.equal(r.code, 1);
  const line = r.err.trimEnd().split('\n').at(-1).replace(/^(try|do): /, '');
  const done = spawnSync('sh', ['-c', line], { cwd: e.dir, encoding: 'utf8', env: e.env() });
  assert.equal(done.status, 0, `${line}\n${done.stdout}${done.stderr}`);
  return line;
}

function till(e) {
  e.board('g');
  return e.leaf('till', ['[see] one', '[see] two', '[see] three']);
}

test('the command printed for a criterion whose card has landed files the call again and runs as printed', withEnv({}, (e) => {
  const req = till(e);
  const card = filed(e.ok(['add', ...under(`${req}.1`), ...WORDS]));
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'a.txt', 'x\n', 'work');
  e.ok(['land', '--here', String(card), '--since', since]);
  assert.match(runPrinted(e, e.run(['add', ...under(`${req}.1`, `${req}.2`), ...WORDS])), / add .*--again$/);
}));

test('the command printed for a defect with another failing test names the test of the call and runs as printed', withEnv({}, (e) => {
  const req = till(e);
  e.ok(['add', '--kind', 'defect', ...under(`${req}.1`), '--test', 'T one', ...WORDS]);
  assert.match(runPrinted(e, e.run(['add', '--kind', 'defect', ...under(`${req}.1`), '--test', 'T two', ...WORDS])), /T two.*--again$/);
}));
