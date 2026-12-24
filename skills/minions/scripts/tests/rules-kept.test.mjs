import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, waitForGo, PATIENCE } from './helpers.mjs';

test('a detached check on the target proves the commit it was started on, whatever the checkout moved to while it ran', withEnv({}, async (e) => {
  const go = path.join(e.base, 'go');
  const slow = script(e, 'slow.mjs', waitForGo(go));
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, '--check', `full=${slow}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'export', '--c', '[run:full] green', '--words', 'w']);
  commitFile(e.dir, 'x.txt', 'x\n', '1: x');
  e.ok(['land', '--here', '1', '--since', start]);
  e.ok(['run', 'full', '--detach']);
  commitFile(e.dir, 'y.txt', 'y\n', 'side work while the run goes');
  fs.writeFileSync(go, '');
  const end = Date.now() + PATIENCE;
  while (!e.events().some((x) => x.do === 'run.end')) {
    if (Date.now() > end) throw new Error('the detached run never ended');
    await new Promise((r) => setTimeout(r, 200));
    e.ok(['runs']);
  }
  const ended = e.events().find((x) => x.do === 'run.end');
  assert.equal(ended.exit, 0);
  assert.notEqual(e.events().find((x) => x.do === 'run' && x.state === 'running').commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.equal(ended.commit, e.events().find((x) => x.do === 'run' && x.state === 'running').commit, 'the run keeps the commit it was started on');
  assert.equal(e.json(['show', '1']).column, 'done');
}));
