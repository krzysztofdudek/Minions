import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withEnv, script } from './helpers.mjs';
import { HEAD, WORKER, setup, tick, of, settle, runner } from './engine-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';

// a stand-in for the T3 runner: after its work it prints the JSON its "thread start --json" prints, with the thread it ran in
const T3_WORKER = `${WORKER}console.log(JSON.stringify({ threadId: 'th-B1', runId: 'ru-1', status: 'completed', reply: 'reported', error: null }));\n`;
const T3_LEAD = `${HEAD}console.log(JSON.stringify({ threadId: 'th-' + label, runId: 'ru-2', status: 'completed', reply: 'closed', error: null }));\nm('drop', '2', '--why', 'not worth doing');\nm('lead', label, '--note', 'dropped it');\n`;

// the settle command of a runner with {thread}: it records the thread it was given
function settleTo(e) {
  const file = `${e.base}/settled.txt`;
  const code = `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(file)}, process.argv[2] + '\\n');\n`;
  e.ok(['set', 'runner.worker.settle', `${script(e, 'settle.mjs', code)} {thread}`, '--words', 'use the script']);
  e.ok(['set', 'runner.lead.settle', `${script(e, 'settle-lead.mjs', code)} {thread}`, '--words', 'use the script']);
  return file;
}

const settled = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);

test('the thread of a worker is settled once its batch lands, with the thread its runner printed', withEnv({}, async (e) => {
  setup(e, { worker: T3_WORKER });
  const file = settleTo(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.deepEqual(settled(file), [], 'reported is not landed');
  for (let i = 0; i < 5 && !settled(file).length; i++) tick(e);
  assert.equal(of(e, 'batch.land').length, 1);
  assert.deepEqual(settled(file), ['th-B1']);
  assert.deepEqual(of(e, 'agent.settle').map((x) => [x.thread, x.ok]), [['th-B1', true]]);
  tick(e);
  assert.deepEqual(settled(file), ['th-B1'], 'a thread is settled once');
}));

test('the thread of a worker whose agent failed stays active', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}console.log(JSON.stringify({ threadId: 'th-' + label, runId: 'ru-3', status: 'failed', reply: null, error: 'the provider refused' }));\nprocess.exit(1);\n` });
  const file = settleTo(e);
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  for (let i = 0; i < 3; i++) tick(e);
  assert.equal(of(e, 'agent.end')[0].state, 'failed');
  assert.deepEqual(settled(file), []);
  assert.deepEqual(of(e, 'agent.settle'), []);
}));

test('the thread of a lead is settled once its call is closed', withEnv({}, async (e) => {
  setup(e, { worker: WORKER });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', T3_LEAD), '--words', 'use the script']);
  const file = settleTo(e);
  e.ok(['add', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  assert.match(tick(e), /L1 ideas\n/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  tick(e);
  assert.deepEqual(settled(file), ['th-L1']);
}));

test('a runner with no settle command settles nothing', withEnv({}, async (e) => {
  setup(e, { worker: T3_WORKER });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  for (let i = 0; i < 5 && of(e, 'batch.land').length === 0; i++) tick(e);
  assert.equal(of(e, 'batch.land').length, 1);
  tick(e);
  assert.deepEqual(of(e, 'agent.settle'), []);
}));

test('no runner preset sets a settle command: a settle command is set by hand, and a preset that settles none clears it', withEnv({}, (e) => {
  for (const name of Object.keys(PRESETS)) assert.equal(PRESETS[name].settle, undefined, name);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['runner', 'preset', 't3', '--words', 'use the tool']);
  assert.ok(!e.json(['config'])['runner.worker.settle']);
  e.ok(['set', 'runner.worker.settle', 'node x {thread}', '--words', 'use the tool']);
  assert.equal(e.json(['config'])['runner.worker.settle'], 'node x {thread}');
  e.ok(['runner', 'preset', 'claude', '--words', 'use the claude runner']);
  assert.ok(!e.json(['config'])['runner.worker.settle']);
}));
