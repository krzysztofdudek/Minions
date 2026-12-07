import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { withEnv } from './helpers.mjs';
import { world, onMachine } from './sync-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { NEXT } from '../lib/store.mjs';
import { stopAgentTree } from '../lib/runners.mjs';

test('stop: an agent another machine started is neither stopped nor signalled here, the stop says where it runs, and a worker started for the same card leaves it alone', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const exited = new Promise((resolve) => bystander.once('exit', resolve));
  try {
    const gaiaCtx = new Ctx({ args: parseArgs([]), cwd: gaia.dir, env: e.env(), stdin: () => '', command: 'test' });
    gaiaCtx.root = gaia.dir;
    const batch = [...gaiaCtx.board().batches.values()][0];
    gaiaCtx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch.id, runner: 'x', pid: bystander.pid, attempt: 1 }]);
    gaia.ok(['sync']);
    mac.ok(['sync']);

    const said = mac.run(['stop', 'A1', '--words', 'stop it']);
    assert.equal(said.code, 1);
    assert.match(said.all, /A1 runs on Gaia, so this machine cannot stop it/);
    assert.match(said.all, /stop A1 on Gaia/);
    assert.doesNotMatch(said.all, /stopped/);

    const macCtx = new Ctx({ args: parseArgs([]), cwd: mac.dir, env: e.env(), stdin: () => '', command: 'test' });
    macCtx.root = mac.dir;
    const agent = [...macCtx.board().agents.values()].find((a) => a.ref === batch.id && a.state === 'running');
    assert.ok(agent, 'this machine sees the agent Gaia started');
    stopAgentTree(macCtx, agent);

    const stillRunning = await Promise.race([exited.then(() => false), new Promise((resolve) => setTimeout(() => resolve(true), 1000))]);
    assert.ok(stillRunning, 'the process with that number on this machine was left alone');
  } finally {
    bystander.kill('SIGKILL');
    await exited;
  }
}));
