import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';
import { owner, SUITE, board, leaf, card, commit, land, takeOut, met, wayOf, prove, see, forgetful, moment, twoProofs } from '../Criteria kit.mjs';
import { asking } from '../Random orders kit.mjs';
import { cardsToOpen } from '../../lib/opens.mjs';

test('a criterion that moves word for word to another requirement waits there for the card the owner returned', withEnv({}, (e) => {
  const { run: from, no } = twoProofs(e);
  const to = leaf(e, 'the lists', '[see] the list opens');
  const prints = card(e, `${to}.1`);
  owner(e, 'return', String(no));
  owner(e, 'edit', String(to), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(prints));
  e.ok(['edit', String(prints), '--under', `${to}.3`]);
  owner(e, 'retire', String(from), '--in', 'C1', '--into', String(to));
  land(e, prints, 'print.txt');
  assert.equal(wayOf(e), 'in force');
  prove(e);
  assert.deepEqual(met(e, to), [false, false, false]);
  assert.match(e.ok(['show', String(to)]), new RegExp(`2\\. pending: \\[run:slow\\] the export passes: not met until card ${no}, which the owner returned, lands again`));
  land(e, no, 'export-2.txt');
  prove(e);
  assert.deepEqual(met(e, to), [false, true, false]);
}));

test('a criterion of a returned card that the owner rewords is proven by a result named on the new words and passed since', withEnv({}, (e) => {
  const { run, no } = twoProofs(e);
  owner(e, 'return', String(no));
  prove(e);
  assert.deepEqual(met(e, run), [false]);
  owner(e, 'edit', String(run), '--replace-c', '[run:slow] every export passes');
  e.ok(['probe', String(run), '--test', 'export', '--criterion', '1', '--why', 'says the same']);
  assert.deepEqual(met(e, run), [false], 'the last result is older than the words');
  prove(e);
  assert.deepEqual(met(e, run), [true]);
}));

const REWRITE = ['scrub', '--words', 'yes'];
for (const [when, acts] of [
  ['between a revert and the next landing', (e, no) => {
    owner(e, 'revert', 'B1', '--why', 'no');
    e.ok(REWRITE);
    land(e, no, 'export-2.txt', 'the export again');
  }],
  ['at the tip a result is given for next', (e, no) => {
    owner(e, 'revert', 'B1', '--why', 'no');
    land(e, no, 'export-2.txt', `${no}: the export again`);
    e.ok(REWRITE);
  }],
]) {
  test(`a history written anew ${when} keeps the later result a proof, and one that lists the test no more breaks it`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(req), '--test', 'export', '--criterion', '1']);
    const no = card(e, `${req}.1`);
    land(e, no, 'export.txt', `${no}: add the export`);
    prove(e);
    acts(e, no);
    prove(e);
    assert.deepEqual(met(e, req), [true]);
    takeOut(e, 'export-2.txt');
    prove(e);
    assert.deepEqual(met(e, req), [false]);
  }));
}

// Each row is one order of acts on a criterion two cards bring, a and b. t is the moment the owner speaks: after it the criterion was met or not (after),
// and at the end it reads met or not, with the act that last took it away.
const ORDERS = [
  ['nothing lands', ['t'], { met: false, after: false, lost: null }],
  ['it was met before and stays met', ['a lands', 'proof', 't'], { met: true, after: true, lost: null }],
  ['it was lost before', ['a lands', 'proof', 'a reverted', 't'], { met: false, after: false, lost: 'batch.revert' }],
  ['it lands and nothing proves it', ['a lands', 't', 'b lands', 'b reverted', 'b dropped'], { met: false, after: false, lost: null }],
  ['met by the other card, whose landing is reverted and which is dropped', ['a lands', 't', 'b lands', 'proof', 'b reverted', 'b dropped'], { met: false, after: true, lost: 'batch.revert' }],
  ['met by the other card, which is returned and dropped', ['a lands', 't', 'b lands', 'proof', 'b returned', 'b dropped'], { met: false, after: true, lost: 'card.return' }],
  ['met, lost and met again', ['a lands', 'proof', 't', 'a reverted', 'b lands', 'proof'], { met: true, after: true, lost: 'batch.revert' }],
  ['a result breaks it', ['a lands', 'proof', 't', 'test gone', 'proof'], { met: false, after: true, lost: 'run' }],
];

for (const [name, acts, want] of ORDERS) {
  test(`a criterion remembers when it was last met and what took it away: ${name}`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(req), '--test', 'export', '--criterion', '1']);
    const cards = { a: card(e, `${req}.1`), b: card(e, `${req}.1`) };
    const batches = {};
    let t = null;
    for (const act of acts) {
      const [who, what] = act.split(' ');
      const no = String(cards[who]);
      if (act === 't') t = asking(e).n;
      else if (act === 'proof') prove(e);
      else if (act === 'test gone') takeOut(e, 'export.txt');
      else if (what === 'lands') batches[who] = land(e, no, who === 'a' ? 'export.txt' : 'export-2.txt').match(/^(B\d+) landed/m)[1];
      else if (what === 'reverted') owner(e, 'revert', batches[who], '--why', 'no');
      else if (what === 'returned') owner(e, 'return', no);
      else owner(e, 'drop', no, '--why', 'no');
    }
    const b = forgetful(e);
    const r = b.cardOf(String(req));
    const [x] = b.criteriaMet(r);
    assert.deepEqual({ met: x.met, after: b.metAfter(r, 0, t), lost: x.lostAt?.do ?? null }, want);
    if (want.lost && !x.met) assert.ok(x.metAt.n < x.lostAt.n);
  }));
}

// the result comes while the export is named elsewhere: by other words for a time, or by a requirement that took it over until its card was reverted
for (const [how, away, back] of [
  ['its words asked for another check for a time', (e, no) => {
    owner(e, 'edit', String(no), '--replace-c', '[run:fast] the export passes');
  }, (e, no) => {
    owner(e, 'edit', String(no), '--replace-c', '[run:slow] the export passes');
  }],
  ['a change that moved it to another requirement was reverted', (e, no) => {
    const to = leaf(e, 'the lists', '[see] the list opens');
    const prints = card(e, `${to}.1`);
    owner(e, 'edit', String(to), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(prints));
    e.ok(['edit', String(prints), '--under', `${to}.3`]);
    owner(e, 'retire', String(no), '--in', 'C1', '--into', String(to));
    land(e, prints, 'print.txt');
    assert.equal(wayOf(e), 'in force');
  }, (e) => {
    owner(e, 'revert', 'B2', '--why', 'not this way');
    assert.equal(wayOf(e), 'on its way');
  }],
]) {
  for (const [first, then] of [['green', 'red'], ['red', 'green']]) {
    test(`a criterion hears a result that turned ${then} while ${how}`, withEnv({}, (e) => {
      board(e);
      const no = leaf(e, 'the list exports', '[run:slow] the export passes');
      e.ok(['probe', String(no), '--test', 'export', '--criterion', '1']);
      land(e, card(e, `${no}.1`), 'export.txt');
      if (first === 'red') takeOut(e, 'export.txt');
      prove(e);
      assert.deepEqual(met(e, no), [first === 'green']);
      away(e, no);
      if (then === 'red') takeOut(e, 'export.txt');
      else commit(e, 'export-2.txt');
      prove(e);
      back(e, no);
      assert.deepEqual(met(e, no), [then === 'green']);
    }));
  }
}

test('naming the product anew takes nothing from what was proven before, however many runs came since', withEnv({}, (e) => {
  const { run, look, reads } = twoProofs(e);
  const since = asking(e).criteriaMet(asking(e).cardOf(String(run)))[0].since.n;
  // more whole runs than the board keeps for a test named later
  for (let i = 0; i < 21; i++) prove(e);
  owner(e, 'set', 'product', 'the-shop');
  assert.deepEqual(reads(), [true, true]);
  assert.equal(asking(e).criteriaMet(asking(e).cardOf(String(run)))[0].since.n, since);
  assert.equal(e.json(['show', String(look)]).column, 'delivered');
}));

for (const [which, key] of [['whole check', 'cmd'], ['chosen tests', 'only']]) {
  test(`putting back the command of the ${which} brings back what its results had proven, and a result under another command never counts for it`, withEnv({}, (e) => {
    board(e);
    const suite = script(e, 'suite.mjs', SUITE);
    if (key === 'only') owner(e, 'set', 'checks.slow.only', `${suite} {tests}`);
    const no = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(no), '--test', 'export', '--criterion', '1']);
    // with a command for chosen tests, the landing runs them and nothing else lists the export
    prove(e);
    land(e, card(e, `${no}.1`), 'export.txt');
    if (key === 'cmd') prove(e);
    assert.deepEqual(met(e, no), [true]);
    const [was, other] = key === 'cmd' ? [suite, `${suite} again`] : [`${suite} {tests}`, `${suite} again {tests}`];
    owner(e, 'set', `checks.slow.${key}`, other);
    assert.deepEqual(met(e, no), [false], 'the result is of another command');
    owner(e, 'set', `checks.slow.${key}`, was);
    assert.deepEqual(met(e, no), [true]);
  }));
}

test('a revert clears what its landing brought and not what the card names since, once the owner returned the card and it moved to another criterion', withEnv({}, (e) => {
  const { run: exports, no } = twoProofs(e);
  const opens = leaf(e, 'the list opens', '[see] it opens');
  land(e, card(e, `${opens}.1`), 'open.txt');
  see(e, opens);
  owner(e, 'return', String(no));
  e.ok(['edit', String(no), '--under', `${opens}.1`]);
  land(e, no, 'open-2.txt');
  prove(e);
  assert.deepEqual([met(e, exports), met(e, opens)], [[true], [true]]);
  owner(e, 'revert', 'B1', '--why', 'the export goes');
  assert.deepEqual([met(e, exports), met(e, opens)], [[false], [true]]);
}));

test('the engine would open a card for a criterion that waits for a returned card which names another one now, once a result says how it stands', withEnv({}, (e) => {
  const { run: exports, no } = twoProofs(e);
  const opens = leaf(e, 'the list opens', '[see] it opens');
  owner(e, 'tag', 'feature:work', '--title', 'the work');
  owner(e, 'set', 'engine.tags', 'feature:work');
  owner(e, 'edit', String(exports), '--tag', 'feature:work');
  owner(e, 'return', String(no));
  const opened = () => cardsToOpen(asking(e)).map((x) => `${x.req.no}.${x.criteria}`);
  assert.deepEqual(opened(), [], 'the returned card names it');
  e.ok(['edit', String(no), '--under', `${opens}.1`]);
  assert.deepEqual(opened(), [], 'nothing was heard of it since');
  prove(e);
  assert.deepEqual(met(e, exports), [false]);
  assert.deepEqual(opened(), [`${exports}.1`]);
}));
