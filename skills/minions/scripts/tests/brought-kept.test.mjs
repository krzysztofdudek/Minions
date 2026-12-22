import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args, opts) => e.ok([...args, ...words], opts);
// a record holds a file for each writer: what the test adds as an older one is read where its number puts it
const read = (e) => fold(e.events().sort((x, y) => x.n - y.n));
const card = (e, no) => read(e).find('card', no);
const said = (e, no) => card(e, no).criteria.map((c) => c.text);

// 1 the shop holds 2 invoices, with three criteria, and 3 receipts, with one
function tree(e, init = []) {
  e.ok(['init', 'a shop that sells', ...init, ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up', '--c', '[see] the tax is rounded once', '--c', '[see] a discount comes before the tax', '--doc', '-'], { input: 'How an invoice adds up.' });
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints']);
}

function refused(e, args, what, opts) {
  const before = e.events().length;
  const r = e.run(args, opts);
  assert.equal(r.code, 1, `${args.join(' ')}\n${r.all}`);
  assert.match(r.err, what);
  assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  return r.err;
}

test('an edit changes what a card names and gives it no text, an older card takes none either, and naming puts its requirement in place of its words', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', '--under', '2.1']);
  for (const text of [['--title', 'x'], ['--why', 'x'], ['--plain', 'A line.'], ['--c', '[see] x'], ['--add-c', '[see] x'], ['--replace-c', '[see] x'], ['--doc', '-']]) {
    refused(e, ['edit', '4', ...text, ...words], /card 4 holds no text of its own: it reads as the criteria it names, so it takes no .*; nothing is recorded/, { input: 'A document.' });
  }
  const out = owner(e, ['edit', '4', '--under', '3.1', '--difficulty', 'hard']);
  assert.match(out, /^4 edited: difficulty, what it brings the code to, from_cards · /m);
  assert.deepEqual([card(e, 4).title, said(e, 4), card(e, 4).difficulty], ['receipts print (criterion 1)', ['a receipt prints'], 'hard']);
  assert.deepEqual(e.json(['show', '4']).links.from, [3], 'it stands under what it names now');
  refused(e, ['edit', '4', '--unfrom', '3', ...words], /card 4 brings the code to requirement 3, so it stands under it/);
  refused(e, ['home', '4', '2'], /card 4 stands under what it brings the code to/);
  refused(e, ['edit', '4', '--kind', 'requirement', ...words], /brings the code to a requirement and holds no text: a requirement has words of its own/);
  refused(e, ['edit', '4', '--result', 'record', ...words], /brings the code to a requirement and holds no text: a matter has words of its own/);
  refused(e, ['edit', '4', '--kind', 'defect', ...words], /card 4 has neither a failing test nor a command/);

  // a record of a card filed with its own words, as older boards hold them
  const all = e.events();
  const n = Math.max(...all.map((x) => x.n)) + 1;
  fs.appendFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), `${JSON.stringify({ id: `older.${n}`, n, at: all.find((x) => x.n === n - 1).at, by: 'lead', do: 'card.add', no: 5, title: 'print the footer', plain: 'A footer.', criteria: [{ text: 'the footer prints', by: 'see' }], kind: 'task', from_cards: [card(e, 3).id], rank: 5 })}\n`);
  assert.deepEqual([card(e, 5).title, said(e, 5)], ['print the footer', ['the footer prints']], 'an older card keeps its words');
  refused(e, ['edit', '5', '--title', 'print a footer', ...words], /card 5 changes the product, so it holds no text of its own: .* so it takes no title; nothing is recorded/);
  e.ok(['edit', '5', '--under', '2.1']);
  assert.deepEqual([card(e, 5).title, card(e, 5).plain, said(e, 5)], ['invoices add up (criterion 1)', 'Every invoice adds up.', ['every total adds up']]);
}));

test('a board with no requirement tree files a card with its own words, as before', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  e.ok(['add', 'print the footer', '--plain', 'A footer.', '--c', '[see] the footer prints']);
  assert.deepEqual([card(e, 1).title, said(e, 1)], ['print the footer', ['the footer prints']]);
}));
