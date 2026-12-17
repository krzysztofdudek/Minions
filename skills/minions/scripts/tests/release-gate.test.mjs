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
  owner(e, ['add', title, '--from', String(from), '--plain', `${title}.`, '--c', '[see] ok']);
  return lastNo(e);
};

// a requirement delivered on its earlier text: one criterion, one card done and looked at, cutting finished
function delivered(e, title) {
  const top = fold(e.events()).cards.size ? 1 : (owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']), lastNo(e));
  owner(e, ['add', title, '--kind', 'requirement', '--from', String(top), '--plain', `${title}.`, '--c', `[see] ${title}`]);
  const req = lastNo(e);
  owner(e, ['add', `build ${title}`, '--from', String(req), '--plain', 'Built.', '--c', '[see] ok']);
  const card = lastNo(e);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', String(req), '--finished', '--note', 'all of it']);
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
  owner(e, ['add', 'the menu', '--from', String(req), '--c', '[see] a menu', '--plain', 'A menu.']);
  const menu = lastNo(e);
  landHere(e, menu, 'menu.txt');
  let gate = e.run(['gate']).all;
  assert.match(gate, /^not in the tree at [0-9a-f]{7}: .*\d+ files no requirement claims \(minions outside\)$/m);
  assert.doesNotMatch(reasonsOf(gate), /not in the tree/, 'entries not in the tree refuse nothing');
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, new RegExp(`^  requirement ${req} \\(invoices add up\\) · being changed, 1 of 1 card landed, cutting not finished · in the product: ${menu} \\(the menu\\)$`, 'm'));

  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');
  owner(e, ['add', 'the till', '--from', String(req), '--c', '[see] a till', '--plain', 'A till.']);
  landHere(e, lastNo(e), 'till.txt');
  owner(e, ['add', 'the receipt', '--from', String(req), '--c', '[see] a receipt', '--plain', 'A receipt.']);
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
  e.ok(['changelog', String(a), 'added: an invoice shows the rate in euro']);
  landHere(e, a, 'euro.txt');

  let gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, /^partly landed: the release would ship behaviour no text in force describes\. One item for the owner, "release with 1 change partly landed"; the earlier text stays in force with its mark, and the note lists what of each is in the product:$/m);
  assert.match(gate, new RegExp(`^  C1 \\(the criteria of requirement ${req} change\\) · being changed, 1 of 3 cards landed · in the product: ${a} \\(the rate in euro\\) · waits for ${b} ${c}$`, 'm'));
  assert.match(gate, /gate --over --words "<the owner's exact words>"$/m);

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
  assert.match(note, new RegExp(`^  C1 \\(.*\\) · 1 of 3 landed\\n    ${a} · Added: an invoice shows the rate in euro$`, 'm'));

  landHere(e, b, 'pounds.txt');
  gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /1 change partly landed/, 'a card that lands after his words holds it again');
  assert.match(gate, new RegExp(`in the product: ${a} \\(the rate in euro\\), ${b} \\(the rate in pounds\\)`));
}));

test('the release note lists the changes that came into force since the last release with their cards\' lines, and the gate names a line with no change in force and a change in force with no line', withEnv({}, (e) => {
  owner(e, ['init', 'g', '--check', 'fast=node -e 0']);
  const tax = delivered(e, 'invoices show the tax');
  const dates = delivered(e, 'invoices show the date');
  owner(e, ['release', '0.0.1', '--write']);
  ruleOn(e);
  const rate = task(e, 'the rate', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the rate', '--with', String(rate)]);
  e.ok(['changelog', String(rate), 'added: every invoice shows the tax rate']);
  landHere(e, rate, 'rate.txt');
  const day = task(e, 'the weekday', dates);
  owner(e, ['edit', String(dates), '--add-c', '[see] an invoice shows the weekday', '--with', String(day)]);
  landHere(e, day, 'weekday.txt');
  const one = task(e, 'totals in euro', tax);
  const two = task(e, 'totals in pounds', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] an invoice shows the totals', '--with', String(one), '--with', String(two)]);
  e.ok(['changelog', String(one), 'added: totals in euro']);
  landHere(e, one, 'totals.txt');

  const note = e.ok(['release', '0.1.0']);
  assert.match(note, /^came into force since 0\.0\.1: 2 changes$/m);
  assert.match(note, new RegExp(`^  C1 \\(the criteria of requirement ${tax} change\\): invoices show the tax\\.\\n    ${rate} · Added: every invoice shows the tax rate$`, 'm'));
  assert.match(note, new RegExp(`^  C2 \\(the criteria of requirement ${dates} change\\): invoices show the date\\.\\n    ${day} · no line$`, 'm'));
  assert.doesNotMatch(note, /^  C3 /m, 'a change partly landed is not in the note');
  const json = e.json(['release', '0.1.0']).note;
  assert.deepEqual(json.changes.map((x) => [x.change, x.cards.map((y) => [y.no, y.lines])]), [['C1', [[rate, ['Added: every invoice shows the tax rate']]]], ['C2', [[day, null]]]]);

  const gate = e.run(['gate']).all;
  assert.match(gate, new RegExp(`^release note: 1 card line with no change in force behind it: ${one} \\(Added: totals in euro\\); `, 'm'));
  assert.match(gate, new RegExp(`^release note: 1 change in force with no line: C2 \\(the criteria of requirement ${dates} change\\); one of its cards carries it `, 'm'));

  e.ok(['changelog', String(day), 'added: every invoice shows the weekday']);
  owner(e, ['release', '0.1.0', '--write']);
  const later = task(e, 'the rate in words', tax);
  owner(e, ['edit', String(tax), '--add-c', '[see] the rate in words', '--with', String(later), '--onto', 'C3']);
  e.ok(['changelog', String(later), 'added: the rate reads in words']);
  landHere(e, two, 'pounds.txt');
  landHere(e, later, 'words.txt');
  const next = e.ok(['release', '0.2.0']);
  assert.match(next, /^came into force since 0\.1\.0: 2 changes$/m);
  assert.doesNotMatch(next, /^  C1 /m, 'what came into force before the last release is not listed again');
  assert.match(next, new RegExp(`^  C3 \\(.*\\): invoices show the tax\\.\\n    ${one} · Added: totals in euro \\(went out with 0\\.1\\.0\\)\\n    ${two} · no line$`, 'm'));
  assert.doesNotMatch(e.run(['gate']).all, /^release note: /m, 'every line has its change and every change its line');
}));

test('a card marked as having no line on purpose does not make its change one in force with no line for the release gate', withEnv({}, (e) => {
  owner(e, ['init', 'g', '--check', 'fast=node -e 0']);
  const dates = delivered(e, 'invoices show the date');
  owner(e, ['release', '0.0.1', '--write']);
  ruleOn(e);
  const day = task(e, 'the weekday', dates);
  owner(e, ['edit', String(dates), '--add-c', '[see] an invoice shows the weekday', '--with', String(day)]);
  landHere(e, day, 'weekday.txt');
  assert.match(e.run(['gate']).all, new RegExp(`^release note: 1 change in force with no line: C\\d+ \\(the criteria of requirement ${dates} change\\); `, 'm'));

  assert.match(e.ok(['changelog', String(day), '--none']), new RegExp(`^${day} carries no changelog line$`, 'm'));
  assert.doesNotMatch(e.run(['gate']).all, /^release note: /m, 'a card marked as having no line on purpose is not a missing line');
  assert.match(e.ok(['release', '0.1.0']), /^came into force since 0\.0\.1: 1 change$/m);
}));
