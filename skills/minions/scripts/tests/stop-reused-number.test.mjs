import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { withEnv, until } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { NEXT } from '../lib/store.mjs';
import { stopAgentTree, agentPidFile } from '../lib/runners.mjs';
import { logPath } from '../lib/logs.mjs';

function idle() {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
}

const ended = (child) => child.exitCode !== null || child.signalCode !== null;

function agentOf(e, pid) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const [a] = ctx.append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: null, runner: 'test', pid, attempt: 1 }]);
  return { ctx, a: ctx.board().agents.get(a.id) };
}

// a wrapper elsewhere is stopped through its process group, which keeps its number while it has members, so only on Windows is it stopped by number
const wrapperByNumber = process.platform === 'win32';

test('stop: a process that got the number of an agent which had already ended is left running, and the agent\'s own process is stopped', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const stranger = idle();
  const own = idle();
  try {
    const before = agentOf(e, wrapperByNumber ? stranger.pid : null);
    const file = agentPidFile(before.ctx, before.a);
    fs.mkdirSync(before.ctx.local('agents'), { recursive: true });
    fs.writeFileSync(file, String(stranger.pid));
    const hourAgo = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(file, hourAgo, hourAgo);
    stopAgentTree(before.ctx, before.a, 'the test stops it', { run: false });
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(!ended(stranger), 'a process started after the agent\'s record was written was stopped');
    assert.ok(!fs.existsSync(logPath(before.ctx.root, `A${before.a.first}.log`)), 'no stop was recorded for a process the agent did not start');

    const now = agentOf(e, wrapperByNumber ? own.pid : null);
    fs.writeFileSync(agentPidFile(now.ctx, now.a), String(own.pid));
    stopAgentTree(now.ctx, now.a, 'the test stops it', { run: false });
    await until('the agent\'s own process is stopped', () => ended(own), 20000);
  } finally {
    for (const child of [stranger, own]) if (!ended(child)) try { process.kill(child.pid, 'SIGKILL'); } catch {}
  }
}));
