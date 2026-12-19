import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf } from './helpers.mjs';

const PLAIN = 'A customer would be charged a wrong total.';
const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.json(['show', String(no)]).column;
const titled = (e, title) => e.json(['list', 'cards', '--all']).cards.find((x) => x.title === title);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// a tree: the shop, under it invoices add up with one criterion, and card 3 cut from that, carrying the engine tag epic:shop
function shop(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  e.ok(['tag', 'epic:shop', '--title', 'epic:shop', ...words]);
  e.ok(['set', 'engine.tags', 'epic:shop', ...words]);
  e.older(['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.', '--tag', 'epic:shop', ...words]);
}

// card 3 is dispatched, its work committed and reported as batch B1, which lands at once: its review is the debt review
function reported(e) {
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'work.txt', 'work\n', 'work');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'work.txt' } } }) });
}

const CRITERION = { requirement: 2, quote: 'every invoice total adds up' };

test('a finding that blocks nothing and breaks a criterion of an agreed requirement is filed as a defect that names the criterion and the failing test, and the batch leaves the debt without being sent back', withEnv({}, (e) => {
  shop(e);
  reported(e);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [{ title: 'a total drops a cent', plain: PLAIN, why: 'w', blocks: false, breaks: CRITERION, test: 'a total is exact' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 findings: 1 batch leaves the debt · 1 card filed \(4\)$/m);
  const defect = e.json(['show', '4']);
  assert.equal(defect.kind, 'defect');
  assert.equal(defect.column, 'ideas', 'it waits on the list of findings');
  assert.match(e.ok(['show', '4']), /brings the code to criterion 1 of requirement 2 · shown broken by the test "a total is exact"/);
  assert.equal(titled(e, 'invoices add up (criterion 1): the test "a total is exact" fails').no, 4);
  assert.deepEqual(defect.tags, [], 'no engine tag of the work it was found in');
}));

test('a finding that proposes a requirement is filed as one proposed requirement, one that adds to a card that exists is added to it, and one that names no failing test is refused with nothing recorded', withEnv({}, (e) => {
  shop(e);
  reported(e);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [{ title: 'a total drops a cent', plain: PLAIN, why: 'w', blocks: false, breaks: CRITERION }] });
  const before = e.events().length;
  const refused = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /finding 1 \("a total drops a cent"\) names no failing test: give "test": "<the failing test that shows it, by its exact name>", as one string; nothing is recorded/);
  assert.equal(e.events().length, before, 'a refused verdict records nothing');

  inbox(e, 'V1', { covered: 'all', findings: [
    { title: 'a receipt names the cashier', plain: PLAIN, why: 'w', blocks: false, beyond: true, done: ['[see] the cashier is named'] },
    { title: 'a total drops a cent', plain: PLAIN, why: 'w', blocks: false, breaks: CRITERION, test: 'a total is exact' },
  ] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 findings: 1 batch leaves the debt · 2 cards filed \(4 5\)$/m);
  assert.equal(e.json(['show', '4']).kind, 'requirement', 'a proposed requirement');
  assert.equal(column(e, 4), 'ideas');
  assert.match(e.ok(['show', '4']), /beyond: it breaks nothing written/);
  assert.equal(e.json(['show', '5']).kind, 'defect');
  assert.equal(column(e, 5), 'ideas');

  const more = Number(e.older(['add', 'piece two', '--from', '2', '--c', '[see] piece two is there', '--plain', 'Piece two.', '--tag', 'epic:shop', ...words]).match(/^(\d+)\b/m)[1]);
  const out2 = e.ok(['dispatch', String(more)]);
  commitFile(wtOf(out2), 'piece.txt', 'piece\n', 'piece');
  e.ok(['report', out2.match(/^(B\d+) open/m)[1], '-'], { cwd: wtOf(out2), input: JSON.stringify({ cards: { [more]: { state: 'done', proof: 'piece.txt' } } }) });
  const d2 = e.ok(['review', '--debt']);
  inbox(e, 'V2', { covered: 'all', findings: [{ title: 'a total drops another cent', plain: PLAIN, why: 'w', blocks: false, breaks: CRITERION, test: 'a total is exact', adds_to: 5 }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d2)]), /^added to 5: a total drops another cent$/m, 'a remark that repeats a defect that exists is added to it');
  assert.equal(e.json(['list', 'findings']).findings.filter((c) => c.no === 5).length, 1);
}));

test("a defect a reviewer files carries no release or engine tag, the owner's yes takes it into Ready with the tags of its work, and his yes takes a proposed requirement into the tree", withEnv({}, (e) => {
  shop(e);
  reported(e);
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [
    { title: 'a receipt names the cashier', plain: PLAIN, why: 'w', blocks: false, beyond: true, done: ['[see] the cashier is named'] },
    { title: 'a total drops a cent', plain: PLAIN, why: 'w', blocks: false, breaks: CRITERION, test: 'a total is exact' },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.deepEqual(e.json(['show', '5']).tags, [], 'the defect carries no engine tag');
  assert.deepEqual(e.json(['show', '4']).tags, [], 'nor does the proposed requirement');

  owner(e, ['accept', '5']);
  assert.equal(column(e, 5), 'ready');
  assert.deepEqual(e.json(['show', '5']).tags, ['epic:shop'], 'his yes takes the defect in with the tags of its work');

  owner(e, ['accept', '4']);
  assert.equal(column(e, 4), 'agreed', 'his yes takes the proposed requirement into the tree');
}));
