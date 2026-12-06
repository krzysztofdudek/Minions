import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { engineDriver, engineLockDir } from '../lib/engine.mjs';
import { pidAlive } from '../lib/util.mjs';
import { rescanned, startHub, stopHub, until, home, board, windowsSignals } from './hub-drive-kit.mjs';

test('hub: where a signal ends a process outright, as on Windows, an engine the hub lets go of and the engines of a stopped hub still end their round and leave no lock behind', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha');
  const beta = board(e, 'beta');
  const hub = await startHub(e, h, [], { env: windowsSignals(e) });
  const lockOf = (d) => (fs.existsSync(engineLockDir(d)) ? `a lock: ${fs.readdirSync(engineLockDir(d)).join(', ')}` : 'no lock');
  try {
    await until('the hub drives both boards', rescanned(hub, () => [alpha, beta].every((d) => engineDriver(d)?.parent === hub.child.pid)));
    const engine = engineDriver(beta).pid;
    e.ok(['engine', 'off'], { cwd: beta });
    await until(() => `the hub lets beta go and its engine lets go of its lock: ${lockOf(beta)}, engine ${pidAlive(engine) ? 'alive' : 'ended'}\nthe hub said:\n${hub.out()}`, rescanned(hub, () => !pidAlive(engine) && !fs.existsSync(engineLockDir(beta))));
    const left = engineDriver(alpha).pid;
    await stopHub(e, h, hub.child);
    await until(() => `the engine of the stopped hub ends and lets go of its lock: ${lockOf(alpha)}, engine ${pidAlive(left) ? 'alive' : 'ended'}`, () => !pidAlive(left) && !fs.existsSync(engineLockDir(alpha)));
  } finally {
    await stopHub(e, h, hub.child);
  }
}));
