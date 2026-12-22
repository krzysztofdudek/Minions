import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { append } from '../lib/store.mjs';

const card = (e, no) => e.json(['show', String(no)]);

test('a tag recorded before families existed is still found as it is written', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  append(e.dir, { by: 'owner', words: 'w' }, [{ do: 'card.add', no: '+', title: 'filed long ago', criteria: [], tags: ['Area:UI', 'odd:'], after: [], caused_by: [] }]);
  for (const tag of ['Area:UI', 'odd:']) assert.deepEqual(e.json(['list', 'cards', '--tag', tag]).cards.map((c) => c.no), [1], tag);
  e.ok(['edit', '1', '--tag', 'Area:UI', '--tag', 'odd:', '--tag', 'ux', '--words', 'w']);
  assert.deepEqual(card(e, 1).tags, ['Area:UI', 'odd:', 'ux']);
}));
