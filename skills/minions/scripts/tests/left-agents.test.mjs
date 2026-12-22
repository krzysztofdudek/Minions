import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv, linkTool, askTheRealDocker } from './helpers.mjs';
import { containerStandIns } from './container-stand-ins.mjs';
import { pidAlive } from '../lib/util.mjs';
import { killTree } from '../lib/runs.mjs';

askTheRealDocker();

const SCRIPTS = path.resolve(path.dirname(SCRIPT), '..', '..', '..', 'scripts');

function standIn(dir, name, code) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${code}\n`, { mode: 0o755 });
}

const leftovers = (inside) => withEnv({ git: false }, (e) => {
  fs.mkdirSync(path.join(e.dir, 'scripts'));
  fs.mkdirSync(path.join(e.dir, '.devcontainer'));
  fs.writeFileSync(path.join(e.dir, '.devcontainer', 'Dockerfile'), 'FROM registry.example/base:1\n');
  for (const f of ['test.sh', 'left-agents.mjs']) fs.copyFileSync(path.join(SCRIPTS, f), path.join(e.dir, 'scripts', f));
  linkTool(e.dir);
  const bin = path.join(e.base, 'stand-ins');
  const outside = path.join(e.base, 'outside');
  if (inside) {
    standIn(bin, 'devcontainer', `echo "devcontainer $*" >> ${JSON.stringify(outside)}; exit 1`);
    // inside, docker is the dev container's own: asked only what it holds, never the machine's questions
    standIn(bin, 'docker', `case "$1 $2" in "info "|"ps -a"|"images -a") exit 0 ;; esac; echo "docker $*" >> ${JSON.stringify(outside)}; exit 1`);
  }
  const PATH = inside ? [bin, process.env.PATH].join(path.delimiter) : containerStandIns(path.join(e.base, 'containers')).PATH;
  const pidsFile = path.join(e.base, 'pids');
  const pids = () => (fs.existsSync(pidsFile) ? fs.readFileSync(pidsFile, 'utf8').trim().split('\n').map(Number) : []);
  fs.writeFileSync(path.join(e.base, 'idle.mjs'), 'setInterval(() => {}, 1000);\n');
  const suite = (name, code) => {
    fs.writeFileSync(path.join(e.dir, name), code);
    const env = e.env({ PATH, NODE_TEST_CONTEXT: undefined, MINIONS_DEV_CONTAINER: inside ? '1' : undefined });
    const r = spawnSync('sh', [path.join(e.dir, 'scripts', 'test.sh'), name], { encoding: 'utf8', env });
    return { code: r.status, all: r.stdout + r.stderr };
  };
  const leave = (args, env) => `{
  const child = spawn(process.execPath, [${JSON.stringify(path.join(e.base, 'idle.mjs'))}, ...${JSON.stringify(args)}], { detached: true, stdio: 'ignore', env: { ...process.env, ...${JSON.stringify(env)} } });
  child.unref();
  fs.appendFileSync(${JSON.stringify(pidsFile)}, child.pid + '\\n');
}
`;
  try {
    const left = suite('leaves.test.mjs', `import fs from 'node:fs';\nimport { spawn } from 'node:child_process';\n${leave(['_exec', 'A2'], {})}${leave(['a worker whose wrapper is gone'], { MINIONS_AGENT: 'x-A2' })}${leave(['_engine', '--once'], {})}${leave(['minions.mjs', 'serve'], {})}`);
    assert.equal(pids().length, 4, left.all);
    assert.equal(left.code, 1, left.all);
    assert.match(left.all, /^engines or servers started by this run are still alive in the dev container:$/m);
    assert.match(left.all, new RegExp(`^${pids()[2]} .*idle\\.mjs _engine --once$`, 'm'));
    assert.match(left.all, new RegExp(`^${pids()[3]} .*idle\\.mjs minions\\.mjs serve$`, 'm'));
    const [, listed] = left.all.split('agents started by this run are still alive in the dev container:\n');
    assert.ok(listed, left.all);
    assert.match(listed, new RegExp(`^${pids()[0]} .*idle\\.mjs _exec A2$`, 'm'));
    assert.match(listed, new RegExp(`^${pids()[1]} .*idle\\.mjs a worker whose wrapper is gone$`, 'm'));

    const next = suite('clean.test.mjs', '');
    assert.ok(pids().every(pidAlive), 'the processes of the earlier run still run');
    assert.equal(next.code, 0, next.all);
    assert.doesNotMatch(next.all, /still alive/);
    assert.equal(fs.existsSync(outside) ? fs.readFileSync(outside, 'utf8') : '', '');
  } finally {
    for (const pid of pids()) killTree(pid);
  }
});

const LINUX = process.platform !== 'linux' && 'reads /proc, as in the dev container';

test('scripts/test.sh: a process the run leaves alive turns it red and is listed; one an earlier run left does not', { skip: LINUX }, leftovers(false));

test('scripts/test.sh inside the dev container runs the suite there, without devcontainer or the machine\'s docker, and still turns red on a process the run leaves alive', { skip: LINUX }, leftovers(true));
