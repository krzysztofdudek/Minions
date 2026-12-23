import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { until, withEnv } from '../board.mjs';
import { engineDriver } from '../../lib/engine.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { driven } from '../hub-programs-kit.mjs';

test('the hub goes on when it cannot write the file of an engine it starts, says so, and drives its other boards', withEnv({ git: false }, async (e) => {
  const boards = ['one', 'two'].map((name) => driven(e, name));
  const h = home(e, 'machine', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  // a file where the folder of those files belongs, so that no write into it goes through
  fs.writeFileSync(path.join(h, 'hub-started'), '');
  const hub = await startHub(e, h);
  try {
    await until(() => `both boards are driven\n${hub.out()}${hub.err()}`, () => boards.every(({ dir }) => engineDriver(dir)?.parent === hub.child.pid));
    for (const { dir } of boards) assert.match(hub.out(), new RegExp(`^\\S+ ${path.basename(dir)}: the hub goes on, but hub --stop cannot wait for the process ${engineDriver(dir).pid} it started here: \\S`, 'm'));
    assert.equal(hub.child.exitCode, null, 'the hub runs');
    assert.match(e.ok(['hub', '--status'], { cwd: e.base, env: { MINIONS_HOME: h } }), /^holds 2 boards, drives 2 · /m);
  } finally {
    await stopHub(e, h, hub.child);
    await until('the engines end by themselves', () => boards.every(({ dir }) => !engineDriver(dir)));
  }
}));
