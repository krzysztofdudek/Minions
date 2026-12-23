import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const NONE = { ideas: 0, ready: 0, doing: 0, checking: 0, done: 0, parked: 0, dropped: 0 };

test('list tags and list areas say so when there is nothing to list', withEnv({}, (e) => {
  e.board('g');
  e.ok(['add', '--plain', 'The owner would lose time.', 'loose', '--result', 'record']);
  assert.match(e.ok(['list', 'tags']), /^no tags$/m);
  assert.match(e.ok(['list', 'areas']), /^no areas$/m);
  assert.deepEqual(e.json(['list', 'tags']), { tags: [] });
  assert.deepEqual(e.json(['list', 'areas']), { areas: [] });
}));

test('list tags prints title, state, cards per column and the rules scoped to the tag', withEnv({}, (e) => {
  e.board('g');
  e.matter('a', ['--c', '[see] ok', '--tag', 'one']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--kind', 'idea', '--result', 'record', '--tag', 'one']);
  e.matter('c', ['--c', '[see] ok', '--tag', 'shelf']);
  e.matter('d', ['--c', '[see] ok', '--tag', 'release:0.1.0']);
  e.ok(['tag', 'one', '--title', 'First release', '--words', 'w']);
  e.ok(['tag', 'shelf', '--park', '--words', 'w']);
  // a release closes its tag, with the card that is still unfinished under it
  e.ok(['release', '0.1.0', '--write', '--words', 'release it']);
  e.ok(['tag', 'empty', '--title', 'Not started', '--words', 'w']);
  e.ok(['decide', 'keep it small', '--scope', 'tag:one', '--words', 'his word']);
  e.ok(['decide', 'nothing leaves', '--scope', 'tag:one', '--boundary', '--words', 'never']);
  e.ok(['decide', 'about another', '--scope', 'tag:shelf', '--words', 'his word']);
  e.ok(['decide', 'about all', '--scope', 'lead', '--words', 'his word']);

  const text = e.ok(['list', 'tags']).trimEnd().split('\n');
  assert.deepEqual(text.filter((l) => !l.startsWith('    ')), [
    'release:',
    '  release:0.1.0 · closed · 1 ready',
    'no family:',
    '  empty (Not started) · open · no cards',
    '  one (First release) · open · 1 ideas · 1 ready',
    '  shelf · put away · 1 parked',
  ]);
  const at = text.indexOf('  one (First release) · open · 1 ideas · 1 ready');
  assert.match(text[at + 1], /^ {4}D1 \(.*\): keep it small$/);
  assert.match(text[at + 2], /^ {4}boundary D2 \(.*\): nothing leaves$/);
  assert.match(text[at + 4], /^ {4}D3 \(.*\): about another$/);
  assert.ok(!text.some((l) => l.includes('about all')));

  const tags = e.json(['list', 'tags']).tags;
  assert.deepEqual(tags.map((s) => [s.tag, s.title, s.state]), [['release:0.1.0', null, 'closed'], ['empty', 'Not started', 'open'], ['one', 'First release', 'open'], ['shelf', null, 'parked']]);
  const one = tags.find((s) => s.tag === 'one');
  assert.deepEqual(one.columns, { ...NONE, ideas: 1, ready: 1 });
  assert.deepEqual(one.rules.map((r) => [r.label, r.text, r.boundary]), [['D1', 'keep it small', false], ['D2', 'nothing leaves', true]]);
}));

test('list areas prints each area with its counts and whether a batch is open in it', withEnv({}, (e) => {
  e.board('g');
  e.matter('a', ['--c', '[see] ok', '--area', 'views']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--kind', 'idea', '--result', 'record', '--area', 'views']);
  e.matter('c', ['--c', '[see] ok', '--area', 'engine']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'no area', '--result', 'record']);
  e.ok(['dispatch', '1']);

  assert.deepEqual(e.ok(['list', 'areas']).trimEnd().split('\n'), [
    'engine · 1 ready · no batch open',
    'views · 1 ideas · 1 doing · batch B1 open',
  ]);
  assert.deepEqual(e.json(['list', 'areas']).areas, [
    { area: 'engine', repo: null, columns: { ...NONE, ready: 1 }, batches: [] },
    { area: 'views', repo: null, columns: { ...NONE, ideas: 1, doing: 1 }, batches: ['B1'] },
  ]);
}));
