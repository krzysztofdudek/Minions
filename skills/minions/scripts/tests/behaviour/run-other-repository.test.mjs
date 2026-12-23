import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, makeRepo, commitFile, git } from '../board.mjs';
import { nameRecord } from '../../lib/root.mjs';

// the check appends a line to a file, so a test sees whether it ran at all
function marking(e, file) {
  return script(e, 'mark.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(file)}, 'ran\\n');\n`);
}

test('a check of a board with --record started from a checkout of another repository is refused, and records nothing', withEnv({}, (e) => {
  const mark = path.join(e.base, 'ran.txt');
  e.board('the goal', ['--check', `fast=${marking(e, mark)}`]);
  e.card('make it', 'it works');
  const other = makeRepo(path.join(e.base, 'other'));
  commitFile(other, 'notes.txt', 'notes\n', 'notes');
  nameRecord(other, 'run-other-repo-1', fs.realpathSync.native(e.dir));

  const r = e.run(['run', 'fast', '--record', 'run-other-repo-1'], { cwd: other });
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, /is no repository the board works in/);
  assert.equal(fs.existsSync(mark), false);
  assert.deepEqual(e.json(['list', 'runs']).runs, []);
}));

test('a check of a board started from a checkout of its own repository runs there and records that commit', withEnv({}, (e) => {
  const mark = path.join(e.base, 'ran.txt');
  e.board('the goal', ['--check', `fast=${marking(e, mark)}`]);
  e.card('make it', 'it works');
  const r = e.json(['run', 'fast']);
  assert.equal(r.exit, 0);
  assert.equal(r.commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.equal(fs.existsSync(mark), true);
}));

test('a board that names its repository runs its check there, and refuses one started from its record folder', withEnv({}, (e) => {
  const mark = path.join(e.base, 'ran.txt');
  const at = { cwd: path.join(e.dir, 'Topics') };
  fs.mkdirSync(at.cwd);
  e.board('the goal', ['--check', `fast=${marking(e, mark)}`], at);
  const code = makeRepo(path.join(e.base, 'code'));
  e.ok(['repo', 'add', 'code', code], at);
  e.ok(['set', 'product', 'code'], at);
  e.card('make it', 'it works', [], at);
  const there = e.json(['run', 'fast', '--root', at.cwd], { cwd: code });
  assert.equal(there.exit, 0);
  assert.equal(there.commit, git(code, 'rev-parse', 'HEAD'));
  const here = e.run(['run', 'fast'], at);
  assert.equal(here.code, 1, here.all);
  assert.match(here.all, /is no repository the board works in/);
  assert.equal(e.json(['list', 'runs'], at).runs.length, 1);
}));
