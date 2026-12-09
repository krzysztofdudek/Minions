import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Env, until } from './helpers.mjs';
import { killTree } from '../lib/runs.mjs';

// a process of its own, as a detached agent is: its number is the one an agent's pid file names
function idle() {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
}

// a process number alone does not tell: on Windows a dead one can still open for a moment, so only Node's report that the child ended counts
const ended = (child) => child.exitCode !== null || child.signalCode !== null;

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
    // the event loop has to run before Node reports a child that was stopped
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(!ended(taken), 'the cleanup stopped a process that an agent which had ended left its number to');
    await until('the agent that was still running is stopped', () => ended(running), 20000);
  } finally {
    for (const child of [taken, running]) if (!ended(child)) killTree(child.pid);
  }
});
