import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { withEnv, probeScript } from '../board.mjs';

// the Windows runners of the suite may not have python3 under that name
const PYTHON = spawnSync('python3', ['-c', 'pass']).status === 0;

const python = (code) => `python3 -c "import base64; exec(base64.b64decode('${Buffer.from(code).toString('base64')}').decode())"`;

const setup = (e) => {
  e.board('the goal', e.passing('node -e 0'));
  return String(e.card('the search box jumps', '[see] the search box', ['--words', 'w']));
};

test('a probe that stops on an error it does not catch shows nothing: it is refused, and a card filed with it is filed without it', withEnv({}, (e) => {
  const no = setup(e);
  const throws = probeScript(e, 'throws.mjs', "throw new Error('the setup broke');\n");
  const r = e.run(['probe', no, throws]);
  assert.equal(r.code, 1);
  assert.match(r.err, /the probe shows nothing \(R\d+\): it stops on an error it does not catch: only a probe's own exit 1 shows its fault, and an error it does not catch says it could not run; nothing is recorded/);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
  const list = e.leaf('the list jumps', '[see] the list');
  const filed = e.ok(['add', '--under', `${list}.1`, '--kind', 'defect', '--test', 'the list, shown', '--probe', throws, '--words', 'w']);
  const [, card] = filed.match(/^(\d+) /m);
  assert.match(filed, new RegExp(`the probe shows nothing \\(R\\d+\\): it stops on an error it does not catch: .*; card ${card} filed without it`));
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
}));

test('a probe that exits 1 on its own word shows its fault, though a process it started printed an error it did not catch', withEnv({}, (e) => {
  const no = setup(e);
  const child = "throw new Error('a process it started broke');";
  const own = probeScript(e, 'own-word.mjs', `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' });\nconsole.log('the fault is here');\nprocess.exit(1);\n`);
  assert.match(e.ok(['probe', no, own]), new RegExp(`^P1 guards card ${no}: red now \\(R\\d+, exit 1\\)$`, 'm'));
}));

test('a probe that exits 1 on its own word right after the program it runs crashed with its output shown shows its fault', withEnv({}, (e) => {
  const no = setup(e);
  const program = "throw new Error('the program crashed on start');";
  const own = probeScript(e, 'program-crashes.mjs', `import { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, ['-e', ${JSON.stringify(program)}], { stdio: 'inherit' });\nprocess.exit(r.status === 0 ? 0 : 1);\n`);
  assert.match(e.ok(['probe', no, own]), new RegExp(`^P1 guards card ${no}: red now \\(R\\d+, exit 1\\)$`, 'm'));
}));

test('a probe that stops on a promise it does not catch shows nothing', withEnv({}, (e) => {
  const no = setup(e);
  const rejects = probeScript(e, 'rejects.mjs', "await Promise.reject(new Error('the setup broke'));\n");
  assert.match(e.run(['probe', no, rejects]).err, /the probe shows nothing \(R\d+\): it stops on an error it does not catch/);
}));

test('a Python probe that stops on an error it does not catch shows nothing', { skip: !PYTHON && 'python3 is not on this machine' }, withEnv({}, (e) => {
  const no = setup(e);
  const throws = python("raise RuntimeError('the setup broke')\n");
  assert.match(e.run(['probe', no, throws]).err, /the probe shows nothing \(R\d+\): it stops on an error it does not catch/);
}));

test('a Python probe that exits 1 on its own word after a program it started crashed shows its fault', { skip: !PYTHON && 'python3 is not on this machine' }, withEnv({}, (e) => {
  const no = setup(e);
  const own = python("import subprocess, sys\nsubprocess.run([sys.executable, '-c', \"raise RuntimeError('a process it started broke')\"])\nprint('the fault is here')\nsys.exit(1)\n");
  assert.match(e.ok(['probe', no, own]), new RegExp(`^P1 guards card ${no}: red now \\(R\\d+, exit 1\\)$`, 'm'));
}));

test('the program a probe runs gets the environment the probe was started with', withEnv({}, (e) => {
  const no = setup(e);
  const own = probeScript(e, 'env.mjs', "import { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, ['-p', 'JSON.stringify([process.env.NODE_OPTIONS ?? null, Object.keys(process.env).filter((k) => k.startsWith(\"MINIONS_UNCAUGHT\"))])'], { encoding: 'utf8' });\nconsole.log('SEEN ' + r.stdout.trim());\nprocess.exit(1);\n");
  e.ok(['probe', no, own]);
  const tail = e.thing(e.json(['list', 'runs']).runs.at(-1).label).tail;
  assert.equal(tail.match(/SEEN (.*)/)[1], JSON.stringify([process.env.NODE_OPTIONS ?? null, []]));
}));
