import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const added = (e) => e.events().filter((x) => x.do === 'card.add').length;

test('without the owner\'s words a card carries only tags that exist', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const none = e.run(['add', '--plain', 'The owner would lose time.', 'a', '--tag', 'one']);
  assert.equal(none.code, 1);
  assert.match(none.err, /there is no tag one, and a new tag is the owner's; no tag exists yet/);
  assert.match(none.err, /^do: ask the owner/m);

  e.ok(['add', 'a', '--tag', 'one', '--words', 'a new series one']);
  e.ok(['tag', 'two', '--title', 'Declared', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--tag', 'one', '--tag', 'two']);

  const refused = e.run(['add', '--plain', 'The owner would lose time.', 'c', '--tag', 'one', '--tag', 'three']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /there is no tag three, and a new tag is the owner's; the tags that exist: one, two\n/);
  assert.equal(added(e), 2);

  e.ok(['add', 'c', '--tag', 'three', '--words', 'start three']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'd', '--tag', 'three']);
}));

test('add --file without the owner\'s words files nothing when one card brings a new tag', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--tag', 'one', '--words', 'w']);
  const list = JSON.stringify([{ plain: 'The owner would lose time.', title: 'b', tags: ['one'] }, { plain: 'The owner would lose time.', title: 'c', tags: ['two'] }, { plain: 'The owner would lose time.', title: 'd', tags: 'three' }]);
  fs.writeFileSync(path.join(e.dir, 'cards.json'), list);
  for (const r of [e.run(['add', '--file', 'cards.json']), e.run(['add', '-'], { input: list })]) {
    assert.equal(r.code, 1);
    assert.match(r.err, /there is no tag two, three, .* the tags that exist: one\n/);
  }
  assert.equal(added(e), 1);
  e.ok(['add', '--file', 'cards.json', '--words', 'two and three are series']);
  assert.equal(added(e), 4);
}));

test('an edit without the owner\'s words brings no new tag either', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--tag', 'one', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'idea', '--kind', 'idea']);
  const r = e.run(['edit', '2', '--tag', 'new']);
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag new, .* the tags that exist: one\n/);
  e.ok(['edit', '2', '--tag', 'one']);
  e.ok(['edit', '2', '--tag', 'new', '--words', 'call it new']);
}));

test('a report whose found card brings a new tag is refused before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  const data = JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', tags: ['mine'] }] });
  const r = e.run(['report', 'B1', '-'], { input: data });
  assert.equal(r.code, 1);
  assert.match(r.err, /there is no tag mine, .*\ndo: ask the owner whether to start it, then report again/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 0);
  assert.equal(added(e), 1);
}));
