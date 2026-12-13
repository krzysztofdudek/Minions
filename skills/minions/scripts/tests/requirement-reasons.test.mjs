import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const DAY = '\\d{4}-\\d{2}-\\d{2}';

function copy(e, ref, text) {
  const file = path.join(e.dir, `copy-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, '--day', '2026-12-01']);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// 1 is the top, agreed by his sentence; 2 is agreed by his "1" to a question; 3 quotes a ticket line; 4 the session wrote from what exists; 5 has only "tak" behind it
function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--words', 'the shop needs invoices for its business customers']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax shows']);
  e.ok(['ask', 'Should every invoice show its tax?', '--context', 'Business customers deduct the tax, and today an invoice shows only the total.', '--option', 'take it => invoices show the tax', '--option', 'leave it => invoices keep the total only', '--act', '1 accept 2', '--recommend', '1', '--because', 'customers ask for it', '--nothing-waits']);
  e.ok(['answer', 'Q1', 'take it', '--pick', '1', '--words', '1']);
  copy(e, 'jira:SHOP-7', 'Invoices\n\nA credit note cancels an invoice.\n');
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--from', '1', '--plain', 'A credit note cancels an invoice.', '--c', '[run] cancelled']);
  e.ok(['quote', '3', 'jira:SHOP-7#3']);
  e.ok(['accept', '3', '--words', 'tak']);
  e.ok(['branch', '1', 'decide', '--words', 'here the session decides']);
  e.ok(['add', 'invoices are numbered', '--kind', 'requirement', '--from', '1', '--plain', 'Each invoice has its own number.', '--c', '[run] numbered']);
  e.ok(['accept', '4']);
  e.ok(['add', 'invoices go out by e-mail', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices are sent by e-mail.', '--c', '[run] sent', '--words', 'tak']);
}

test('a requirement shows what ordered it, the question behind a short yes, and who agreed it and when; the board state gives the same', withEnv({ git: false }, (e) => {
  board(e);
  let show = e.ok(['show', '1']);
  assert.match(show, new RegExp(`^comes from: the owner's words on ${DAY}: "the shop needs invoices for its business customers"$`, 'm'));
  assert.match(show, new RegExp(`^ordered by: the owner's own words · agreed by the owner on ${DAY}$`, 'm'));

  show = e.ok(['show', '2']);
  assert.match(show, new RegExp(`^comes from: the question the owner answered on ${DAY} \\(Q1\\): "Should every invoice show its tax\\?" · he picked: "take it" · his words: "1"$`, 'm'));
  assert.match(show, new RegExp(`^ordered by: the owner's own words · agreed by the owner on ${DAY}$`, 'm'));
  const two = e.json(['show', '2']).origin.ordered;
  assert.deepEqual([two.origin, two.reason.kind, two.reason.words, two.reason.question.label, two.reason.question.text, two.reason.question.picked, two.agreed.by], ['owner', 'question', '1', 'Q1', 'Should every invoice show its tax?', 'take it', 'owner']);

  show = e.ok(['show', '3']);
  assert.match(show, /^comes from: jira:shop-7, line 3 of the copy of 2026-12-01: "A credit note cancels an invoice\."$/im);
  assert.match(show, new RegExp(`^ordered by: a line of a source · agreed by the owner on ${DAY}$`, 'm'));

  show = e.ok(['show', '4']);
  assert.match(show, /^comes from: written from what the product already does$/m);
  assert.match(show, new RegExp(`^ordered by: written from what exists · agreed by \\S+ on ${DAY}$`, 'm'));

  const state = e.json(['board']);
  const row = (no) => state.requirements.find((r) => r.no === no);
  assert.deepEqual([1, 2, 3, 4, 5].map((no) => row(no).origin), ['owner', 'owner', 'source', 'exists', 'owner']);
  assert.deepEqual(row(2).ordered.reason.question.picked, 'take it');
  assert.equal(row(3).ordered.reason.quotes[0].ref.toLowerCase(), 'jira:shop-7');
  assert.equal(row(4).ordered.reason.text, 'written from what the product already does');
  assert.ok(row(1).ordered.agreed.day);
}));

test('the board state counts the three origins per branch', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['add', 'invoices in euro', '--kind', 'requirement', '--from', '2', '--plain', 'Amounts are in euro.', '--c', '[run] euro', '--words', 'the client pays in euro only']);
  const { branches } = e.json(['board']);
  const top = branches.tops.find((t) => t.no === 1);
  assert.deepEqual(top.origins, { source: 1, owner: 4, exists: 1, none: 0 });
  const sub = (no) => branches.subs.find((s) => s.no === no).origins;
  assert.deepEqual(sub(2), { source: 0, owner: 2, exists: 0, none: 0 }, 'a branch counts the requirements under it too');
  assert.deepEqual(sub(3), { source: 1, owner: 0, exists: 0, none: 0 });
  assert.deepEqual(sub(4), { source: 0, owner: 0, exists: 1, none: 0 });
}));

test('a requirement agreed with nothing behind its yes reads "no reason recorded" and is listed for the lead; the owner is asked nothing', withEnv({ git: false }, (e) => {
  board(e);
  const asked = e.events().filter((x) => x.do === 'question').length;
  assert.match(e.ok(['show', '5']), /^comes from: no reason recorded: his yes was "tak", and the record holds no question, sentence or source line behind it; listed for the lead$/m);
  assert.equal(e.json(['show', '5']).origin.ordered.reason.text, 'no reason recorded');
  const list = e.ok(['requirements', '--unreasoned']);
  assert.match(list, /^no reason recorded: 1 requirement, for the lead; the owner is asked nothing$/m);
  assert.match(list, new RegExp(`^5 · invoices go out by e-mail · under requirement 1 \\(invoices\\) · agreed by owner on ${DAY} with "tak"$`, 'm'));
  assert.doesNotMatch(list, /^[1234] · /m, 'a sentence, a question, a source line or the session writing from what exists is a reason');
  assert.deepEqual(e.json(['requirements', '--unreasoned']).unreasoned.map((r) => [r.card, r.words, r.agreed.by]), [[5, 'tak', 'owner']]);
  assert.equal(e.events().filter((x) => x.do === 'question').length, asked, 'no question goes to the owner');
  e.ok(['quote', '5', 'jira:SHOP-7#1']);
  assert.match(e.ok(['requirements', '--unreasoned']), /^every agreed requirement shows what ordered it$/m, 'the lead mends one by the source line it came from');
}));

test('a pruning, a dropped change and a dropped idea show their reason and the owner\'s words', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['prune', '--branch', '5', 'paper invoices', '--why', 'every customer has e-mail', '--words', 'tylko mail']);
  let show = e.ok(['show', 'X1']);
  assert.match(show, /^why: every customer has e-mail$/m);
  assert.match(show, new RegExp(`^by owner \\("tylko mail"\\) on ${DAY}$`, 'm'));

  e.ok(['add', 'the done card', '--from', '2', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '6', '--note', 'built']);
  e.ok(['edit', '2', '--plain', 'Every invoice shows its tax per line.']);
  e.ok(['change', 'drop', 'C1', '--why', 'the total is enough after all', '--words', 'nie, zostaje suma']);
  assert.match(e.ok(['show', 'C1']), new RegExp(`dropped by owner \\("nie, zostaje suma"\\) on ${DAY}: the total is enough after all`));

  e.ok(['add', 'invoices as PDF', '--kind', 'idea', '--plain', 'Invoices come as PDF files.']);
  e.ok(['drop', '7', '--why', 'customers read them in the browser', '--words', 'nie, wystarczy przeglądarka']);
  show = e.ok(['show', '7']);
  assert.match(show, new RegExp(`^dropped: customers read them in the browser · by owner \\("nie, wystarczy przeglądarka"\\) on ${DAY}$`, 'm'));
  assert.deepEqual(e.json(['show', '7']).mark, { state: 'dropped', why: 'customers read them in the browser', by: 'owner', words: 'nie, wystarczy przeglądarka' });
}));
