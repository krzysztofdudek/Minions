import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { spawn, spawnSync, spawnLock, runToEnd } from '../lib/spawns.mjs';

const MOD = new URL('../lib/spawns.mjs', import.meta.url).href;
const LIVES_S = 8;
const FOR_MS = 4000;

// a process that lives for seconds and holds whatever it was given when it started, as a check or an agent does
const LONG = process.platform === 'win32' ? ['ping', ['-n', String(LIVES_S + 1), '127.0.0.1']] : ['sleep', [String(LIVES_S)]];

// each thread starts long processes and, between them, short commands whose output it reads, as the engine and its landing thread do
const TURNS = `
const turns = (m, forMs, long) => {
  const started = [];
  let slowest = 0;
  for (const end = Date.now() + forMs; Date.now() < end;) {
    const c = m.spawn(long[0], long[1], { stdio: 'ignore', windowsHide: true });
    c.on('error', () => {});
    started.push(c);
    const at = Date.now();
    const r = m.spawnSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8', windowsHide: true });
    slowest = Math.max(slowest, Date.now() - at);
    if (r.stdout !== 'ok') throw new Error('the short command said ' + JSON.stringify(r.stdout) + ': ' + (r.error?.message ?? r.stderr));
  }
  return { slowest, started };
};
`;

test('a short command one thread runs ends with its process, while another thread of the same process starts long ones', async () => {
  const turns = new Function('m', 'forMs', 'long', `${TURNS}\nreturn turns(m, forMs, long);`);
  const worker = new Worker(`
const { workerData, parentPort } = require('node:worker_threads');
${TURNS}
import(workerData.mod).then((m) => {
  const r = turns(m, workerData.forMs, workerData.long);
  for (const c of r.started) c.kill();
  parentPort.postMessage({ slowest: r.slowest, started: r.started.length });
}, (e) => parentPort.postMessage({ error: e.message }));
`, { eval: true, workerData: { mod: MOD, forMs: FOR_MS, long: LONG, spawnLock } });
  const fromWorker = new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  let mine;
  try {
    mine = turns({ spawn, spawnSync }, FOR_MS, LONG);
  } finally {
    for (const c of mine?.started ?? []) c.kill();
  }
  const theirs = await fromWorker;
  await worker.terminate();
  assert.equal(theirs.error, undefined);
  assert.ok(mine.started.length > 1 && theirs.started > 1, `both threads started processes: ${mine.started.length} and ${theirs.started}`);
  // a pipe the other thread's long process took would hold the short command for the whole life of that process
  const limit = (LIVES_S * 1000) / 2;
  assert.ok(mine.slowest < limit, `the slowest short command of the main thread took ${mine.slowest} ms`);
  assert.ok(theirs.slowest < limit, `the slowest short command of the other thread took ${theirs.slowest} ms`);
});

test('a process run to its end is waited for and its output file is there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-spawns-'));
  try {
    const file = path.join(dir, 'done');
    runToEnd(process.execPath, ['-e', `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(file)}, 'yes'), 300)`], { stdio: 'ignore', windowsHide: true });
    assert.equal(fs.readFileSync(file, 'utf8'), 'yes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
