import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const filed = (e) => e.json(['list', 'cards', '--all']).cards;
const added = (e) => filed(e).length;
const MATTER = ['--result', 'record'];

const OTHER = ['--by', 'agentA'];

test('a caller that is not the session that leads the board files a card only with tags that exist, and the session starts a new tag without his words', withEnv({}, (e) => {
  e.board('g');
  const none = e.run(['add', ...MATTER, '--plain', 'The owner would lose time.', 'a', '--tag', 'one', ...OTHER]);
  assert.equal(none.code, 1);
  assert.match(none.err, /there is no tag one, and a new tag is the console's: the session that leads the board starts it; no tag exists yet; nothing is recorded/);
  assert.match(none.err, /^do: use a tag that exists, or none, and run the command again: starting a new one is the lead's, and nothing of yours waits for it$/m);

  e.ok(['add', ...MATTER, '--plain', 'The owner would lose time.', 'a', '--tag', 'one']);
  e.ok(['tag', 'two', '--title', 'Declared']);
  e.ok(['add', ...MATTER, '--plain', 'The owner would lose time.', 'b', '--tag', 'one', '--tag', 'two', ...OTHER]);

  const refused = e.run(['add', ...MATTER, '--plain', 'The owner would lose time.', 'c', '--tag', 'one', '--tag', 'three', ...OTHER]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /there is no tag three, and a new tag is the console's: the session that leads the board starts it; the tags that exist: one, two; nothing is recorded\n/);
  assert.equal(added(e), 2);

  e.matter('c', ['--tag', 'three', '--words', 'start three']);
  e.ok(['add', ...MATTER, '--plain', 'The owner would lose time.', 'd', '--tag', 'three', ...OTHER]);
}));

test('add --file from a caller that is not the session files nothing when one card brings a new tag, and from the session it files them all', withEnv({}, (e) => {
  e.board('g');
  e.matter('a', ['--tag', 'one', '--words', 'w']);
  const list = JSON.stringify([{ plain: 'The owner would lose time.', title: 'b', result: 'record', tags: ['one'] }, { plain: 'The owner would lose time.', title: 'c', result: 'record', tags: ['two'] }, { plain: 'The owner would lose time.', title: 'd', result: 'record', tags: 'three' }]);
  fs.writeFileSync(path.join(e.dir, 'cards.json'), list);
  for (const r of [e.run(['add', '--file', 'cards.json', ...OTHER]), e.run(['add', '-', ...OTHER], { input: list })]) {
    assert.equal(r.code, 1);
    assert.match(r.err, /there is no tag two, three, .* the tags that exist: one; nothing is recorded\n/);
  }
  assert.equal(added(e), 1);
  e.ok(['add', '--file', 'cards.json']);
  assert.equal(added(e), 4);
}));

test('an edit from a caller that is not the session brings no new tag either, and the session brings one', withEnv({}, (e) => {
  e.board('g');
  e.matter('a', ['--tag', 'one', '--words', 'w']);
  const idea = Number(e.ok(['add', ...MATTER, '--plain', 'The owner would lose time.', 'idea', '--kind', 'idea']).match(/^(\d+) /m)[1]);
  const r = e.run(['edit', String(idea), '--tag', 'new', ...OTHER]);
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag new, .* the tags that exist: one; nothing is recorded\n/);
  e.ok(['edit', String(idea), '--tag', 'one', ...OTHER]);
  e.ok(['edit', String(idea), '--tag', 'new']);
}));

test('a report of the session that carries a card itself files its found card with a new tag', withEnv({}, (e) => {
  e.board('g');
  const card = e.card('a', '[see] ok');
  e.ok(['dispatch', String(card), '--here']);
  const before = added(e);
  const data = JSON.stringify({ cards: { [card]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', tags: ['mine'] }] });
  const r = e.run(['report', 'B1', '-'], { input: data });
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(e.json(['list', 'batches']).batches.map((b) => [b.label, b.state]), [['B1', 'landed']]);
  assert.equal(added(e), before + 1);
  assert.deepEqual(filed(e).find((c) => c.title === 'seen on the way').tags, ['mine']);
}));
