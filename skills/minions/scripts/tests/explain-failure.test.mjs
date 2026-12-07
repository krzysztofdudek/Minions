import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure } from './helpers.mjs';

test('a failing check ends its message with the logs of its runs and agents and the engine state', async () => {
  const check = withEnv({}, explainFailure(async (e) => {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'runs'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'runs', 'R7.log'), 'the probe said no\n');
    assert.equal(1, 2, 'the check failed');
  }));
  await assert.rejects(check(), (err) => {
    assert.match(err.message, /^the check failed/);
    assert.match(err.message, /--- runs\/R7\.log\nthe probe said no/);
    assert.match(err.message, /--- minions board --json/);
    return true;
  });
});

test('a passing check is not changed by the explanation', async () => {
  let seen = null;
  await withEnv({}, explainFailure((e) => {
    seen = e.dir;
  }))();
  assert.ok(seen);
});
