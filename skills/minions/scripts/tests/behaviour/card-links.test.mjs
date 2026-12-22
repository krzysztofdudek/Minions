import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const PLAIN = 'The owner would lose time.';

function threeCards(e) {
  e.board('g');
  e.matter('a meeting item', ['--words', 'from the meeting']);
  e.ok(['decide', 'take the meeting items one by one', '--scope', 'lead', '--words', 'his word']);
  e.ok(['add', 'analyse the meeting item', '--result', 'record', '--from', '1', '--from', 'D1', '--plain', PLAIN, '--c', '[see] analysed']);
}

test('--from takes cards and a label on add; show prints both ends; list --from lists what came from a card', withEnv({ git: false }, (e) => {
  threeCards(e);
  assert.deepEqual(e.thing(2).links.from, [1]);
  assert.equal(e.thing('D1').text, 'take the meeting items one by one', 'D1 is the decision it came from');
  const two = e.ok(['show', '2']);
  assert.match(two, /^from: D1$/m);
  assert.match(two, /^came from: 1 a meeting item \(ready\)$/m);
  assert.match(e.ok(['show', '1']), /^came from it: 2 analyse the meeting item \(ideas\)$/m);
  e.matter('unrelated', ['--words', 'w']);
  assert.deepEqual(e.json(['list', 'cards', '--from', '1']).cards.map((c) => c.no), [2]);
  assert.match(e.ok(['list', 'cards', '--from', '1']), /^2 · analyse the meeting item/);
}));

test('--related links two cards with no direction; edit adds links and keeps the old ones', withEnv({ git: false }, (e) => {
  threeCards(e);
  e.matter('an issue from the meeting', ['--related', '1', '--words', 'hang it on the task']);
  assert.match(e.ok(['show', '1']), /^related: 3 an issue from the meeting \(ready\)$/m);
  assert.match(e.ok(['show', '3']), /^related: 1 a meeting item \(ready\)$/m);
  e.ok(['add', 'a second analysis', '--result', 'record', '--plain', PLAIN]);
  const out = e.ok(['edit', '4', '--from', '1', '--related', '3']);
  assert.match(out, /4 edited: from_cards, related/);
  e.ok(['edit', '4', '--from', '2']);
  assert.match(e.ok(['show', '4']), /^came from: 1 a meeting item \(ready\) · 2 analyse the meeting item \(ideas\)$/m);
  assert.match(e.ok(['show', '3']), /^related: 1 a meeting item \(ready\) · 4 a second analysis \(ideas\)$/m);
  const self = e.run(['edit', '4', '--related', '4']);
  assert.equal(self.code, 1);
  assert.match(self.err, /card 4 cannot link to itself/);
}));

test('show --tree follows the links to any depth, both ways, and stops at a loop', withEnv({ git: false }, (e) => {
  threeCards(e);
  e.ok(['add', 'a task from the analysis', '--result', 'record', '--from', '2', '--plain', PLAIN]);
  e.ok(['add', 'a fix of that task', '--result', 'record', '--from', '3', '--plain', PLAIN]);
  assert.equal(e.ok(['show', '1', '--tree']).split('\n').filter((l) => /came from it|^ {2,}\d/.test(l)).join('\n'),
    'came from it:\n  2 analyse the meeting item (ideas)\n    3 a task from the analysis (ideas)\n      4 a fix of that task (ideas)');
  assert.match(e.ok(['show', '4', '--tree']), /came from:\n {2}3 a task from the analysis \(ideas\)\n {4}2 analyse the meeting item \(ideas\)\n {6}1 a meeting item \(ready\)/);
  e.ok(['edit', '1', '--from', '4', '--words', 'a loop on purpose']);
  const loop = e.ok(['show', '1', '--tree']);
  assert.match(loop, /^ {8}1 a meeting item \(ready\) \(shown above\)$/m);
  assert.match(e.ok(['show', '1']), /^came from it: 2 analyse the meeting item \(ideas\)$/m);
}));

test('a link to a card that does not exist is refused with the corrected command; a dropped card keeps its links', withEnv({ git: false }, (e) => {
  threeCards(e);
  let r;
  let bad;
  let two;
  let list;
  assert.equal(e.wrote(() => {
    r = e.run(['add', 'more', '--result', 'record', '--from', '1,99', '--related', '98', '--plain', PLAIN]);
    bad = e.run(['add', 'more', '--result', 'record', '--from', 'B9', '--plain', PLAIN]);
    two = e.run(['add', 'more', '--result', 'record', '--from', 'D1 Q1', '--plain', PLAIN]);
    list = e.run(['add', '-'], { input: JSON.stringify([{ title: 'fine', plain: PLAIN, result: 'record' }, { title: 'broken', plain: PLAIN, result: 'record', from: ['1', '77'] }]) });
  }), false);
  assert.equal(r.code, 1);
  assert.match(r.err, /^minions: there are no cards 99 98: a card links only to cards on the board$/m);
  assert.match(r.err, /^try: minions add more --result record --plain ".*" --from 1$/m);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /there is no batch B9/);
  assert.match(two.err, /--from takes one label that is not a card/);
  assert.equal(list.code, 1);
  assert.match(list.err, /there is no card 77/);
  assert.match(list.err, /do: take 77 out of "from" or "related" of card 2 of the list/);
  e.ok(['add', '-'], { input: JSON.stringify([{ title: 'listed', plain: PLAIN, result: 'record', from: [1, 'D1'], related: '2' }]) });
  assert.match(e.ok(['show', '3']), /^came from: 1 a meeting item \(ready\)$/m);
  e.ok(['drop', '1', '--why', 'gone', '--words', 'drop it']);
  assert.match(e.ok(['show', '1']), /^came from it: 2 analyse the meeting item \(ideas\) · 3 listed \(ideas\)$/m);
  assert.match(e.ok(['show', '2']), /^came from: 1 a meeting item \(dropped\)$/m);
}));

test('board --json and the card panel carry both directions', withEnv({ git: false }, (e) => {
  threeCards(e);
  e.matter('related one', ['--related', '2', '--words', 'w']);
  const b = e.json(['board']);
  const card = (no) => [...b.columns.ideas, ...b.columns.ready].find((c) => c.no === no);
  assert.deepEqual(card(1).links, { from: [], to: [2], related: [] });
  assert.deepEqual(card(2).links, { from: [1], to: [], related: [3] });
  assert.deepEqual(card(3).links, { from: [], to: [], related: [2] });
}));

test('a report\'s found entries take cards in from and related; anything else is refused and records nothing', withEnv({}, (e) => {
  e.board('g');
  e.matter('page', ['--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  e.matter('a meeting note', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '1: page');
  for (const [entry, re] of [
    [{ from: 'D1' }, /found entry 1: from names cards, got D1; the entry comes from this batch already/],
    [{ from: { no: 2 } }, /found entry 1: from is a list of cards/],
    [{ related: ['2', '55'] }, /there is no card 55/],
  ]) {
    let r;
    const wrote = e.wrote(() => { r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ beyond: true, title: 'seen', plain: PLAIN, ...entry }] }) }); });
    assert.equal(r.code, 1, JSON.stringify(entry));
    assert.match(r.err, re);
    assert.equal(wrote, false);
  }
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen on the way', plain: PLAIN, from: ['2'], related: 1 }] }) });
  const three = e.ok(['show', '3']);
  assert.match(three, /^from: B1$/m);
  assert.match(three, /^came from: 2 a meeting note \(ready\)$/m);
  assert.match(three, /^related: 1 page/m);
}));

test('an edit that only links a missing card is not told to run an empty edit', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['add', 'one', '--result', 'record', '--plain', PLAIN]);
  for (const flag of ['--from', '--related']) {
    const r = e.run(['edit', '1', flag, '99']);
    assert.equal(r.code, 1);
    assert.match(r.all, new RegExp(`^try: minions edit 1 ${flag} "<a card on the board>"$`, 'm'));
  }
  assert.match(e.run(['edit', '1', '--from', '99', '--title', 'two']).all, /^try: minions edit 1 --title two$/m);
}));

test('edit takes one link back out of from and related; a link the other card holds is taken back on that card', withEnv({ git: false }, (e) => {
  threeCards(e);
  e.matter('an issue from the meeting', ['--related', '1', '--words', 'hang it on the task']);
  e.ok(['add', 'a second analysis', '--result', 'record', '--plain', PLAIN]);
  e.ok(['edit', '4', '--from', '1', '--related', '3']);
  assert.match(e.ok(['edit', '4', '--unfrom', '1']), /^4 edited: from_cards/m);
  assert.doesNotMatch(e.ok(['show', '4']), /^came from:/m);
  assert.doesNotMatch(e.ok(['show', '1']), /^came from it: .*\b4 /m);
  assert.match(e.ok(['show', '4']), /^related: 3 an issue from the meeting \(ready\)$/m);
  e.ok(['edit', '4', '--unrelated', '3']);
  assert.doesNotMatch(e.ok(['show', '4']), /^related:/m);
  assert.match(e.ok(['show', '3']), /^related: 1 a meeting item \(ready\)$/m);
  const notFrom = e.run(['edit', '4', '--unfrom', '1']);
  assert.equal(notFrom.code, 1);
  assert.match(notFrom.err, /^minions: card 4 did not come from card 1$/m);
  assert.match(e.run(['edit', '4', '--unrelated', '3']).err, /^minions: card 4 is not related to card 3$/m);
  const held = e.run(['edit', '1', '--unfrom', '2']);
  assert.equal(held.code, 1);
  assert.match(held.err, /^minions: card 2 came from card 1: take the link back on card 2$/m);
  assert.match(held.err, /^try: minions edit 2 --unfrom 1$/m);
  e.ok(['edit', '1', '--related', '4']);
  const heldRelated = e.run(['edit', '4', '--unrelated', '1']);
  assert.match(heldRelated.err, /^minions: card 1 names card 4 as related: take the link back on card 1$/m);
  e.ok(['edit', '1', '--unrelated', '4']);
  assert.doesNotMatch(e.ok(['show', '4']), /^related:/m);
  e.ok(['edit', '1', '--related', '3']);
  assert.match(e.ok(['edit', '1', '--unrelated', '3']), /^card 3 still names card 1 as related: take it back there too: minions edit 3 --unrelated 1$/m);
  assert.match(e.ok(['show', '1']), /^related: 3 an issue from the meeting \(ready\)$/m);
  e.ok(['edit', '3', '--unrelated', '1']);
  assert.doesNotMatch(e.ok(['show', '1']), /^related:/m);
  assert.match(e.run(['edit', '4', '--unfrom', 'D1']).err, /^minions: --unfrom takes cards, got D1$/m);
  assert.match(e.run(['edit', '4', '--unrelated', '99']).err, /^minions: there is no card 99: a card links only to cards on the board$/m);
}));
