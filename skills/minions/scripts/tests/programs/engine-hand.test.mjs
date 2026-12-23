import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, codeOf } from '../board.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { MARKERS, tick, settle, coming, libCtx } from '../engine-kit.mjs';
import { setup, card, roles, questions, leadCalls, stallReview } from '../engine-tree-kit.mjs';

const drifts = async (e) => {
  setup(e);
  await stallReview(e);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke' }] }));
  e.ok(['verdict', 'V1', '--code', code]);
};

test("engine: a review whose reviewer ends as often as attempts allows with no verdict goes to the lead and is no agent's: the owner is asked nothing; next, owner and health show it stalled", withEnv({}, async (e) => {
  setup(e);
  const no = await stallReview(e);
  const t = tick(e);
  assert.doesNotMatch(t, /L1|Q1/);
  tick(e);
  assert.equal(questions(e).length, 0);
  assert.equal(leadCalls(e).length, 0);
  assert.deepEqual(roles(e), ['worker', 'reviewer', 'reviewer']);
  assert.deepEqual(coming(e), [['reviewer', 'V1', "the lead's decision: its reviewer ended 2 times without a verdict (last: failed, A3)"]]);
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`^review open: V1 of B1 · cards ${no} · reviewer r1 · stalled: its reviewer ended 2 times without a verdict \\(last: failed, A3\\)$`, 'm'));
  assert.match(next, /^\d+\. V1 of B1 is stalled: its reviewer ended 2 times without a verdict \(last: failed, A3\); the engine starts it no more, and nothing lands meanwhile +→ minions review B1 {3}\(a fresh reviewer by hand\) {3}or {3}minions cancel B1 --why "…"$/m);
  assert.match(next, /· stale 1 ·/);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you: nothing$/m);
  assert.match(owner, new RegExp(`^- V1 of B1 · cards ${no} · reviewer r1 · stalled: `, 'm'));
  const h = e.json(['health']).stalled;
  assert.deepEqual([h.value, h.level, h.detail], [1, 'warn', 'V1']);
  const view = e.json(['board']);
  assert.equal(view.board.engine.waitsOnOwner, 0);
  assert.deepEqual(view.waiting, []);
  assert.deepEqual(view.settle, []);
  assert.deepEqual(view.matters.map((x) => [x.kind, x.cards]), [['stalled', [no]]]);
  assert.equal(view.titles[no], view.columns.doing[0].cards[0].title);
  assert.deepEqual(view.agents.map((a) => a.cards), view.agents.map(() => [no]));
  assert.deepEqual(view.agents.map((a) => [a.role, a.name]).slice(0, 2), [['worker', 'w1'], ['reviewer', 'r1']]);
  assert.equal(view.roles.w1, 'worker');
  assert.ok(view.feed.some((f) => /^worker A1 started on B1$/.test(f.text) && f.cards[0] === no));
  e.ok(['set', 'attempts', '3', '--words', 'one more try']);
  assert.match(tick(e), /A4 reviewer r1 started on V1/);
}));

test('engine: a drift entry waits for the lead as a move of the console and goes to its thread, and the engine asks the owner nothing', withEnv({}, async (e) => {
  await drifts(e);
  assert.doesNotMatch(tick(e), /to the owner/);
  tick(e);
  assert.equal(questions(e).length, 0);
  assert.equal(leadCalls(e).length, 0);
  assert.match(e.ok(['next']), /V1 saw work that went beyond what was asked \(V1 drift 1\): "A page changed: keep it\?" +→ minions drift V1 1 --criterion <requirement>\.<n>\|--card <n> --note "<why, one line>" {3}or {3}when he has said it stays: minions drift V1 1 --words "<his exact words>" --note "<why, one line>" {3}or {3}when it goes against his words or changes what he sees or gets: minions ask "A page changed: keep it\?" .*, then minions drift V1 1 --asked <Q> --note "<why, one line>"$/m);
  const [d] = watchEvents(libCtx(e)).filter((x) => x.event === 'decide');
  assert.match(d.line, /^drift · V1 saw work that went beyond what was asked \(V1 drift 1\)/);
}));

test('engine: the session settles a drift entry with drift, and the move leaves the console', withEnv({}, async (e) => {
  await drifts(e);
  assert.match(e.run(['drift', 'V1', '1', '--note', 'nobody sees it']).err, /a drift entry is settled with one of --criterion, --card, --asked, --words/);
  assert.match(e.ok(['drift', 'V1', '1', '--words', 'leave it', '--note', 'nobody sees it']), /^V1 drift 1 settled: kept by his words: "leave it" · nobody sees it$/m);
  assert.doesNotMatch(e.ok(['next']), /saw work that went beyond/);
  assert.match(e.ok(['show', 'V1']), /^drift: A page changed: keep it\? → kept by his words: "leave it" \(V1 drift 1\): nobody sees it$/m);
  assert.match(e.run(['drift', 'V1', '1', '--words', 'leave it', '--note', 'again']).err, /V1 drift 1 is settled already/);
  assert.equal(questions(e).length, 0);
  assert.equal(leadCalls(e).length, 0);
}));

test('engine: a batch sent back for conflict markers gets no new worker until the owner has cleared them; then it lands', withEnv({}, async (e) => {
  setup(e, { worker: MARKERS });
  const c1 = card(e, 'merge fixture', '[run] it works', ['--area', 'a']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['worker', 'B1', 'a word on its conflict markers, from whoever leads the board']]);
  const t = tick(e);
  assert.doesNotMatch(t, /started|escalated/);
  tick(e);
  assert.deepEqual(roles(e), ['worker']);
  assert.equal(leadCalls(e).length, 0);
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`^\\d+\\. B1 came back for conflict markers in fixture\\.txt:1, fixture\\.txt:3, fixture\\.txt:5: settle it, or write it up for the owner → minions ask .* --blocks ${c1}$`, 'm'));
  assert.equal(e.json(['board']).board.engine.waitsOnOwner, 0);
  e.ok(['fine', 'B1', '--words', 'the fixture keeps them']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.thing(c1).column, 'done');
}));
