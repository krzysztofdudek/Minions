import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, pidsWhenWhole, script, until } from '../board.mjs';
import { engineDriver } from '../../lib/engine.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { ENV, world } from '../sync-kit.mjs';
import { TAG, driven, slowPush } from '../hub-programs-kit.mjs';

test('hub --status answers and the other boards go on while the engine of one board is in a slow step and the sync of another waits for its remote, each in a process of its own', withEnv({ git: false }, async (e) => {
  const slow = driven(e, 'slow');
  const quick = driven(e, 'quick');
  const push = slowPush(e, slow);
  const { two } = world(e);
  const ssh = path.join(e.base, 'ssh-pids');
  git(two.dir, 'remote', 'set-url', 'origin', 'ssh://nowhere.invalid/repo.git');
  git(two.dir, 'config', 'core.sshCommand', script(e, 'ssh.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ssh)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`));
  const h = home(e, 'machine', { hub: { find: [path.join(e.base, 'boards', '*'), path.join(e.base, 'two', 'Workspace', 'Topics', '*')] } });
  e.card('the slow work', '[see] it is there', TAG, slow.at);
  const hub = await startHub(e, h, ['--sync-every', '1'], { env: ENV });
  let hung = [];
  try {
    await push.begun();
    hung = await pidsWhenWhole(ssh);
    const no = e.card('the quick work', '[see] it is there', TAG, quick.at);
    await until('the quick board lands its card meanwhile', () => e.json(['show', String(no)], quick.at).column === 'checking');

    const status = e.ok(['hub', '--status'], { cwd: e.base, env: { MINIONS_HOME: h } });
    assert.match(status, /^holds 3 boards, drives 2 · /m);
    for (const name of ['slow', 'quick']) assert.match(status, new RegExp(`^- ${name}: driven by this hub · `, 'm'));
    const engines = [slow, quick].map(({ dir }) => engineDriver(dir));
    assert.deepEqual(engines.map((d) => d.parent), [hub.child.pid, hub.child.pid]);
    assert.equal(new Set([hub.child.pid, ...engines.map((d) => d.pid)]).size, 3, 'the hub and each engine are processes of their own');
    assert.equal((await fetch(new URL('/ping', hub.url))).status, 200, 'the hub itself answers');
    assert.ok(hung.every(pidAlive), 'the sync still waits for its remote');
    assert.equal(git(path.join(e.base, 'pushed.git'), 'branch', '--list', 'next'), '', 'the slow board is still in its step');
  } finally {
    push.go();
    git(two.dir, 'config', '--unset', 'core.sshCommand');
    git(two.dir, 'remote', 'remove', 'origin');
    await stopHub(e, h, hub.child);
    for (const pid of hung) if (pidAlive(pid)) process.kill(pid, 'SIGKILL');
  }
}));
