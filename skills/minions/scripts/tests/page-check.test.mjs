import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const read = (p) => fs.readFileSync(fileURLToPath(new URL(`../../../../scripts/${p}`, import.meta.url)), 'utf8');

test('the page check creates a board log before it starts the board and reads the log', () => {
  const sh = read('page-check.sh').split('\n');
  const reads = sh.filter((l) => /sed -n .* "\$log"/.test(l));
  assert.ok(reads.length > 0);
  const made = sh.findIndex((l) => l.trim() === ': > "$log"');
  const started = sh.findIndex((l) => /> "\$log" 2>&1 &$/.test(l));
  assert.ok(made >= 0 && started > made, 'the shell opens a background redirect in the child, so the parent can read the file first');
});

test('the page check reads the engine question before it confirms the switch, the one act the read-only page keeps', () => {
  const js = read('page-check.cjs');
  assert.match(js, /async function confirmText\(page\) \{ const b = await until\(\(\) => page\.\$\('#layer\.on \[data-k="confirm-yes"\]'\), 4000\);/);
  assert.match(js, /await page\.click\('\[data-k="now-engine"\]'\);\n\s*const pause = await confirmText\(page\);/);
});

test('the page check reads an agent\'s thread as text in one step', () => {
  const thread = read('page-check.cjs').split('\n').find((l) => l.includes('const thread = async () =>'));
  assert.match(thread, /await reader\.goto\(new URL\(threadHref, BASE\)\.href\);/);
});

test('the touch check asks the Work tree to follow a swipe only where the tree has something to scroll', () => {
  assert.match(read('touch-check.cjs'), /ok\(room < 60 \|\| scrolled > 40, 'the tree followed the whole swipe: ' \+ scrolled \+ ' of ' \+ room\);/);
});

// The page check runs here on a stand-in project: a board is a shell that prints an address and starts an engine (a sleep),
// and the oracle and the check never end. bin/devcontainer runs each command in a session of its own, as a container's
// processes do not get the signals sent to the page check's session.
const LINUX = process.platform === 'linux' && spawnSync('sh', ['-c', 'command -v setsid']).status === 0;
const SKIP = LINUX ? false : 'needs Linux with setsid';
const BOARD = ['shell', 'engine', 'oracle', 'check'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const limit = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref());

function stand(dir) {
  const put = (p, text, mode = 0o644) => {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), text, { mode });
  };
  put('bin/devcontainer', `#!${process.execPath}\nconst { spawn } = require('node:child_process');\nconst [sub, , , ...cmd] = process.argv.slice(2);\nif (sub === 'up') process.exit(0);\nspawn('setsid', cmd, { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1));\n`, 0o755);
  put('bin/docker', '#!/bin/sh\nexit 0\n', 0o755);
  put('scripts/page-check.sh', read('page-check.sh'), 0o755);
  put('scripts/demo.sh', 'mkdir -p pids\necho $$ > pids/shell\nsleep 1000 & echo $! > pids/engine\necho "board: $PWD"\necho "http://127.0.0.1:$1/"\nwait\n');
  put('scripts/page-oracle.mjs', "import fs from 'node:fs';\nfs.writeFileSync('pids/oracle', String(process.pid));\nsetInterval(() => {}, 1000);\n");
  put('scripts/page-check.cjs', "require('fs').writeFileSync('pids/check', String(process.pid));\nsetInterval(() => {}, 1000);\n");
}

const pidOf = (dir, name) => {
  try { return Number(fs.readFileSync(path.join(dir, 'pids', name), 'utf8')) || null; } catch { return null; }
};

// a process that has ended, or has ended and no parent has reaped yet, is not running
function running(pid) {
  try { process.kill(pid, 0); } catch { return false; }
  try { return !/\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return true; }
}

async function settles(check, ms = 20000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) return false;
    await sleep(50);
  }
  return true;
}

function startPageCheck(dir) {
  stand(dir);
  const log = fs.openSync(path.join(dir, 'page-check.log'), 'w');
  const child = spawn('sh', ['scripts/page-check.sh'], {
    cwd: dir,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, SIZES: '1440x900', SHOTS: path.join(dir, 'shots') },
  });
  fs.closeSync(log);
  child.ended = new Promise((resolve) => child.once('exit', resolve));
  return child;
}

async function boardUp(dir) {
  if (await settles(() => BOARD.every((name) => pidOf(dir, name)))) return;
  throw new Error(`the stand-in board did not start:\n${fs.readFileSync(path.join(dir, 'page-check.log'), 'utf8')}`);
}

// ends what a test started: the page check's group, and the stand-in processes it left running
function endAll(dir, child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  for (const name of BOARD) {
    const pid = pidOf(dir, name);
    if (pid && running(pid)) try { process.kill(pid, 'SIGKILL'); } catch {}
  }
}

for (const signal of ['SIGHUP', 'SIGINT']) {
  test(`the page check ends its board when it gets ${signal}: the board's shell, server, oracle and check`, { skip: SKIP }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-check-'));
    const child = startPageCheck(dir);
    try {
      await boardUp(dir);
      process.kill(-child.pid, signal);
      await Promise.race([child.ended, limit(15000)]);
      const left = () => BOARD.filter((name) => running(pidOf(dir, name)));
      assert.ok(await settles(() => left().length === 0), `the page check left its board running after ${signal}: ${left().join(', ')}`);
    } finally {
      endAll(dir, child);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('the page check ends what an earlier run left behind, and leaves alone a run still alive and a process no run started', { skip: SKIP }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-check-'));
  const plain = { ...process.env };
  delete plain.MINIONS_PAGE_CHECK;
  const sleeper = (env) => spawn('sleep', ['1000'], { detached: true, stdio: 'ignore', env });
  const earlier = sleeper({ ...plain, MINIONS_PAGE_CHECK: '999999999' });
  const alive = sleeper({ ...plain, MINIONS_PAGE_CHECK: String(process.pid) });
  const kept = sleeper(plain);
  const child = startPageCheck(dir);
  try {
    await boardUp(dir);
    assert.ok(await settles(() => !running(earlier.pid)), 'the page check did not end what an earlier run left behind');
    assert.ok(running(alive.pid), 'the page check ended a process of a run still alive');
    assert.ok(running(kept.pid), 'the page check ended a process no run started');
    process.kill(-child.pid, 'SIGHUP');
    await Promise.race([child.ended, limit(15000)]);
    assert.ok(running(alive.pid) && running(kept.pid), 'a page check that ended took down a process it did not start');
  } finally {
    for (const p of [earlier, alive, kept]) try { process.kill(-p.pid, 'SIGKILL'); } catch {}
    endAll(dir, child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
