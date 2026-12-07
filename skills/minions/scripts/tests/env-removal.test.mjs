import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Env, until } from './helpers.mjs';
import { killTree } from '../lib/runs.mjs';

// a process that writes files into a folder for ms, a few thousand a second, and keeps trying after the folder is gone
function writer(dir, ms) {
  return `const fs = require('fs'); const end = Date.now() + ${ms}; const pause = new Int32Array(new SharedArrayBuffer(4)); for (let i = 0; Date.now() < end; i++) { try { fs.writeFileSync(${JSON.stringify(dir)} + '/v' + i, 'x'); } catch {} Atomics.wait(pause, 0, 0, 0.17); }`;
}

test('env: removing a folder ends the agent the engine started into it', async () => {
  const e = new Env({ git: false });
  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  const agent = spawn(process.execPath, ['-e', writer(e.base, 20000)], { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
  try {
    fs.writeFileSync(path.join(agents, 'A1.pid'), String(agent.pid));
    await until('the agent writes into the folder', () => fs.readdirSync(e.base).length > 500);
    await e.cleanup();
    await until('the agent has ended', () => agent.exitCode !== null || agent.signalCode !== null, 3000);
    assert.equal(fs.existsSync(e.base), false);
  } finally {
    if (agent.exitCode === null && agent.signalCode === null) killTree(agent.pid);
  }
});

test('env: removing a folder waits for a process that still writes into it to stop', async () => {
  const e = new Env({ git: false });
  const writing = spawn(process.execPath, ['-e', writer(e.base, 2000)], { stdio: 'ignore', windowsHide: true });
  try {
    await until('the process writes into the folder', () => fs.readdirSync(e.base).length > 500);
    await e.cleanup();
    assert.equal(fs.existsSync(e.base), false);
  } finally {
    if (writing.exitCode === null && writing.signalCode === null) killTree(writing.pid);
  }
});
