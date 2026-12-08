import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Env } from './helpers.mjs';
import { killTree } from '../lib/runs.mjs';
import { pidAlive } from '../lib/util.mjs';

// a process of its own, as a detached agent is: its number is the one an agent's pid file names
function idle() {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
}

test('cleanup: a process number an ended agent left behind is not stopped, since another process may have it now; an agent still running is', async () => {
  const e = new Env({ git: false });
  const agents = path.join(e.base, 'board', '.minions', 'local', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  const taken = idle();
  const running = idle();
  try {
    fs.writeFileSync(path.join(agents, 'A1.pid'), String(taken.pid));
    fs.writeFileSync(path.join(agents, 'A1.result.json'), '{"exit":0,"secs":1}\n');
    fs.writeFileSync(path.join(agents, 'A2.pid'), String(running.pid));
    await e.cleanup();
    assert.ok(pidAlive(taken.pid), 'the cleanup stopped a process that an agent which had ended left its number to');
    assert.ok(!pidAlive(running.pid), 'the cleanup did not stop an agent that was still running');
  } finally {
    killTree(taken.pid);
    killTree(running.pid);
  }
});
