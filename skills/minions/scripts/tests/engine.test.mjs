import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, SCRIPT, TOOL, stopServer, commitFile, git, PATIENCE, midday, track } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { computeMoves } from '../lib/moves.mjs';
import { NEWS_WAIT } from '../lib/news.mjs';
import { S, HEAD, go, DIES, STUCK, STUCK_THEN_HELD, REVIEWER, APPROVE, SEEN, REMOTE, LEAD, runner, setup, tick, of, settle, started, coming, openQuestions } from './engine-kit.mjs';

test('engine: a ready card is dispatched, worked, reported and landed by the running server with no other command', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const srv = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() }));
  try {
    const end = Date.now() + PATIENCE;
    for (;;) {
      const ends = of(e, 'agent.end');
      if (ends.length && e.json(['show', '1']).column === 'done') break;
      if (Date.now() > end) throw new Error(`not landed: ${e.ok(['next'])}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    await stopServer(e, srv);
  }
  const start = of(e, 'agent.start')[0];
  assert.deepEqual([start.by, start.role, start.attempt], ['engine', 'worker', 1]);
  assert.equal(of(e, 'batch.open')[0].by, 'engine');
  assert.equal(of(e, 'batch.report')[0].by, 'w1');
  assert.equal(of(e, 'batch.land').length, 1);
  assert.equal(of(e, 'batch.land')[0].by, 'engine');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log'), 'utf8'), /B1 reported: the engine lands it with the other batches that are ready\. Your part is done\./);
}));

test('engine: a reported batch that nothing lands is landed on the next round, once its worker has ended', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card\n.*A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.equal(fs.existsSync(path.join(e.dir, '.minions', 'local', 'reports', of(e, 'batch.open')[0].id)), false);
  assert.match(e.ok(['next']), /B1 is reported and ready to land/);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  assert.doesNotMatch(computeMoves(engineCtx(e.dir, e.env()), { engineOn: true }).map((x) => x.text).join('\n'), /is reported and ready to land/);
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(of(e, 'batch.land')[0].auto, true);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a reported batch waits while another landing holds the lock, and lands on the first round after the lock is free', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  const lock = path.join(path.resolve(e.dir, git(e.dir, 'rev-parse', '--git-common-dir')), 'minions-land.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nheld\n`);
  assert.doesNotMatch(tick(e), /landed/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  fs.rmSync(lock, { recursive: true, force: true });
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a batch whose report is still being made is left to that report, and the engine lands it once the report has ended', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand for now']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'land it']);
  const marker = path.join(e.dir, '.minions', 'local', 'reports', of(e, 'batch.open')[0].id);
  fs.mkdirSync(marker, { recursive: true });
  fs.writeFileSync(path.join(marker, 'owner'), `${process.pid}\n${new Date().toISOString()}\nmade\n`);
  assert.doesNotMatch(tick(e), /landed/);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  fs.rmSync(marker, { recursive: true, force: true });
  assert.match(tick(e), /B1 landed at /);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a landing its worker records while a round of the engine runs is recorded once, not found again as a landing nobody recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const branch = git(wt, 'branch', '--show-current');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', 'Land B1: 1 make it', '-m', `Minions-Batch: B1\nMinions-Loop: ${of(e, 'init')[0].loop}`, branch);
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', git(wt, 'rev-parse', 'HEAD'));
  const round = new Tick(engineCtx(e.dir, e.env()));
  assert.equal(round.b.find('batch', 1).state, 'reported');
  assert.match(e.ok(['land', 'B1']), /^found a landing of B1 that was not recorded: recorded it$/m);
  round.reconcile();
  assert.ok(!round.done.some((l) => /found a landing/.test(l)), round.done.join('\n'));
  assert.equal(of(e, 'batch.land').length, 1);
}));

test('engine: a worker that dies is started again, then the batch escalates; without a lead runner its call waits for whoever leads the board, and the owner is not asked', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card\n.*A1 worker w1 started on B1/);
  await settle(e);
  const t2 = tick(e);
  assert.match(t2, /A1 ended: failed/);
  assert.match(t2, /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 2);
  await settle(e);
  const t3 = tick(e);
  assert.match(t3, /L1 escalated on B1/);
  assert.doesNotMatch(t3, /to the owner/);
  tick(e);
  assert.deepEqual([of(e, 'question').length, of(e, 'agent.start').length, e.json(['show', 'L1']).state], [0, 2, 'open']);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'L1'), [['lead', 'L1', 'whoever leads the board']]);
}));

test('engine: a batch that comes back after its last allowed takeover waits for whoever leads the board: no lead call and no question to the owner', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  e.ok(['takeover', 'B1', '--why', 'one']);
  e.ok(['takeover', 'B1', '--why', 'two']);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
  assert.doesNotMatch(tick(e), /to the owner|escalated/);
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length, of(e, 'agent.start').length], [0, 0, 2]);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['lead', 'B1', 'whoever leads the board']]);
}));

// a worker that says, each time, how its work meets the card's criteria as they read now
const MEETS = `${HEAD}const f = 'work-' + label + '.txt';
fs.writeFileSync(fs.existsSync(f) ? 'fixed-' + label + '.txt' : f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'done', note: 'see ' + f, criteria: 'it is safe, and the fix is in' } } }));
m('report', label);
`;

test('engine: a critical batch gets a reviewer; after a confirmed finding a worker that keeps no thread is not replaced until something new comes; an edit of the criteria of its card brings a new worker whose fix lands', withEnv({}, async (e) => {
  setup(e, { worker: MEETS });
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
  assert.doesNotMatch(tick(e), /A3/);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'B1'), [['worker', 'B1', NEWS_WAIT]]);
  e.ok(['edit', '1', '--add-c', '[see] the fix is in']);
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

const STUCK_LATER = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B2' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B2.json'), JSON.stringify({ cards: { 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B2');
} else m('report', label, '--done', 'all');
`;

test('engine: a debt with cards gets its review while the only open batch waits on the owner\'s answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_LATER });
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.json(['show', '2']).column, 'doing');
  e.ok(['ask', 'Which database should the menu use?', '--blocks', '2', '--context', 'The menu is stored in a database, and two are possible.', '--option', 'postgres => the menu lives on the shared server', '--option', 'sqlite => the menu lives in one file', '--recommend', '1', '--because', 'the shared server is already in use']);
  e.ok(['answer', 'Q1', 'asked the owner: Q2']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.deepEqual(openQuestions(e), ['Q2']);
}));

test('engine: a card that waits for a look longer than checkpoint.look gets a debt review, far under the card count', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.look', '0', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'later', '--c', 'works', '--area', 'other', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['set', 'wip', '0']);
  assert.match(tick(e), /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a stuck card raises a lead call, the lead answers it, and a worker goes on with it in the same batch and checkout', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  const q = of(e, 'question')[0];
  assert.equal(q.to, 'lead');
  const t2 = tick(e);
  assert.match(t2, /L1 stuck on Q1/);
  assert.match(t2, /A2 lead lead started on L1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.match(e.ok(['show', 'Q1']), /answered by lead: use sqlite/);
  const t3 = tick(e);
  assert.doesNotMatch(t3, /B2 dispatched/);
  assert.match(t3, /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(of(e, 'batch.open').length, 1);
  assert.equal(of(e, 'batch.cancel').length, 0);
  assert.deepEqual(started(e), ['worker', 'lead', 'worker']);
}));

test('engine: a stuck call does not close with a decision while its question is open, and the refusal gives the answer command; after the answer the batch\'s worker is started', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('decide', 'sqlite is the database', '--scope', 'card:2');\nm('lead', label, '--made', 'D1', '--note', 'decided');\n`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 stuck on Q1\n.*lead lead started on L1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  const refused = e.run(['lead', 'L1', '--made', 'D1', '--note', 'decided', '--by', 'lead']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /L1 cannot close yet: Q1, the question it was raised for, is open[\s\S]*minions answer Q1/);
  assert.equal(started(e).filter((r) => r === 'worker').length, 1);
  e.ok(['answer', 'Q1', 'use sqlite', '--by', 'lead']);
  e.ok(['lead', 'L1', '--made', 'Q1', '--note', 'answered']);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
}));

test('engine: a stuck question whose call was closed while it stayed open gets no other call until something new comes, and no question to the owner; the answer of whoever leads the board starts the worker', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 stuck on Q1\n.*lead lead started on L1/);
  await settle(e);
  engineCtx(e.dir, e.env()).append([{ do: 'lead.close', lead: of(e, 'lead.open')[0].id, note: 'decided', outcome: { failed: true } }]);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /L2|to the owner/);
  assert.deepEqual([started(e).filter((r) => r === 'lead').length, of(e, 'question').length], [1, 1]);
  assert.deepEqual(coming(e).filter(([, l]) => l === 'Q1'), [['lead', 'Q1', NEWS_WAIT]]);
  e.ok(['answer', 'Q1', 'use sqlite']);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
}));

test('engine: a stuck call whose question was answered before its lead starts is closed without starting an agent', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(of(e, 'question')[0].to, 'lead');
  assert.match(tick(e), /L1 stuck on Q1/);
  e.ok(['answer', 'Q1', 'use sqlite', '--words', 'use sqlite']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  const t = tick(e);
  assert.match(t, /L1 closed: its question was answered before the lead started/);
  assert.doesNotMatch(t, /lead lead started on L1/);
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'lead').length, 0);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));

const POINTS_AT_OWNER = `${HEAD}const asked = m('ask', 'Which database should the app use, postgres or sqlite?', '--context', 'The card does not say which one the owner wants.', '--option', 'postgres => the server database', '--option', 'sqlite => a file next to the app', '--recommend', '2', '--because', 'the app runs on one machine', '--meanwhile', '1');
const no = asked.stdout.match(/^Q(\\d+) asked/m)[1];
m('answer', 'Q1', 'asked the owner: Q' + no);
m('lead', label, '--made', 'Q' + no, '--note', 'only the owner knows which database');
`;

const STUCK_THEN_SEES = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (!fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'seen-' + label + '.json'), JSON.stringify({ cwd: process.cwd() }));
  m('report', label, '--done', 'all');
}
`;

test('engine: a lead that answers its stuck question by asking the owner makes the card wait on his question, whatever the lead asked with: no worker starts until he answers, then one goes on in the same checkout with his answer', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_SEES });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', POINTS_AT_OWNER), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  const wt = e.json(['show', 'B1']).worktree;
  assert.match(tick(e), /L1 stuck on Q1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.match(e.ok(['show', 'Q1']), /answered by lead: asked the owner: Q2/);
  assert.match(e.ok(['show', 'Q2']), /^meanwhile card 2 waits$/m);
  assert.doesNotMatch(tick(e), /worker w1 started on B1/);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker'), [['worker', 'B1', 'the answer to Q2']]);
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'worker').length, 1);
  e.ok(['answer', 'Q2', 'sqlite', '--words', 'sqlite']);
  assert.match(e.ok(['brief', 'B1']), /- card 2 stopped on Q1: "which database, postgres or sqlite\?" Answer: "sqlite"/);
  assert.match(tick(e), /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(e.json(['show', '1']).column, 'done');
  const seen = JSON.parse(fs.readFileSync(path.join(e.base, 'seen-B1.json'), 'utf8'));
  assert.equal(path.resolve(seen.cwd), path.resolve(wt));
  assert.deepEqual(started(e), ['worker', 'lead', 'worker']);
  assert.equal(of(e, 'batch.open').length, 1);
}));

test('engine: a reached daily budget stops new agents and asks the owner once', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const t1 = tick(e);
  assert.match(t1, /A1 worker w1 started on B1/);
  assert.match(t1, /Q1 to the owner: Today's limit on helpers started is reached: raise it, or wait for tomorrow\?/);
  await settle(e);
  tick(e);
  tick(e);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(of(e, 'question').length, 1);
  const budget = of(e, 'question')[0];
  assert.deepEqual([budget.waits, budget.meanwhile, budget.default], ['option', 2, undefined], 'the work waits for tomorrow meanwhile, and that is no default an answer could go against');
  assert.match(e.ok(['show', 'Q1']), /^meanwhile the work goes on with option 2: wait for tomorrow$/m);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /^default:/m);
  assert.equal(of(e, 'batch.open').length, 1);
  const st = e.json(['board']);
  assert.deepEqual(st.board.budget.agents, { used: 1, limit: 1 });
  assert.match(st.board.engine.why, /the daily budget of agents is used|no server runs the engine/);
}));

test('engine: with wip 1, a batch that waits on an answer lets the engine dispatch a ready card of another area', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(tick(e), /B2 dispatched: 1 card/);
  assert.equal(e.json(['show', '3']).column, 'doing');
  go(e, 'B2');
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '3']).column, 'done');
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('engine: a batch that waits on an answer gives up its slot; after the answer its worker goes on in its own checkout once a slot is free, before new cards start', withEnv({}, async (e) => {
  setup(e, { worker: STUCK_THEN_HELD });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'four', '--c', 'works', '--area', 'api', '--words', 'w']);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /B2 dispatched: 1 card/);
  for (const q of openQuestions(e)) e.ok(['answer', q, 'use sqlite', '--words', 'use sqlite']);
  const held = tick(e);
  assert.doesNotMatch(held, /dispatched|started on B1/);
  assert.equal(e.json(['show', '4']).column, 'ready');
  go(e, 'B2');
  await settle(e);
  const back = tick(e);
  assert.match(back, /worker w1 started on B1/);
  assert.doesNotMatch(back, /dispatched/);
  await settle(e);
  tick(e);
  go(e, 'B3');
  await settle(e);
  tick(e);
  assert.deepEqual(['1', '2', '3', '4'].map((n) => e.json(['show', n]).column), ['done', 'done', 'done', 'done']);
  assert.ok(fs.existsSync(path.join(e.dir, 'work-B1.txt')) && fs.existsSync(path.join(e.dir, 'answered.txt')), 'the worker went on in the batch\'s own checkout and branch');
}));
