import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const filed = (e, args) => Number(owner(e, ['add', ...args]).match(/^(\d+) /m)[1]);
const under = (e, leaf, n) => filed(e, ['--under', `${leaf}.${n}`]);
const criteria = (e, no) => e.thing(no).evidence.map((c) => c.text.replace(/^\[\w+\] /, '').replace(/: .*$/, ''));
const reads = (e, no) => e.thing(no).title.replace(/[()]/g, '\\$&');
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

// a card that names no criterion takes those the change it is written into brings
const task = (e, from) => filed(e, ['--under', String(from), '--again']);

// a requirement delivered on its earlier text: one criterion, one card done and looked at
function delivered(e, title) {
  const req = e.leaf(title, `[see] ${title}`);
  const card = under(e, req, 1);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
  return req;
}

test('the gate holds on a change partly landed and commits not integrated, and names landed work with no requirement and what is not in the tree, holding nothing for them', withEnv({}, (e) => {
  e.board('a shop that sells', ['--check', 'fast=node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"', ...words]);
  const req = e.leaf('invoices add up', ['[see] a menu', '[see] a till', '[see] a receipt', '[see] a discount']);
  commitFile(e.dir, 'old.txt', 'old\n', 'made before the rule');
  ruleOn(e);
  const menu = under(e, req, 1);
  const till = under(e, req, 2);
  landHere(e, menu, 'menu.txt');
  let gate = e.run(['gate']).all;
  assert.match(gate, /^not in the tree at [0-9a-f]{7}: .*\d+ files no requirement claims \(minions outside\)$/m);
  assert.doesNotMatch(reasonsOf(gate), /not in the tree/, 'entries not in the tree refuse nothing');
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, new RegExp(`^  requirement ${req} \\(invoices add up\\) · being changed, 1 of 2 cards landed, and no card names criterion 3, criterion 4 · in the product: ${menu} \\(${reads(e, menu)}\\) · waits for ${till}$`, 'm'));

  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');
  landHere(e, till, 'till.txt');
  const receiptCard = under(e, req, 3);
  commitFile(e.dir, 'broken', 'x\n', 'break it');
  const receipt = e.ok(['dispatch', String(receiptCard)]);
  commitFile(wtOf(receipt), 'receipt.txt', 'receipt\n', 'receipt');
  e.run(['report', receipt.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(receipt) });
  const red = e.json(['list', 'cards']).cards.filter((x) => /is red by itself|red on main/.test(x.title)).at(-1);
  assert.ok(red, 'the red check on the target filed a card');
  const out = e.ok(['dispatch', String(red.no)]);
  const wt = wtOf(out);
  git(wt, 'rm', '-q', 'broken');
  git(wt, 'commit', '-q', '-m', 'mend it');
  e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wt });

  under(e, req, 4);
  gate = e.run(['gate']).all;
  const reasons = reasonsOf(gate);
  assert.doesNotMatch(reasons, /no requirement|not in the tree/);
  assert.match(gate, new RegExp(`^landed with no requirement behind it, holding nothing: ${red.no} \\(`, 'm'));
  assert.match(reasons, /1 change partly landed/);
  assert.match(reasons, /2 commits not integrated/);
  assert.match(gate, /^not in the tree at [0-9a-f]{7}: /m);
  assert.ok(e.json(['outside']).branches.flatMap((x) => x.entries).every((x) => x.opened === null), 'no landing takes the lists');
}));

test('a change partly landed holds the release until the owner\'s words release over it, as one item listing what of each is in the product; the earlier text stays in force with its mark', withEnv({}, (e) => {
  e.board('g', ['--check', 'fast=node -e 0', ...words]);
  const req = delivered(e, 'invoices show the tax');
  ruleOn(e);
  const a = task(e, req);
  const b = task(e, req);
  const c = task(e, req);
  owner(e, ['edit', String(req), '--add-c', '[see] an invoice shows the rate', '--with', String(a), '--with', String(b), '--with', String(c)]);
  landHere(e, a, 'euro.txt');

  let gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, /^partly landed: the release would ship behaviour no text in force describes\. The earlier text stays in force with its mark, and the note lists what of each is in the product:$/m);
  assert.match(gate, new RegExp(`^  C1 \\(the criteria of requirement ${req} change\\) · being changed, 1 of 3 cards landed · in the product: ${a} \\(${reads(e, a)}\\) · waits for ${b} ${c}$`, 'm'));
  assert.match(gate, /^ {2}ways out: finish it, narrow its text to what landed, revert what landed, or release over it with your words$/m);

  let none;
  const wrote = e.wrote(() => { none = e.run(['gate', '--over']); });
  assert.notEqual(none.code, 0, 'it needs his words');
  assert.match(none.all, /needs his exact words/);
  assert.equal(wrote, false);

  assert.match(e.run(['gate', '--over', ...words]).all, /^released over by the owner's words: C1 /m);
  gate = e.run(['gate']).all;
  assert.doesNotMatch(reasonsOf(gate), /partly landed/, 'his words release over it');
  assert.match(gate, /^partly landed, released over by the owner's words on \d{4}-\d\d-\d\d \("tak"\): C1 .* 1 of 3 cards landed/m);
  assert.deepEqual(criteria(e, req), ['invoices show the tax'], 'the earlier text stays in force');
  assert.match(e.ok(['show', String(req)]), /being changed, 1 of 3 cards of C1 landed/);

  const note = e.ok(['release', '0.1.0']);
  assert.match(note, /^partly landed, released over by the owner's words: 1 change; the earlier text stays in force, and only these parts are in the product$/m);
  assert.match(note, new RegExp(`^  C1 \\(.*\\) · 1 of 3 landed\\n    ${a} · ${reads(e, a)}$`, 'm'));

  landHere(e, b, 'pounds.txt');
  gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/, 'a card that lands after his words holds it again');
  assert.match(gate, new RegExp(`in the product: ${a} \\(${reads(e, a)}\\), ${b} \\(${reads(e, b)}\\)`));
}));

test('the release note lists the changes that came into force since the last release with the cards that brought them, and the gate asks for no line', withEnv({}, (e) => {
  e.board('g', ['--check', 'fast=node -e 0', ...words]);
  const tax = delivered(e, 'invoices show the tax');
  const dates = delivered(e, 'invoices show the date');
  owner(e, ['release', '0.0.1', '--write']);
  ruleOn(e);
  const rate = task(e, tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the rate', '--with', String(rate)]);
  landHere(e, rate, 'rate.txt');
  const day = task(e, dates);
  owner(e, ['edit', String(dates), '--add-c', '[see] an invoice shows the weekday', '--with', String(day)]);
  landHere(e, day, 'weekday.txt');
  const one = task(e, tax);
  const two = task(e, tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the totals', '--with', String(one), '--with', String(two)]);
  landHere(e, one, 'totals.txt');

  const note = e.ok(['release', '0.1.0']);
  assert.match(note, /^came into force since 0\.0\.1: 2 changes$/m);
  assert.match(note, new RegExp(`^  C1 \\(the criteria of requirement ${tax} change\\): invoices show the tax\\.\\n    ${rate} · ${reads(e, rate)}$`, 'm'));
  assert.match(note, new RegExp(`^  C2 \\(the criteria of requirement ${dates} change\\): invoices show the date\\.\\n    ${day} · ${reads(e, day)}$`, 'm'));
  assert.doesNotMatch(note, /^  C3 /m, 'a change partly landed is not in the note');
  const json = e.json(['release', '0.1.0']).note;
  assert.deepEqual(json.changes.map((x) => [x.change, x.cards]), [['C1', [rate]], ['C2', [day]]]);

  assert.doesNotMatch(e.run(['gate']).all, /^release note: /m);

  owner(e, ['release', '0.1.0', '--write']);
  const later = task(e, tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] the rate in words', '--with', String(later), '--onto', 'C3']);
  landHere(e, two, 'pounds.txt');
  landHere(e, later, 'words.txt');
  const next = e.ok(['release', '0.2.0']);
  assert.match(next, /^came into force since 0\.1\.0: 2 changes$/m);
  assert.doesNotMatch(next, /^  C1 /m, 'what came into force before the last release is not listed again');
  assert.match(next, new RegExp(`^  C3 \\(.*\\): invoices show the tax\\.\\n    ${one} · ${reads(e, one)}\\n    ${two} · ${reads(e, two)}$`, 'm'));
}));
