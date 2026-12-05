import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, PATIENCE } from './helpers.mjs';
import { makeHub } from '../lib/hub.mjs';
import { ENV, clone, world } from './sync-kit.mjs';

test('the hub runs sync for the shared boards it holds, on the period it is given, so a clone sees what another one filed', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  e.ok(['hub', 'find', 'add', path.join(e.base, 'two', 'Workspace', 'Topics', '*')], { cwd: e.base, env: ENV });
  const { server } = makeHub({ env: e.env(ENV), syncEvery: 300 });
  try {
    one.m.ok(['add', 'filed on one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
    one.m.ok(['sync']);
    const seen = () => two.m.json(['list', 'cards']).cards.map((c) => c.title);
    const until = Date.now() + PATIENCE;
    while (!seen().includes('filed on one') && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(seen(), ['filed on one']);
    assert.equal(git(two.dir, 'status', '--porcelain'), '');
  } finally {
    server.close();
  }
}));

test('a background sync of the hub that hangs is stopped after its time limit: the board stands unsynced with why, nothing it started runs on, and the next period carries the board again', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const pids = path.join(e.base, 'ssh-pids');
  const ssh = script(e, 'ssh.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`);
  const url = git(two.dir, 'remote', 'get-url', 'origin');
  git(two.dir, 'remote', 'set-url', 'origin', 'ssh://nowhere.invalid/repo.git');
  git(two.dir, 'config', 'core.sshCommand', ssh);
  e.ok(['hub', 'find', 'add', path.join(e.base, 'two', 'Workspace', 'Topics', '*')], { cwd: e.base, env: ENV });
  let limit = 2000;
  const { server } = makeHub({ env: e.env(ENV), syncEvery: 300, syncLimit: () => limit });
  const wait = async (ok) => {
    const until = Date.now() + PATIENCE;
    while (!ok() && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    return ok();
  };
  try {
    // a busy machine may not start git's ssh within the time limit: the limit grows until ssh runs when it strikes
    for (;;) {
      const stopped = new RegExp(`^record unsynced since \\S+: the sync gave no answer within ${limit / 1000} s and was stopped`, 'm');
      assert.ok(await wait(() => stopped.test(two.m.ok(['next']))), 'the hung sync shows on the board');
      if (fs.existsSync(pids) || limit >= PATIENCE) break;
      limit *= 2;
    }
    const alive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const started = fs.readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number);
    assert.ok(started.length >= 1);
    assert.ok(await wait(() => !started.some(alive)), 'nothing the stopped sync started runs on');

    limit = PATIENCE;
    git(two.dir, 'remote', 'set-url', 'origin', url);
    one.m.ok(['add', 'filed on one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
    one.m.ok(['sync']);
    const seen = () => two.m.json(['list', 'cards']).cards.map((c) => c.title);
    assert.ok(await wait(() => seen().includes('filed on one')), 'the next period carries the board');
    assert.ok(await wait(() => !/record unsynced/.test(two.m.ok(['next']))));
  } finally {
    server.close();
  }
}));
