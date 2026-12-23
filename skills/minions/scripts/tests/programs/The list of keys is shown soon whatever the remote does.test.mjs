import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, git, track, until, withEnv } from '../board.mjs';
import { entryOf, pageOn, passkey } from '../Keys kit.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';

// stands where ssh stands: it notes each connection, then never answers or answers late
const STAND_IN = `
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const [how, log, ...args] = process.argv.slice(2);
if (args.includes('-G')) process.exit(1);
fs.appendFileSync(log, process.pid + ' ' + args.join(' ') + '\\n');
if (how === 'hang') setInterval(() => {}, 1000);
else {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700);
  const [, program, folder] = /^git[ -](upload-pack) '(.*)'$/.exec(args.at(-1));
  process.exit(spawnSync('git', [program, folder], { stdio: 'inherit' }).status);
}
`;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// one computer of a shared board with a key in its list, whose remote can then be given another address
function computer(e) {
  const { origin, machines: [one] } = sharedBoard(e, ['one']);
  const key = passkey();
  const page = pageOn((args) => e.run(args, { cwd: one.dir, env: { MINIONS_WORKTREES: undefined } }), e.base);
  assert.equal(page.add('Alice', entryOf(key)).exit, 0);
  const local = path.join(one.dir, '.minions', 'local');
  const call = (env = {}) => {
    const child = track(spawn(process.execPath, [SCRIPT, 'people', '--json'], { cwd: one.dir, env: e.env({ MINIONS_WORKTREES: undefined, ...env }) }));
    let out = '';
    child.stdout.on('data', (part) => { out += part; });
    const done = new Promise((resolve) => { child.on('close', (code) => resolve({ exit: code, ...JSON.parse(out || '{}') })); });
    return { child, done };
  };
  const behindSsh = (how) => {
    const script = path.join(e.base, 'stand in.cjs');
    const log = path.join(e.base, `${how}.log`);
    fs.writeFileSync(script, STAND_IN);
    const said = (word) => `"${word.replaceAll('\\', '/')}"`;
    git(one.top, 'config', 'core.sshCommand', [process.execPath, script, how, log].map(said).join(' '));
    git(one.top, 'remote', 'set-url', 'origin', `ssh://host.example.com${origin}`);
    fs.rmSync(path.join(local, 'keys-fetch.json'), { force: true });
    return () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
  };
  return { one, key, page, call, behindSsh, local };
}

const idsOf = (listed) => listed.people.flatMap(({ keys }) => keys.map(({ entry }) => entry.id));

test('with a remote that never answers, several calls of people at once get the last list within a few seconds, share one try and leave nothing running', withEnv(ON_TRIAL, async (e) => {
  const { key, call, behindSsh, local } = computer(e);
  const connections = behindSsh('hang');
  const started = performance.now();
  const calls = [call(), call(), call()];
  await until('the remote was called', () => connections().length);
  assert.equal(fs.existsSync(path.join(local, 'sync.lock')), false, 'sync and the changes of the list do not stand behind it');
  const listed = await Promise.all(calls.map(({ done }) => done));
  assert.ok(performance.now() - started < 30_000, 'nobody waited for the limit of a sync');
  for (const one of listed) assert.deepEqual([one.exit, one.fetched, one.why, idsOf(one)], [0, false, 'no-network', [key.id]]);
  assert.equal(connections().length, 1);
  await until('the stand-in was ended', () => !alive(Number(connections()[0].split(' ')[0])));
}));

test('calls of people at once share one fetch of a slow remote, and one made a moment later does not fetch again', withEnv(ON_TRIAL, async (e) => {
  const { key, call, behindSsh } = computer(e);
  const connections = behindSsh('slow');
  const listed = await Promise.all([call(), call(), call()].map(({ done }) => done));
  for (const one of listed) assert.deepEqual([one.exit, one.fetched, one.why, idsOf(one)], [0, true, null, [key.id]]);
  assert.equal(connections().length, 2, 'one question about the branch and one fetch');
  const later = await call().done;
  assert.deepEqual([later.fetched, later.fetched_at, connections().length], [true, listed[0].fetched_at, 2]);
  assert.match(later.fetched_at, /^\d{4}-\d\d-\d\dT.*Z$/);
}));

test('a call of people that is killed while it waits for the remote leaves no process of its own running', withEnv(ON_TRIAL, async (e) => {
  const { call, behindSsh } = computer(e);
  const connections = behindSsh('hang');
  const { child, done } = call();
  await until('the remote was called', () => connections().length);
  const ssh = Number(connections()[0].split(' ')[0]);
  assert.ok(alive(ssh));
  child.kill('SIGKILL');
  await done;
  await until('the stand-in was ended', () => !alive(ssh));
}));

test('people asks nobody for a password, neither in the terminal nor through the program git is set to ask with', withEnv(ON_TRIAL, async (e, t) => {
  const { one, key, call, local } = computer(e);
  const server = http.createServer((req, res) => res.writeHead(401, { 'www-authenticate': 'Basic realm="host"' }).end());
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  git(one.top, 'remote', 'set-url', 'origin', `http://127.0.0.1:${server.address().port}/private.git`);
  fs.rmSync(path.join(local, 'keys-fetch.json'), { force: true });
  const marker = path.join(e.base, 'asked');
  const askpass = path.join(e.base, 'askpass');
  fs.writeFileSync(askpass, `#!/bin/sh\necho asked >> '${marker}'\necho x\n`, { mode: 0o755 });
  git(one.top, 'config', 'core.askPass', askpass);
  const listed = await call({ GIT_ASKPASS: askpass, SSH_ASKPASS: askpass }).done;
  assert.deepEqual([listed.exit, listed.fetched, listed.why, idsOf(listed)], [0, false, 'no-network', [key.id]]);
  assert.equal(fs.existsSync(marker), false);
  fs.rmSync(path.join(local, 'keys-fetch.json'));
  const text = track(spawn(process.execPath, [SCRIPT, 'people'], { cwd: one.dir, env: e.env({ MINIONS_WORKTREES: undefined, GIT_ASKPASS: askpass }) }));
  let out = '';
  text.stdout.on('data', (part) => { out += part; });
  await new Promise((done) => { text.on('close', done); });
  assert.match(out, /asks for a password or another sign-in, and showing the list never asks: sign in once with git -C ".*" fetch origin/);
}));
