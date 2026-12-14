import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { boardSummary } from '../lib/hub.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { dispatch } from '../lib/batches.mjs';
import { cmdCarry } from '../lib/cmd-board.mjs';
import { proposals } from '../lib/moves.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { append } from '../lib/store.mjs';
import { Refusal } from '../lib/util.mjs';

const ctxOf = (e, args = [], command = 'test') => {
  const ctx = new Ctx({ args: parseArgs(args), cwd: e.dir, env: e.env(), stdin: () => '', command });
  ctx.root = e.dir;
  return ctx;
};

const refused = (fn) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof Refusal) return `${err.message}\n${err.hint ?? ''}`;
    throw err;
  }
  assert.fail('nothing was refused');
};

const readyCard = (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--words', 'yes']);
};

test('a ready card carried by a thread shows in work by its carrier with its progress file in next, owner and the hub, and done --note closes it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'cut the requirement tree from the tickets', '--plain', 'the tree of requirements', '--c', '[see] the tree is written', '--words', 'yes']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.run(['carry', '1', '--progress', 'tree.md']).err, /needs who carries it/);
  assert.match(e.run(['carry', '1', '--carrier', 'thread 7f3a']).err, /needs the file its progress is written to/);

  const progress = path.join(e.dir, 'tree progress.md');
  assert.match(e.ok(['carry', '1', '--carrier', 'thread 7f3a', '--progress', 'tree progress.md']), /^card 1 is in work, carried outside a batch by thread 7f3a, progress in .*tree progress\.md/m);
  const shown = e.json(['show', '1']);
  assert.equal(shown.column, 'doing');
  assert.deepEqual({ carrier: shown.carried.carrier, progress: shown.carried.progress }, { carrier: 'thread 7f3a', progress });
  assert.match(shown.holder.text, /^thread 7f3a, which carries it outside a batch and writes its progress in /);

  const next = e.ok(['next']);
  assert.match(next, /^cards: .*1 doing in 0 batches \(1 carried outside one\)/m);
  assert.ok(next.includes(`in work outside a batch: card 1 (cut the requirement tree from the tickets), carried by thread 7f3a, progress in ${progress}`), next);
  const owner = e.ok(['owner']);
  assert.ok(owner.includes(`in work outside a batch:\n- 1 cut the requirement tree from the tickets · carried by thread 7f3a, progress in ${progress}`), owner);
  assert.deepEqual(e.json(['owner']).carried.map((x) => [x.no, x.carrier, x.progress]), [[1, 'thread 7f3a', progress]]);

  const hub = boardSummary(e.dir);
  assert.equal(hub.columns.doing, 1);
  assert.equal(hub.columns.ready, 0);
  assert.deepEqual(hub.turn.carried.map((x) => [x.no, x.carrier, x.progress]), [[1, 'thread 7f3a', progress]]);
  assert.equal(hub.stops, 0, 'a carried card asks nobody to turn the engine on');
  assert.deepEqual(e.json(['board']).columns.carried.map((c) => [c.no, c.carried.carrier]), [[1, 'thread 7f3a']]);

  assert.match(e.run(['dispatch', '1']).err, /card 1 is carried outside a batch by thread 7f3a.*no batch takes it while it is carried/);

  e.ok(['done', '1', '--note', 'the tree is written']);
  const closed = e.json(['show', '1']);
  assert.notEqual(closed.column, 'doing');
  assert.equal(closed.carried, undefined);
  assert.doesNotMatch(e.ok(['next']), /in work outside a batch|carried outside one/);
  assert.doesNotMatch(e.ok(['owner']), /in work outside a batch/);
  assert.deepEqual(boardSummary(e.dir).turn.carried, []);
}));

test('a carrier is taken off with a reason, and only a card in Ready is carried', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--words', 'yes']);
  e.ok(['add', 'an idea', '--plain', 'p', '--c', '[see] it is there']);
  assert.match(e.run(['carry', '2', '--carrier', 'thread 1', '--progress', 'p.md']).err, /card 2 is ideas: only a card in Ready is taken into work/);
  e.ok(['carry', '1', '--carrier', 'thread 1', '--progress', 'p.md']);
  assert.match(e.ok(['carry', '1', '--carrier', 'thread 2', '--progress', 'q.md']), /carried outside a batch by thread 2, progress in .*q\.md/);
  assert.match(e.run(['carry', '1', '--off']).err, /needs --why/);
  assert.match(e.ok(['carry', '1', '--off', '--why', 'the thread ended']), /^card 1 is carried by nobody now: ready again$/m);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('a carry recorded after a dispatch read the board refuses the batch, under the record lock, naming its carrier', withEnv({}, (e) => {
  readyCard(e);
  const ctx = ctxOf(e);
  const card = [...ctx.board().cards.values()].find((c) => c.no === 1);
  e.ok(['carry', '1', '--carrier', 'a design thread', '--progress', 'p.md']);
  const why = refused(() => dispatch(ctx, [card], {}));
  assert.match(why, /card 1 was carried outside a batch by a design thread while this batch was being made: no batch takes it while it is carried; nothing is recorded/);
  assert.match(why, /carry 1 --off --why/);
  assert.doesNotMatch(e.ok(['show', '1']), /^batch: /m);
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.equal(e.json(['show', '1']).carriers, undefined);
}));

test('a batch opened after a carry read the board refuses the carry, under the record lock, naming the batch', withEnv({}, (e) => {
  readyCard(e);
  const ctx = ctxOf(e, ['1', '--carrier', 'a design thread', '--progress', 'p.md'], 'carry');
  ctx.board();
  e.ok(['dispatch', '1']);
  assert.match(refused(() => cmdCarry(ctx)), /card 1 was given to B1 while this carry was being recorded, and its worker carries it; nothing is recorded\n.*show B1/);
  const shown = e.json(['show', '1']);
  assert.equal(shown.carried, undefined);
  assert.equal(shown.carriers, undefined);
}));

test('the engine, which proposed a card before it was carried, is refused its batch, and a fresh read neither proposes it nor offers it in next', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--tag', 'r', '--words', 'yes']);
  e.ok(['set', 'engine.tags', 'r', '--words', 'r']);
  assert.match(e.ok(['next']), /dispatch 1\b/);
  const ctx = engineCtx(e.dir, e.env());
  const [p] = proposals(ctx.board(), { every: true });
  assert.deepEqual(p.cards.map((c) => c.no), [1]);
  e.ok(['carry', '1', '--carrier', 'a design thread', '--progress', 'p.md']);
  assert.match(refused(() => dispatch(ctx, p.cards, { here: false })), /card 1 was carried outside a batch by a design thread/);
  ctx.invalidate();
  assert.deepEqual(proposals(ctx.board(), { every: true }), []);
  assert.doesNotMatch(e.ok(['next']), /dispatch 1\b/);
}));

test('dispatch refuses a carried card whatever column it reads, naming its carrier and the line that takes it off', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--tag', 'shelf', '--words', 'yes']);
  e.ok(['carry', '1', '--carrier', 'thread 9', '--progress', 'p.md']);
  e.ok(['tag', 'shelf', '--park', '--words', 'w']);
  assert.equal(e.json(['show', '1']).column, 'parked');
  const err = e.run(['dispatch', '1', '--here']).err;
  assert.match(err, /card 1 is carried outside a batch by thread 9, progress in .*p\.md: no batch takes it while it is carried/);
  assert.match(err, /carry 1 --off --why/);
}));

test('a record that holds a card both carried and in an open batch names its two carriers in show and doctor, and gives it no further batch', withEnv({}, (e) => {
  readyCard(e);
  e.ok(['dispatch', '1']);
  const id = [...ctxOf(e).board().cards.values()].find((c) => c.no === 1).id;
  append(e.dir, { by: 'lead' }, [{ do: 'card.carry', card: id, carrier: 'a design thread', progress: 'p.md' }], e.env());
  const shown = e.json(['show', '1']);
  assert.deepEqual(shown.carriers, ['B1', 'a design thread']);
  assert.match(e.ok(['show', '1']), /^card 1 has two carriers: B1 and a design thread outside a batch: no further batch is given it; one of them lets it go: .*carry 1 --off --why "…".* or .*cancel B1 --why "…"/m);
  assert.match(e.ok(['doctor']), /^card 1 has two carriers: B1 and a design thread outside a batch: one of them lets it go/m);
  e.ok(['cancel', 'B1', '--why', 'the thread carries it']);
  assert.match(e.run(['dispatch', '1']).err, /card 1 is carried outside a batch by a design thread/);
  assert.doesNotMatch(e.ok(['doctor']), /two carriers/);
}));
