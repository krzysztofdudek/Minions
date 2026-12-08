import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure, Env } from './helpers.mjs';
import { stopsFile } from '../lib/runners.mjs';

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

test('a failing test names the stops its run made while it ran, and not the ones made before it', async () => {
  const run = process.env.SUITE_RUN;
  process.env.SUITE_RUN = `explain-${process.pid}-${Date.now()}`;
  const file = stopsFile();
  const stop = (at, why) => fs.appendFileSync(file, `${JSON.stringify({ minions: 'stop', agent: 'A1', part: 'wrapper', pid: 1, why, under: 'nothing runs under this number', at })}\n`);
  try {
    stop(new Date(Date.now() - 60000).toISOString(), 'an earlier stop');
    await assert.rejects(withEnv({}, () => {
      stop(new Date().toISOString(), 'a stop while it ran');
      assert.equal(1, 2, 'the check failed');
    })(), (err) => {
      assert.match(err.message, /^the check failed/);
      assert.match(err.message, /a stop while it ran/);
      assert.doesNotMatch(err.message, /an earlier stop/);
      return true;
    });
  } finally {
    if (run === undefined) delete process.env.SUITE_RUN;
    else process.env.SUITE_RUN = run;
    fs.rmSync(file, { force: true });
  }
});

test('a folder that cannot be removed ends the check with the logs of its runs and the end of its record', async () => {
  const e = new Env({ git: false });
  const events = path.join(e.dir, '.minions', 'events');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'runs'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'runs', 'R8.log'), 'the check was held\n');
  fs.mkdirSync(events, { recursive: true });
  fs.writeFileSync(path.join(events, 'a.jsonl'), '{"do":"run.end"}\n');
  const removal = fs.rmSync;
  fs.rmSync = () => {
    throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
  };
  try {
    await assert.rejects(e.cleanup(), (err) => {
      assert.match(err.message, /^EACCES: permission denied/);
      assert.match(err.message, /--- runs\/R8\.log\nthe check was held/);
      assert.match(err.message, /--- the record ends with\n\{"do":"run\.end"\}/);
      return true;
    });
  } finally {
    fs.rmSync = removal;
    fs.rmSync(e.base, { recursive: true, force: true });
  }
});
