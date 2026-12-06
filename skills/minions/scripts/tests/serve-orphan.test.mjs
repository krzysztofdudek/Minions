import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, stopServer, SCRIPT } from './helpers.mjs';
import { engineLockDir } from '../lib/engine.mjs';

function startServer(e) {
  const child = spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`serve ended with ${code}: ${out}`)));
  });
}

test('serve starts when the engine that holds the board belongs to a stopped hub: that engine ends after its step, and nothing else drives the board', withEnv({}, async (e) => {
  e.ok(['init', 'orphan it', '--words', 'go']);
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const dir = engineLockDir(e.dir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner'), `${process.pid}\n`);
  fs.writeFileSync(path.join(dir, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'hub', url: 'http://127.0.0.1:1/', parent: gone }));
  const { child, url } = await startServer(e);
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.equal(e.ok(['serve', '--status']).trim(), url);
  } finally {
    await stopServer(e, child);
  }
}));
