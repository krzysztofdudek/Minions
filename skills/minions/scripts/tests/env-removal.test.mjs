import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Env, PATIENCE, tmpDir, until } from './helpers.mjs';
import { killTree } from '../lib/runs.mjs';

// a process that writes files into a folder a few thousand a second and keeps trying after the folder is gone, until ms pass or the file stop appears
function writer(dir, ms, stop) {
  const halt = stop ? ` && !fs.existsSync(${JSON.stringify(stop)})` : '';
  return `const fs = require('fs'); const end = Date.now() + ${ms}; const pause = new Int32Array(new SharedArrayBuffer(4)); for (let i = 0; Date.now() < end${halt}; i++) { try { fs.writeFileSync(${JSON.stringify(dir)} + '/v' + i, 'x'); } catch {} Atomics.wait(pause, 0, 0, 0.17); }`;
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
  const stopDir = tmpDir();
  const stop = path.join(stopDir, 'stop');
  // the writer keeps writing until the test releases it, not for a set time, so a busy machine cannot end its writes before the removal begins
  const writing = spawn(process.execPath, ['-e', writer(e.base, PATIENCE, stop)], { stdio: 'ignore', windowsHide: true });
  try {
    await until('the process writes into the folder', () => fs.readdirSync(e.base).length > 500);
    const release = setTimeout(() => fs.writeFileSync(stop, ''), 1000);
    try {
      await e.cleanup();
    } finally {
      clearTimeout(release);
    }
    assert.equal(fs.existsSync(e.base), false);
  } finally {
    if (writing.exitCode === null && writing.signalCode === null) killTree(writing.pid);
    fs.rmSync(stopDir, { recursive: true, force: true });
  }
});
