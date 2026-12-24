import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { git, withEnv } from '../board.mjs';
import { POSIX, gitOf, hook, inProcess, quoted, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { checkoutOf, heldBy, leftOn, shopsWithCard } from '../Two shops kit.mjs';

test('a dispatch cut off at any step after the card was taken goes on in the next round of the engine, with one checkout and one worker', POSIX, withEnv(ON_TRIAL, async (e) => {
  const { one, two, card } = shopsWithCard(e);
  for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', 'node -e 0 {prompt}']]) one.ok('set', name, value, ...WORDS);
  one.ok('edit', String(card), '--tag', 'feature:work', ...WORDS);
  one.ok('engine', 'on', ...WORDS);
  const pid = path.join(e.base, 'pid');
  const dead = `kill -9 $(cat ${quoted([pid])})`;
  const branches = 'grep -q "refs/heads/the-door" || exit 0';
  const cuts = {
    'before the branch': ['reference-transaction', `[ "$1" = prepared ] || exit 0\n${branches}\n${dead}\nexit 1`],
    'between the branch and the checkout': ['reference-transaction', `[ "$1" = committed ] || exit 0\n${branches}\n${dead}\nkill -9 $PPID`],
    'before the checkout names its board': ['post-checkout', `${dead}\nkill -9 $PPID`],
  };
  let no = 0;
  for (const [cut, [name, lines]] of Object.entries(cuts)) {
    no += 1;
    hook(gitOf(one.shop), name, lines);
    const r = await inProcess(e, one, ['_engine', '--once'], { pid });
    assert.equal(r.signal, 'SIGKILL', `${cut}: ${r.all}`);
    unhook(gitOf(one.shop), name);
    assert.deepEqual([one.card(card).column, one.card(card).batch], ['doing', `B${no}`], cut);
    assert.equal(leftOn(e, one)[3].length, 1, `${cut}: the batch is known to have no checkout yet`);
    two.ok('sync');
    assert.match(two.refused('dispatch', String(card)), heldBy(card, 'one'), cut);

    assert.match(one.ok('_engine', '--once'), new RegExp(`worker \\S+ started on B${no}`), cut);
    const wt = checkoutOf(one, no);
    assert.equal(git(wt, 'status', '--porcelain'), '', cut);
    assert.equal(git(wt, 'rev-parse', 'HEAD'), git(one.shop, 'rev-parse', 'HEAD'), cut);
    assert.equal(git(one.shop, 'worktree', 'list').split('\n').length, 2, cut);
    assert.deepEqual(leftOn(e, one)[3], [], cut);
    one.ok('cancel', `B${no}`, '--why', 'the next cut');
  }
}));

test('when the checkout of a dispatched card cannot be made the card is back in Ready with the reason and nothing is left, another machine can take it, and the engine rests before it tries again', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, two, there, card } = shopsWithCard(e);
  for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', 'node -e 0 {prompt}']]) one.ok('set', name, value, ...WORDS);
  one.ok('edit', String(card), '--tag', 'feature:work', ...WORDS);
  const before = leftOn(e, one);
  hook(gitOf(one.shop), 'reference-transaction', '[ "$1" = prepared ] || exit 0\ngrep -q "refs/heads/the-door" || exit 0\necho "the disk is full" >&2\nexit 1');
  const said = one.refused('dispatch', String(card));
  assert.match(said, /B1 not started: its checkout could not be made: /);
  assert.equal(one.card(card).column, 'ready');
  assert.match(one.ok('show', 'B1'), /its checkout could not be made/);
  assert.deepEqual(leftOn(e, one), before);

  one.ok('engine', 'on', ...WORDS);
  const rested = there();
  one.ok('_engine', '--once');
  assert.equal(there(), rested, 'the engine takes no card while it rests');
  e.clock.shift(11 * 60_000);
  assert.match(one.run('_engine', '--once').all, /B2 not started: its checkout could not be made/);
  assert.equal(one.card(card).column, 'ready');
  assert.deepEqual(leftOn(e, one), before);

  two.ok('sync');
  assert.equal(two.card(card).column, 'ready');
  assert.match(two.ok('dispatch', String(card)), /^B1 open/m);
  unhook(gitOf(one.shop), 'reference-transaction');
  assert.match(one.refused('dispatch', String(card)), heldBy(card, 'two'));
}));
