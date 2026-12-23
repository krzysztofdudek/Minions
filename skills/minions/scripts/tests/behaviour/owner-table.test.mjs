import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts, wtOf } from '../board.mjs';

// menu and footer are accepted, the header is a task and the dark mode an idea filed without his words, D1 is his rule, Q1 his question
function board(e) {
  e.board('the goal');
  const menu = e.card('menu', '[see] the menu shows', ['--area', 'a', '--words', 'the menu']);
  const footer = e.card('footer', '[see] the footer shows', ['--area', 'b', '--words', 'the footer']);
  const top = e.leaf('header', '[see] the header shows');
  const header = Number(e.ok(['add', '--under', `${top}.1`]).match(/^(\d+) /m)[1]);
  const dark = Number(e.ok(['add', 'a dark mode', '--kind', 'idea', '--result', 'record', '--plain', 'You would read the page at night without glare.']).match(/^(\d+) /m)[1]);
  e.ok(['decide', 'answers stay short', '--scope', 'all', '--words', 'krótko']);
  e.ok(['ask', 'Which colour does the menu take?', ...parts({ blocks: menu })]);
  return { menu: String(menu), footer: String(footer), header: String(header), dark: String(dark) };
}

const feed = (e) => e.json(['board']).feed.map((f) => f.text);
const signed = (e) => e.json(['owner']).words.length;
test('an agent of the board does no console act, and its refusal names the lead, not the owner', withEnv({}, (e) => {
  const no = board(e);
  const wt = wtOf(e.ok(['dispatch', no.footer]));
  for (const args of [['tag', 'rel', '--title', 'Release'], ['drop', no.menu, '--why', 'not needed now']]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args, { cwd: wt }); }), false, args.join(' '));
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /is the console's: this call comes from w1, an agent of this board, and an agent records nothing in the name of the session that leads the board; nothing is recorded$/m, args.join(' '));
    assert.match(r.err, /^do: go on with everything else; name what needs this act as waiting on the lead in what you hand in, and it stops nothing else\. /m);
  }
}));

test('the session that leads the board files a card with a new tag and drops a proposed pruning without his words, and an agent is refused both with nothing recorded', withEnv({}, (e) => {
  const no = board(e);
  const req = String(e.leaf('invoices on paper', '[see] an invoice comes on paper', ['--words', 'agreed']));
  assert.match(e.ok(['prune', '--branch', req, 'invoices on paper', '--why', 'every customer gets them by e-mail'], { env: { MINIONS_BY: 'analyst-7' } }), /^X1 proposed: /m);
  const shown = e.leaf('a tour of the page', '[see] the tour shows');
  const wt = wtOf(e.ok(['dispatch', no.footer]));
  const tour = ['add', '--under', `${shown}.1`, '--tag', 'onboarding'];
  for (const [args, why] of [
    [tour, /there is no tag onboarding, and a new tag is the console's: the session that leads the board starts it; .*nothing is recorded/],
    [['prune', 'drop', 'X1', '--why', 'paper stays'], /dropping X1, proposed by analyst-7, is the console's: this call comes from w1, an agent of this board/],
  ]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args, { cwd: wt }); }), false, `${args.join(' ')} records nothing`);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, why, args.join(' '));
  }
  const words = signed(e);
  const card = Number(e.ok(tour).match(/^(\d+) /m)[1]);
  assert.match(feed(e).find((text) => text.includes(` filed ${card}: `)), /^lead filed /);
  assert.deepEqual([signed(e), e.thing(card).tags], [words, ['onboarding']]);
  e.ok(['prune', 'drop', 'X1', '--why', 'paper stays']);
  assert.match(feed(e)[0], /^lead prune\.drop\b/);
  assert.equal(signed(e), words);
}));
