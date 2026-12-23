import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, until, PATIENCE } from '../board.mjs';
import { setup, settle } from '../engine-kit.mjs';
import { card } from '../engine-tree-kit.mjs';
import { engineLoop } from '../../lib/engine.mjs';
import { fakeGh, bareRemote } from '../push-kit.mjs';

async function landCard(e, title, env) {
  card(e, title, '[see] it works', ['--area', 'a']);
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, /dispatched/);
  await settle(e);
  return e.ok(['_engine', '--once'], { env });
}

const numbers = (e) => e.json(['list', 'batches']).batches.map((x) => Number(x.label.slice(1)));
const lands = (e) => numbers(e).filter((no) => e.json(['show', `B${no}`]).landed);
test('push: the first of two batches that land in one pass is on the branch before the landing check of the second starts', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  const groupChecked = path.join(e.base, 'group-checked');
  const started = path.join(e.base, 'second-check-started');
  const release = path.join(e.base, 'second-check-release');
  const hold = script(e, 'hold.mjs', `import fs from 'node:fs';
const both = fs.existsSync('work-B1.txt') && fs.existsSync('work-B2.txt');
if (!both) process.exit(0);
if (!fs.existsSync(${JSON.stringify(groupChecked)})) {
  fs.writeFileSync(${JSON.stringify(groupChecked)}, '');
  process.exit(1);
}
fs.writeFileSync(${JSON.stringify(started)}, '');
const patience = Date.now() + ${PATIENCE};
while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));
process.exit(fs.existsSync(${JSON.stringify(release)}) ? 0 : 1);
`);
  e.ok(['set', 'checks.hold.cmd', hold, '--words', 'hold the landing check']);
  e.ok(['set', 'land.check', 'hold', '--words', 'the landing check waits for the test']);
  e.ok(['set', 'land.auto', 'false', '--words', 'the worker only reports; the engine lands it']);
  card(e, 'make it', '[see] it works', ['--area', 'a']);
  card(e, 'make more', '[see] it works', ['--area', 'b']);
  e.ok(['_engine', '--once'], { env: gh.env });
  await settle(e);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['reported', 'reported']);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'land.auto', 'true', '--words', 'the engine lands it']);
  const ac = new AbortController();
  const savedPath = process.env.PATH;
  process.env.PATH = gh.env.PATH;
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    await until('the landing check of the second batch starts', () => fs.existsSync(started));
    assert.equal(lands(e).length, 1, 'the first batch has landed');
    assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'the first landing is on the branch before the second check starts');
    fs.writeFileSync(release, '');
    await until('the second landing is on the branch', () => lands(e).length === 2 && remote.at('next') === git(e.dir, 'rev-parse', 'HEAD'));
  } finally {
    fs.writeFileSync(release, '');
    ac.abort();
    await loop;
    process.env.PATH = savedPath;
  }
  await settle(e);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'), 'the second landing is on the branch too');
}));

test('push: a hub that restarts right after a landing pushes that tip before the next landing check starts', withEnv({}, async (e) => {
  setup(e);
  const remote = bareRemote(e);
  const gh = fakeGh(e, 'none');
  e.ok(['set', 'push.branch', 'none', '--words', 'nothing is pushed before the restart']);
  await landCard(e, 'make it', gh.env);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const one = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(remote.at('next'), null);
  const started = path.join(e.base, 'check-started');
  const release = path.join(e.base, 'check-release');
  const hold = script(e, 'hold.mjs', `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(started)}, '');
const patience = Date.now() + ${PATIENCE};
while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));
process.exit(fs.existsSync(${JSON.stringify(release)}) ? 0 : 1);
`);
  e.ok(['set', 'checks.hold.cmd', hold, '--words', 'hold the landing check']);
  e.ok(['set', 'land.check', 'hold', '--words', 'the landing check waits for the test']);
  e.ok(['set', 'land.auto', 'false', '--words', 'the worker only reports; the engine lands it']);
  card(e, 'make more', '[see] it works', ['--area', 'b']);
  e.ok(['_engine', '--once'], { env: gh.env });
  await settle(e);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'land.auto', 'true', '--words', 'the engine lands it']);
  const ac = new AbortController();
  const savedPath = process.env.PATH;
  process.env.PATH = gh.env.PATH;
  const loop = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    await until('the landing check of the second batch starts', () => fs.existsSync(started));
    assert.equal(remote.at('next'), one, 'the tip the earlier run landed is on the branch before the next check starts');
    fs.writeFileSync(release, '');
    await until('the second landing is on the branch', () => lands(e).length === 2 && remote.at('next') === git(e.dir, 'rev-parse', 'HEAD'));
  } finally {
    fs.writeFileSync(release, '');
    ac.abort();
    await loop;
    process.env.PATH = savedPath;
  }
  await settle(e);
  assert.equal(remote.at('next'), git(e.dir, 'rev-parse', 'HEAD'));
}));
