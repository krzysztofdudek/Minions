import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, commitFile, git, until, midday, PROCESSES, explainFailure } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { partsProblem } from '../lib/asked.mjs';
import { Refusal } from '../lib/util.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { testClock } from '../lib/clock.mjs';
import { HEAD, WORKER, MARKERS, GO, go, DIES, runner, setup, tick, of, settle, coming, started, LEAD_SEES, stallReview } from './engine-kit.mjs';

test('engine: a review whose reviewer ends as often as attempts allows with no verdict stays with the console when there is no lead runner: the owner is asked nothing; next, owner and health show it stalled', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  const t = tick(e);
  assert.doesNotMatch(t, /L1|Q1/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
  assert.deepEqual(coming(e), [['lead', 'V1', 'whoever leads the board']]);
  const next = e.ok(['next']);
  assert.match(next, /^review open: V1 of B1 · cards 1 · reviewer r1 · stalled: its reviewer ended 2 times without a verdict \(last: failed, A3\)$/m);
  assert.match(next, /^1\. V1 of B1 is stalled: its reviewer ended 2 times .*→ minions review B1$/m);
  assert.match(next, /· stale 1 ·/);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you: nothing$/m);
  assert.match(owner, /^- V1 of B1 · cards 1 · reviewer r1 · stalled: /m);
  const h = e.json(['health']).stalled;
  assert.deepEqual([h.value, h.level, h.detail], [1, 'warn', 'V1']);
  const view = e.json(['board']);
  assert.equal(view.board.engine.waitsOnOwner, 0);
  assert.deepEqual(view.waiting, []);
  assert.deepEqual(view.settle.map((x) => [x.kind, x.cards, x.lead, x.console]), [['stalled', [1], null, true]]);
  assert.equal(view.titles['1'], view.columns.doing[0].cards[0].title);
  assert.deepEqual(view.agents.map((a) => a.cards), view.agents.map(() => [1]));
  assert.deepEqual(view.agents.map((a) => [a.role, a.name]).slice(0, 2), [['worker', 'w1'], ['reviewer', 'r1']]);
  assert.equal(view.roles.w1, 'worker');
  assert.ok(view.feed.some((f) => /^worker A1 started on B1$/.test(f.text) && f.cards[0] === 1));
  e.ok(['set', 'attempts', '3', '--words', 'one more try']);
  assert.match(tick(e), /A4 reviewer r1 started on V1/);
}));

test('engine: a review whose reviewer never hands in a verdict opens a lead call that a lead runner takes', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  await stallReview(e);
  assert.deepEqual(coming(e), [['lead', 'V1', null]]);
  const t = tick(e);
  assert.match(t, /L1 stalled on V1\n.*A4 lead lead started on L1/);
  await settle(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /Review V1 of batch B1 \(cards 1\) is stalled: its reviewer ended 2 times without a verdict/);
  assert.match(brief, /read what the last reviewer printed: minions log A3/);
  assert.equal(e.json(['show', 'L1']).state, 'open', 'a note alone moves nothing: the call does not close');
  tick(e);
  await settle(e);
  assert.match(tick(e), /Q1 to the owner/, 'two leads, as attempts allows, left the review where it was');
  tick(e);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length], [1, 1]);
  assert.equal(e.json(['health']).stalled.value, 1);
  e.ok(['review', 'B1']);
  assert.match(tick(e), /Q1 withdrawn: what it was about no longer waits/);
}));

test('engine: a lead call the engine raises is titled as a lead call', withEnv({}, async (e) => {
  setup(e);
  const seen = path.join(e.base, 'title-seen.txt');
  const titled = `${HEAD}fs.writeFileSync(${JSON.stringify(seen)}, process.argv[3]);\nm('lead', label, '--note', 'asked the owner');\n`;
  e.ok(['set', 'runner.lead.cmd', `${script(e, 'lead.mjs', titled)} {prompt} {title}`, '--words', 'use the script']);
  await stallReview(e);
  assert.match(tick(e), /L1 stalled on V1\n.*A4 lead lead started on L1/);
  await settle(e);
  assert.equal(fs.readFileSync(seen, 'utf8'), 'L1 - lead call');
}));

test('a lead on a stalled review that gives it a fresh reviewer names that review as what it made', withEnv({}, explainFailure(async (e) => {
  setup(e);
  await stallReview(e);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = openLead(ctx, 'stalled', of(e, 'review.open')[0].id);
  assert.match(e.ok(['brief', `L${lead.no}`]), /--made <D\|Q\|card\|B\|V>/);
  assert.match(e.run(['lead', `L${lead.no}`, '--made', 'V1', '--note', 'early']).err, /V1 was not written or changed since L1 opened/);
  e.ok(['review', 'B1']);
  assert.match(e.ok(['lead', `L${lead.no}`, '--made', 'V1', '--note', 'a fresh reviewer finishes it']), /^L1 closed: made V1 · a fresh reviewer/m);
  assert.deepEqual(of(e, 'lead.close')[0].outcome, { made: of(e, 'review.open')[0].id });
})));

const drifts = async (e) => {
  setup(e);
  await stallReview(e);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', meanwhile: 1 }] }));
  e.ok(['verdict', 'V1', '--code', code]);
};

test('engine: with no lead runner a drift entry waits as a move of the console, and the engine asks the owner nothing', withEnv({}, async (e) => {
  await drifts(e);
  assert.doesNotMatch(tick(e), /to the owner/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  assert.deepEqual(coming(e).filter((x) => x[1] === 'L1'), [['lead', 'L1', 'the session']]);
  assert.match(e.ok(['next']), /V1 saw drift: .*you decide as the lead \(L1\) +→ minions brief L1$/m);
}));

test('engine: a lead runner takes a drift entry, and the move leaves the console', withEnv({}, async (e) => {
  await drifts(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--left', '--note', 'nobody sees it');\n`), '--words', 'use the script']);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.doesNotMatch(driven, /saw drift/);
  assert.match(tick(e), /A\d+ lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: a batch sent back for conflict markers gets no new worker until the owner has cleared them; then it lands', withEnv({}, async (e) => {
  setup(e, { worker: MARKERS });
  e.ok(['add', '--tag', 'feature:work', 'merge fixture', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['worker', 'B1', 'a word on its conflict markers, from whoever leads the board']]);
  const t = tick(e);
  assert.doesNotMatch(t, /started|escalated/);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
  assert.equal(of(e, 'lead.open').length, 0);
  const next = e.ok(['next']);
  assert.match(next, /^1\. B1 came back for conflict markers in fixture\.txt:1, fixture\.txt:3, fixture\.txt:5: settle it, or write it up for the owner → minions ask .* --blocks 1$/m);
  assert.equal(e.json(['board']).board.engine.waitsOnOwner, 0);
  e.ok(['fine', 'B1', '--words', 'the fixture keeps them']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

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
  assert.match(e.ok(['next']), /B1 is stale: no agent, commit or event for 0 min; it was handed out by hand to t3-thread-7, so the engine starts no worker of its own on it until a lead takes it over/);
  e.ok(['takeover', 'B1', '--why', 'the lead gives it to the engine']);
  assert.match(tick(e), /A2 worker w1-2 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a stale batch handed out by hand opens a lead call when a lead runner is set, and the lead brief says who carries it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1', '--carrier', 't3-thread-7']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['set', 'stale', '0']);
  const t = tick(e);
  assert.match(t, /L1 escalated on B1/);
  assert.doesNotMatch(t, /worker \S+ started on B1/);
  await settle(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /Batch B1 \(cards 1\) was handed out by hand to t3-thread-7, and for 0 min nothing came from it/);
  assert.match(brief, /see whether t3-thread-7 still works on it/);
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
  assert.match(e.ok(['next']), /^1\. B1 came back: .*; it stays with the session lead: its worker fixes it and reports again +→ minions show B1$/m);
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
  assert.match(plain, /^the engine starts its worker w1-3 on its next round: raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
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
  assert.match(out, /^the engine is on, but no server or hub drives it now: its worker w1-2 starts only once one does \(.+ serve, or .+ hub\): raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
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
  assert.match(undriven, /^1\. 1 ready card in area a .* dispatch 1$/m);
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
  assert.match(e.ok(['next']), /V1 of B1 is stalled: .*→ minions review B1$/m);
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

test('engine: review refuses to take over a review whose engine reviewer is still at work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'slow.mjs', `${HEAD}${GO}`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  const r = e.run(['review', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /V1 is open on B1 and its reviewer A2 is at work/);
  go(e, 'V1');
  await settle(e);
}));

const WORDS = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
const q = brief.match(/--rewrites (Q\\d+)/)[1];
const waits = brief.match(/ (--meanwhile \\d+|--blocks \\S+|--nothing-waits)/)[1].split(' ');
const r = m('ask', 'Soll die Arbeit so weitergehen?', '--context', 'Die Arbeit steht gerade still.', '--option', 'aufgeben => niemand arbeitet mehr daran', '--option', 'warten => die Arbeit geht später weiter', '--recommend', '2', '--because', 'so geht nichts verloren', ...waits, '--rewrites', q);
m('lead', label, '--made', r.stdout.match(/^(Q\\d+) asked/m)[1], '--note', 'written in his language');
`;

test('engine: the tool\'s own questions reach an owner who writes in another language in his language, written by the lead, also past the daily budget', withEnv({ env: midday() }, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'takeovers', '0', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'words.mjs', WORDS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--plain', 'Die Rechnungsseite wird funktionieren.', '--c', 'it works', '--area', 'a', '--words', 'Bitte macht die Rechnungsseite schneller']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 word on Q1/);
  await settle(e);
  tick(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'another', '--c', 'it works', '--area', 'b', '--words', 'Bitte macht auch das zweite']);
  const t = tick(e);
  assert.match(t, /Q3 to the owner: Today's limit on helpers started is reached/);
  assert.match(t, /L2 word on Q3\n.*lead lead started on L2/);
  await settle(e);
  tick(e);
  const asked = of(e, 'question');
  assert.deepEqual(asked.map((q) => [q.no, q.by]), [[1, 'engine'], [2, 'lead'], [3, 'engine'], [4, 'lead']]);
  assert.deepEqual([asked[0].text, asked[2].text], [
    'Work came back, and handing it to a new worker is not allowed: drop it, or allow more tries and hand it over again?',
    'Today\'s limit on helpers started is reached: raise it, or wait for tomorrow?',
  ], 'the tool writes its own questions in one fixed English text');
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'brief-L2.txt'), 'utf8'), /his words on this board are in another language: "Bitte macht auch das zweite"/);
  const waiting = e.json(['owner']).waiting;
  assert.deepEqual(waiting.map((w) => w.label).sort(), ['Q2', 'Q4'], 'he sees only what the lead wrote');
  assert.deepEqual(waiting.map((w) => w.title ?? w.text ?? w.parts.question), waiting.map(() => 'Soll die Arbeit so weitergehen?'));
  assert.deepEqual([asked[1].waits, asked[3].waits, asked[3].meanwhile], ['held', 'option', 2], 'what happens meanwhile is kept');
  assert.deepEqual(['L1', 'L2'].map((l) => e.json(['show', l]).state), ['closed', 'closed']);
  e.ok(['set', 'budget.agents.day', '9', '--words', 'w']);
  assert.match(tick(e), /Q4 withdrawn: the daily budget of agents is no longer used up/);
  tick(e);
  await settle(e);
  assert.equal(of(e, 'lead.open').filter((l) => l.situation === 'keeps').length, 0, 'the engine\'s own line is nobody\'s answer to read');
  assert.doesNotMatch(e.ok(['next']), /Q4 (?:was answered in words|answered against)/);
  assert.match(e.run(['answer', 'Q4', '--read', 'keeps', '--note', 'x']).all, /Q4 was withdrawn by the engine: there are no words of the owner to read/);
}));

test('engine: the tool\'s own question for an owner who writes in English needs no lead, and one in another language waits for the console when there is no lead runner', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'please make it run all day for the team']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'Bitte macht das schneller fertig']);
  tick(e);
  assert.deepEqual(e.json(['owner']).waiting, []);
  assert.equal(of(e, 'lead.open').length, 0);
  const move = e.json(['next']).moves.find((m) => m.rewrite);
  assert.equal(move.text, 'Q1 is the tool\'s own question, in English, and the owner\'s words on this board are in another language: he does not see it until it is written in his');
  assert.match(move.cmd, /^minions ask "Today's limit on helpers started is reached: raise it, or wait for tomorrow\?" --context "While the limit holds, .*" --option "raise the limit => helpers start again today, and the day costs more" --option "wait for tomorrow => .*" --recommend 2 --because ".*" --meanwhile 2 --rewrites Q1$/);
  assert.match(e.ok(['list', 'questions']), /^Q1 to the owner: .* · to rewrite: the tool's own question, in English, while the owner writes in another language$/m);
}));

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('engine: a defect the tool files into work has no line of its own; a lead writes it in the owner\'s language, the owner is asked nothing, and the call closes once the line is there', withEnv({ env: midday() }, async (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const defect = e.json(['show', '2']);
  assert.deepEqual([defect.kind, defect.column, defect.plain], ['defect', 'ready', null]);
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation), ['plain']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'open', 'no lead runner: the call waits');
  assert.equal(of(e, 'question').length, 0);
  const LINE = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
m('edit', brief.match(/edit (\\d+) --plain/)[1], '--plain', 'Strona zapisuje się dopiero po odświeżeniu. Tracisz to, co wpisałeś.');
`;
  e.ok(['set', 'runner.lead.cmd', runner(e, 'plain.mjs', LINE), '--words', 'use the script']);
  assert.match(tick(e), /lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(e.json(['show', '2']).plain, 'Strona zapisuje się dopiero po odświeżeniu. Tracisz to, co wpisałeś.');
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /2 .+ is a defect the tool filed itself, and it has no line for the owner yet/);
  assert.match(brief, /edit 2 --plain/);
  assert.equal(of(e, 'question').length, 0);
}));

const GERMAN = ['add', '--tag', 'feature:work', 'make it', '--plain', 'Die Rechnungsseite wird funktionieren.', '--c', 'it works', '--area', 'a', '--words', 'Bitte macht die Rechnungsseite schneller'];
const onOwner = (e) => e.json(['owner']).waiting.filter((w) => w.kind === 'question').map((w) => w.label);

test('engine: the tool\'s own question is shown in English once the leads that should write it in the owner\'s language have all ended, and not before', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', DIES), '--words', 'w']);
  e.ok(GERMAN);
  assert.match(tick(e), /L1 word on Q1/);
  await settle(e);
  assert.deepEqual(onOwner(e), []);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual(started(e), ['lead', 'lead']);
  assert.deepEqual(onOwner(e), ['Q1']);
  assert.match(e.ok(['show', 'Q1']), /nobody wrote it in his, so he sees it in English until it is rewritten/);
  assert.match(e.json(['next']).moves.find((m) => m.rewrite).text, /nobody wrote it in his, so he sees it in English until it is$/, 'a session may still write it in his language');
}));

test('engine: the tool\'s own question is shown in English when the lead closes its call without a rewrite', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--note', 'nothing to do');\n`), '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(onOwner(e), ['Q1']);
}));

test('engine: with no lead runner the tool\'s own question is shown in English when no session wrote it in the owner\'s language within stale minutes', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  testClock.shift(29 * 60000);
  assert.deepEqual(onOwner(e), []);
  testClock.shift(2 * 60000);
  assert.deepEqual(onOwner(e), ['Q1']);
}));

test('engine: when the lead runner cannot start, the question that says so and the one it was to write are both shown in English at once', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', DIES), '--words', 'w']);
  const ctx = engineCtx(e.dir, e.env());
  const l = openLead(ctx, 'word', ctx.board().find('question', 1).id);
  assert.deepEqual(onOwner(e), []);
  new Tick(ctx).start('lead', l.id, {
    cards: [], pastBudget: true,
    prompt: () => {
      throw new Refusal('the path cannot be carried', 'do: move it');
    },
  });
  assert.deepEqual(onOwner(e).sort(), ['Q1', 'Q2']);
}));

const READS = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
const q = brief.match(/answer (Q\\d+) --read keeps/)[1];
m('answer', q, '--read', 'keeps', '--note', 'he says to leave it as it is');
`;

test('engine: an answer in words the tool does not read keeps the default in force and sends nothing back until a lead reads it', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'reads.mjs', READS), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  assert.doesNotMatch(e.ok(['next']), /answered against its default/);
  assert.match(tick(e), /L1 keeps on Q1\n.*lead lead started on L1/);
  await settle(e);
  tick(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /The answer is "niech tak zostanie"\. The tool reads only English words/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(e.json(['show', 'Q1']).answer.ruled.keeps, true);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /answered against its default|does not read against its default/);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 1);
}));

const CLOSES_UNREAD = `${HEAD}const out = m('lead', label, '--note', 'closed without reading the words');
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'close-' + label + '.txt'), out.stdout + out.stderr);
`;

test('engine: a lead call on an answer the tool cannot read stays open until the answer is read, and no second call comes meanwhile', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'closes-unread.mjs', CLOSES_UNREAD), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  for (let i = 0; i < 3; i++) { tick(e); await settle(e); }
  assert.equal(of(e, 'lead.open').filter((l) => l.situation === 'keeps').length, 1, 'one call for the unread answer, and no second one while it is open');
  assert.equal(e.json(['show', 'L1']).state, 'open', 'a close without the reading is refused');
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'close-L1.txt'), 'utf8'), /waits for the reading of Q1: its answer is in words the tool cannot read against the default/);
  assert.equal(e.json(['show', 'Q1']).answer.ruled, undefined, 'nothing was recorded as read');
}));

test('engine: a runner that cannot start asks the owner in plain words once, and keeps the cause for the agents', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', 'it is safe', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  for (let i = 0; i < 2; i++) new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  const qs = of(e, 'question');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'A helper to check finished work could not be started, so that work waits: repair how helpers start on this machine, or leave it waiting?');
  assert.match(qs[0].context, / This is about: “secure it”$/);
  assert.equal(partsProblem({ ...qs[0], nothing: qs[0].waits === 'nothing' }), null);
  assert.equal(qs[0].detail, "the reviewer runner cannot start on B1: the record's path /a b holds a character that a runner prompt cannot carry");
}));

const PHRASER = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
for (const k of JSON.parse(m('phrase', '--json').stdout).wanted) m('phrase', k, 'Auf Deutsch: ' + k);
m('lead', label, '--note', 'written in his language');
`;

test('engine: what waits on an owner who writes in another language is held back until a lead writes the tool\'s sentences in his language, once for every thing told in them, also past the daily budget', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'phraser.mjs', PHRASER), '--words', 'use the script']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  assert.equal(e.json(['owner']).waiting.find((w) => w.kind === 'idea'), undefined);
  assert.match(tick(e), /L1 phrase\n.*lead lead started on L1/);
  await settle(e);
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8'), /\n {2}A new idea, not agreed yet: \{1\}\n {2}Nobody works on it until you take it\n/);
  assert.deepEqual([e.json(['show', 'L1']).state, of(e, 'lead.close')[0].outcome], ['closed', { phrased: true }]);
  assert.deepEqual(e.json(['owner']).waiting.find((w) => w.kind === 'idea').told.slice(0, 2), ['Auf Deutsch: A new idea, not agreed yet: Die Rechnungsseite lädt schneller.', 'Auf Deutsch: Nobody works on it until you take it.']);
  e.ok(['add', 'the list remembers', '--kind', 'idea', '--why', 'lost', '--plain', 'Die Liste merkt sich die Seite.']);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 1, 'a thing told in sentences with phrases needs no call');
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'idea').length, 2);
}));

const PHRASE_FIRST = `${HEAD}for (const k of JSON.parse(m('phrase', '--json').stdout).wanted.slice(0, 1)) m('phrase', k, 'Auf Deutsch: ' + k);
`;

// an idea whose owner sees two sentences: the lead phrases the first, then the owner turns the idea down
async function phraseLeftOut(e) {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'phrase-first.mjs', PHRASE_FIRST), '--words', 'use the script']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  assert.match(tick(e), /L1 phrase\n.*lead lead started on L1/);
  await settle(e);
  const sentences = of(e, 'lead.open')[0].sentences;
  assert.ok(sentences.length > 1, 'the call records the sentences it listed');
  assert.deepEqual(e.json(['phrase']).wanted, sentences.slice(1), 'the lead wrote the first');
  e.ok(['drop', '1', '--why', 'nicht nötig', '--words', 'nicht nötig']);
  return sentences.slice(1);
}

test('engine: a phrase call a lead closes after what used its sentences stopped waiting says how many of its sentences stay without a phrase, and is not recorded as phrased', withEnv({ env: midday() }, async (e) => {
  const left = await phraseLeftOut(e);
  const closed = e.run(['lead', 'L1', '--note', 'wrote the first one']);
  assert.equal(closed.code, 0, closed.all);
  assert.match(closed.out, new RegExp(`^L1 closed: ${left.length} sentences it listed stay without a phrase, because what used them no longer waits on the owner · wrote the first one$`, 'm'));
  assert.doesNotMatch(closed.out, /every sentence has its phrase/);
  assert.deepEqual(of(e, 'lead.close').at(-1).outcome, { phrased: false });
}));

test('engine: a phrase call the engine closes once nothing waits says how many of its sentences stay without a phrase, and is not recorded as phrased', withEnv({ env: midday() }, async (e) => {
  const left = await phraseLeftOut(e);
  assert.match(tick(e), new RegExp(`L1 closed: ${left.length} sentences it listed stay without a phrase, because what used them no longer waits on the owner$`, 'm'));
  assert.deepEqual(of(e, 'lead.close').at(-1).outcome, { phrased: false });
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));

test('phrase refuses a sentence a phrase call listed once what used it no longer waits on the owner, and says so: nothing is recorded', withEnv({ env: midday() }, async (e) => {
  const [stale] = await phraseLeftOut(e);
  e.ok(['lead', 'L1', '--note', 'wrote the first one']);
  const before = e.events().length;
  assert.match(e.run(['phrase', stale, 'Auf Deutsch: ' + stale]).err, /was listed for a phrase, but what used it no longer waits on the owner, so it needs none now/);
  assert.equal(e.events().length, before);
}));
