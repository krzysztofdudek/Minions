import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, BIN, PATIENCE, jsonWhenWhole } from './helpers.mjs';

const TOKEN = 'tok-3f9c1e7a5b';

test('the file an agent is started from holds only what the tool sets, the agent inherits the rest, and only the owner can read them', withEnv({}, async (e) => {
  const seen = path.join(e.base, 'seen.json');
  const worker = script(e, 'worker.mjs', `import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'agents');
const spec = fs.readFileSync(path.join(dir, 'A1.json'), 'utf8');
const mode = (p) => fs.statSync(p).mode & 0o777;
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ spec, token: process.env.MINIONS_TEST_TOKEN ?? null, by: process.env.MINIONS_BY, path: process.env.PATH, fileMode: mode(path.join(dir, 'A1.json')), dirMode: mode(dir) }));
`);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once'], { env: { MINIONS_TEST_TOKEN: TOKEN } });
  const got = await jsonWhenWhole(seen, 'the worker did not start');
  await untilAgentsEnd(e);
  assert.equal(got.token, TOKEN, 'the agent inherits the environment');
  assert.equal(got.by, 'w1');
  assert.equal(got.path.split(path.delimiter)[0], BIN);
  assert.ok(!got.spec.includes(TOKEN), 'the file does not hold the inherited environment');
  const spec = JSON.parse(got.spec);
  assert.deepEqual(Object.keys(spec.set).sort(), ['MINIONS_AGENT', 'MINIONS_BY', 'MINIONS_ROOT']);
  assert.equal(spec.env, undefined);
  if (process.platform !== 'win32') {
    assert.equal(got.fileMode, 0o600);
    assert.equal(got.dirMode, 0o700);
  }
}));

const oldFile = (spec) => JSON.stringify({ ...spec, set: undefined, env: { MINIONS_TEST_TOKEN: TOKEN } });

async function until(done, what) {
  const end = Date.now() + PATIENCE;
  while (!done()) {
    if (Date.now() > end) throw new Error(what);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Windows cannot remove a folder while a running process holds one of its files open: wait for every agent the test started to end first.
async function untilAgentsEnd(e) {
  for (const start of e.events().filter((x) => x.do === 'agent.start')) {
    await until(() => {
      try { process.kill(start.pid, 0); return false; } catch { return true; }
    }, `the agent ${start.no} did not end`);
  }
}

test('a start file an older version left is removed once its agent is no longer running, and the end keeps its usage', withEnv({}, async (e) => {
  const started = path.join(e.base, 'started');
  const go = path.join(e.base, 'go');
  const worker = script(e, 'worker.mjs', `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(started)}, 'x');
const end = Date.now() + ${PATIENCE};
while (!fs.existsSync(${JSON.stringify(go)}) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
console.log(JSON.stringify({ usage: { input_tokens: 10, output_tokens: 3 } }));
`);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'runner.worker.usage', 'claude-json', '--words', 'count']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  await until(() => fs.existsSync(started), 'the worker did not start');

  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  const file = path.join(agents, 'A1.json');
  const left = path.join(agents, 'A7.json');
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, oldFile(spec));
  fs.writeFileSync(left, oldFile(spec));
  e.ok(['next']);
  assert.ok(fs.existsSync(file), 'the file of a running agent stays');
  assert.ok(!fs.existsSync(left), 'the file of no running agent is removed');

  fs.writeFileSync(go, 'x');
  const pid = e.events().find((x) => x.do === 'agent.start').pid;
  await until(() => {
    try { process.kill(pid, 0); return false; } catch { return true; }
  }, 'the worker did not end');
  assert.ok(!e.events().some((x) => x.do === 'agent.end'), 'the end is not recorded yet');
  e.ok(['next']);
  assert.ok(!fs.existsSync(file), 'the file of an ended agent is removed with the engine not run');

  e.ok(['_engine', '--once']);
  const ended = e.events().find((x) => x.do === 'agent.end');
  assert.equal(ended.state, 'done');
  assert.equal(ended.usage.input, 10);
  assert.equal(ended.usage.output, 3);
  await untilAgentsEnd(e);
}));
