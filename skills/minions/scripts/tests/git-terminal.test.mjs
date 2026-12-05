import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { withEnv, script, git, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const LIB = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'git.mjs')).href;
const skip = process.platform === 'win32' || spawnSync('sh', ['-c', 'command -v script']).status !== 0;
const quoted = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

function onTerminal(argv, cwd) {
  const args = process.platform === 'linux' ? ['-qec', argv.map(quoted).join(' '), '/dev/null'] : ['-q', '/dev/null', ...argv];
  const r = spawnSync('script', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
}

function remoteCall(e, sshCode, timeout) {
  spawnSync('git', ['remote', 'remove', 'origin'], { cwd: e.dir, stdio: 'ignore' });
  git(e.dir, 'remote', 'add', 'origin', 'ssh://nowhere.invalid/repo.git');
  git(e.dir, 'config', 'core.sshCommand', script(e, 'ssh.mjs', sshCode));
  const result = path.join(e.base, 'result.json');
  const call = path.join(e.base, 'scripts', 'call.mjs');
  fs.writeFileSync(call, `import fs from 'node:fs';
import { git } from ${JSON.stringify(LIB)};
const r = git(${JSON.stringify(e.dir)}, ['ls-remote', 'origin'], { allowFail: true, timeout: ${timeout} });
fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify(r));
`);
  onTerminal([process.execPath, call], e.dir);
  return JSON.parse(fs.readFileSync(result, 'utf8'));
}

test('git: a call with a time limit made on a terminal can ask on that terminal', { skip }, withEnv({}, (e) => {
  const seen = path.join(e.base, 'terminal');
  const r = remoteCall(e, `import fs from 'node:fs';
let said = 'reached';
try { fs.closeSync(fs.openSync('/dev/tty', 'r+')); } catch (err) { said = err.code; }
fs.writeFileSync(${JSON.stringify(seen)}, said);
process.exit(1);
`, 60000);
  assert.equal(fs.readFileSync(seen, 'utf8'), 'reached');
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, false);
  assert.match(r.err, /Could not read from remote repository/);
}));

test('git: a call on a terminal that runs past its time limit leaves nothing it started running', { skip }, withEnv({}, (e) => {
  const pids = path.join(e.base, 'pids');
  const ssh = `import fs from 'node:fs';
import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
fs.writeFileSync(${JSON.stringify(pids)} + '.tmp', process.pid + ' ' + child.pid);
fs.renameSync(${JSON.stringify(pids)} + '.tmp', ${JSON.stringify(pids)});
setInterval(() => {}, 1000);
`;
  // a busy machine may not start the stand-in ssh within the limit: the limit grows until the stand-in is running when it strikes
  let limit = 3000;
  let r;
  for (;;) {
    fs.rmSync(pids, { force: true });
    r = remoteCall(e, ssh, limit);
    if (fs.existsSync(pids) || limit >= PATIENCE) break;
    limit *= 2;
  }
  assert.equal(r.timedOut, true);
  assert.equal(r.err, `no answer within ${limit / 1000} s`);
  const started = fs.readFileSync(pids, 'utf8').split(' ').map(Number);
  assert.equal(started.length, 2);
  assert.deepEqual(started.filter((pid) => pidAlive(pid)), []);
}));
