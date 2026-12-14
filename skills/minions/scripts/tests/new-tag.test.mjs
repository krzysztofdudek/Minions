import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const added = (e) => e.events().filter((x) => x.do === 'card.add').length;

const OTHER = ['--by', 'agentA'];

test('a caller that is not the session that leads the board files a card only with tags that exist, and the session starts a new tag without his words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const none = e.run(['add', '--plain', 'The owner would lose time.', 'a', '--tag', 'one', ...OTHER]);
  assert.equal(none.code, 1);
  assert.match(none.err, /there is no tag one, and a new tag is the console's: the session that leads the board starts it; no tag exists yet; nothing is recorded/);
  assert.match(none.err, /^do: use a tag that exists, or none, and run the command again: starting a new one is the lead's, and nothing of yours waits for it$/m);

  e.ok(['add', '--plain', 'The owner would lose time.', 'a', '--tag', 'one']);
  e.ok(['tag', 'two', '--title', 'Declared']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--tag', 'one', '--tag', 'two', ...OTHER]);

  const refused = e.run(['add', '--plain', 'The owner would lose time.', 'c', '--tag', 'one', '--tag', 'three', ...OTHER]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /there is no tag three, and a new tag is the console's: the session that leads the board starts it; the tags that exist: one, two; nothing is recorded\n/);
  assert.equal(added(e), 2);

  e.ok(['add', 'c', '--tag', 'three', '--words', 'start three']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'd', '--tag', 'three', ...OTHER]);
}));

test('add --file from a caller that is not the session files nothing when one card brings a new tag, and from the session it files them all', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--tag', 'one', '--words', 'w']);
  const list = JSON.stringify([{ plain: 'The owner would lose time.', title: 'b', tags: ['one'] }, { plain: 'The owner would lose time.', title: 'c', tags: ['two'] }, { plain: 'The owner would lose time.', title: 'd', tags: 'three' }]);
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
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--tag', 'one', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'idea', '--kind', 'idea']);
  const r = e.run(['edit', '2', '--tag', 'new', ...OTHER]);
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag new, .* the tags that exist: one; nothing is recorded\n/);
  e.ok(['edit', '2', '--tag', 'one', ...OTHER]);
  e.ok(['edit', '2', '--tag', 'new']);
}));

test('a report of the session that carries a card itself files its found card with a new tag', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const data = JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', tags: ['mine'] }] });
  const r = e.run(['report', 'B1', '-'], { input: data });
  assert.equal(r.code, 0, r.all);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
  assert.equal(added(e), 2);
  assert.deepEqual(e.events().filter((x) => x.do === 'card.add').at(-1).tags, ['mine']);
}));
