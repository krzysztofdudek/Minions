import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile } from '../board.mjs';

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
  return e.ok(['land', '--here', String(card), '--since', start]);
}

const under = (e, leaf, n) => Number(e.ok(['add', '--under', `${leaf}.${n}`, ...words]).match(/^(\d+) /m)[1]);

test('the gate holds on a requirement with work in the product and a criterion not proven, naming the missing proof or the open card, and on commits no card brought, until his words release over them', withEnv({}, (e) => {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const req = e.leaf('invoices add up', ['[see] the total adds up', '[see] the tax adds up']);
  const bare = e.leaf('the shop has a menu', '[see] a menu');
  ruleOn(e);
  const total = under(e, req, 1);
  const tax = under(e, req, 2);
  landHere(e, total, 'total.txt');
  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');

  let gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.doesNotMatch(reasonsOf(gate), /not proven/, 'a requirement both half landed and not proven is one entry');
  assert.equal(gate.match(new RegExp(`^ *requirement ${req} \\(`, 'gm')).length, 1);
  assert.match(reasonsOf(gate), /1 commit not integrated/);
  assert.doesNotMatch(gate, /no card names/, 'a criterion an open card names is not said to be named by none');
  assert.match(gate, new RegExp(`^  requirement ${req} \\(invoices add up\\) · being changed, 1 of 2 cards landed .* in the product: ${total} \\(`, 'm'));
  assert.match(gate, /^ {4}criterion 1 "the total adds up" · lacks the proof: a look by someone else$/m);
  assert.match(gate, new RegExp(`^ {4}criterion 2 "the tax adds up" · waits for card ${tax}$`, 'm'));
  assert.doesNotMatch(gate, new RegExp(`^  requirement ${bare} `, 'm'), 'a requirement no card has landed for holds nothing by itself');

  assert.match(e.run(['gate', '--over', ...words]).all, /released over by the owner's words: .*requirement \d+ \(invoices add up\), 2 criteria not proven; 1 commit that no card brought/);
  gate = e.run(['gate']).all;
  assert.doesNotMatch(reasonsOf(gate), /partly landed|not proven|not integrated/);
  assert.match(gate, new RegExp(`^partly landed, released over by the owner's words on \\d{4}-\\d\\d-\\d\\d \\("tak"\\): requirement ${req} `, 'm'));
  assert.match(gate, /^not integrated, released over by the owner's words on /m);

  landHere(e, tax, 'tax.txt');
  commitFile(e.dir, 'again.txt', 'by hand\n', 'made by hand again');
  gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 requirement built and not proven/, 'a card that lands after his words holds it again');
  assert.match(reasonsOf(gate), /commits? not integrated/, 'so does a commit made after them');

  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
  assert.doesNotMatch(reasonsOf(e.run(['gate']).all), /not proven/);
}));

test('gate prints the counts of requirements waiting for work, in work and delivered, and names each that waits for work', withEnv({}, (e) => {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const first = e.leaf('invoices show the tax', '[see] the tax');
  const second = e.leaf('the shop has a menu', '[see] a menu');
  let gate = e.run(['gate']).all;
  assert.match(gate, /^requirements: 2 waiting for work · 0 in work · 0 delivered$/m);
  assert.match(gate, new RegExp(`^waiting for work, holding nothing: ${first} \\(invoices show the tax\\) · ${second} \\(the shop has a menu\\)$`, 'm'));

  const card = under(e, first, 1);
  e.ok(['dispatch', String(card)]);
  e.ok(['see', String(second), '--note', 'looked', '--by', 'tester']);
  gate = e.run(['gate']).all;
  assert.match(gate, /^requirements: 0 waiting for work · 1 in work · 1 delivered$/m);
  assert.match(gate, new RegExp(`^in work, nothing in the product yet, holding nothing: ${first} \\(invoices show the tax\\)$`, 'm'));
}));

test('work of a returned or dropped card stays in the product and holds the release; his words let its card and tick go, until work lands again, also under the same card', withEnv({}, (e) => {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const req = e.leaf('invoices add up', '[owner] the total adds up');
  const card = under(e, req, 1);
  landHere(e, card, 'total.txt');
  assert.match(reasonsOf(e.run(['gate']).all), /1 open card.*1 requirement built and not proven.*1 tick waiting/);

  e.run(['gate', '--over', ...words]);
  let gate = e.run(['gate']);
  assert.doesNotMatch(reasonsOf(gate.all), /open card|not proven|tick/);

  e.ok(['return', String(card), '--words', 'not this']);
  gate = e.run(['gate']);
  assert.match(reasonsOf(gate.all), /1 open card/);
  landHere(e, card, 'total again.txt');
  assert.match(reasonsOf(e.run(['gate']).all), /1 requirement built and not proven/);

  e.ok(['drop', String(card), '--why', 'not needed', ...words]);
  gate = e.run(['gate']);
  assert.match(reasonsOf(gate.all), /1 requirement built and not proven/);
  assert.match(gate.all, /^requirements: 0 waiting for work · 1 in work · 0 delivered$/m);
}));
