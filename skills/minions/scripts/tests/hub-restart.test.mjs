import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { CODE_DIR } from '../lib/hub.mjs';
import { commonDir } from '../lib/git.mjs';
import { readJson, pidAlive } from '../lib/util.mjs';
import { raw, startHub, stopHub, until, home, board, windowsKill } from './hub-drive-kit.mjs';

// the hub runs from a copy of the code, so changing it here restarts no other test's hub
function codeCopy(e) {
  const dir = path.join(e.base, 'code', 'scripts');
  fs.cpSync(CODE_DIR, dir, { recursive: true, filter: (f) => path.relative(CODE_DIR, f).split(path.sep)[0] !== 'tests' });
  return dir;
}

const hubPid = (h) => readJson(path.join(h, 'hub.json'), null)?.pid ?? null;
const pinged = async (url) => {
  try {
    return JSON.parse((await raw(url, '/ping')).body).pid;
  } catch {
    return null;
  }
};

async function changedHub(e, env = {}) {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha');
  const code = codeCopy(e);
  const hub = await startHub(e, h, [], { script: path.join(code, 'minions.mjs'), env });
  await until('the hub drives alpha', () => engineDriver(alpha)?.parent === hub.child.pid);
  return { h, alpha, code, hub };
}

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

test('hub: a hub whose code changed does not restart while a landing holds its lock, and restarts once it ends', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  const landing = path.join(commonDir(alpha), 'minions-land.lock');
  try {
    fs.mkdirSync(landing);
    fs.writeFileSync(path.join(landing, 'owner'), `${process.pid}\n`);
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub says it waits for the landing\nthe hub said:\n${hub.out()}`, () => /the hub's code changed: it restarts once nothing runs \(a landing runs in alpha\)/.test(hub.out()));
    await new Promise((r) => setTimeout(r, 5000));
    assert.equal(hubPid(h), hub.child.pid, 'the hub restarted while a landing held its lock');
    assert.equal(await pinged(hub.url), hub.child.pid);
    fs.rmSync(landing, { recursive: true, force: true });
    await until(() => `the hub restarts once the landing ends\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid;
    });
  } finally {
    fs.rmSync(landing, { recursive: true, force: true });
    await stopHub(e, h, hub.child);
  }
}));

test('hub: a new hub whose code does not load is reported, and the same address serves again once the code loads', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  const file = path.join(code, 'lib', 'engine.mjs');
  const good = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, `${good}\nexport const broken = ;\n`);
    await until(() => `the hub reports the new hub's failure\nthe hub said:\n${hub.out()}`, () => /the hub ended with exit 1: it starts again once its code changes/.test(hub.out()));
    fs.writeFileSync(file, good);
    const next = await until(() => `the hub starts again once its code loads\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid && engineDriver(alpha)?.parent === pid ? pid : null;
    });
    assert.match(hub.out(), /the hub's code changed: the hub starts again/);
    assert.equal(hub.child.exitCode, null, 'the first hub process stays and runs the new one');
    assert.ok(pidAlive(next));
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));
