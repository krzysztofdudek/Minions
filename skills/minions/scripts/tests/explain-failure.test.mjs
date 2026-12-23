import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure, Env } from './helpers.mjs';
import { stopsFile } from '../lib/runners.mjs';
import { logPath } from '../lib/logs.mjs';

test('a failing check ends its message with the logs of its runs and agents and the engine state', async () => {
  const check = withEnv({}, explainFailure(async (e) => {
    e.ok(['init', 'g', '--words', 'go']);
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'runs'), { recursive: true });
    fs.writeFileSync(logPath(e.dir, 'R7.log'), 'the probe said no\n');
    assert.equal(1, 2, 'the check failed');
  }));
  await assert.rejects(check(), (err) => {
    assert.match(err.message, /^the check failed/);
    assert.match(err.message, /--- runs\/R7\.log\nthe probe said no/);
    assert.match(err.message, /--- minions next\n[^]*engine off/);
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
  fs.writeFileSync(logPath(e.dir, 'R8.log'), 'the check was held\n');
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

test('a failing check names the full test suite place that holds the machine, since when, and the log its run writes', async () => {
  const check = withEnv({}, explainFailure(async (e) => {
    const log = path.join(e.dir, '.minions', 'local', 'runs', '.log-holder.log');
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.writeFileSync(log, 'the holder wrote this\n');
    fs.mkdirSync(path.join(e.base, 'home'), { recursive: true });
    fs.writeFileSync(path.join(e.base, 'home', 'suites.json'), JSON.stringify({
      running: [{ id: 'a1', what: 'the landing check fast of B1', board: 'repo', pid: process.pid, since: Date.now() - 2000, at: Date.now() - 1000, log }],
      waiting: [{ id: 'b2', what: 'check fast of B2', board: 'repo', pid: 2147483646, since: Date.now() - 500 }],
    }));
    assert.equal(1, 2, 'the check failed');
  }));
  await assert.rejects(check(), (err) => {
    assert.match(err.message, /^the check failed/);
    assert.match(err.message, /--- full test suites: places taken and waited for\nrunning: the landing check fast of B1 on repo \(pid \d+, process alive: yes\), waiting since \S+, took its place \S+, its log: .*\.log-holder\.log/);
    assert.match(err.message, /waiting: check fast of B2 on repo \(pid 2147483646, process alive: no\), waiting since \S+, took its place not yet/);
    assert.match(err.message, /--- runs\/\.log-holder\.log\nthe holder wrote this/);
    return true;
  });
});
