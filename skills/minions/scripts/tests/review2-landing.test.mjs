import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git } from './helpers.mjs';

function probeFile(e, rel, code) {
  const f = path.join(e.dir, '.minions', 'probes', ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, code);
}

test('a probe that writes an output file into the working folder does not leave a landed card in checking', { todo: 'the batch worktree is not clean at M when an earlier probe run left an untracked file there, so the landing check run is dirty and proves no [run] criterion' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'export button', '--c', '[run] green', '--words', 'add an export button']);
  probeFile(e, 'p/export.mjs', "import fs from 'node:fs';\nfs.writeFileSync('probe-output.txt', 'ran\\n');\nprocess.exit(fs.existsSync('export.txt') ? 0 : 1);\n");
  e.ok(['probe', '1', 'node {probes}/p/export.mjs']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  fs.rmSync(path.join(wt, 'probe-output.txt'), { force: true });
  commitFile(wt, 'export.txt', 'export\n', '1: export button');
  const rep = e.ok(['report', 'B1', '--done', 'all', '--note', 'added'], { cwd: wt });
  assert.match(rep, /B1 landed at/);
  assert.equal(e.json(['show', '1']).column, 'done', rep);
}));

test('a red landing leaves the worker\'s worktree on its branch with its commits, and the target where it was', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nfs.writeFileSync('README.md', 'scribbled by the check\\n');\nprocess.exit(fs.existsSync('target.txt') && fs.existsSync('work.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  const branch = git(wt, 'rev-parse', '--abbrev-ref', 'HEAD');
  const tip = commitFile(wt, 'work.txt', 'work\n', '1: work');
  const target = commitFile(e.dir, 'target.txt', 'target\n', 'side work on the target');
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.match(rep.all, /B1 back to you: landing check fast RED/);
  assert.equal(git(e.dir, 'rev-parse', 'HEAD'), target);
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), branch);
  assert.equal(git(wt, 'rev-parse', 'HEAD'), tip);
  assert.equal(git(wt, 'status', '--porcelain'), '');
}));

test('a landing whose target moved under it merges again on the new tip and never moves the target past unchecked work', withEnv({}, (e) => {
  const marker = path.join(e.base, 'moved');
  const mover = script(e, 'move.mjs', `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nif (!fs.existsSync(${JSON.stringify(marker)})) {\n  fs.writeFileSync(${JSON.stringify(marker)}, 'x');\n  fs.writeFileSync(${JSON.stringify(path.join(e.dir, 'other.txt'))}, 'other\\n');\n  spawnSync('git', ['-C', ${JSON.stringify(e.dir)}, 'add', 'other.txt']);\n  spawnSync('git', ['-C', ${JSON.stringify(e.dir)}, 'commit', '-q', '-m', 'other work lands meanwhile']);\n}\nprocess.exit(0);\n`);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${mover}`]);
  e.ok(['add', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = e.ok(['dispatch', '1']).match(/· (\S+)$/m)[1];
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  const rep = e.ok(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.match(rep, /main moved while B1 was checked: merging again/);
  const land = e.events().find((x) => x.do === 'batch.land');
  assert.ok(land, rep);
  const runs = e.events().filter((x) => x.do === 'run' && x.check === 'fast' && x.commit === land.commit && x.exit === 0);
  assert.equal(runs.length, 1, rep);
  assert.equal(git(e.dir, 'rev-parse', 'HEAD'), land.commit);
  const other = git(e.dir, 'log', '--format=%H', '-n', '1', '--grep', 'other work lands meanwhile');
  assert.equal(git(e.dir, 'show', '-s', '--format=%P', land.commit).split(' ')[0], other);
}));

test('land --here while the owner has an untracked file in his checkout leaves the card done, not stuck in checking', { todo: 'a landing in place runs its check with the owner\'s untracked files present, so the run is dirty and proves no [run] criterion; only tracked changes are turned away as busy' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'fix.txt', 'fixed\n', 'fix the footer');
  fs.writeFileSync(path.join(e.dir, 'todo.txt'), 'the owner\'s own notes\n');
  e.ok(['add', 'footer fix', '--c', '[run] green', '--words', 'attach the footer fix']);
  const out = e.ok(['land', '--here', '1', '--since', start]);
  assert.match(out, /B1 landed at/);
  assert.equal(e.json(['show', '1']).column, 'done', out);
}));
