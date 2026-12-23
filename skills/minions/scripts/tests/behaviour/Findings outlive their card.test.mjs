import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from '../board.mjs';
import { board, state, main, reviews, verdict, pair, handIn, page, PASSES } from '../Mended findings kit.mjs';

const STILL = { result: /the result "the page is safe" of suite still fails/, command: /P1 still fails/, text: /^"the page is open" \(V1\) is only described, so a review says whether it is mended$/m };

// what becomes of the card of the finding before the report that hands in only the other one; a card is put away once a report has left it out
const leftOutThen = (act) => (x) => {
  handIn(x, [x.second]);
  act(x, String(x.card));
};
const LEAVES = {
  'left out': () => {},
  'put back': leftOutThen(({ e }, card) => e.ok(['defer', card, '--why', 'not now', '--words', 'later'])),
  dropped: leftOutThen(({ e }, card) => e.ok(['drop', card, '--why', 'not wanted', '--words', 'drop it'])),
  'taken by another batch': leftOutThen(({ e }, card) => e.ok(['dispatch', card, '--force'])),
};

const takeOff = (x) => {
  const faulty = git(x.wt, 'log', '--format=%H', '--diff-filter=A', '--', 'page.txt').split('\n')[0];
  git(x.wt, 'revert', '--no-edit', faulty);
};

// a report that hands in only the other card: what it says, and that nothing lands
function stands(x, by, cards = [x.second]) {
  if (by !== 'text') {
    const said = handIn(x, cards);
    assert.match(said, STILL[by]);
    assert.match(said, /^B1 back to you: .*"the page is open" \(V1/m);
    assert.equal(state(x), 'back');
    assert.notEqual(x.e.run(['land', 'B1']).code, 0);
    return;
  }
  if (state(x) === 'back') {
    const said = handIn(x, cards);
    assert.match(said, STILL.text);
    assert.match(said, /^B1 reported: waits for a review/m);
  }
  assert.match(x.e.run(['land', 'B1']).err, /B1 needs a review before it lands: "the page is open" \(V1\) is only described, so a review says whether it is mended/);
}

for (const [by, shared, fate, name] of [
  ['result', true, 'left out', 'a finding shown by a result, its card left out, its commit serving another card too, keeps the batch out until it is mended'],
  ['result', true, 'put back', 'a finding shown by a result, its card put back, its commit serving another card too, keeps the batch out until it is mended'],
  ['result', true, 'dropped', 'a finding shown by a result, its card dropped, its commit serving another card too, keeps the batch out until it is mended'],
  ['result', true, 'taken by another batch', 'a finding shown by a result, its card taken by another batch, its commit serving another card too, keeps the batch out until it is mended'],
  ['result', false, 'left out', 'a finding shown by a result, its card left out, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['result', false, 'put back', 'a finding shown by a result, its card put back, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['result', false, 'dropped', 'a finding shown by a result, its card dropped, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['result', false, 'taken by another batch', 'a finding shown by a result, its card taken by another batch, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['command', true, 'left out', 'a finding shown by a command, its card left out, its commit serving another card too, keeps the batch out until it is mended'],
  ['command', true, 'put back', 'a finding shown by a command, its card put back, its commit serving another card too, keeps the batch out until it is mended'],
  ['command', true, 'dropped', 'a finding shown by a command, its card dropped, its commit serving another card too, keeps the batch out until it is mended'],
  ['command', true, 'taken by another batch', 'a finding shown by a command, its card taken by another batch, its commit serving another card too, keeps the batch out until it is mended'],
  ['command', false, 'left out', 'a finding shown by a command, its card left out, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['command', false, 'put back', 'a finding shown by a command, its card put back, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['command', false, 'dropped', 'a finding shown by a command, its card dropped, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['command', false, 'taken by another batch', 'a finding shown by a command, its card taken by another batch, its commit serving no other card, keeps the batch out until its commit is off the branch'],
  ['text', true, 'left out', 'a finding only described, its card left out, its commit serving another card too, keeps the batch out until a review speaks of it'],
  ['text', true, 'put back', 'a finding only described, its card put back, its commit serving another card too, keeps the batch out until a review speaks of it'],
  ['text', true, 'dropped', 'a finding only described, its card dropped, its commit serving another card too, keeps the batch out until a review speaks of it'],
  ['text', true, 'taken by another batch', 'a finding only described, its card taken by another batch, its commit serving another card too, keeps the batch out until a review speaks of it'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared, by });
    const before = main(e);
    LEAVES[fate](x);
    stands(x, by);
    assert.equal(main(e), before);
    if (by === 'text') {
      assert.match(verdict(x).said, /^V2 approve: B1/m);
    } else if (shared) {
      page(x, PASSES);
      assert.match(handIn(x, [x.second]), /^B1 reported: ready to land/m);
    } else {
      takeOff(x);
      if (by === 'command') assert.match(handIn(x, [x.second]), /^"the page is open" \(V1, about card \d+, which is not handed in\) is mended: P1 passes/m);
      else {
        assert.match(handIn(x, [x.second]), /^B1 back to you: .*did not run: R\d+ does not list it, so nothing shows that "the page is open"/m);
        e.ok(['finding', 'V1.1', '--end', '--note', 'its page is not on the branch', '--words', 'let it go']);
        handIn(x, [x.second]);
      }
      assert.equal(state(x), 'reported');
    }
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.equal(reviews(e), by === 'text' ? 2 : 1);
  }));
}

for (const [shared, name] of [
  [true, 'a finding whose card is handed in again is looked at, its commit serving another card too'],
  [false, 'a finding whose card is handed in again is looked at, its commit serving no other card'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared, by: 'result' });
    stands(x, 'result', [x.card, x.second]);
    page(x, PASSES);
    assert.match(handIn(x, [x.card, x.second]), /^"the page is open" \(V1\) is mended: the result "the page is safe" of suite passes \(R\d+\)$/m);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  }));
}

test('a commit taken off the branch by an amended one is still the finding\'s: the same work under another name ends nothing', withEnv({}, (e) => {
  board(e);
  const x = pair(e, { shared: false, by: 'result' });
  git(x.wt, 'reset', '-q', '--soft', 'main');
  git(x.wt, 'commit', '-q', '-m', 'both in one');
  assert.match(handIn(x, [x.second]), /^B1 back to you: the result "the page is safe" of suite still fails/m);
  git(x.wt, 'reset', '-q', '--hard', 'main');
  commitFile(x.wt, 'blue.txt', 'blue\n', 'the colour alone');
  assert.match(handIn(x, [x.second]), /^B1 back to you: .*does not list it, so nothing shows that "the page is open"/m);
}));

test('a report cannot talk a finding off the branch: neither by naming its commit for another card, nor by a commit that only says it takes that one back', withEnv({}, (e) => {
  board(e);
  const x = pair(e, { shared: false, by: 'result' });
  const faulty = git(x.wt, 'log', '--format=%H', '--', 'page.txt').split('\n')[0];
  assert.match(handIn(x, [x.second], { [x.second]: [faulty] }), /^B1 back to you: the result "the page is safe" of suite still fails/m);
  commitFile(x.wt, 'blue.txt', 'light blue\n', `lighter\n\nThis reverts commit ${faulty}.`);
  assert.match(handIn(x, [x.second]), /^B1 back to you: the result "the page is safe" of suite still fails/m);
}));
