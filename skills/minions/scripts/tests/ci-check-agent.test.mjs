import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

function board(e) {
  const ran = path.join(e.base, 'full-ran.txt');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'checks.full.cmd', script(e, 'full.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'ran\\n');\n`), '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  e.ok(['add', 'invoices show the tax', '--c', '[run] the tax is in the invoice', '--c', '[run:full] every test passes', '--words', 'w']);
  e.ok(['dispatch', '1']);
  return ran;
}

test('an agent\'s run full on a board where full is ci executes nothing and reports the last result; the worker brief names only the landing check', withEnv({}, async (e) => {
  const ran = board(e);
  const worker = e.json(['show', 'B1']).worker;
  assert.ok(worker, 'the batch has a worker');
  const as = { env: { MINIONS_BY: worker } };

  const first = e.ok(['run', 'full'], as);
  assert.match(first, /full reads the result of the CI, which runs it after a landing: nothing runs on this machine/);
  assert.match(first, /last result: none yet/);
  assert.equal(fs.existsSync(ran), false, 'the agent\'s run executed nothing');

  e.ok(['run', 'full']);
  assert.equal(fs.readFileSync(ran, 'utf8'), 'ran\n', 'the console still runs it');
  const again = e.ok(['run', 'full'], as);
  assert.match(again, /last result: R\d+ full green/);
  assert.equal(fs.readFileSync(ran, 'utf8'), 'ran\n', 'the agent\'s second run executed nothing either');
  assert.deepEqual(e.json(['run', 'full'], as).executed, false);

  const brief = e.ok(['brief', 'B1']);
  const checks = brief.split('## Checks\n')[1].split('\n\n')[0].split('\n');
  assert.deepEqual(checks.map((l) => l.split(':')[0]), ['fast'], 'the brief names the landing check and not the one the CI runs');
}));
