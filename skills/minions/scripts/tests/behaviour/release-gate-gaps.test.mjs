import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, script } from '../board.mjs';

const words = ['--words', 'tak'];
const reasonsOf = (out) => out.match(/^not ready: (.*)$/m)?.[1] ?? '';

function ruleOn(e) {
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', ...words]);
}

function landHere(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  e.ok(['land', '--here', String(card), '--since', start]);
}

const under = (e, leaf, n) => Number(e.ok(['add', '--under', `${leaf}.${n}`, ...words]).match(/^(\d+) /m)[1]);

function shop(e, criteria, cards) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const req = e.leaf('invoices add up', criteria);
  ruleOn(e);
  return { req, cards: cards.map((n) => under(e, req, n)) };
}

test('after his words over a requirement half landed, another criterion that loses its proof holds it again, though its check stays green', withEnv({}, (e) => {
  const names = e.passing();
  e.board('a shop', names);
  const req = e.leaf('invoices add up', ['[run] the total adds up', '[see] the tax adds up']);
  ruleOn(e);
  const total = under(e, req, 1);
  const tax = under(e, req, 2);
  landHere(e, total, 'total.txt');
  e.ok(['defer', String(tax), '--why', 'later']);
  e.ok(['run', 'fast']);
  e.run(['gate', '--over', ...words]);
  assert.doesNotMatch(reasonsOf(e.run(['gate']).all), /partly landed|not proven/);

  script(e, 'passed tests.mjs', "process.stdout.write('failed invoices add up: the total adds up\\n');\n");
  commitFile(e.dir, 'broke.txt', 'broke\n', 'the total breaks');
  const gate = e.run(['gate']).all;
  assert.doesNotMatch(reasonsOf(gate), /red at the tip/);
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, /^ {4}criterion 1 "the total adds up" · lacks the proof/m);
}));

test('a card finished with no commit of its own is in the product and is not waited for', withEnv({}, (e) => {
  const { req, cards } = shop(e, ['[see] the total adds up', '[see] the tax adds up', '[see] the sum prints'], [1, 2, 3]);
  const head = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['land', '--here', String(cards[0]), '--since', head]);
  e.ok(['see', String(cards[0]), '--note', 'there already', '--by', 'tester']);
  landHere(e, cards[1], 'tax.txt');
  const gate = e.run(['gate']).all;
  assert.match(gate, new RegExp(`requirement ${req} \\(invoices add up\\) · being changed, 2 of 3 cards landed .* · waits for ${cards[2]}$`, 'm'));
}));

test('work that was reverted is out of the product though its card was also said done', withEnv({}, (e) => {
  const { cards: [total] } = shop(e, '[see] the total adds up', [1]);
  landHere(e, total, 'total.txt');
  e.ok(['done', String(total), ...words]);
  e.ok(['revert', 'B1', '--why', 'not this way', ...words]);
  assert.doesNotMatch(e.run(['gate']).all, /built and not proven|in the product:/);
}));

test('one entry of a change names every card whose work is in the product, also one he dropped after it landed', withEnv({}, (e) => {
  const { cards } = shop(e, ['[see] the total adds up', '[see] the tax adds up', '[see] the sum prints'], [1, 2, 3]);
  landHere(e, cards[0], 'total.txt');
  e.ok(['drop', String(cards[0]), ...words]);
  landHere(e, cards[1], 'tax.txt');
  const gate = e.run(['gate']).all;
  assert.match(gate, new RegExp(`being changed, 2 of 3 cards landed.* in the product: ${cards[0]} \\(.*, ${cards[1]} \\(`, 'm'));
}));

test('a card he returns after releasing over it holds the release again, and the note still lists the work that ships', withEnv({}, (e) => {
  const { req, cards: [total, tax] } = shop(e, ['[see] the total adds up', '[see] the tax adds up'], [1, 2]);
  landHere(e, total, 'total.txt');
  e.run(['gate', '--over', ...words]);
  e.ok(['return', String(total), '--words', 'I do not want this']);
  e.ok(['defer', String(total), '--why', 'later']);
  e.ok(['defer', String(tax), '--why', 'later']);
  const gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /partly landed|not proven/);
  const note = e.json(['release', '1.0.0']).note;
  assert.deepEqual(note.partly.map((x) => [x.requirement, x.cards]), [[req, [total]]]);
}));

// What the gate says of the requirement after a card leaves "landed", with no words of his and when the way comes after his words over the gap.
// held: built and not proven; over: released over by his words; gone: nothing of it is in the product, so it holds nothing.
const WAYS = [
  // way                                   no words  after his words
  ['returned',                             'held',   'held'],
  ['put away',                             'held',   'over'],
  ['dropped',                              'held',   'over'],
  ['said done again',                      'held',   'over'],
  ['reopened',                             'held',   'over'],
  ['reverted',                             'gone',   'gone'],
  ['landed twice, the second reverted',    'held',   'held'],
  ['returned and landed again',            'held',   'held'],
];

const leave = {
  returned: (e, card) => e.ok(['return', card, '--words', 'not this']),
  'put away': (e, card) => e.ok(['defer', card, '--why', 'later', ...words]),
  dropped: (e, card) => e.ok(['drop', card, ...words]),
  'said done again': (e, card) => e.ok(['done', card, ...words]),
  reopened: (e, card) => e.ok(['reopen', card, ...words]),
  reverted: (e) => e.ok(['revert', 'B1', '--why', 'not this way', ...words]),
  'landed twice, the second reverted': (e, card) => {
    e.ok(['return', card, '--words', 'not this']);
    landHere(e, card, 'total again.txt');
    e.ok(['revert', 'B2', '--why', 'worse', ...words]);
  },
  'returned and landed again': (e, card) => {
    e.ok(['return', card, '--words', 'not this']);
    landHere(e, card, 'total again.txt');
  },
};

function says(e, req) {
  const out = e.run(['gate']).all;
  if (/requirement(s)? built and not proven/.test(reasonsOf(out))) return 'held';
  if (new RegExp(`^not proven, released over .* requirement ${req} `, 'm').test(out)) return 'over';
  return new RegExp(`requirement ${req} \\(invoices add up\\) · in the product`).test(out) ? 'other' : 'gone';
}

for (const [way, bare, spoken] of WAYS) {
  for (const [told, expected] of [[false, bare], [true, spoken]]) {
    test(`a card ${way}${told ? ' after his words' : ''}: the gate reads its requirement as ${expected}`, withEnv({}, (e) => {
      const { req, cards: [card] } = shop(e, '[see] the total adds up', [1]);
      landHere(e, card, 'total.txt');
      if (told) e.run(['gate', '--over', ...words]);
      leave[way](e, String(card));
      assert.equal(says(e, req), expected);
    }));
  }
}
