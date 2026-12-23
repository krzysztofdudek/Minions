import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, waitForGo, until, track, SCRIPT } from '../board.mjs';
import { HEAD, WORKER, tick, settle, go } from '../engine-kit.mjs';
import { setup, card } from '../engine-tree-kit.mjs';
import { makeDoor } from '../../lib/peers.mjs';

const SENTENCE = 'loading or running a model';

const worker = (wait) => `${HEAD}const use = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'use', 'gpu', '--', process.execPath, ${JSON.stringify(wait)}, path.join(process.env.MINIONS_ROOT, '..', 'go-' + label)], { encoding: 'utf8' });
process.stdout.write(use.stdout + use.stderr);
${WORKER.slice(HEAD.length)}`;

const gpu = (home) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, 'resources.json'), 'utf8')).gpu;
  } catch {
    return null;
  }
};

const silent = (e) => e.json(['health', 'waits']).items.filter((w) => w.kind === 'silent');

function started(e) {
  const wait = path.join(e.base, 'wait-for-file.mjs');
  fs.writeFileSync(wait, `import fs from 'node:fs';\n${waitForGo('GO').replace('"GO"', 'process.argv[2]')}`);
  setup(e, { worker: worker(wait) });
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  card(e, 'one', '[run] it works', ['--area', 'a']);
  return wait;
}

test('an agent whose batch has a command that uses a resource of this machine is not silent, though its files do not move', withEnv({}, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  started(e);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('the worker\'s command uses the resource', () => gpu(path.join(e.base, 'home'))?.using.some((x) => x.batch === 'B1'));
  assert.deepEqual(silent(e), []);
  go(e, 'B1');
  await settle(e);
}));

test('an agent whose batch has a command that waits for or uses a resource at a keeper is not silent', withEnv({ env: { MINIONS_RESOURCE_BEAT: '2' } }, async (e) => {
  const home = path.join(e.base, 'keeper');
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ machine: 'keeper' }));
  const there = { MINIONS_HOME: home };
  e.ok(['hub', 'key', '--new'], { env: there });
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE], { env: there });
  const key = JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8')).hub.key;
  const door = makeDoor({ env: e.env(there) }).server;
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  try {
    e.ok(['hub', 'key', '-'], { input: `${key}\n` });
    e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
    e.ok(['hub', 'resource', 'gpu', '--keeper', `http://127.0.0.1:${door.address().port}`]);
    const wait = started(e);
    track(spawn(process.execPath, [SCRIPT, 'use', 'gpu', '--', process.execPath, wait, path.join(e.base, 'go-holder')], { cwd: e.base, env: e.env(there), stdio: 'ignore' }));
    await until('the holder uses the resource at the keeper', () => gpu(home)?.using.length === 1);
    assert.match(tick(e), /A1 worker w1 started on B1/);
    const mine = () => gpu(path.join(e.base, 'home'));
    await until('the worker\'s command waits at the keeper', () => mine()?.waiting.some((x) => x.keeper));
    assert.deepEqual(silent(e), []);
    go(e, 'holder');
    await until('the worker\'s command uses the resource of the keeper', () => mine()?.using.some((x) => x.keeper));
    assert.deepEqual(silent(e), []);
    go(e, 'B1');
    await settle(e);
  } finally {
    door.closeAllConnections?.();
    door.close();
  }
}));
