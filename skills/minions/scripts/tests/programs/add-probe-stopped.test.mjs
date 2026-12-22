import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, probeScript, SCRIPT } from '../board.mjs';

// the probe proves the card's fault: it waits here, so the add can be stopped while the probe runs
test('an add --probe stopped while its probe runs files no card, and an add that ends files its card with the probe attached', withEnv({}, async (e) => {
  e.board('the goal');
  const leaf = e.leaf('the page holds', '[run] green');
  const defect = ['add', '--kind', 'defect', '--under', `${leaf}.1`, '--words', 'w'];
  const cards = () => e.json(['list', 'cards', '--all']).cards.filter((c) => c.kind === 'defect');
  const probes = () => e.json(['list', 'probes']).probes;
  const started = path.join(e.dir, 'probe-started');
  const probe = probeScript(e, 'probe.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(started)}, '');\nsetTimeout(() => process.exit(1), 4000);\n`);
  const add = track(spawn(process.execPath, [SCRIPT, ...defect, '--probe', probe], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  const gone = new Promise((r) => add.once('exit', r));
  await until('the probe is running', () => fs.existsSync(started));
  add.kill('SIGKILL');
  await gone;
  assert.equal(cards().length, 0, 'the stopped add files no card');
  assert.equal(probes().length, 0, 'the stopped add files no probe');

  const no = e.ok([...defect, '--probe', 'sh -c "exit 1"']).match(/^(\d+) /m)[1];
  assert.equal(cards().length, 1);
  assert.equal(probes().length, 1);
  assert.match(e.ok(['show', no]), /probe P1/);
}));
