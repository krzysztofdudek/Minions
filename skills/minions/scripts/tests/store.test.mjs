import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, SCRIPT } from './helpers.mjs';

test('acts carry ids, a logical clock and the numbers of what they file', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'first', '--words', 'yes']);
  e.ok(['add', '--tag', 'feature:work', 'second', '--words', 'yes']);
  const evs = e.events();
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  assert.match(writer, /^[a-z0-9]{8}$/);
  const seqs = evs.map((x) => Number(x.id.slice(writer.length + 1)));
  assert.ok(evs.every((x) => x.id.startsWith(`${writer}.`)) && seqs.every((n, i) => !i || n > seqs[i - 1]), String(seqs));
  // the engine's tags are this machine's own: that act is not counted with those of the board, so the next one takes its place there
  assert.deepEqual(evs.map((x) => x.n), [1, 2, 2, 3]);
  const adds = evs.filter((x) => x.do === 'card.add');
  assert.deepEqual(adds.map((x) => x.no), [1, 2]);
  assert.equal(adds[0].by, 'owner');
  assert.equal(adds[0].words, 'yes');
  assert.match(adds[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', '.gitignore'), 'utf8'), '*\n!people.json\n');
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', '.gitattributes'), 'utf8'), '* -text\n');
}));

test('a stale lock is taken over; a held lock is waited for', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const lock = path.join(e.dir, '.minions', 'local', 'lock');
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(lock, old, old);
  e.ok(['add', '--tag', 'feature:work', 'after a stale lock', '--words', 'w']);
  assert.ok(!fs.existsSync(lock));
  fs.mkdirSync(lock);
  const started = Date.now();
  const child = spawn(process.execPath, [SCRIPT, 'add', 'waits', '--words', 'w'], { cwd: e.dir, env: e.env() });
  setTimeout(() => fs.rmSync(lock, { recursive: true, force: true }), 400);
  const code = await new Promise((r) => child.on('close', r));
  assert.equal(code, 0);
  assert.ok(Date.now() - started >= 350);
  assert.equal(e.json(['list', 'cards']).cards.length, 2);
}));

test('a record lock whose writer was killed is taken over at once, as on Windows when a hub is ended mid-write', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const lock = path.join(e.dir, '.minions', 'local', 'lock');
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${dead}\n${new Date().toISOString()}\nkilledwriter\n`);
  const started = Date.now();
  e.ok(['add', '--tag', 'feature:work', 'after a killed writer', '--words', 'w']);
  assert.ok(Date.now() - started < 8000, `waited ${Date.now() - started} ms`);
  assert.ok(!fs.existsSync(lock));
  assert.equal(e.json(['list', 'cards']).cards.length, 1);
}));

test('configuration folds over the defaults; owner-only keys and loosening need words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -v']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const c = e.json(['config']);
  assert.equal(c.mode, 'balanced');
  assert.equal(c['land.check'], 'fast');
  assert.equal(c['review.standard'], 'checkpoint');
  assert.equal(c.wip, 3);
  e.ok(['set', 'wip', '5']);
  assert.equal(e.json(['config']).wip, 5);
  assert.equal(e.run(['set', 'nonsense', '1']).code, 1);
  assert.equal(e.run(['set', 'wip', 'many']).code, 1);
  e.ok(['mode', 'strict', '--words', 'w']);
  const r = e.run(['mode', 'fast', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /setting mode is the owner's: it needs his exact words/);
  e.ok(['mode', 'fast', '--words', 'fast is fine']);
  assert.equal(e.json(['config'])['review.standard'], 'none');
  assert.equal(e.run(['set', 'review.critical', 'checkpoint', '--by', 'agentA']).code, 1);
  assert.equal(e.run(['set', 'runner.worker.cmd', 'x', '--by', 'agentA']).code, 1);
  for (const key of ['budget.usd.day', 'budget.tokens.day']) {
    const r = e.run(['set', key, '3']);
    assert.equal(r.code, 1, key);
    assert.match(r.err, /T3 runners report no usage/, key);
  }
  assert.equal('budget.usd.day' in e.json(['config']), false);
  assert.equal(e.events().some((x) => x.do === 'config' && x.key === 'budget.usd.day'), false);
}));
