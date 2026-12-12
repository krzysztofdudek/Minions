import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, until, track, probeScript, SCRIPT } from './helpers.mjs';

// the probe proves the card's fault: it waits here, so the add can be stopped while the probe runs
test('an add --probe stopped while its probe runs files no card, and an add that ends files its card with the probe attached', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const started = path.join(e.dir, 'probe-started');
  const probe = probeScript(e, 'probe.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(started)}, '');\nsetTimeout(() => process.exit(1), 4000);\n`);
  const add = track(spawn(process.execPath, [SCRIPT, 'add', 'the page breaks', '--plain', 'The page breaks.', '--c', '[run] green', '--probe', probe, '--words', 'w'], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  const gone = new Promise((r) => add.once('exit', r));
  await until('the probe is running', () => fs.existsSync(started));
  add.kill('SIGKILL');
  await gone;
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0, 'the stopped add files no card');
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0, 'the stopped add files no probe');

  e.ok(['add', 'the page breaks', '--plain', 'The page breaks.', '--c', '[run] green', '--probe', 'sh -c "exit 1"', '--words', 'w']);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 1);
  assert.match(e.ok(['show', '1']), /probe P1/);
}));
