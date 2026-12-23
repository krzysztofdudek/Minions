import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from '../board.mjs';
import { pidAlive } from '../../lib/util.mjs';

const LINUX = process.platform === 'linux';

// starts a process in a group of its own, writes its pid into the file it is given, and ends by itself
const LEAVES = `import fs from 'node:fs';
import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' });
child.unref();
fs.writeFileSync(process.argv[2], String(child.pid));
process.exit(Number(process.argv[3]));
`;

function left(file) {
  const pid = Number(fs.readFileSync(file, 'utf8'));
  assert.ok(pid > 0);
  const alive = pidAlive(pid);
  if (alive) process.kill(pid, 'SIGKILL');
  return alive;
}

function runningWith(token) {
  return fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map(Number).filter((pid) => {
    try {
      return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').includes(token);
    } catch {
      return false;
    }
  });
}

test('a check that ends by itself and leaves a process in a group of its own has that process stopped with its run', { skip: !LINUX }, withEnv({}, (e) => {
  const pid = path.join(e.base, 'pid');
  e.board('g');
  e.ok(['set', 'checks.fast.cmd', `${script(e, 'leaves.mjs', LEAVES)} "${pid}" 0`, '--words', 'w']);
  e.ok(['run', 'fast']);
  assert.equal(left(pid), false);
}));

test('a command that shows a defect on the machine itself and leaves a process in a group of its own has that process stopped with its run', { skip: !LINUX }, withEnv({}, (e) => {
  const token = `left-by-${path.basename(e.base)}`;
  const shows = `node -e "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '${token}'], { detached: true, stdio: 'ignore' }); c.unref(); process.exit(c.pid ? 1 : 2)"`;
  e.board('g');
  const leaf = e.leaf('search', '[see] it finds');
  e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--probe', shows, '--words', 'mend it']);
  const still = runningWith(token);
  for (const pid of still) process.kill(pid, 'SIGKILL');
  assert.deepEqual(still, []);
}));
