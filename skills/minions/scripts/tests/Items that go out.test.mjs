import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, wtOf, commitFile } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'ok'];
const owner = (e, args) => e.ok([...args, ...words]);
const card = (e, no) => e.json(['show', String(no)]);
const item = (e, no) => e.json(['show', `O${no}`]);
const count = (e) => e.events().length;
const PLAIN = 'The supplier learns the new price.';
const LETTER = 'Dear Anna,\n\n  the price is 12.50.\n';
const TO = ['--place', 'e-mail', '--to', 'Anna Nowak'];

const refused = (e, args, what, opts) => {
  const before = count(e);
  const r = e.run(args, opts);
  assert.notEqual(r.code, 0, args.join(' '));
  assert.match(r.err, what);
  assert.equal(count(e), before, `${args.join(' ')} records nothing`);
  return r.err;
};
const agree = (e, no) => owner(e, ['duty', 'agree', `O${no}`, '--read', item(e, no).read]);
const out = (e, no, ...more) => e.ok(['duty', 'done', `O${no}`, '--where', 'https://mail.example/1', ...more]);

// 1 the shop holds requirement 2, which card 3 builds; 4 is a matter for an agent and 5 one for the owner
function board(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints']);
  owner(e, ['add', '--under', '2.1']);
  owner(e, ['add', 'tell the supplier', '--result', 'record', '--plain', PLAIN, '--c', '[see] the letter is clear']);
  owner(e, ['add', 'call the bank', '--for', 'owner', '--plain', 'Only you have the number.', '--c', '[owner] the rate is agreed']);
}

test('an item of a matter holds its exact text, the place, whom it goes to and one stage, and an item on a card that changes the product is refused', withEnv({}, (e) => {
  board(e);
  refused(e, ['duty', 'add', '3', 'hello', ...TO], /card 3 changes the product: only a matter.*holds what goes out; nothing is recorded/);
  refused(e, ['duty', 'add', '2', 'hello', ...TO], /card 2 is a requirement: only a matter/);
  refused(e, ['duty', 'add', '4', 'hello', '--place', 'e-mail'], /needs --to, whom it goes to/);
  refused(e, ['duty', 'add', '4', 'hello', '--to', 'Anna'], /needs --place, where it goes/);
  refused(e, ['duty', 'add', '4', ...TO], /needs its exact text/);
  refused(e, ['duty', 'add', '4', 'two', 'words', ...TO], /the exact text is one argument/);

  e.ok(['duty', 'add', '4', '-', ...TO], { input: LETTER });
  const waits = item(e, 1);
  assert.deepEqual([waits.card, waits.text, waits.place, waits.to, waits.stage, waits.agreed, waits.out], [4, LETTER, 'e-mail', 'Anna Nowak', 'waits', null, null]);
  assert.match(e.ok(['show', 'O1']), /exact text:\n {2}Dear Anna,\n {2}\n {4}the price is 12\.50\.\n/);
  assert.match(e.ok(['show', '4']), /^goes out: O1 of card 4, to Anna Nowak, e-mail: .* waits for the owner's yes$/m);
  for (const how of ['next', 'owner']) assert.match(e.ok([how]), /^to go out: 1 item for the owner's yes/m);

  refused(e, ['duty', 'done', 'O1', '--where', 'sent'], /O1 waits for the owner's yes to its text: nothing goes out before it/);
  agree(e, 1);
  assert.equal(item(e, 1).stage, 'agreed');
  assert.equal(item(e, 1).agreed.words, 'ok');
  assert.match(e.ok(['next']), /^to go out: 1 agreed, for a caller with access to the place/m);

  refused(e, ['duty', 'done', 'O1'], /needs --where/);
  refused(e, ['duty', 'done', 'O1', '--where', 'x', '--at', 'yesterday'], /is no moment/);
  refused(e, ['duty', 'done', 'O1', '--where', 'x', '--at', '2999-01-01 10:00'], /is still to come/);
  out(e, 1, '--at', '2026-01-02T10:00Z');
  assert.deepEqual([item(e, 1).stage, item(e, 1).out], ['out', { at: '2026-01-02T10:00:00Z', where: 'https://mail.example/1', by: 'lead' }]);
  refused(e, ['duty', 'edit', 'O1', 'another'], /O1 is out already/);
  assert.deepEqual(e.json(['duties']).duties, []);
  assert.equal(e.json(['duties', '--all']).duties[0].stage, 'out');

  e.ok(['duty', 'add', '5', 'hello', ...TO]);
  refused(e, ['edit', '5', '--for', 'agents', ...words], /card 5 holds what goes out \(O2\), and only a matter/);
  refused(e, ['edit', '4', '--result', 'merge', ...words], /card 4 holds what goes out \(O1\), and only a matter/);
  refused(e, ['send', '5', '--to', path.join(e.base, 'x.json')], /card 5 holds what is still to go out \(O2\)/);
}));

test('only the owner\'s words agree an item, for exactly the text he read, and a change of it waits for his yes again', withEnv({}, (e) => {
  board(e);
  e.ok(['duty', 'add', '4', 'the price is 12', ...TO]);
  const first = item(e, 1).read;
  refused(e, ['duty', 'agree', 'O1', '--read', first], /agreeing what goes out in O1 is the owner's: it needs his exact words/);
  refused(e, ['duty', 'agree', 'O1', '--read', first, '--by', 'owner'], /needs his exact words/);
  refused(e, ['duty', 'agree', 'O1', ...words], /his yes to O1 names the text he read, by its mark: it reads now, to Anna Nowak, e-mail:\nthe price is 12\n/);
  const wt = wtOf(e.ok(['dispatch', '4']));
  refused(e, ['duty', 'agree', 'O1', '--read', first, ...words], /an agent of this board/, { cwd: wt });
  assert.equal(owner(e, ['duty', 'add', '5', 'a word', ...TO]).includes("waits for the owner's yes"), true, 'words that file an item do not agree it');

  e.ok(['duty', 'edit', 'O1', 'the price is 13']);
  refused(e, ['duty', 'agree', 'O1', '--read', first, ...words], /O1 does not read as he read it: it reads now, .*:\nthe price is 13\n/);
  for (const change of [['the price is 14'], ['--place', 'Teams'], ['--to', 'Jan']]) {
    agree(e, 1);
    assert.equal(item(e, 1).stage, 'agreed');
    assert.match(e.ok(['duty', 'edit', 'O1', ...change]), /his yes was to what it read before, so it waits for his yes again/);
    assert.deepEqual([item(e, 1).stage, item(e, 1).agreed], ['waits', null]);
    refused(e, ['duty', 'done', 'O1', '--where', 'x'], /waits for the owner's yes/);
  }
  agree(e, 1);
  const before = count(e);
  e.ok(['duty', 'edit', 'O1', 'the price is 14']);
  assert.equal(count(e), before, 'the same text changes nothing');
  assert.equal(item(e, 1).stage, 'agreed');
  refused(e, ['duty', 'skip', 'O1', '--why', 'no need'], /taking back O1, which the owner agreed is the owner's/);

  // a record joined from two clones: a yes to a text that another event changed first, and one that is not his, agree nothing
  const events = e.events();
  const yes = events.findLast((x) => x.do === 'duty.agree');
  const last = events.at(-1);
  const after = (x, i) => ({ ...x, n: last.n + i, id: `z-${last.n + i}` });
  const edit = { do: 'duty.edit', duty: yes.duty, text: 'the price is 15', by: 'lead', at: last.at };
  const stands = (...more) => !![...fold([...events, ...more.map((x, i) => after(x, i + 1))]).duties.values()][0].agreed;
  assert.equal(stands(), true);
  assert.equal(stands(edit), false);
  assert.equal(stands(edit, yes), false);
  assert.equal(stands(edit, { ...yes, text: 'the price is 15', by: 'lead' }), false);
  assert.equal(stands(edit, { ...yes, text: 'the price is 15' }), true);
}));

test('a matter with items closes by itself in the write that records its last item as out, and never before', withEnv({}, (e) => {
  board(e);
  for (const no of ['4', '4', '5']) e.ok(['duty', 'add', no, 'the price is 12', ...TO]);
  const wt = wtOf(e.ok(['dispatch', '4']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'the letter', doc: '# Letter' } } }) });
  owner(e, ['see', '4']);
  assert.equal(card(e, 4).column, 'checking', 'its report and every criterion met do not close it');
  assert.match(e.ok(['show', '4']), /held by: the owner, whose yes O1 O2 waits for/);
  refused(e, ['done', '4', '--note', 'sent'], /card 4 holds 2 items still to go out/);
  refused(e, ['tick', '5', ...words], /card 5 holds 1 item still to go out \(O3, which waits for the owner's yes\): it closes by itself/);
  refused(e, ['done', '5', ...words], /card 5 holds 1 item still to go out/);
  owner(e, ['tick', '5', '1']);
  assert.equal(card(e, 5).column, 'owner');

  for (const no of [1, 2, 3]) agree(e, no);
  assert.match(out(e, 1), /card 4 stays open: 1 item still to go out/);
  assert.equal(card(e, 4).column, 'checking');
  for (const [no, matter] of [[2, 4], [3, 5]]) {
    const before = count(e);
    assert.match(out(e, no), new RegExp(`card ${matter} is done: everything that was to go out from it is out`));
    assert.deepEqual(e.events().slice(before).map((x) => x.do), ['duty.done'], 'one write records it out and closes the matter');
    assert.equal(card(e, matter).column, 'done');
  }
  refused(e, ['duty', 'add', '4', 'one more', ...TO], /card 4 is done: a closed matter takes no more items/);

  owner(e, ['return', '5']);
  assert.equal(card(e, 5).column, 'owner', 'what went out before does not close a matter he sent back');
}));

test('a matter closes with its last item out while its criteria are open or its batch is in work, and one whose items were all turned down closes as any other', withEnv({}, (e) => {
  board(e);
  e.ok(['duty', 'add', '4', 'the price is 12', ...TO]);
  e.ok(['duty', 'add', '4', 'and thank you', ...TO]);
  e.ok(['duty', 'add', '5', 'hello', ...TO]);
  const wt = wtOf(e.ok(['dispatch', '4']));
  agree(e, 1);
  out(e, 1);
  assert.equal(card(e, 4).column, 'doing');
  assert.match(owner(e, ['duty', 'skip', 'O2', '--why', 'not this one']), /card 4 is done/, 'with the other turned down, all that goes out is out');
  assert.equal(card(e, 4).column, 'done');
  assert.doesNotMatch(e.ok(['owner']), /your tick|a look/);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'the letter', doc: '# Letter' } } }) });
  assert.equal(card(e, 4).column, 'done');

  e.ok(['duty', 'skip', 'O3', '--why', 'he calls instead']);
  assert.equal(card(e, 5).column, 'owner', 'nothing went out, so nothing closed it');
  owner(e, ['tick', '5']);
  assert.equal(card(e, 5).column, 'done');
}));

test('a dropped matter sends nothing out, and an item given to no matter by an older or joined record closes nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'my household', ...words]);
  owner(e, ['add', 'tell the landlord', '--for', 'owner', '--plain', PLAIN]);
  e.ok(['duty', 'add', '1', 'the tap drips', ...TO]);
  const { read } = item(e, 1);
  e.ok(['drop', '1', '--why', 'fixed']);
  assert.deepEqual(e.json(['duties']).duties, []);
  refused(e, ['duty', 'agree', 'O1', '--read', read, ...words], /card 1 is dropped: nothing goes out from it/);
  refused(e, ['duty', 'add', '1', 'again', ...TO], /card 1 is dropped/);
  e.ok(['reopen', '1']);
  assert.equal(e.json(['duties']).duties.length, 1);
  agree(e, 1);
  out(e, 1);
  assert.equal(card(e, 1).column, 'done');
  const [add, ...rest] = e.events().filter((x) => x.do.startsWith('duty'));
  const b = fold(e.events().map((x) => (x.id === add.id ? { ...x, card: 'gone-1' } : x)));
  assert.equal(b.duties.get(add.id).state, 'done');
  assert.equal(b.find('card', 1).done, null);
  assert.equal(rest.length, 2);
}));
