import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, commitFile, git } from './helpers.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { HEAD, WORKER, GO, go, DIES, runner, setup, tick, of, settle, coming, started, stallReview, libCtx } from './engine-kit.mjs';

test('engine: a batch dispatched by hand to a carrier gets no agent from the engine over several rounds while it is not stale, and once stale none until a lead takes it over', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '1', '--carrier', 't3-thread-7']);
  assert.equal(of(e, 'batch.open')[0].carrier, 't3-thread-7');
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(tick(e), /B2 dispatched/);
  for (let i = 0; i < 3; i++) {
    assert.doesNotMatch(tick(e), /started on B1/);
    await settle(e);
  }
  assert.deepEqual(of(e, 'agent.start').map((a) => a.ref), [of(e, 'batch.open')[1].id]);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale \(\d+ min with no commit or event\); t3-thread-7 carries it$/);
  e.ok(['set', 'stale', '0']);
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /started on B1/, 'stale, it waits for a lead to take it over');
  assert.equal(of(e, 'agent.start').length, 1);
  assert.match(e.ok(['next']), /B1 \(cards 1\) gets no worker until you decide: it was handed out by hand to t3-thread-7, and for 0 min nothing came from it/);
  e.ok(['takeover', 'B1', '--why', 'the lead gives it to the engine']);
  assert.match(tick(e), /A2 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test("engine: a stale batch handed out by hand goes to the lead's thread, and its matter says who carries it", withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1', '--carrier', 't3-thread-7']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['set', 'stale', '0']);
  const t = tick(e);
  assert.doesNotMatch(t, /escalated|started on B1/);
  assert.equal(of(e, 'lead.open').length, 0);
  const [d] = watchEvents(libCtx(e)).filter((x) => x.event === 'decide');
  assert.match(d.line, /^escalated · B1 \(cards 1\) gets no worker until you decide: it was handed out by hand to t3-thread-7, and for 0 min nothing came from it.*look whether its carrier still works on it before you take it over$/);
  assert.equal(d.cmd, 'minions takeover B1 --why "…"   or   minions cancel B1 --why "…"');
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'worker').length, 0);
}));

test('engine: a batch handed out by hand and then taken over is the engine\'s to start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  assert.match(tick(e), /A1 worker w1-2 started on B1/);
  await settle(e);
}));

test('engine: a batch a session handed out by hand that came back stays the session\'s: the engine starts no worker on it until it goes stale', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 0);
  assert.match(e.ok(['next']), /^\d+\. B1 came back: .*; it stays with the session lead: its worker fixes it and reports again +→ minions show B1$/m);
  assert.match(e.ok(['next']), /^running: B1 · cards 1 · worker w1 · came back: its worker fixes it and reports again · led by the session lead, which handed it out$/m);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker w1 again on B1/);
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale/);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  git(wt, 'rm', '-q', 'bad.txt');
  git(wt, 'commit', '-q', '-m', '1: fixed');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed/m);
  assert.equal(of(e, 'agent.start').length, 0);
}));

test('engine: a batch that came back to a session goes to the engine once it is stale and a lead takes it over', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', `${HEAD}git('rm', '-q', 'bad.txt');\n${WORKER.slice(HEAD.length)}`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'stale', '0']);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.doesNotMatch(driven, /B1 came back/);
  assert.doesNotMatch(tick(e), /started on B1/, 'stale, it waits for a lead');
  e.ok(['takeover', 'B1', '--why', 'the lead gives it to the engine']);
  assert.match(tick(e), /A1 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a takeover with --hand keeps the batch with the session that took it over, also after an engine worker; a plain takeover gives it to the engine', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const hand = e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--why', 'a helper of the session takes it']);
  assert.match(hand, /^B1 taken over by mine/m);
  assert.match(hand, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 1);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker mine on B1/);
  assert.equal(coming.hand, true);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  const plain = e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'server.json'));
  assert.match(plain, /^B1 taken over by w1-3 · cards 1 · /m);
  assert.match(plain, /^the engine starts its worker w1-3 on its next round: raise no agent for it yourself; to have a helper this session raises carry it, take it over with --hand instead$/m);
  assert.doesNotMatch(plain, /Raise a fresh agent/);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
}));

const STANDS = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'another worker is at work in this checkout, so I changed nothing here' } } }));
m('report', label);
`;

test('engine: an agent of the engine that hands in no work on a batch another worker carries by hand leaves the batch open with its cards, and the engine starts no other', withEnv({}, async (e) => {
  setup(e, { worker: STANDS });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--carrier', 't3-thread-9', '--why', 'the session carries it']);
  go(e, 'B1');
  await settle(e);
  const x = e.json(['show', 'B1']);
  assert.equal(x.state, 'open', 'not cancelled');
  assert.equal(of(e, 'batch.cancel').length, 0);
  assert.equal(of(e, 'batch.report').length, 0, 'the empty report is not the batch\'s report');
  const [stand] = of(e, 'batch.stand');
  assert.equal(stand.carrier, 't3-thread-9');
  assert.match(stand.note, /another worker is at work/);
  assert.equal(e.json(['show', '1']).column, 'doing');
  for (let i = 0; i < 2; i++) assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.match(e.json(['board']).next.find((n) => n.label === 'B1').waits, /; t3-thread-9 carries it$/);
}));

const SILENT = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: {}, not_covered: 'another worker is at work in this checkout' }));
m('report', label);
`;

test('engine: an agent of the engine whose report names no card, on a batch another worker carries by hand, cancels nothing; on a batch nobody carries it ends the batch as before', withEnv({}, async (e) => {
  setup(e, { worker: SILENT });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  const t = tick(e);
  assert.match(t, /A1 worker w1 started on B1/);
  assert.match(t, /A2 worker w2 started on B2/);
  e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--carrier', 't3-thread-9', '--why', 'the session carries it']);
  go(e, 'B1');
  go(e, 'B2');
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.equal(e.json(['show', 'B2']).state, 'cancelled', 'nobody carries B2 by hand');
}));

test('engine: on a batch nobody carries by hand, a report of the engine\'s own agent that hands in no work is the batch\'s report as before', withEnv({}, async (e) => {
  setup(e, { worker: STANDS });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  go(e, 'B1');
  await settle(e);
  assert.equal(of(e, 'batch.report').length, 1);
  assert.equal(of(e, 'batch.stand').length, 0);
  assert.equal(of(e, 'question').length, 1, 'its stop goes to the lead');
}));

test('engine: a takeover with the engine on and nothing driving it says so and names how to start one', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const out = e.ok(['takeover', 'B1', '--why', 'the server stopped']);
  assert.match(out, /^the engine is on, but no server or hub drives it now: its worker w1-2 starts only once one does \(.+ serve, or .+ hub\): raise no agent for it yourself; to have a helper this session raises carry it, take it over with --hand instead$/m);
  assert.doesNotMatch(out, /on its next round/);
}));

test('engine: a takeover of a reported batch reopens it: the engine starts its new worker, and nothing lands the batch until that worker reports', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'nothing lands on its own']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const out = e.ok(['takeover', 'B1', '--why', 'the ruling: it does not land as it is']);
  fs.rmSync(server);
  assert.match(out, /^the engine starts its worker w1-2 on its next round/m);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  e.ok(['set', 'land.auto', 'true', '--words', 'land it once it is reported again']);
  assert.match(tick(e), /A2 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  const reports = of(e, 'batch.report');
  const [landed] = of(e, 'batch.land');
  assert.equal(reports.length, 2, 'the new worker reported');
  assert.ok(landed, 'the batch landed');
  assert.ok(landed.n > reports[1].n, 'it landed only after the new worker reported');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: next says the engine waits for a server or hub when nothing drives it, and names how to start one', withEnv({}, async (e) => {
  setup(e);
  const undriven = e.ok(['next']);
  assert.match(undriven, /^the engine is on, but no server or hub drives it now: it makes the other moves only once one does \(.+ serve, or .+ hub\)$/m);
  assert.doesNotMatch(undriven, /it makes the other moves itself/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.match(driven, /^the engine is on: it makes the other moves itself$/m);
}));

test('engine: with nothing driving it, next lists the moves the engine would make; a server or hub leaves them to the engine', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const undriven = e.ok(['next']);
  assert.match(undriven, /^\d+\. 1 ready card in area a .* dispatch 1$/m);
  assert.doesNotMatch(undriven, /nothing needs a move/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.match(driven, /^the engine is on: it makes the other moves itself$/m);
  assert.doesNotMatch(driven, /dispatch 1$/m);
}));

test('engine: a stalled review the engine opened is taken over by hand: review gives it a new code, the verdict lands the batch, the engine starts no more reviewers on it', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  tick(e);
  assert.match(e.ok(['next']), /V1 of B1 is stalled: .*→ minions review B1 {3}\(a fresh reviewer by hand\)/m);
  const noCode = e.run(['verdict', 'V1', '--code', 'nope']);
  assert.notEqual(noCode.code, 0);
  assert.match(noCode.all, /minions review B1 takes V1 over with a new code/);
  const out = e.ok(['review', 'B1']);
  assert.match(out, /^V1 open: batch B1 · reviewer r1 · .* · a new code · taken over from the engine, which starts it no more$/m);
  const code = codeOf(out);
  assert.ok(code);
  e.ok(['set', 'attempts', '5', '--words', 'more tries']);
  assert.doesNotMatch(tick(e), /reviewer r1 started/);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  e.ok(['verdict', 'V1', '--code', code]);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
}));
