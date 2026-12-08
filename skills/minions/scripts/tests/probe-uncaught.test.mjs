import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript } from './helpers.mjs';

const setup = (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box', '--words', 'w']);
};

test('a probe that stops on an error it does not catch shows nothing: it is refused, and a card filed with it is filed without it', withEnv({}, (e) => {
  setup(e);
  const throws = probeScript(e, 'throws.mjs', "throw new Error('the setup broke');\n");
  const r = e.run(['probe', '1', throws]);
  assert.equal(r.code, 1);
  assert.match(r.err, /the probe shows nothing \(R\d+\): it stops on an error it does not catch: only a probe's own exit 1 shows its fault, and an error it does not catch says it could not run; nothing is recorded/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const filed = e.ok(['add', 'the list jumps', '--kind', 'defect', '--c', '[see] the list', '--probe', throws, '--words', 'w']);
  assert.match(filed, /the probe shows nothing \(R\d+\): it stops on an error it does not catch: .*; card 2 filed without it/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));

test('a probe that exits 1 on its own word shows its fault, though a process it started printed an error it did not catch', withEnv({}, (e) => {
  setup(e);
  const child = "throw new Error('a process it started broke');";
  const own = probeScript(e, 'own-word.mjs', `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' });\nconsole.log('the fault is here');\nprocess.exit(1);\n`);
  assert.match(e.ok(['probe', '1', own]), /^P1 guards card 1: red now \(R\d+, exit 1\)$/m);
}));
