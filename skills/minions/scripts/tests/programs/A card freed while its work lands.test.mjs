import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, git, withEnv } from '../board.mjs';
import { POSIX } from '../Say kit.mjs';
import { ON_TRIAL, beaten } from '../Shared present kit.mjs';
import { checkoutOf, heldBy, shopsWithCard } from '../Two shops kit.mjs';

test('work whose card is freed on another machine at the moment it lands does not land, and that machine is told who freed it', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, card } = shopsWithCard(e);
  one.ok('set', 'land.auto', 'false', '--words', 'I land it myself');
  one.ok('dispatch', String(card));
  const wt = checkoutOf(one, 1);
  const work = commitFile(wt, 'opens.txt', 'it does\n', 'the door shuts');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  two.ok('sync');
  const target = git(one.shop, 'rev-parse', 'main');
  const raced = beaten(e, origin, two, ['cancel', String(card), '--why', 'it stands', '--words', 'take it over']);
  const said = one.run('land', 'B1');
  assert.match(raced(), new RegExp(`^card ${card} freed`, 'm'));
  assert.match(said.all, /B1 holds no card any more: card \d+ was freed by two on \S+ at \S+, in the words "take it over"/);
  assert.equal(git(one.shop, 'rev-parse', 'main'), target);
  assert.equal(git(wt, 'rev-parse', git(wt, 'branch', '--list', '--format=%(refname)', 'the-door*').split('\n')[0]), work);
  one.ok('sync');
  assert.deepEqual([one, two].map((m) => m.card(card).column), ['ready', 'ready']);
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
