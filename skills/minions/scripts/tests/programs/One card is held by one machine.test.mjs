import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from '../board.mjs';
import { POSIX, hook, quoted, unhook } from '../Say kit.mjs';
import { ON_TRIAL, beaten } from '../Shared present kit.mjs';
import { checkoutOf, heldBy, leftOn, shopsWithCard } from '../Two shops kit.mjs';

test('two clones that dispatch one card from the same state of the record open one batch, and the other is told who holds the card on which machine and has no batch, branch or checkout', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, there, card } = shopsWithCard(e);
  assert.equal(one.tip(), two.tip(), 'both start from the same state');
  const before = leftOn(e, one);
  const raced = beaten(e, origin, two, ['dispatch', String(card)]);
  const lost = one.refused('dispatch', String(card));
  assert.match(raced(), /^B1 open/m);
  assert.match(lost, heldBy(card, 'two'));
  assert.match(lost, /nothing is recorded/);
  assert.equal(there(), two.tip(), 'the act of the winner is the last one there');

  const nothingHere = () => {
    const [list, branches, folders, notes] = leftOn(e, one);
    assert.deepEqual([list, branches, notes], [before[0], before[1], []]);
    assert.deepEqual(folders.map((f) => path.join(e.base, f)), [checkoutOf(two, 1)], 'the only checkout is the one of the winner');
    assert.match(one.refused('show', 'B1'), /B1/);
  };
  nothingHere();
  one.ok('sync');
  nothingHere();
  assert.match(one.refused('dispatch', String(card)), heldBy(card, 'two'));
  nothingHere();
  assert.deepEqual([one.card(card).column, two.card(card).column], ['doing', 'doing']);
  assert.equal(two.card(card).batch, 'B1');
  assert.ok(fs.existsSync(checkoutOf(two, 1)));
}));

test('a dispatch the remote took and whose answer never came is settled at the next sync: that clone holds the card in one batch, whose checkout the next step makes, and one the remote never took holds nothing', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, there, card } = shopsWithCard(e);
  const before = leftOn(e, one);
  const was = there();
  const away = `${origin}.away`;
  const breaksOff = (when) => hook(origin, when, `mv ${quoted([origin, away])}\nkill -9 $PPID`);
  const answers = (when) => {
    fs.renameSync(away, origin);
    unhook(origin, when);
  };
  const made = () => leftOn(e, one).slice(0, 3);

  breaksOff('pre-receive');
  assert.match(one.refused('dispatch', String(card)), /nobody knows yet whether it is in the shared record/);
  assert.deepEqual(made(), before.slice(0, 3), 'no checkout is made for an act nobody knows of');
  answers('pre-receive');
  one.ok('sync');
  assert.equal(there(), was);
  assert.equal(one.card(card).column, 'ready');

  breaksOff('post-receive');
  assert.match(one.refused('dispatch', String(card)), /nobody knows yet whether it is in the shared record/);
  assert.deepEqual(made(), before.slice(0, 3));
  answers('post-receive');
  assert.notEqual(there(), was, 'the remote took it');
  one.ok('sync');
  const { column, batch } = one.card(card);
  assert.equal(column, 'doing');
  assert.equal(there(), one.tip());
  two.ok('sync');
  assert.match(two.refused('dispatch', String(card)), heldBy(card, 'one'));
  assert.equal(two.card(card).column, 'doing');
  assert.match(one.refused('dispatch', String(card)), new RegExp(`card ${card} is doing`), 'the card is not taken a second time');

  const no = batch.slice(1);
  one.ok('brief', batch);
  const wt = checkoutOf(one, no);
  assert.ok(fs.existsSync(path.join(wt, '.git')));
  assert.equal(git(one.shop, 'worktree', 'list').split('\n').length, 2);
  assert.deepEqual(leftOn(e, one)[3], []);
}));
