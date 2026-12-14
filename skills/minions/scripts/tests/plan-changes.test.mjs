import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, yesterday } from './helpers.mjs';

const changes = (e) => e.json(['board']).plan.changes;
const of = (e, no) => changes(e).cards.find((c) => c.no === no);

test('a board started today has its start as the baseline, and every card filed since is new', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--words', 'w']);
  const ch = changes(e);
  assert.equal(ch.start, true);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  assert.equal(ch.since, today.toISOString());
  assert.deepEqual(ch.counts, { new: 1 });
  assert.deepEqual(of(e, 1).kinds, ['new']);
}));

test('the plan marks each card new, reworded, moved, state changed or dropped since the start of today, with the earlier values', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--tag', 'release:0.1', '--words', 'w']);
  e.ok(['add', 'Mail the invoice', '--c', '[see] it arrives', '--tag', 'release:0.1', '--words', 'w']);
  e.ok(['add', 'Store the invoice', '--c', '[see] it is kept', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  e.ok(['add', 'Old idea', '--kind', 'idea', '--plain', 'Nobody needs it.']);
  e.ok(['add', 'Sign the invoice', '--c', '[see] it is signed', '--words', 'w']);
  e.ok(['add', 'Worked on', '--c', '[see] ok', '--words', 'w']);
  yesterday(e);
  assert.deepEqual(changes(e).cards, [], 'what was recorded before the start of today is not marked');
  assert.equal(changes(e).start, false);
  e.ok(['add', 'Archive the invoice', '--c', '[see] it is archived', '--words', 'archive it']);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'on paper']);
  e.ok(['move', '3', '--top']);
  e.ok(['edit', '2', '--tag', 'release:0.2', '--words', 'into 0.2']);
  e.ok(['accept', '4', '--words', 'take it']);
  e.ok(['drop', '5', '--why', 'not needed', '--words', 'no']);
  e.ok(['defer', '6', '--why', 'later', '--words', 'later']);
  e.ok(['dispatch', '7', '--here']);
  const ch = changes(e);
  assert.deepEqual(of(e, 8).kinds, ['new']);
  const r = of(e, 1);
  assert.deepEqual(r.kinds, ['reworded']);
  assert.deepEqual(r.reworded, ['title']);
  assert.equal(r.was.title, 'Print the invoice');
  assert.deepEqual(r.diff, ['- title: Print the invoice', '+ title: Print the invoice on paper']);
  assert.deepEqual(of(e, 3).kinds, ['moved']);
  assert.deepEqual(of(e, 3).moved, ['order']);
  assert.deepEqual(of(e, 3).was.place, { after: 2 });
  assert.deepEqual(of(e, 2).moved, ['tags']);
  assert.deepEqual(of(e, 2).was.tags, ['release:0.1']);
  assert.deepEqual(of(e, 4).kinds, ['state']);
  assert.deepEqual(of(e, 4).states, ['accepted']);
  assert.equal(of(e, 4).was.word, 'idea');
  assert.deepEqual(of(e, 5).kinds, ['dropped']);
  assert.equal(of(e, 5).struck, true);
  assert.equal(of(e, 5).before, 6, 'a dropped row keeps its place: before the card that followed it, which kept its own while put away');
  assert.deepEqual(of(e, 6).states, ['put away']);
  assert.equal(of(e, 6).struck, true);
  assert.equal(of(e, 7), undefined, 'a card that goes into work is not marked');
  assert.deepEqual(ch.counts, { new: 1, reworded: 1, moved: 2, state: 2, dropped: 1 });
  assert.deepEqual(ch.cards.map((c) => c.no), [6, 5, 4, 2, 3, 1, 8], 'the newest change first');
  yesterday(e);
  assert.deepEqual(changes(e).cards, [], 'a new day clears the marks');
}));

test('a card brought back, taken into consideration or done is marked only for what changes the plan', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print', '--c', '[owner] it prints', '--words', 'w']);
  e.ok(['add', 'An idea', '--kind', 'idea', '--plain', 'Maybe.']);
  e.ok(['add', 'Away', '--c', '[see] ok', '--words', 'w']);
  e.ok(['defer', '3', '--why', 'later', '--words', 'later']);
  yesterday(e);
  e.ok(['done', '1', '--note', 'printed']);
  e.ok(['consider', '2']);
  e.ok(['reopen', '3', '--why', 'back', '--words', 'back']);
  assert.equal(of(e, 1), undefined, 'a card done is not marked');
  assert.deepEqual(of(e, 2).states, ['taken into consideration']);
  assert.deepEqual(of(e, 3).states, ['brought back']);
  assert.equal(of(e, 3).was.word, 'put away');
}));

test('acts in his name since the start of today that are not the plan are counted apart', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  yesterday(e);
  e.ok(['decide', 'Write in English', '--scope', 'lead', '--words', 'in English']);
  e.ok(['set', 'attempts', '5', '--words', 'five tries']);
  e.ok(['add', 'Print', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(changes(e).others, { rules: 1, settings: 1 });
}));

test('the document a worker hands in with its report is no change of the plan, and an edit after its work is', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  yesterday(e);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow\nThree steps.' } } }) });
  assert.equal(of(e, 1), undefined, 'the handed-in document does not mark the card');
  fs.writeFileSync(path.join(e.dir, 'flow.md'), '# The flow\nFour steps.');
  e.ok(['edit', '1', '--doc', 'flow.md', '--words', 'four steps']);
  assert.deepEqual(of(e, 1).reworded, ['doc'], 'an edit of the document after the work is');
  assert.deepEqual(of(e, 1).diff, ['+ document:', '+ # The flow', '+ Four steps.'], 'measured against the card as last seen, which had no document');
}));
