import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { landLock } from '../lib/batches.mjs';
import { stopHub, until } from './hub-drive-kit.mjs';
import { hubPid, pinged, changedHub } from './hub-restart-kit.mjs';

test('hub: a hub whose code changed does not restart while a landing holds its lock, and restarts once it ends', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  let release = () => {};
  try {
    release = landLock({ invalidate() {} }, alpha, { waitMs: 30000 });
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub says it waits for the landing\nthe hub said:\n${hub.out()}`, () => /the hub's code changed: it restarts once nothing runs \(a landing runs in alpha\)/.test(hub.out()));
    await new Promise((r) => setTimeout(r, 5000));
    assert.equal(hubPid(h), hub.child.pid, 'the hub restarted while a landing held its lock');
    assert.equal(await pinged(hub.url), hub.child.pid);
    release();
    await until(() => `the hub restarts once the landing ends\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid;
    });
  } finally {
    release();
    await stopHub(e, h, hub.child);
  }
}));
