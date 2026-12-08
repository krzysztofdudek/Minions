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
  // the writer outlives the wait for its writes, so a busy machine that slows its writes cannot end it before the removal does
  const agent = spawn(process.execPath, ['-e', writer(e.base, 2 * PATIENCE)], { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
  try {
    fs.writeFileSync(path.join(agents, 'A1.pid'), String(agent.pid));
    await until('the agent writes into the folder', () => fs.readdirSync(e.base).length > 500);
    await e.cleanup();
    await until('the agent has ended', () => agent.exitCode !== null || agent.signalCode !== null, 3000);
    assert.equal(fs.existsSync(e.base), false);
  } finally {
    if (agent.exitCode === null && agent.signalCode === null) killTree(agent.pid);
    await e.cleanup();
  }
});

test('env: removing a folder ends an agent that is still starting, and no process the record only names', async () => {
  const e = new Env({ git: false });
  const record = path.join(e.dir, '.minions');
  const agents = path.join(record, 'local', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  fs.mkdirSync(path.join(record, 'events'));
  const idle = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
  const running = (child) => child.exitCode === null && child.signalCode === null;
  const [numbered, labelled, bystander] = [idle(), idle(), idle()];
  try {
    const start = (no, child) => JSON.stringify({ do: 'agent.start', no, role: 'worker', pid: child.pid });
    fs.writeFileSync(path.join(record, 'events', 'a.jsonl'), `${start(1, numbered)}\n${start('gaia-a1', labelled)}\n${start(2, bystander)}\n`);
    for (const a of ['A1', 'Agaia-a1']) fs.writeFileSync(path.join(agents, `${a}.json`), '{}');
    await e.cleanup();
    await until('the starting agents have ended', () => !running(numbered) && !running(labelled), 3000);
    assert.ok(running(bystander), 'a process with no start file was ended');
    assert.equal(fs.existsSync(e.base), false);
  } finally {
    for (const child of [numbered, labelled, bystander]) if (running(child)) killTree(child.pid);
    await e.cleanup();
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
    await e.cleanup();
    fs.rmSync(stopDir, { recursive: true, force: true });
  }
});
