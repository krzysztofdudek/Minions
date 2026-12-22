import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Env, PATIENCE, firstPid, tmpDir, until, withEnv } from './helpers.mjs';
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

const NOT_LINUX = process.platform !== 'linux' && 'reads /proc';
const IDLE = 'setInterval(() => {}, 1000)';
const running = (pid) => {
  try {
    return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
};
// starts an idle process in a session of its own, writes its number and ends, as a command that leaves its own process behind
const leaver = (file) => `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { detached: true, stdio: 'ignore' }); c.unref(); require('node:fs').writeFileSync(${JSON.stringify(file)}, c.pid + '\\n');`;

test('cleanup: a process a test\'s command left running is ended with the test\'s folder, and no process the test did not start is touched', { skip: NOT_LINUX }, async () => {
  const e = new Env({ git: false });
  const other = new Env({ git: false });
  const mine = path.join(other.base, 'mine');
  const theirs = path.join(other.base, 'theirs');
  const bystander = spawn(process.execPath, ['-e', IDLE], { stdio: 'ignore' });
  const left = [];
  try {
    spawn(process.execPath, ['-e', leaver(mine)], { env: e.env(), stdio: 'ignore' });
    spawn(process.execPath, ['-e', leaver(theirs)], { env: other.env(), stdio: 'ignore' });
    left.push(await firstPid(mine), await firstPid(theirs));
    await e.cleanup();
    assert.ok(!running(left[0]), 'what the folder started has ended when its removal returns');
    assert.ok(running(left[1]), 'what another folder started runs on');
    assert.ok(running(bystander.pid), 'a process no folder started runs on');
  } finally {
    bystander.kill('SIGKILL');
    await e.cleanup();
    await other.cleanup();
  }
});

test('cleanup: a test file told to stop ends what its tests started, and stops by that signal', { skip: NOT_LINUX }, withEnv({ git: false }, async (e) => {
  const file = path.join(e.base, 'left');
  const script = path.join(e.base, 'interrupted.mjs');
  fs.writeFileSync(script, `import { spawn } from 'node:child_process';
import { Env } from ${JSON.stringify(new URL('./helpers.mjs', import.meta.url).href)};
const inner = new Env({ git: false });
spawn(process.execPath, ['-e', ${JSON.stringify(leaver(file))}], { env: inner.env(), stdio: 'ignore' });
setInterval(() => {}, 1000);
`);
  const env = e.env({ TMPDIR: e.base });
  delete env.NODE_TEST_CONTEXT;
  const run = spawn(process.execPath, [script], { env, stdio: 'ignore' });
  const ended = new Promise((r) => run.once('exit', (code, signal) => r(signal)));
  const pid = await firstPid(file);
  try {
    run.kill('SIGTERM');
    assert.equal(await ended, 'SIGTERM');
    await until('the process the interrupted test started has ended', () => !running(pid));
  } finally {
    if (running(pid)) process.kill(pid, 'SIGKILL');
  }
}));

test('cleanup: a test file told to stop between synchronous tests starts none of the rest, and stops by that signal', { skip: process.platform === 'win32' && 'signals' }, withEnv({ git: false }, async (e) => {
  const log = path.join(e.base, 'started');
  const script = path.join(e.base, 'row.test.mjs');
  fs.writeFileSync(script, `import { test } from 'node:test';
import fs from 'node:fs';
import { withEnv } from ${JSON.stringify(new URL('./helpers.mjs', import.meta.url).href)};
const pause = new Int32Array(new SharedArrayBuffer(4));
for (let i = 0; i < 20; i++) test('t' + i, withEnv({ git: false }, () => {
  fs.appendFileSync(${JSON.stringify(log)}, i + '\\n');
  Atomics.wait(pause, 0, 0, 300);
}));
`);
  const env = e.env({ TMPDIR: e.base });
  delete env.NODE_TEST_CONTEXT;
  const run = spawn(process.execPath, [script], { env, stdio: 'ignore' });
  const ended = new Promise((r) => run.once('exit', (code, signal) => r(signal)));
  const started = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);
  await until('the third test runs', () => started() >= 3);
  const before = started();
  run.kill('SIGTERM');
  assert.equal(await ended, 'SIGTERM');
  assert.ok(started() <= before + 1, `${started() - before} tests started after the signal`);
}));
