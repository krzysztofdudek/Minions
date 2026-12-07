import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, tmpDir, until, track } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const DEMO = path.resolve(path.dirname(SCRIPT), '..', '..', '..', 'scripts', 'demo.sh');

test('demo board: stopping it also stops the stand-in agents it started', { skip: process.platform === 'win32' && 'a sh script' }, async () => {
  const dir = tmpDir('minions-demo-test-');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MINIONS_')));
  const demo = track(spawn('sh', [DEMO, '0'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, TMPDIR: dir, MINIONS_HOME: path.join(dir, 'home') } }));
  let said = '';
  demo.stdout.on('data', (d) => (said += d));
  demo.stderr.on('data', (d) => (said += d));
  const gone = new Promise((r) => demo.once('exit', r));
  let pids = [];
  try {
    const board = await until(() => `the demo board did not start: ${said}`, () => /^board: (.+)$/m.exec(said)?.[1]);
    const agents = path.join(board, '.minions', 'local', 'agents');
    pids = await until(() => `no stand-in agent started: ${said}`, () => {
      if (!/^http:\/\//m.test(said) || !fs.existsSync(agents)) return null;
      const found = fs.readdirSync(agents).filter((f) => f.endsWith('.pid')).map((f) => Number(fs.readFileSync(path.join(agents, f), 'utf8'))).filter((p) => p && pidAlive(p));
      return found.length ? found : null;
    });
    demo.kill('SIGTERM');
    await gone;
    await until(() => `stand-in agents still run after the demo board stopped: ${pids.filter(pidAlive).join(' ')}`, () => !pids.some(pidAlive));
    assert.deepEqual(pids.filter(pidAlive), []);
  } finally {
    demo.kill('SIGTERM');
    for (const p of pids.filter(pidAlive)) {
      try { process.kill(-p, 'SIGKILL'); } catch {}
    }
    await gone;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
