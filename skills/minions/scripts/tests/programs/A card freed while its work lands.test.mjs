import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX } from '../Say kit.mjs';
import { ON_TRIAL, beaten } from '../Shared present kit.mjs';
import { checkoutOf, heldBy, holds, shopsWithCard, tipOf } from '../Two shops kit.mjs';

// holds for the push that carries this act to the shared record
const carries = (act) => `while read was now ref; do git log --format=%s "$was..$now"; done | grep -q ': ${act} '`;

// the first machine lands B1, and the second one runs these commands to their end just before this act of the landing is taken: its check (run), or the note that comes right before the push of the work (batch.landing)
function landsBeaten(e, commandsFor, act) {
  const { origin, one, two, code, card } = shopsWithCard(e);
  one.ok('set', 'land.auto', 'false', '--words', 'I land it myself');
  one.ok('dispatch', String(card));
  const wt = checkoutOf(one, 1);
  const work = commitFile(wt, 'opens.txt', 'it does\n', 'the door shuts');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  two.ok('sync');
  const targets = () => [code, one.shop].map(tipOf);
  const was = targets();
  const raced = beaten(e, origin, two, commandsFor(String(card)), carries(act));
  const said = one.run('land', 'B1').all;
  assert.match(raced(), new RegExp(`^card ${card} freed`, 'm'));
  assert.match(said, /B1 holds no card any more: card \d+ was freed by two on \S+ at \S+, in the words "take it over"/);
  assert.deepEqual(targets(), was, 'nothing is pushed, and no branch moved');
  assert.equal(git(wt, 'rev-parse', 'HEAD'), work, 'the checkout is back on its branch');
  one.ok('sync');
  return { one, two, card, wt };
}
const FREES = (card) => ['cancel', card, '--why', 'it stands', '--words', 'take it over'];

test('work whose card is freed on another machine at the moment it lands does not land, and that machine is told who freed it', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = landsBeaten(e, FREES, 'run');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['ready', 'ready']);
}));

test('a landing whose card another machine freed and took just before the push pushes nothing, and the card stays with that machine', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, card } = landsBeaten(e, (no) => [FREES(no), ['dispatch', no]], 'batch.landing');
  assert.deepEqual([one, two].map((m) => m.card(card).held.here), [false, true]);
  assert.match(one.refused('dispatch', String(card)), heldBy(card, 'two'));
  assert.ok(!holds(checkoutOf(two, 1), 'opens.txt'));
}));

test('of a drop and a batch, and of two carriers, made at one moment on two machines, the later one is refused and told who holds the card', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, there, card } = shopsWithCard(e);
  const more = e.card('The door locks', '[see] it locks', [], { cwd: one.dir });
  two.ok('sync');
  const carry = (who) => ['carry', String(more), '--carrier', `the thread of ${who}`, '--progress', 'progress.md'];
  for (const [first, second, says] of [
    [['dispatch', String(card)], ['drop', String(card), '--why', 'no door'], heldBy(card, 'two', '')],
    [carry('two'), carry('one'), heldBy(more, 'two', ', carried outside a batch by the thread of two: nobody here carries it')],
  ]) {
    const raced = beaten(e, origin, two, first);
    const said = one.refused(...second);
    raced();
    assert.match(said, says);
    assert.match(said, /nothing is recorded/);
    assert.equal(there(), two.tip());
  }
}));
