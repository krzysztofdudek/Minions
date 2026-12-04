import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, BIN } from './helpers.mjs';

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
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once'], { env: { MINIONS_TEST_TOKEN: TOKEN } });
  const end = Date.now() + 20000;
  while (!fs.existsSync(seen)) {
    if (Date.now() > end) throw new Error('the worker did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(got.token, TOKEN, 'the agent inherits the environment');
  assert.equal(got.by, 'w1');
  assert.equal(got.path.split(path.delimiter)[0], BIN);
  assert.ok(!got.spec.includes(TOKEN), 'the file does not hold the inherited environment');
  const spec = JSON.parse(got.spec);
  assert.deepEqual(Object.keys(spec.set).sort(), ['MINIONS_BY', 'MINIONS_ROOT']);
  assert.equal(spec.env, undefined);
  if (process.platform !== 'win32') {
    assert.equal(got.fileMode, 0o600);
    assert.equal(got.dirMode, 0o700);
  }
}));
