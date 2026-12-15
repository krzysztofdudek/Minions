import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, yesterday } from './helpers.mjs';

const page = (n, ...more) => ['add', `page ${n}`, '--c', '[see] the page shows', '--plain', 'A reader would miss this page.', ...more];

test('the same words of the owner sign acts a day later; --said is no flag; the short table of his acts still refuses an act without words', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (let n = 1; n <= 10; n++) e.ok(page(n));
  e.ok(['accept', '1-10', '--words', 'take all ten']);
  assert.deepEqual(e.events().filter((x) => x.do === 'card.accept').map((x) => [x.by, x.words, x.cards.length]), [['owner', 'take all ten', 10]]);

  yesterday(e);
  e.ok(page(11, '--words', '  take  all ten '));
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['owner', '  take  all ten '], 'a day later the same words still sign');
  assert.equal(e.json(['show', '11']).column, 'ready');

  const before = e.events().length;
  const said = e.run(page(12, '--words', 'Tak', '--said', '2026-12-15T09:30Z'));
  assert.equal(said.code, 2, said.all);
  assert.match(said.err, /add has no option --said; nothing is recorded/);
  assert.equal(e.events().length, before, '--said records nothing');

  const bare = e.run(['goal', 'a second goal']);
  assert.equal(bare.code, 1, bare.all);
  assert.match(bare.err, /the goal is the owner's: it needs his exact words/);
  assert.equal(e.events().length, before);
  e.ok(['goal', 'a second goal', '--words', 'take all ten']);
  assert.equal(e.events().at(-1).by, 'owner');
}));
