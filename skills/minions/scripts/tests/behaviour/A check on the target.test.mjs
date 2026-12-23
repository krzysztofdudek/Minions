import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, inlineScript } from '../board.mjs';

const CHECK = inlineScript(`import fs from 'node:fs';
fs.writeFileSync('junit-left.xml', 'a report');
process.stdout.write(\`ran in \${process.cwd()} on \${fs.readFileSync('page.txt', 'utf8').trim()} \${fs.existsSync('draft.txt') ? 'with' : 'without'} the draft\\n\`);
process.exit(1);
`);

test('a check on the target runs in a folder of its own at the commit it asks about, and the main checkout sees nothing of it', withEnv({}, (e) => {
  commitFile(e.dir, 'page.txt', 'committed\n', 'the page');
  e.board('the goal', ['--check', `fast=${CHECK}`]);
  fs.writeFileSync(path.join(e.dir, 'page.txt'), 'not committed\n');
  fs.writeFileSync(path.join(e.dir, 'draft.txt'), 'x\n');
  const before = git(e.dir, 'status', '--porcelain');
  const r = e.run(['run', 'fast']);
  assert.equal(r.code, 1);
  const ran = r.out.match(/^ran in (.*) on committed without the draft$/m);
  assert.ok(ran, r.all);
  assert.notEqual(path.resolve(ran[1]), path.resolve(e.dir));
  assert.ok(!fs.existsSync(ran[1]), 'the folder goes when the run ends');
  assert.ok(!fs.existsSync(path.join(e.dir, 'junit-left.xml')));
  assert.equal(git(e.dir, 'status', '--porcelain'), before);
  const run = e.json(['show', 'R1']);
  assert.equal(run.commit, git(e.dir, 'rev-parse', 'HEAD'));
}));

test('a check that fails for a command or a package the clean folder does not hold says where it ran and what its command has to bring', withEnv({}, (e) => {
  commitFile(e.dir, '.gitignore', 'node_modules/\n', 'ignore the installed');
  e.board('the goal', ['--check', `fast=node -e "require('left-out')"`, '--check', 'full=no-such-command-anywhere']);
  for (const name of ['fast', 'full']) {
    const r = e.run(['run', name]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /ran in a clean folder of its own[^\n]*an install step, or the dev container/);
  }
}));

test('a check that fails for any other reason says nothing about the folder', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${inlineScript('process.exit(1);')}`]);
  assert.doesNotMatch(e.run(['run', 'fast']).out, /clean folder/);
}));
