import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { append } from '../lib/store.mjs';

const PLAIN = 'Twoje zdjęcia znikają po powrocie do listy, więc ich szukasz od nowa.';

test('the owner\'s list holds each idea with a plain line; one without it waits for the session that leads the board, which next names', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--why', 'cache', '--plain', PLAIN]);
  e.ok(['add', 'old idea', '--kind', 'idea', '--why', 'older', '--plain', 'Older ideas wait for you too.']);
  append(e.dir, { by: 'w1' }, [{ do: 'card.add', no: '+', title: 'filed before plain lines', kind: 'idea', why: 'legacy', criteria: [], tags: [], after: [], caused_by: [] }]);
  assert.match(e.ok(['owner']), new RegExp(`^1\\. 1 {3}→ minions accept 1 --words "…"\\n {3}A new idea, not agreed yet: ${PLAIN.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(e.ok(['owner']), /^2\. 2 {3}→ minions accept 2 --words "…"\n {3}A new idea, not agreed yet: Older ideas wait for you too\.$/m);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2']]);
  assert.match(e.ok(['next']), /^\d+\. 1 idea in Ideas has no plain line, and only the owner's words take it in: give it one so that he can read it: 3 → minions edit 3 --plain "…"$/m);
  assert.doesNotMatch(e.ok(['next']), /accept 3 --note/, 'the session is not offered an accept it would be refused');
  assert.match(e.ok(['show', '3']), /^held by: the session that leads the board, which writes its plain line so that the owner can take it in$/m);
}));
