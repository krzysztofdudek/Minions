import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf, commitFile, script } from './helpers.mjs';
import { HEAD, SLOW, setup, tick, of, settle, runner, go, openQuestions } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { allWaits, cardWaits, holderLine } from '../lib/waits.mjs';
import { HELD_COLUMNS } from '../lib/holders.mjs';
import { clockMs } from '../lib/clock.mjs';

const DAYS = 2 * 86400000;

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const QUIET = `${HEAD}process.exit(0);\n`;
const lead = (e, code = QUIET) => e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', code), '--words', 'use the script']);
const atOnce = (e) => e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
const add = (e, title, ...more) => e.ok(['add', '--tag', 'feature:work', title, '--words', 'w', ...more]).match(/^(\d+)/m)[1];
const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));
const waitCalls = (e) => of(e, 'lead.open').filter((l) => l.situation === 'wait');

// the holder of a card now, and two days later with nothing new on the record
function holder(e, no, later = 0) {
  const ctx = libCtx(e);
  return holderLine(ctx, cardOf(ctx.board(), no), clockMs() + later);
}

// every open card has a holder, or is in a wait past its limit, which is what gets a lead call
function everyCardAnswered(e, where) {
  const ctx = libCtx(e);
  const now = clockMs() + DAYS;
  const b = ctx.board();
  const over = new Set(allWaits(ctx, now).filter((w) => w.over).flatMap((w) => w.cards));
  for (const c of b.cards.values()) {
    if (!HELD_COLUMNS.includes(b.column(c))) continue;
    const h = holderLine(ctx, c, now);
    assert.ok(h.held ? h.text : over.has(c.id), `${where}: card ${c.no} in ${b.column(c)} has neither a holder nor a wait: ${h.text}`);
  }
}

// each state: what makes it (it answers the card's number), who holds the card now, and who does two days later (null: nobody, so a lead is called)
const STATES = {
  ideas: {
    'an idea of the owner\'s to let in': [(e) => e.ok(['add', '--tag', 'feature:work', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']).match(/^(\d+)/m)[1], /^the owner, whose word lets it in$/, /^the owner/],
    'an idea about commissioned work': [(e) => {
      const first = add(e, 'the first card', '--done', '--note', 'in 0.9');
      return e.ok(['add', '--tag', 'feature:work', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', first, '--plain', 'You would find things sooner.']).match(/^(\d+)/m)[1];
    }, /^the session that leads the board, whose word or the owner's lets it in$/, /^the session that leads the board/],
  },
  considering: {
    'taken in for analysis': [(e) => {
      const no = e.ok(['add', '--tag', 'feature:work', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']).match(/^(\d+)/m)[1];
      e.ok(['consider', no, '--note', 'worth a look']);
      return no;
    }, /^the session lead, which plans it with the owner, until it has left it alone for 30 min$/, null],
  },
  ready: {
    'next to start': [(e) => add(e, 'one', '--c', '[run] it works'), /^the engine: a worker to start on it$/, null],
    'no free slot': [(e) => {
      e.ok(['set', 'wip', '1', '--words', 'one']);
      e.ok(['dispatch', add(e, 'first', '--c', '[run] it works')]);
      return add(e, 'one', '--c', '[run] it works');
    }, /^its place in the queue/, /^its place in the queue/],
    'no criterion': [(e) => add(e, 'one'), /^the session that leads the board, which writes what done means for it$/, /^the session that leads the board/],
    'a question to the owner': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      e.ok(['ask', 'Blue or red?', '--context', 'The button needs a colour.', '--option', 'blue => it is blue', '--option', 'red => it is red', '--recommend', '1', '--because', 'it is calmer', '--blocks', no]);
      return no;
    }, /^the owner, asked in Q1$/, /^the owner, asked in Q1$/],
    'after a card that is held': [(e) => add(e, 'two', '--c', '[run] it works', '--after', e.ok(['add', '--tag', 'feature:work', 'an idea', '--kind', 'idea', '--plain', 'You would wait less.']).match(/^(\d+)/m)[1]), /^card 1, held by the owner/, /^card 1, held by the owner/],
    'after a card nobody holds': [(e) => add(e, 'two', '--c', '[run] it works', '--after', add(e, 'one', '--c', '[run] it works', '--needs', 'vpn')), null, null],
    'after a card that is put away': [(e) => {
      const first = add(e, 'one', '--c', '[run] it works');
      const no = add(e, 'two', '--c', '[run] it works', '--after', first);
      e.ok(['defer', first, '--why', 'not now', '--words', 'not now']);
      return no;
    }, null, null],
    'a machine that reaches what it needs': [(e) => add(e, 'one', '--c', '[run] it works', '--needs', 'vpn'), null, null],
    'a defect no command shows, worked by its criteria': [(e) => add(e, 'it jumps', '--kind', 'defect', '--c', '[see] it stays'), /^the engine: a worker to start on it$/, null],
  },
  doing: {
    'handed out by a session': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      e.ok(['dispatch', no]);
      return no;
    }, /^worker w1, handed it by the session/, null],
    'stopped on a question to the lead': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      const wt = wtOf(e.ok(['dispatch', no]));
      const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
      fs.mkdirSync(inbox, { recursive: true });
      fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { [no]: { state: 'stuck', note: 'postgres or sqlite?' } } }));
      commitFile(wt, 'a.txt', 'x\n', 'work');
      e.ok(['report', 'B1'], { cwd: wt });
      return no;
    }, /^the engine: the lead's answer to Q1$/, null],
    'reported, waits for a review': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works', '--class', 'critical');
      const wt = wtOf(e.ok(['dispatch', no]));
      commitFile(wt, 'a.txt', 'x\n', 'work');
      e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
      return no;
    }, /^the engine: a review of B1$/, null],
    'in a review a session opened': [(e) => {
      const no = STATES.doing['reported, waits for a review'][0](e);
      e.ok(['review', 'B1']);
      return no;
    }, /^r1, who reviews it in V1$/, null],
  },
  checking: {
    'the owner\'s tick': [(e) => {
      const no = add(e, 'one', '--c', '[owner] it feels right');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, /^the owner, whose tick it waits for$/, /^the owner/],
    'a look a review brings': [(e) => {
      const no = add(e, 'one', '--c', '[see] reads well');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, /^the review of the debt, which comes at the release$/, /^the review of the debt, which comes at the release$/],
    'a run nobody makes': [(e) => {
      const no = add(e, 'one', '--c', '[run:slow] it works');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, null, null],
  },
};

for (const [column, states] of Object.entries(STATES)) {
  for (const [name, [make, now, later]] of Object.entries(states)) {
    test(`holder in ${column}: ${name}: ${later ? 'held for as long as it stands' : 'a wait with nobody holding it once whoever should bring it did not'}`, withEnv({}, (e) => {
      setup(e);
      e.ok(['set', 'checks.slow.cmd', 'node -e 0', '--words', 'a slow one']);
      const no = make(e);
      assert.equal(e.json(['show', no]).column, column);
      for (const [want, ms] of [[now, 0], [later, DAYS]]) {
        const h = holder(e, no, ms);
        assert.equal(h.held, !!want, h.text);
        assert.match(h.text, want ?? /^nobody since \S+: it waits for /);
      }
      everyCardAnswered(e, name);
      assert.match(e.ok(['show', no]), /^held by: ./m);
    }));
  }
}

test('holder: an agent at work holds its card, and when it is gone the engine\'s next step does', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  add(e, 'one', '--c', '[run] it works');
  tick(e);
  assert.match(holder(e, 1, DAYS).text, /^A1, a worker at work$/);
  go(e, 'B1');
  await settle(e);
  everyCardAnswered(e, 'after its worker ended');
}));

test('cards nobody holds in Ready and Checking each get one lead call past wait.limit, next and health list them, and the cards behind one are in its call', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'checks.slow.cmd', 'node -e 0', '--words', 'a slow one']);
  add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  add(e, 'after it', '--c', '[run] it works', '--after', '1');
  add(e, 'made by hand', '--c', '[run:slow] it works');
  e.ok(['done', '3', '--note', 'made by hand', '--by', 'w7']);
  assert.doesNotMatch(tick(e), /L\d+ wait/, 'not past wait.limit yet');
  atOnce(e);
  assert.match(e.ok(['next']), /card 1 \(ready\) waits for a machine that reaches vpn and nobody brings it for /);
  assert.match(e.ok(['health', 'waits']), /^3 · card 3 \(checking\) waits for a green run of slow on main and nobody brings it .*past wait\.limit → minions run slow/m);
  const out = tick(e);
  assert.match(out, /L\d+ wait on 1\b/);
  assert.match(out, /L\d+ wait on 3\b/);
  await settle(e);
  assert.equal(waitCalls(e).length, 2, 'card 2 waits for card 1: it has no call of its own');
  const l = waitCalls(e).find((x) => x.cards.length === 2);
  assert.match(e.ok(['brief', `L${l.no}`]), /^Nobody holds this: card 1 \(ready\) waits for a machine that reaches vpn and nobody brings it, since \S+ \(.+\)\. Cards: 1 behind the vpn; 2 after it\.$/m);
  assert.match(e.run(['lead', `L${l.no}`, '--note', 'looked at it']).all, /cannot close yet: card 1 \(ready\) waits for a machine/);
  e.ok(['reach', 'vpn']);
  assert.match(tick(e), new RegExp(`L${l.no} closed: what it was raised for no longer waits`));
  await settle(e);
}));

test('once the calls on a card nobody holds are used up the owner is not asked: no more calls are raised, and the card stays a wait nobody holds, for whoever leads the board', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  atOnce(e);
  add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  for (let i = 0; i < 8; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(of(e, 'question').length, 0);
  const calls = waitCalls(e).length;
  assert.ok(calls > 0);
  for (let i = 0; i < 3; i++) tick(e);
  await settle(e);
  assert.equal(waitCalls(e).length, calls);
  assert.equal(holder(e, 1).held, false);
  assert.equal(e.json(['health']).waits.value, 1);
}));

test('a kind of wait the code does not know by name shows in health, in next and on the card, and gets its lead call', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  add(e, 'one', '--c', '[run] it works');
  const ctx = libCtx(e);
  const card = cardOf(ctx.board(), 1);
  ctx.append([{ do: 'card.edit', card: card.id, set: { criteria: [{ text: 'the weather is fine', by: 'weather' }] } }, { do: 'card.done', card: card.id, cards: [card.id], note: 'made by hand' }]);
  assert.equal(e.json(['show', '1']).column, 'checking');
  atOnce(e);
  const [w] = e.json(['health', 'waits']).items;
  assert.deepEqual([w.kind, w.label, w.over], ['unheld', '1', true]);
  assert.match(e.ok(['next']), /card 1 \(checking\) waits for .* and nobody brings it/);
  assert.match(e.ok(['show', '1']), /^held by: nobody since \S+: it waits for /m);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
}));

test('a checking card that waits for a green run of full is held by the open card it is blocked by, and gets no lead call; once that card is done it waits for nobody', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  atOnce(e);
  e.ok(['add', '--tag', 'feature:work', 'a defect in the run', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  add(e, 'waits for the whole suite', '--c', '[run:full] it works', '--after', '1');
  e.ok(['done', '2', '--note', 'made by hand', '--by', 'w7']);
  assert.equal(e.json(['show', '2']).column, 'checking');
  for (const ms of [0, DAYS]) assert.match(holder(e, 2, ms).text, /^card 1, held by the owner/);
  assert.doesNotMatch(tick(e), /L\d+ wait/);
  assert.equal(waitCalls(e).length, 0);
  assert.match(e.ok(['show', '2']), /^held by: card 1, held by the owner/m);
  e.ok(['drop', '1', '--why', 'not needed', '--words', 'not needed']);
  assert.equal(holder(e, 2, DAYS).held, false);
  assert.match(holder(e, 2, DAYS).text, /a green run of full on main$/);
}));

test('a lead call on a wait closes with --made naming an open card that holds it, though the card was not written since the call opened', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  add(e, 'waits for the card behind the vpn', '--c', '[run] it works', '--after', '1');
  e.ok(['add', '--tag', 'feature:work', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  const ctx = libCtx(e);
  const waiting = cardOf(ctx.board(), 2);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: waiting.id, key: `unheld:${waiting.id}`, cards: [waiting.id] }]);
  assert.match(e.run(['lead', 'L1', '--made', '3', '--note', 'the idea holds it']).err, /was not written or changed since/);
  assert.match(e.ok(['lead', 'L1', '--made', '1', '--note', 'the card behind the vpn holds it']), /^L1 closed: card 1 holds the outcome/m);
  assert.deepEqual([e.json(['show', 'L1']).holds, e.json(['show', 'L1']).failed], ['1', false]);
}));

test('a lead call on a card waiting for a check run, held by another open card, is refused with a hint whose moves are each accepted, and following it closes the call', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  add(e, 'the red run of full is fixed', '--c', '[run] it works', '--needs', 'vpn');
  add(e, 'waits for the whole suite', '--c', '[run:full] it works');
  e.ok(['done', '2', '--note', 'made by hand', '--by', 'w7']);
  assert.equal(e.json(['show', '2']).column, 'checking');
  const ctx = libCtx(e);
  const waiting = cardOf(ctx.board(), 2);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: waiting.id, key: `unheld:${waiting.id}`, cards: [waiting.id] }]);
  const call = { env: { MINIONS_AGENT: `${e.events()[0].id.split('.')[0]}-L1`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } };

  const decided = e.ok(['decide', 'the fix of the run holds it', '--scope', 'card:2'], call).match(/\bD\d+/)[0];
  const refused = e.run(['lead', 'L1', '--made', decided, '--note', 'decided'], call);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, /L1 cannot close yet/);
  assert.doesNotMatch(refused.all, /another open batch or card, that holds it/);
  const hint = refused.all.match(/when another open card holds it, make it wait on that card, (.+?) --after <that card>, then close with --made <that card>/);
  assert.ok(hint, refused.all);
  assert.match(hint[1], /edit 2$/);
  assert.match(e.run(['lead', 'L1', '--made', '1', '--note', 'card 1 holds it'], call).err, /was not written or changed since/, 'a card the waiting card does not wait on holds nothing');

  e.ok(['edit', '2', '--after', '1'], call);
  assert.match(e.ok(['lead', 'L1', '--made', '1', '--note', 'card 1 fixes the run it waits for'], call), /^L1 closed: /m);
  assert.deepEqual([e.json(['show', 'L1']).state, e.json(['show', 'L1']).failed], ['closed', false]);
}));

test('a lead call on a wait names only a question, a batch or a card in its finish line, refuses a decision as its close, and closes with a question to the owner about its card', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  add(e, 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--needs', 'vpn');
  const ctx = libCtx(e);
  const card = cardOf(ctx.board(), 1);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unheld:${card.id}`, cards: [card.id] }]);
  assert.match(e.ok(['brief', 'L1']), /^minions lead L1 --made <Q\|B\|card> --note "<what you decided and why, one line>"$/m);
  const decided = e.ok(['decide', 'leave it for now', '--scope', 'card:1', '--by', 'lead']).match(/\bD\d+/)[0];
  const refused = e.run(['lead', 'L1', '--made', decided, '--note', 'decided']);
  assert.equal(refused.code, 1, 'a decision holds no wait');
  assert.match(refused.all, /L1 cannot close yet/);
  assert.match(refused.all, /Or close with --made <Q\|B\|card>/);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  const asked = e.ok(['ask', 'Repair the search box before a test shows it?', '--context', 'No command shows the jump.', '--option', 'test first => a test comes first', '--option', 'now => it is repaired now', '--recommend', '1', '--because', 'it is safer', '--blocks', '1', '--by', 'lead']).match(/^Q(\d+) asked/m)[1];
  e.ok(['lead', 'L1', '--made', `Q${asked}`, '--note', 'it asks the owner']);
  assert.deepEqual([e.json(['show', 'L1']).state, e.json(['show', 'L1']).failed], ['closed', false]);
}));

test('a lead call on a wait closes with --made naming an open batch that holds it', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  add(e, 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row');
  const other = add(e, 'the second card', '--c', '[run] it works');
  const ctx = libCtx(e);
  const card = cardOf(ctx.board(), 1);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unshown:${card.id}`, cards: [card.id] }]);
  e.ok(['dispatch', other]);
  e.ok(['lead', 'L1', '--made', 'B1', '--note', 'the batch holds it']);
  assert.deepEqual([e.json(['show', 'L1']).state, e.json(['show', 'L1']).failed], ['closed', false]);
}));

// as a version of the tool did that sent the owner every defect a lead could not show
function askedAsBefore(e) {
  add(e, 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row');
  const ask = e.ok(['ask', 'Repair it before a test shows it?', '--context', 'No test shows it.', '--option', 'test first => a test comes first', '--option', 'now => it is repaired now', '--recommend', '1', '--because', 'it is safer', '--blocks', '1', '--by', 'lead']);
  assert.match(ask, /^Q1 asked/m);
  const ctx = libCtx(e);
  const b = ctx.board();
  const card = cardOf(b, 1);
  const q = [...b.questions.values()][0];
  const [l] = ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unshown:${card.id}`, cards: [card.id] }]);
  ctx.append([{ do: 'lead.close', lead: l.id, note: 'asked the owner', outcome: { made: q.id } }]);
}

test('a question an earlier version had a lead ask the owner about a defect no command shows holds nothing: the lead takes it back, and no call is raised on the defect, which goes to a worker', withEnv({}, async (e) => {
  setup(e);
  askedAsBefore(e);
  assert.match(holder(e, 1).text, /^nobody since \S+: it waits for the lead to take Q1 back and decide it$/);
  assert.match(e.run(['answer', 'Q1', '--take-back', '--note', 'mine', '--by', 'w7']).err, /taken back by the lead, not by w7/);
  lead(e);
  assert.doesNotMatch(tick(e), /L2 wait on 1\b/, 'a defect no command shows raises no call');
  e.ok(['answer', 'Q1', '--take-back', '--note', 'a defect no command shows is worked by its criteria', '--by', 'lead']);
  assert.equal(e.json(['owner']).waiting.filter((w) => w.kind === 'question').length, 0);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
}));

test('a product question about a defect no command shows, which a lead of an earlier version left with the owner, stays his and cannot be taken back', withEnv({}, async (e) => {
  setup(e);
  askedAsBefore(e);
  const ctx = libCtx(e);
  const b = ctx.board();
  const card = cardOf(b, 1);
  const [l2] = ctx.append([{ do: 'lead.open', no: 2, situation: 'wait', ref: card.id, key: `unshown:${card.id}`, cards: [card.id] }]);
  ctx.append([{ do: 'lead.close', lead: l2.id, note: 'it asks what the product should do', outcome: { made: [...b.questions.values()][0].id, product: true } }]);
  lead(e);
  assert.equal(e.json(['show', 'L2']).state, 'closed');
  assert.deepEqual(holder(e, 1, DAYS), { held: true, text: 'the owner, asked in Q1' });
  assert.match(e.run(['answer', 'Q1', '--take-back', '--note', 'mine', '--by', 'lead']).err, /Q1 is not the lead's to take back/);
  tick(e);
  await settle(e);
  assert.equal(waitCalls(e).length, 2, 'no further call');
  assert.equal(e.json(['owner']).waiting.filter((w) => w.kind === 'question').length, 1);
}));

test('a question that no lead asked about a defect it could not show is never taken back', withEnv({}, (e) => {
  setup(e);
  const no = STATES.ready['a question to the owner'][0](e);
  assert.match(e.run(['answer', 'Q1', '--take-back', '--note', 'mine', '--by', 'lead']).err, /Q1 is not the lead's to take back/);
  assert.equal(holder(e, no).text, 'the owner, asked in Q1');
  assert.deepEqual(cardWaits(libCtx(e)), []);
}));

// card 1 is in batch B1 and its worker has reported it; the question to the owner about card 1, which a lead may take back, holds B1
function reportedUnderQuestion(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  atOnce(e);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', QUIET), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  add(e, 'the search box jumps', '--c', '[run] it works');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'search.txt', 'search\n', '1: the search box');
  assert.match(e.ok(['ask', 'Repair it before a test shows it?', '--context', 'No test shows it.', '--option', 'test first => a test comes first', '--option', 'now => it is repaired now', '--recommend', '1', '--because', 'it is safer', '--blocks', '1', '--by', 'lead']), /^Q1 asked/m);
  const ctx = libCtx(e);
  const b = ctx.board();
  const card = cardOf(b, 1);
  const q = [...b.questions.values()][0];
  const [l] = ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unshown:${card.id}`, cards: [card.id] }]);
  ctx.append([{ do: 'lead.close', lead: l.id, note: 'asked the owner', outcome: { made: q.id } }]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
}

test('a lead called on a batch that waits for a question it may take back leaves that question with the owner, as his', withEnv({}, async (e) => {
  reportedUnderQuestion(e);
  lead(e, `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief.txt'), m('brief', label).stdout);
m('lead', label, '--made', 'Q1', '--note', 'it asks what the product should do');
`);
  assert.match(tick(e), /L2 wait on B1\b/);
  await settle(e);
  const brief = fs.readFileSync(path.join(e.base, 'brief.txt'), 'utf8');
  assert.match(brief, /^Nobody holds this: B1 waits for the lead to take Q1 back and decide it/m);
  assert.match(brief, /When it asks what the product should do, it stays with him: .*lead L2 --made Q1/);
  assert.equal(e.json(['show', 'L2']).state, 'closed');
  assert.match(e.run(['answer', 'Q1', '--take-back', '--note', 'mine', '--by', 'lead']).err, /Q1 is not the lead's to take back/);
  assert.deepEqual(holder(e, 1, DAYS), { held: true, text: 'the owner, asked in Q1' });
}));

test('once a lead has left such a question with the owner, no further lead call is raised for its batch while the question stays open, past wait.limit', withEnv({}, async (e) => {
  reportedUnderQuestion(e);
  lead(e, `${HEAD}m('lead', label, '--made', 'Q1', '--note', 'it asks what the product should do');\n`);
  assert.match(tick(e), /L2 wait on B1\b/);
  await settle(e);
  for (let i = 0; i < 3; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(waitCalls(e).length, 2, 'the call that asked the owner and the one that left it with him, and no more');
  assert.deepEqual(holder(e, 1, DAYS), { held: true, text: 'the owner, asked in Q1' });
}));

test('a lead called on a batch that waits for a question it may take back can still take it back and decide it', withEnv({}, async (e) => {
  reportedUnderQuestion(e);
  lead(e, `${HEAD}m('answer', 'Q1', '--take-back', '--note', 'a defect no command shows is the lead\\'s');
m('cancel', 'B1', '--why', 'the lead takes the search box into its own repair');
m('lead', label, '--made', 'B1', '--note', 'the question was the lead\\'s to decide');
`);
  assert.match(tick(e), /L2 wait on B1\b/);
  await settle(e);
  assert.equal(e.json(['show', 'L2']).state, 'closed');
  assert.deepEqual(openQuestions(e), [], 'the lead took Q1 back');
  assert.equal(e.json(['show', 'B1']).state, 'cancelled');
}));

test('a lead call on a requirement waiting for its cutting names the cut that finishes it, and once cutting is finished it names the proof its criteria still wait for', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  atOnce(e);
  const req = e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--area', 'billing', '--plain', 'Invoices show the tax.', '--c', '[run] the tax shows on every invoice', '--words', 'agreed']).match(/^(\d+)/m)[1];
  add(e, 'tax on each line', '--after', req, '--c', '[run] each line shows its tax');
  assert.match(tick(e), /L\d+ wait on 1\b/);
  await settle(e);
  const [l] = waitCalls(e);
  const first = e.ok(['brief', `L${l.no}`]);
  assert.match(first, /^- bring what it waits for, or free it from that: .* cut 1 --finished --note/m);
  assert.doesNotMatch(first, /^- bring what it waits for, or free it from that: .* show /m);
  e.ok(['cut', req, '--finished', '--note', 'nothing more is cut from it']);
  tick(e);
  const then = e.ok(['brief', `L${l.no}`]);
  assert.match(then, /^- bring what it waits for, or free it from that: .* probe 1 --test /m);
  assert.doesNotMatch(then, /^- bring what it waits for, or free it from that: .* (show|cut) /m);
}));
