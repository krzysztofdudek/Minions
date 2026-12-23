import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, waitForGo, PATIENCE } from './helpers.mjs';

test('doctor names a damaged line of an event file, and the fold goes on without it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"broken\n');
  e.ok(['add', 'after it', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['doctor']), new RegExp(`a damaged line in events/${writer}\\.jsonl, line 2: the fold skips it`));
  assert.equal(e.json(['show', '1']).title, 'after it');
}));

test('a damaged line shows in health, next, owner --json and the page data, and a whole record shows none', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.doesNotMatch(e.ok(['health']), /damaged/);
  assert.doesNotMatch(e.ok(['next']), /damaged/);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"broken\n');
  const where = `events/${writer}\\.jsonl line 2`;
  assert.match(e.ok(['health']), new RegExp(`^damaged lines: 1, skipped · ${where} .*doctor$`, 'm'));
  assert.match(e.ok(['next']), /^health: .* · damaged lines 1$/m);
  assert.equal(e.json(['owner']).health.damaged.value, 1);
  assert.equal(e.json(['health']).damaged.level, 'bad');
  assert.equal(e.json(['board']).health.damaged.value, 1);
}));

test('a damaged line of the shared copy counts once, also when this clone holds the same one', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  const shared = path.join(e.dir, '.minions', 'local', 'shared', 'events');
  fs.mkdirSync(shared, { recursive: true });
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', `${writer}.jsonl`), '{"mine\n');
  fs.writeFileSync(path.join(shared, `${writer}.jsonl`), '{"mine\n');
  fs.writeFileSync(path.join(shared, 'abcdefgh.jsonl'), '{"theirs\n');
  assert.equal(e.json(['health']).damaged.value, 2);
  assert.match(e.ok(['doctor']), /a damaged line in local\/shared\/events\/abcdefgh\.jsonl, line 1: the fold skips it/);
}));

test('a detached check on the target proves the commit it was started on, whatever the checkout moved to while it ran', withEnv({}, async (e) => {
  const go = path.join(e.base, 'go');
  const slow = script(e, 'slow.mjs', waitForGo(go));
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, '--check', `full=${slow}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'export', '--c', '[run:full] green', '--words', 'w']);
  commitFile(e.dir, 'x.txt', 'x\n', '1: x');
  e.ok(['land', '--here', '1', '--since', start]);
  e.ok(['run', 'full', '--detach']);
  commitFile(e.dir, 'y.txt', 'y\n', 'side work while the run goes');
  fs.writeFileSync(go, '');
  const end = Date.now() + PATIENCE;
  while (!e.events().some((x) => x.do === 'run.end')) {
    if (Date.now() > end) throw new Error('the detached run never ended');
    await new Promise((r) => setTimeout(r, 200));
    e.ok(['runs']);
  }
  const ended = e.events().find((x) => x.do === 'run.end');
  assert.equal(ended.exit, 0);
  assert.notEqual(e.events().find((x) => x.do === 'run' && x.state === 'running').commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.equal(ended.commit, e.events().find((x) => x.do === 'run' && x.state === 'running').commit, 'the run keeps the commit it was started on');
  assert.equal(e.json(['show', '1']).column, 'done');
}));
