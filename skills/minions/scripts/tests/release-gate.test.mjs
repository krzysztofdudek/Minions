import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf, script } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const lastNo = (e) => e.events().filter((x) => x.do === 'card.add' && !x.id.startsWith('older.')).sort((x, y) => x.n - y.n).at(-1).no;
const criteria = (e, no) => fold(e.events()).find('card', no).criteria.map((c) => c.text);
const reasonsOf = (out) => out.match(/^not ready: (.*)$/m)?.[1] ?? '';

// the rule that work stands under a requirement takes hold at the engine's first start
function ruleOn(e) {
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  owner(e, ['engine', 'on']);
  owner(e, ['engine', 'off']);
}

function landHere(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  return e.ok(['land', '--here', String(card), '--since', start]);
}

const task = (e, title, from) => {
  e.older(['add', title, '--from', String(from), '--plain', `${title}.`, '--c', '[see] ok', ...words]);
  return lastNo(e);
};

// a requirement delivered on its earlier text: one criterion, one card done and looked at
function delivered(e, title) {
  const top = fold(e.events()).cards.size ? 1 : (owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']), lastNo(e));
  owner(e, ['add', title, '--kind', 'requirement', '--from', String(top), '--plain', `${title}.`, '--c', `[see] ${title}`]);
  const req = lastNo(e);
  e.older(['add', `build ${title}`, '--from', String(req), '--plain', 'Built.', '--c', '[see] ok', ...words]);
  const card = lastNo(e);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
  return req;
}

test('the gate holds on a change partly landed and commits not integrated, and names landed work with no requirement and what is not in the tree, holding nothing for them', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells', '--check', 'fast=node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"']);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  const top = lastNo(e);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', String(top), '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  const req = lastNo(e);
  commitFile(e.dir, 'old.txt', 'old\n', 'made before the rule');
  ruleOn(e);
  e.older(['add', 'the menu', '--from', String(req), '--c', '[see] a menu', '--plain', 'A menu.', ...words]);
  const menu = lastNo(e);
  e.older(['add', 'the till', '--from', String(req), '--c', '[see] a till', '--plain', 'A till.', ...words]);
  const till = lastNo(e);
  landHere(e, menu, 'menu.txt');
  let gate = e.run(['gate']).all;
  assert.match(gate, /^not in the tree at [0-9a-f]{7}: .*\d+ files no requirement claims \(minions outside\)$/m);
  assert.doesNotMatch(reasonsOf(gate), /not in the tree/, 'entries not in the tree refuse nothing');
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, new RegExp(`^  requirement ${req} \\(invoices add up\\) · being changed, 1 of 2 cards landed · in the product: ${menu} \\(the menu\\) · waits for ${till}$`, 'm'));

  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');
  landHere(e, till, 'till.txt');
  e.older(['add', 'the receipt', '--from', String(req), '--c', '[see] a receipt', '--plain', 'A receipt.', ...words]);
  commitFile(e.dir, 'broken', 'x\n', 'break it');
  const receipt = e.ok(['dispatch', String(lastNo(e))]);
  commitFile(wtOf(receipt), 'receipt.txt', 'receipt\n', 'receipt');
  e.run(['report', receipt.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(receipt) });
  const red = e.events().filter((x) => x.do === 'card.add' && /is red by itself|red on main/.test(x.title)).at(-1);
  assert.ok(red, 'the red check on the target filed a card');
  const out = e.ok(['dispatch', String(red.no)]);
  const wt = wtOf(out);
  git(wt, 'rm', '-q', 'broken');
  git(wt, 'commit', '-q', '-m', 'mend it');
  e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt });

  e.older(['add', 'the discount', '--from', String(req), '--c', '[see] a discount', '--plain', 'A discount.', ...words]);
  gate = e.run(['gate']).all;
  const reasons = reasonsOf(gate);
  assert.doesNotMatch(reasons, /no requirement|not in the tree/);
  assert.match(gate, new RegExp(`^landed with no requirement behind it, holding nothing: ${red.no} \\(`, 'm'));
  assert.match(reasons, /1 change partly landed/);
  assert.match(reasons, /2 commits not integrated/);
  assert.match(gate, /^not in the tree at [0-9a-f]{7}: /m);
  assert.ok(!e.events().some((x) => x.do === 'outside.taken'), 'no landing takes the lists');
}));

test('a change partly landed holds the release until the owner\'s words release over it, as one item listing what of each is in the product; the earlier text stays in force with its mark', withEnv({}, (e) => {
  owner(e, ['init', 'g', '--check', 'fast=node -e 0']);
  const req = delivered(e, 'invoices show the tax');
  ruleOn(e);
  const a = task(e, 'the rate in euro', req);
  const b = task(e, 'the rate in pounds', req);
  const c = task(e, 'the rate in dollars', req);
  owner(e, ['edit', String(req), '--add-c', '[see] an invoice shows the rate', '--with', String(a), '--with', String(b), '--with', String(c)]);
  landHere(e, a, 'euro.txt');

  let gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, /^partly landed: the release would ship behaviour no text in force describes\. The earlier text stays in force with its mark, and the note lists what of each is in the product:$/m);
  assert.match(gate, new RegExp(`^  C1 \\(the criteria of requirement ${req} change\\) · being changed, 1 of 3 cards landed · in the product: ${a} \\(the rate in euro\\) · waits for ${b} ${c}$`, 'm'));
  assert.match(gate, /^ {2}ways out: finish it, narrow its text to what landed, revert what landed, or release over it with your words$/m);

  const before = e.events().length;
  const none = e.run(['gate', '--over']);
  assert.notEqual(none.code, 0, 'it needs his words');
  assert.match(none.all, /needs his exact words/);
  assert.equal(e.events().length, before);

  assert.match(e.run(['gate', '--over', ...words]).all, /^released over by the owner's words: C1 /m);
  gate = e.run(['gate']).all;
  assert.doesNotMatch(reasonsOf(gate), /partly landed/, 'his words release over it');
  assert.match(gate, /^partly landed, released over by the owner's words on \d{4}-\d\d-\d\d \("tak"\): C1 .* 1 of 3 cards landed/m);
  assert.deepEqual(criteria(e, req), ['invoices show the tax'], 'the earlier text stays in force');
  assert.match(e.ok(['show', String(req)]), /being changed, 1 of 3 cards of C1 landed/);

  const note = e.ok(['release', '0.1.0']);
  assert.match(note, /^partly landed, released over by the owner's words: 1 change; the earlier text stays in force, and only these parts are in the product$/m);
  assert.match(note, new RegExp(`^  C1 \\(.*\\) · 1 of 3 landed\\n    ${a} · the rate in euro$`, 'm'));

  landHere(e, b, 'pounds.txt');
  gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/, 'a card that lands after his words holds it again');
  assert.match(gate, new RegExp(`in the product: ${a} \\(the rate in euro\\), ${b} \\(the rate in pounds\\)`));
}));

test('the release note lists the changes that came into force since the last release with the cards that brought them, and the gate asks for no line', withEnv({}, (e) => {
  owner(e, ['init', 'g', '--check', 'fast=node -e 0']);
  const tax = delivered(e, 'invoices show the tax');
  const dates = delivered(e, 'invoices show the date');
  owner(e, ['release', '0.0.1', '--write']);
  ruleOn(e);
  const rate = task(e, 'the rate', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the rate', '--with', String(rate)]);
  landHere(e, rate, 'rate.txt');
  const day = task(e, 'the weekday', dates);
  owner(e, ['edit', String(dates), '--add-c', '[see] an invoice shows the weekday', '--with', String(day)]);
  landHere(e, day, 'weekday.txt');
  const one = task(e, 'totals in euro', tax);
  const two = task(e, 'totals in pounds', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the totals', '--with', String(one), '--with', String(two)]);
  landHere(e, one, 'totals.txt');

  const note = e.ok(['release', '0.1.0']);
  assert.match(note, /^came into force since 0\.0\.1: 2 changes$/m);
  assert.match(note, new RegExp(`^  C1 \\(the criteria of requirement ${tax} change\\): invoices show the tax\\.\\n    ${rate} · the rate$`, 'm'));
  assert.match(note, new RegExp(`^  C2 \\(the criteria of requirement ${dates} change\\): invoices show the date\\.\\n    ${day} · the weekday$`, 'm'));
  assert.doesNotMatch(note, /^  C3 /m, 'a change partly landed is not in the note');
  const json = e.json(['release', '0.1.0']).note;
  assert.deepEqual(json.changes.map((x) => [x.change, x.cards]), [['C1', [rate]], ['C2', [day]]]);

  assert.doesNotMatch(e.run(['gate']).all, /^release note: /m);

  owner(e, ['release', '0.1.0', '--write']);
  const later = task(e, 'the rate in words', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] the rate in words', '--with', String(later), '--onto', 'C3']);
  landHere(e, two, 'pounds.txt');
  landHere(e, later, 'words.txt');
  const next = e.ok(['release', '0.2.0']);
  assert.match(next, /^came into force since 0\.1\.0: 2 changes$/m);
  assert.doesNotMatch(next, /^  C1 /m, 'what came into force before the last release is not listed again');
  assert.match(next, new RegExp(`^  C3 \\(.*\\): invoices show the tax\\.\\n    ${one} · totals in euro\\n    ${two} · totals in pounds$`, 'm'));
}));
