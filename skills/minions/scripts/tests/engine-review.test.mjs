import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, TOOL } from './helpers.mjs';
import { REVIEWER, APPROVE, SEEN, REMOTE, runner, setup, tick, of, settle } from './engine-kit.mjs';

test('engine: a critical batch gets a reviewer; a confirmed finding goes back to a new worker; the fix lands', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', REVIEWER), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on B1/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(tick(e), /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.deepEqual(of(e, 'agent.start').map((a) => a.role), ['worker', 'reviewer', 'worker']);
  assert.ok(of(e, 'agent.end').every((a) => a.state === 'done'));
}));

test('engine: a reviewer in the engine\'s own session gets its code only in the environment; the prompt carries neither --code nor --root', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'seen.mjs', SEEN), '--words', 'use the script']);
  assert.doesNotMatch(e.ok(['runner']), /session/);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.dir, '..', 'seen-V1.json'), 'utf8'));
  assert.equal(seen.prompt, `You are a Minions reviewer. Run: ${TOOL} brief V1. Do what it prints. End with the one line the tool gives you.`);
  assert.doesNotMatch(seen.prompt, /--code|--root/);
  assert.equal(seen.env, true);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'approve');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: with runner.reviewer.session remote the prompt carries --code and --root, and a reviewer with none of the engine\'s environment hands in its verdict with them', withEnv({ plain: true }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'remote.mjs', REMOTE), '--words', 'use the script']);
  assert.equal(e.run(['set', 'runner.reviewer.session', 'remote']).code, 1);
  assert.equal(e.run(['set', 'runner.reviewer.session', 'elsewhere', '--words', 'w']).code, 1);
  e.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'the reviewer runs in another session']);
  assert.match(e.ok(['runner']), /reviewer: .* · session remote/);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.dir, '..', 'seen-V1.json'), 'utf8'));
  assert.match(seen.prompt, /^You are a Minions reviewer\. Run: node \S+ brief V1 --code [a-z0-9]{12} --root \S+\. Do what it prints\. End with the one line the tool gives you\.$/);
  assert.ok(seen.prompt.includes(`Run: ${TOOL} brief V1 --code `), seen.prompt);
  assert.equal(seen.root, fs.realpathSync.native(e.dir).split(path.sep).join('/'));
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-V1.txt'), 'utf8');
  assert.ok(brief.includes(`Then run: minions verdict V1 --code ${seen.code} --root ${seen.root}`), brief);
  const raw = fs.readdirSync(path.join(e.dir, '.minions', 'events')).map((f) => fs.readFileSync(path.join(e.dir, '.minions', 'events', f), 'utf8')).join('');
  assert.ok(!raw.includes(seen.code));
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'approve');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.ok(of(e, 'agent.end').every((a) => a.state === 'done'));
}));

test('engine: debt over the threshold gets a debt review', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on the debt/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'findings');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));

test('engine: with nothing else to do, a debt under the threshold gets a debt review so the board can finish', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'later', '--c', '[see] ok', '--area', 'other', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.json(['show', '2']).column, 'checking');
  const t = tick(e);
  assert.match(t, /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
}));
