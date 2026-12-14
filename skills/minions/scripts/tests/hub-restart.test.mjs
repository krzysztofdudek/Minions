import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { pidAlive } from '../lib/util.mjs';
import { stopHub, until, windowsKill } from './hub-drive-kit.mjs';
import { hubPid, pinged, changedHub } from './hub-restart-kit.mjs';

test('hub: a stop ends the first hub process too, when the stopped hub ends with exit code 1 as Windows ends a killed process', withEnv({ git: false }, async (e) => {
  const { h, code, hub } = await changedHub(e, windowsKill(e));
  try {
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub restarts\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid ? pid : null;
    });
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.equal(hub.child.exitCode, 0, 'the first hub process ends once the hub is stopped');
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));

test('hub: when its code changes on disk, the hub restarts on it between rounds, serves on the same port and drives its boards again', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  try {
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    const next = await until(() => `the hub restarts\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid && engineDriver(alpha)?.parent === pid ? pid : null;
    });
    assert.match(hub.out(), /the hub's code changed: the hub restarts on it/);
    assert.equal(hub.child.exitCode, null, 'the first hub process stays and runs the new one');
    assert.ok(pidAlive(next));
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));
