import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const seen = async (e) => {
  const { act } = await import('../lib/server.mjs');
  assert.equal((await act(e.dir, { do: 'seen' })).ok, true);
};

function fill(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--plain', 'Invoices print.', '--c', '[see] it prints', '--tag', 'release:0.1', '--area', 'ui', '--ref', 'jira:ABC-1', '--words', 'w']);
  e.ok(['add', 'Mail the invoice', '--plain', 'Invoices mail.', '--c', '[see] it mails', '--tag', 'release:0.1', '--tag', 'release:0.2', '--after', '1', '--words', 'w']);
  e.ok(['add', 'Store the invoice', '--c', '[see] it is kept', '--tag', 'release:0.2', '--tag', 'epic:pay', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  e.ok(['add', 'Pay on time', '--kind', 'requirement', '--plain', 'Invoices are paid on time.', '--tag', 'release:0.1', '--words', 'w']);
}

test('plan prints the outline of the screen: groups, requirements with their cards, other cards, each with its number, plain line, state word, waits and references', withEnv({}, (e) => {
  fill(e);
  e.ok(['tag', 'release:0.1', '--title', 'First release', '--words', 'w']);
  const out = e.ok(['plan', '--by', 'release']);
  const lines = out.split('\n');
  assert.match(lines[0], /^Plan · 5 cards not done · grouped by release · 0 done$/);
  const at = (re) => lines.findIndex((l) => re.test(l));
  const g1 = at(/^First release · release:0\.1 · /);
  const g2 = at(/^release:0\.2 · /);
  const none = at(/^No release · /);
  assert.ok(g1 > 0 && g2 > 0 && none > Math.max(g1, g2), out);
  assert.match(lines[g1], /0 of 3 done · 1 agreed · 2 ready/);
  assert.match(out, /^ {2}1 Invoices print\. · \[new\] · ready · jira:ABC-1 · area ui$/m);
  assert.match(out, /^ {2}2 Invoices mail\. · \[new\] · ready · waits for card 1 · also under release:0\.2$/m, 'a card under two tags of the family says so');
  assert.match(out, /^ {2}2 Invoices mail\. · \[new\] · ready · waits for card 1 under First release · also under First release$/m);
  assert.match(out, /^ {2}3 Store the invoice · \[new\] · ready$/m);
  assert.match(out, /^ {2}4 The page glares at night\. · \[new\] · idea$/m);
  assert.ok(at(/^ {2}5 Invoices are paid/) < at(/^ {2}1 Invoices print/), 'a requirement comes first in its group');
}));

test('plan takes the families the screen offers, and request and area as levels, one inside the other', withEnv({}, (e) => {
  fill(e);
  const plain = e.ok(['plan']);
  assert.match(plain, /grouped by the tags with no family/);
  assert.match(plain, /^Without a plain tag · /m);
  const two = e.ok(['plan', '--by', 'release,area']).split('\n');
  const rel = two.findIndex((l) => /^release:0\.1 · /.test(l));
  assert.match(two[rel + 1], /^ {2}area ui · /);
  assert.match(two[rel + 2], /^ {4}1 Invoices print\./);
  assert.ok(two.some((l) => /^ {2}No area · /.test(l)));
  const req = e.ok(['plan', '--by', 'request']);
  assert.match(req, /^request release:0\.1 · /m);
  assert.match(req, /^request epic:pay release:0\.2 · /m);
  assert.match(req, /^request no tag · /m);
  const bad = e.run(['plan', '--by', 'nothing']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.all, /the families are epic, release/);
}));

test('--tag narrows the outline, and --done adds the done cards', withEnv({}, (e) => {
  fill(e);
  e.ok(['add', 'Old thing', '--plain', 'Done long ago.', '--tag', 'release:0.1', '--done', '--note', 'done']);
  const narrow = e.ok(['plan', '--by', 'release', '--tag', 'release:0.1']);
  assert.match(narrow, /^Plan · 3 cards not done · grouped by release · 1 done$/m);
  assert.doesNotMatch(narrow, /Store the invoice|A dark|glares/);
  assert.match(narrow, /1 card done \(plan --done shows them\)/, 'the done cards are one line until they are asked for');
}));

test('plan --done lists the done cards of each group', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print', '--plain', 'Invoices print.', '--c', '[see] it prints', '--tag', 'release:1', '--words', 'w']);
  e.ok(['add', 'Mail', '--plain', 'Invoices mail.', '--tag', 'release:1', '--done', '--note', 'done']);
  const without = e.ok(['plan', '--by', 'release']);
  assert.match(without, /1 card done \(plan --done shows them\)/);
  const withDone = e.ok(['plan', '--by', 'release', '--done']);
  assert.match(withDone, /1 card done:\n {4}2 Invoices mail\. · \[new\] · done/);
}));

test('plan --changes counts what the strip counts, lists each changed row, and records nothing', withEnv({}, async (e) => {
  fill(e);
  const first = e.ok(['plan', '--changes']);
  assert.match(first, /^Since the board started \(you have not marked anything seen yet\): 5 new$/m);
  await seen(e);
  assert.match(e.ok(['plan', '--changes']), /^Nothing in the plan changed\. Since you last marked these seen, just now\.$/m);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'w']);
  e.ok(['move', '2', '--top']);
  e.ok(['accept', '4', '--words', 'take it']);
  e.ok(['set', 'attempts', '5', '--words', 'five tries']);
  const before = e.events().length;
  const stateBefore = e.json(['board']).board.seen;
  const out = e.ok(['plan', '--changes']);
  const lines = out.split('\n');
  assert.match(lines[0], /^Since you last marked these seen, just now: 1 reworded · 1 moved · 1 state changed$/);
  assert.match(lines[1], /^Also in your name since then: 1 setting$/);
  assert.match(out, /^1 Invoices print\. · \[reworded: title\]$/m);
  assert.match(out, /^ {4}- title: Print the invoice$/m);
  assert.match(out, /^ {4}\+ title: Print the invoice on paper$/m);
  assert.match(out, /^2 Invoices mail\. · \[moved: was after card 1\]$/m);
  assert.match(out, /^4 The page glares at night\. · \[accepted · was idea\]$/m);
  assert.equal(e.events().length, before, 'it records nothing');
  assert.deepEqual(e.json(['board']).board.seen, stateBefore, 'the owner\'s seen does not move');
  const narrow = e.ok(['plan', '--changes', '--tag', 'release:0.1']);
  assert.match(narrow, /1 reworded · 1 moved$/m);
  assert.doesNotMatch(narrow, /glares/);
}));

test('the outline marks the changed rows as the screen does', withEnv({}, async (e) => {
  fill(e);
  await seen(e);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'w']);
  const out = e.ok(['plan', '--by', 'release']);
  assert.match(out, /^ {2}1 Invoices print\. · \[reworded: title\] · ready/m);
  assert.match(out, /^release:0\.1 · 1 change · /m);
}));

test('plan --json gives the data the page reads, and help plan prints the usage', withEnv({}, (e) => {
  fill(e);
  const j = e.json(['plan']);
  const board = e.json(['board']);
  assert.deepEqual(j.plan, board.plan);
  assert.deepEqual(j.titles, board.titles);
  assert.match(e.ok(['help', 'plan']), /plan \[--by <family\|request\|area>/);
}));
