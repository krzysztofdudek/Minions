import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const NONE = { ideas: 0, ready: 0, doing: 0, checking: 0, done: 0, parked: 0, dropped: 0 };

// The command refuses to close a tag with an unfinished card under it, so the closed state is written to the record here.
function closedOnRecord(e, tag) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append([{ do: 'tag', tag, state: 'closed' }]);
}

test('list tags and list areas say so when there is nothing to list', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'loose']);
  assert.match(e.ok(['list', 'tags']), /^no tags$/m);
  assert.match(e.ok(['list', 'areas']), /^no areas$/m);
  assert.deepEqual(e.json(['list', 'tags']), { tags: [] });
  assert.deepEqual(e.json(['list', 'areas']), { areas: [] });
}));

test('list tags prints title, state, cards per column and the rules scoped to the tag', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'one', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--kind', 'idea', '--tag', 'one']);
  e.ok(['add', 'c', '--c', '[see] ok', '--tag', 'shelf', '--words', 'w']);
  e.ok(['add', 'd', '--c', '[see] ok', '--tag', 'old', '--words', 'w']);
  e.ok(['tag', 'one', '--title', 'First release', '--words', 'w']);
  e.ok(['tag', 'shelf', '--park', '--words', 'w']);
  closedOnRecord(e, 'old');
  e.ok(['tag', 'empty', '--title', 'Not started', '--words', 'w']);
  e.ok(['decide', 'keep it small', '--scope', 'tag:one', '--words', 'his word']);
  e.ok(['decide', 'nothing leaves', '--scope', 'tag:one', '--boundary', '--words', 'never']);
  e.ok(['decide', 'about another', '--scope', 'tag:shelf', '--words', 'his word']);
  e.ok(['decide', 'about all', '--scope', 'lead', '--words', 'his word']);

  const text = e.ok(['list', 'tags']).trimEnd().split('\n');
  assert.deepEqual(text.filter((l) => !l.startsWith('    ')), [
    'no family:',
    '  empty (Not started) · open · no cards',
    '  old · closed · 1 ready',
    '  one (First release) · open · 1 ideas · 1 ready',
    '  shelf · put away · 1 parked',
  ]);
  const at = text.indexOf('  one (First release) · open · 1 ideas · 1 ready');
  assert.match(text[at + 1], /^ {4}D1 \(.*\): keep it small$/);
  assert.match(text[at + 2], /^ {4}boundary D2 \(.*\): nothing leaves$/);
  assert.match(text[at + 4], /^ {4}D3 \(.*\): about another$/);
  assert.ok(!text.some((l) => l.includes('about all')));

  const tags = e.json(['list', 'tags']).tags;
  assert.deepEqual(tags.map((s) => [s.tag, s.title, s.state]), [['empty', 'Not started', 'open'], ['old', null, 'closed'], ['one', 'First release', 'open'], ['shelf', null, 'parked']]);
  const one = tags.find((s) => s.tag === 'one');
  assert.deepEqual(one.columns, { ...NONE, ideas: 1, ready: 1 });
  assert.deepEqual(one.rules.map((r) => [r.label, r.text, r.boundary]), [['D1', 'keep it small', false], ['D2', 'nothing leaves', true]]);
}));

test('list areas prints each area with its counts and whether a batch is open in it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--area', 'views', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'b', '--kind', 'idea', '--area', 'views']);
  e.ok(['add', 'c', '--c', '[see] ok', '--area', 'engine', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'no area']);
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
