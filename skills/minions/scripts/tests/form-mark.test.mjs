import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from './helpers.mjs';

const words = ['--words', 'tak'];
const section = (e, version, ...more) => e.json(['release', version, ...more]).section;
const group = (text, name) => text.split('\n### ').find((part) => part.startsWith(`${name}\n`)) ?? '';
const lastNo = (e) => e.events().filter((x) => x.do === 'card.add').sort((x, y) => x.n - y.n).at(-1).no;

function board(e) {
  e.ok(['init', 'g', '--words', 'go']);
}

function add(e, title, ...more) {
  e.older(['add', title, '--plain', 'What you get.', ...more, ...words]);
  return lastNo(e);
}

function finish(e, no) {
  e.ok(['done', String(no), '--note', 'built']);
  e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
}

function leaf(e, top, title) {
  return add(e, title, '--kind', 'requirement', '--from', String(top), '--c', `[see] ${title} works`);
}

function cutDone(e, req) {
  e.ok(['cut', String(req), '--finished', '--note', 'all of it']);
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
}

// a requirement under the one top branch, built by a card that landed, with its cutting finished
function built(e, top, title) {
  const req = leaf(e, top, title);
  finish(e, add(e, `build: ${title}`, '--from', String(req), '--c', '[see] ok'));
  cutDone(e, req);
  return req;
}

test('the mark on a requirement is set and taken off with his words only, and an agent of the board is refused it', withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const req = leaf(e, top, 'The totals are split into files');
  const task = add(e, 'print the totals', '--from', String(req), '--c', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(task)]));

  const before = e.events().length;
  const agent = e.run(['form', String(req), ...words], { cwd: wt });
  assert.equal(agent.code, 1, agent.all);
  assert.match(agent.err, /is the owner's: this call comes from \w+, an agent of this board/);
  assert.equal(e.events().length, before, 'an agent records nothing');

  const unsigned = e.run(['form', String(req)]);
  assert.equal(unsigned.code, 1, unsigned.all);
  assert.match(unsigned.err, /marking a requirement as being about the form of the code, or taking the mark off is the owner's: it needs his exact words/);
  assert.equal(e.events().length, before, 'a call without his words records nothing');

  const notReq = e.run(['form', String(task), ...words]);
  assert.equal(notReq.code, 1, notReq.all);
  assert.match(notReq.err, new RegExp(`card ${task} is no requirement`));

  assert.match(e.ok(['form', String(req), ...words]), /is marked as about the form of the code: a release gives it no line/);
  const marked = e.events().at(-1);
  assert.deepEqual([marked.do, marked.by, marked.words, marked.form], ['card.form', 'owner', 'tak', true]);
  assert.match(e.run(['form', String(req), ...words]).err, /is marked as about the form of the code already; nothing is recorded/);

  assert.match(e.ok(['form', String(req), '--off', ...words]), /is no longer marked as about the form of the code/);
  assert.equal(e.events().at(-1).form, false);
  assert.match(e.run(['form', String(req), '--off', ...words]).err, /is not marked as about the form of the code; nothing is recorded/);
}));

test('a requirement marked as being about the form of the code gives no line in the release note, whether it was added, changed, fixed or retired, and the release names it among those it left out', withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const total = built(e, top, 'A total adds up');
  const split = built(e, top, 'The totals are split into files');
  const renamed = built(e, top, 'A receipt prints the date');
  const price = built(e, top, 'A price shows its currency');
  const broken = built(e, top, 'A telex is sent');
  const gone = built(e, top, 'The fax number is printed');
  const old = built(e, top, 'The old totals screen sums the invoices');
  e.ok(['form', String(split), ...words]);

  const first = e.json(['release', '0.3.0', '--date', '2026-12-07']);
  assert.deepEqual(first.leaves.map((x) => x.no).sort((x, y) => x - y), [total, renamed, price, broken, gone, old].sort((x, y) => x - y));
  assert.deepEqual(first.left.map((r) => r.no), [split]);
  assert.ok(first.note.changes.map((c) => c.requirement).includes(total), 'the note holds an unmarked requirement');
  assert.ok(!first.note.changes.map((c) => c.requirement).includes(split), 'the note holds no marked requirement');
  e.ok(['release', '0.3.0', '--date', '2026-12-07', '--write', ...words]);

  for (const no of [renamed, broken, gone]) e.ok(['form', String(no), ...words]);
  e.ok(['edit', String(total), '--title', 'A total adds up with tax', '--replace-c', '[see] the tax is in the total', ...words]);
  e.ok(['edit', String(renamed), '--title', 'A receipt prints the day', '--replace-c', '[see] the day prints', ...words]);
  finish(e, add(e, 'tax in the total', '--from', String(total), '--c', '[see] ok'));
  finish(e, add(e, 'the day on receipts', '--from', String(renamed), '--c', '[see] ok'));
  cutDone(e, total);
  cutDone(e, renamed);
  finish(e, add(e, 'off by a cent', '--kind', 'defect', '--from', String(price), '--c', '[see] ok'));
  finish(e, add(e, 'the telex fails', '--kind', 'defect', '--from', String(broken), '--c', '[see] ok'));
  for (const no of [gone, old]) e.ok(['drop', String(no), '--why', 'nobody uses it', ...words]);

  const second = e.json(['release', '0.4.0', '--date', '2026-12-08']);
  const text = second.section;
  assert.match(group(text, 'Changed'), /^- A total adds up with tax$/m);
  assert.doesNotMatch(text, /A receipt prints the day/);
  assert.match(group(text, 'Fixed'), /^- A price shows its currency$/m);
  assert.doesNotMatch(text, /A telex is sent/);
  assert.match(group(text, 'Removed'), /^- The old totals screen sums the invoices$/m);
  assert.doesNotMatch(text, /The fax number is printed/);
  assert.deepEqual(second.leaves.map((x) => x.no).filter((no) => [renamed, broken, gone].includes(no)), []);
  assert.deepEqual(second.left.map((r) => r.no), [renamed, broken, gone]);
  assert.deepEqual(second.left.map((r) => r.title), ['A receipt prints the day', 'A telex is sent', 'The fax number is printed']);

  const shown = e.ok(['release', '0.4.0', '--date', '2026-12-08']);
  assert.match(shown, /^3 requirements about the form of the code are left out, with no line: \d+ \d+ \d+; only his words take the mark off: /m);
  assert.match(shown, /^  \d+ · A receipt prints the day$/m);
  assert.doesNotMatch(shown, /^  \d+ · A total adds up/m, 'an unmarked requirement is not named as left out');
}));
