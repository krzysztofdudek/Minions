import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, until, withEnv } from '../board.mjs';
import { engineDriver } from '../../lib/engine.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { driven } from '../hub-programs-kit.mjs';

test('the hub goes on when it cannot write the file of an engine it starts, says so, and drives its other boards', withEnv({ git: false }, async (e) => {
  const boards = ['one', 'two'].map((name) => driven(e, name));
  const h = home(e, 'machine', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  // a file where the folder of those files belongs, so that no write into it goes through
  fs.writeFileSync(path.join(h, 'hub-started'), '');
  const hub = await startHub(e, h);
  try {
    await until(() => `both boards are driven\n${hub.out()}${hub.err()}`, () => boards.every(({ dir }) => engineDriver(dir)?.parent === hub.child.pid));
    for (const { dir } of boards) assert.match(hub.out(), new RegExp(`^\\S+ ${path.basename(dir)}: the hub goes on, but hub --stop cannot wait for the process ${engineDriver(dir).pid} it started here: \\S`, 'm'));
    assert.equal(hub.child.exitCode, null, 'the hub runs');
    assert.match(e.ok(['hub', '--status'], { cwd: e.base, env: { MINIONS_HOME: h } }), /^holds 2 boards, drives 2 · /m);
  } finally {
    await stopHub(e, h, hub.child);
    await until('the engines end by themselves', () => boards.every(({ dir }) => !engineDriver(dir)));
  }
}));

test('the hub answers while a git it started for a board does not return, and drives the board once it does', { skip: process.platform === 'win32' && 'the stand-in for git is a shell script' }, withEnv({ git: false }, async (e) => {
  const { dir } = driven(e, 'one');
  const h = home(e, 'machine', { hub: { find: [dir] } });
  const at = (name) => path.join(e.base, name);
  // the git on the PATH may be a wrapper that looks for the next git there, which would be the stand-in again
  const real = path.join(git(dir, '--exec-path').trim(), 'git');
  fs.mkdirSync(at('slow'));
  fs.writeFileSync(at('slow/git'), `#!/bin/sh\ncase "$PWD" in */boards/*) : > "${at('asked')}"; while [ ! -f "${at('go')}" ]; do sleep 0.05; done ;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const hub = await startHub(e, h, [], { env: { PATH: [at('slow'), e.env().PATH].join(path.delimiter) } });
  try {
    await until('the hub asks git about the board', () => fs.existsSync(at('asked')));
    const answers = [];
    for (const p of ['/ping', '/']) answers.push((await fetch(new URL(p, hub.url))).status);
    assert.deepEqual(answers, [200, 404]);
    assert.equal(engineDriver(dir), null, 'git has not answered yet');
    fs.writeFileSync(at('go'), '');
    await until(() => `the hub drives the board\n${hub.out()}${hub.err()}`, () => engineDriver(dir)?.parent === hub.child.pid);
  } finally {
    fs.writeFileSync(at('go'), '');
    await stopHub(e, h, hub.child);
  }
}));
