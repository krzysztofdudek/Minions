import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts, wtOf } from './helpers.mjs';

// 1 and 2 are accepted, 3 is a task and 4 an idea filed without his words, D1 is his rule, Q1 his question
function board(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--area', 'a', '--words', 'the menu']);
  e.ok(['add', 'footer', '--c', '[see] the footer shows', '--area', 'b', '--words', 'the footer']);
  e.ok(['add', 'header', '--c', '[see] the header shows', '--plain', 'The page has no header, so a reader does not know where he is.']);
  e.ok(['add', 'a dark mode', '--kind', 'idea', '--plain', 'You would read the page at night without glare.']);
  e.ok(['decide', 'answers stay short', '--scope', 'all', '--words', 'krótko']);
  e.ok(['ask', 'Which colour does the menu take?', ...parts({ blocks: 1 })]);
}

test('an agent of the board does no console act, and its refusal names the lead, not the owner', withEnv({}, (e) => {
  board(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  for (const args of [['tag', 'rel', '--title', 'Release'], ['drop', '1', '--why', 'not needed now']]) {
    const before = e.events().length;
    const r = e.run(args, { cwd: wt });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /is the console's: this call comes from w1, an agent of this board, and an agent records nothing in the name of the session that leads the board; nothing is recorded$/m, args.join(' '));
    assert.match(r.err, /^do: go on with everything else; name what needs this act as waiting on the lead in what you hand in, and it stops nothing else\. /m);
    assert.equal(e.events().length, before);
  }
}));

test('the session that leads the board files a card with a new tag and drops a proposed pruning without his words, and an agent is refused both with nothing recorded', withEnv({}, (e) => {
  board(e);
  const req = e.ok(['add', 'invoices on paper', '--kind', 'requirement', '--plain', 'Customers get their invoices on paper.', '--words', 'agreed']).match(/^(\d+)\b/m)[1];
  assert.match(e.ok(['prune', '--branch', req, 'invoices on paper', '--why', 'every customer gets them by e-mail'], { env: { MINIONS_BY: 'analyst-7' } }), /^X1 proposed: /m);
  const wt = wtOf(e.ok(['dispatch', '2']));
  const tour = ['add', 'a tour of the page', '--c', '[see] the tour shows', '--plain', 'A new reader would not find the menu.', '--tag', 'onboarding'];
  for (const [args, why] of [
    [tour, /there is no tag onboarding, and a new tag is the console's: the session that leads the board starts it; .*nothing is recorded/],
    [['prune', 'drop', 'X1', '--why', 'paper stays'], /dropping X1, proposed by analyst-7, is the console's: this call comes from w1, an agent of this board/],
  ]) {
    const before = e.events().length;
    const r = e.run(args, { cwd: wt });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, why, args.join(' '));
    assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  }
  e.ok(tour);
  const filed = e.events().filter((x) => x.do === 'card.add').at(-1);
  assert.deepEqual([filed.by, filed.words, filed.tags], ['lead', undefined, ['onboarding']]);
  e.ok(['prune', 'drop', 'X1', '--why', 'paper stays']);
  const dropped = e.events().at(-1);
  assert.deepEqual([dropped.do, dropped.by, dropped.words], ['prune.drop', 'lead', undefined]);
}));
