import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];
const section = (e, version, ...more) => e.json(['release', version, ...more]).section;
const group = (text, name) => text.split('\n### ').find((part) => part.startsWith(`${name}\n`)) ?? '';

function board(e) {
  e.board('g');
}

const filed = (e, args) => Number(e.ok(['add', ...args, ...words]).match(/^(\d+) /m)[1]);

function add(e, title, ...more) {
  return filed(e, [title, '--plain', 'What you get.', ...more]);
}

// a card of the product holds no words of its own: it names the criterion of the requirement it brings the code to
function work(e, requirement, ...more) {
  return filed(e, ['--under', `${requirement}.1`, '--again', ...more]);
}

function finish(e, no) {
  e.ok(['done', String(no), '--note', 'built']);
  e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
}

function leaf(e, top, title) {
  return add(e, title, '--kind', 'requirement', '--from', String(top), '--c', `[see] ${title} works`);
}

function proven(e, req) {
  e.ok(['see', String(req), '--note', 'looked', '--by', 'tester']);
}

// a requirement under the one top branch, built by a card that landed and proven
function built(e, top, title) {
  const req = leaf(e, top, title);
  finish(e, work(e, req));
  proven(e, req);
  return req;
}

test('the mark on a requirement is set and taken off with his words only, and an agent of the board is refused it', withEnv({}, (e) => {
  board(e);
  const top = add(e, 'the shop', '--kind', 'requirement');
  const req = leaf(e, top, 'The totals are split into files');
  const task = work(e, req);
  const wt = wtOf(e.ok(['dispatch', String(task)]));

  let agent;
  assert.equal(e.wrote(() => { agent = e.run(['form', String(req), ...words], { cwd: wt }); }), false, 'an agent records nothing');
  assert.equal(agent.code, 1, agent.all);
  assert.match(agent.err, /is the owner's: this call comes from \w+, an agent of this board/);

  let unsigned;
  assert.equal(e.wrote(() => { unsigned = e.run(['form', String(req)]); }), false, 'a call without his words records nothing');
  assert.equal(unsigned.code, 1, unsigned.all);
  assert.match(unsigned.err, /marking a requirement as being about the form of the code, or taking the mark off is the owner's: it needs his exact words/);

  const notReq = e.run(['form', String(task), ...words]);
  assert.equal(notReq.code, 1, notReq.all);
  assert.match(notReq.err, new RegExp(`card ${task} is no requirement`));

  assert.match(e.ok(['form', String(req), ...words]), /is marked as about the form of the code: a release gives it no line/);
  assert.match(e.ok(['show', String(req)]), /^about the form of the code: a release gives it no line$/m);
  const [newest] = e.json(['board']).feed;
  assert.deepEqual([newest.text, newest.cards], ['owner card.form', [req]]);
  assert.ok(e.json(['board']).answered.some((w) => w.words === 'tak' && w.became.includes('card.form')), 'his words stand behind the mark');
  assert.match(e.run(['form', String(req), ...words]).err, /is marked as about the form of the code already; nothing is recorded/);

  assert.match(e.ok(['form', String(req), '--off', ...words]), /is no longer marked as about the form of the code/);
  assert.doesNotMatch(e.ok(['show', String(req)]), /about the form of the code: a release/);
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
  finish(e, work(e, total));
  finish(e, work(e, renamed));
  proven(e, total);
  proven(e, renamed);
  finish(e, work(e, price, '--kind', 'defect', '--test', 'off by a cent'));
  finish(e, work(e, broken, '--kind', 'defect', '--test', 'the telex fails'));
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
