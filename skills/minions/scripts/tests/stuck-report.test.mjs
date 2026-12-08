import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Env, stuckText, track } from './helpers.mjs';

test('a command that outlives its limit is reported with the step it reached, the steps still open and the processes still running', async () => {
  const e = new Env({ git: false });
  const child = track(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }));
  try {
    const done = { n: 1, args: ['init', 'the goal'], cwd: e.dir, ended: true };
    const killed = { n: 2, args: ['sync'], cwd: e.dir, ended: false };
    e.steps.push(done, killed);
    const text = stuckText(e, killed);
    assert.match(text, /^--- the step this test reached: step 2 of 2, minions sync, in .+$/m);
    assert.match(text, /^--- steps started and not finished \(1; the output of the one that was killed is above\):$/m);
    assert.match(text, /^step 2: minions sync$/m);
    assert.doesNotMatch(text, /^step 1:/m);
    assert.match(text, new RegExp(`^pid ${child.pid}, started by this test: .+ -e setInterval`, 'm'));
  } finally {
    child.kill('SIGKILL');
    await e.cleanup();
  }
});

test('a process a killed command left running in its own group is named with its command', { skip: process.platform === 'win32' }, async () => {
  const e = new Env({ git: false });
  const orphan = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true });
  try {
    const killed = { n: 1, args: ['sync'], cwd: e.dir, ended: false };
    e.steps.push(killed);
    const text = stuckText(e, killed, orphan.pid);
    assert.match(text, new RegExp(`^pid ${orphan.pid}, left running by the command it killed: .+ -e setInterval`, 'm'));
  } finally {
    try { process.kill(-orphan.pid, 'SIGKILL'); } catch {}
    await e.cleanup();
  }
});
