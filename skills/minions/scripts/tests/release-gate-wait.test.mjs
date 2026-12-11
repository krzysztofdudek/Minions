import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { HEAD, setup, runner, tick, of, settle } from './engine-kit.mjs';

const QUIET = `${HEAD}process.exit(0);\n`;
const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
const add = (e, title, ...more) => e.ok(['add', '--tag', 'feature:work', title, '--words', 'w', ...more]).match(/^(\d+)/m)[1];
const waitCalls = (e) => of(e, 'lead.open').filter((l) => l.situation === 'wait');

async function rounds(e, n) {
  for (let i = 0; i < n; i++) {
    tick(e);
    await settle(e);
  }
}

test('a landed card whose probe runs only at the release gate waits for that gate: it is shown so, no lead is raised for it, and no question goes to the owner', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'probes.when', 'release', '--words', 'the standing probes run only at a release']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', QUIET), '--words', 'use the script']);
  e.ok(['set', 'wait.limit', '0', '--words', 'a wait counts at once']);
  const no = add(e, 'one', '--c', '[run] it works');
  await rounds(e, 3);
  assert.equal(e.json(['show', no]).column, 'done', 'the card lands and its check passes');
  e.ok(['probe', no, has('released.txt')]);
  assert.equal(e.json(['show', no]).column, 'checking', 'its standing probe has not passed since it landed');
  await rounds(e, 6);
  assert.deepEqual(waitCalls(e), [], 'no lead is raised for the card');
  assert.equal(of(e, 'question').length, 0, 'the owner is asked nothing');
  assert.match(e.ok(['show', no]), /^held by: the release gate, which runs P1$/m);
  assert.match(e.ok(['board']), new RegExp(`^.*\\b${no}\\b.*\\(waits for the release gate\\)$`, 'm'));
}));

test('a card that waits for the owner\'s tick and a release probe is held by the owner, with the probe shown as waiting for the release gate and no wait lead raised', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'probes.when', 'release', '--words', 'the standing probes run only at a release']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', QUIET), '--words', 'use the script']);
  e.ok(['set', 'wait.limit', '0', '--words', 'a wait counts at once']);
  const no = add(e, 'one', '--c', '[owner] it feels right');
  e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
  e.ok(['probe', no, has('released.txt')]);
  assert.equal(e.json(['show', no]).column, 'checking', 'his tick and its standing probe are both open');
  assert.match(e.ok(['show', no]), /^held by: the owner, whose tick it waits for$/m);
  assert.match(e.ok(['board']), new RegExp(`^.*\\b${no}\\b.*\\(waits for the release gate\\)$`, 'm'));
  await rounds(e, 6);
  assert.deepEqual(waitCalls(e), [], 'no wait lead is raised for the card');
  assert.doesNotMatch(e.ok(['show', no]), /^held by: nobody/m, 'something still holds it after several rounds');
}));
