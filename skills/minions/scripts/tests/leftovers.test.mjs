import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, until, waitForGo } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

test('a detached check whose record is removed while it runs ends without making the record\'s folders again', { skip: process.platform === 'win32' && 'Windows keeps a folder whose file is open' }, withEnv({}, async (e) => {
  const go = path.join(e.base, 'go');
  const started = path.join(e.base, 'started');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'checks.slow.cmd', script(e, 'slow.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(started)}, '');\n${waitForGo(go)}`), '--words', 'w']);
  e.ok(['run', 'slow', '--detach']);
  const wrapper = e.events().find((x) => x.do === 'run').pid;
  await until('the check runs', () => fs.existsSync(started));
  fs.rmSync(path.join(e.dir, '.minions'), { recursive: true, force: true });
  fs.writeFileSync(go, '');
  await until('the check ended', () => !pidAlive(wrapper));
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions')), 'the check made the record\'s folders again');
}));
