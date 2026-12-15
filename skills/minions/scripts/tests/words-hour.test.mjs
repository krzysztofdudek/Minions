import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, yesterday } from './helpers.mjs';

const page = (n, ...more) => ['add', `page ${n}`, '--c', '[see] the page shows', '--plain', 'A reader would miss this page.', ...more];

test('the words of the owner sign acts for one hour after their first use: one command over ten cards passes, and the same words a day later are refused', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (let n = 1; n <= 10; n++) e.ok(page(n));
  e.ok(['accept', '1-10', '--words', 'take all ten']);
  const accepted = e.events().filter((x) => x.do === 'card.accept');
  assert.deepEqual(accepted.map((x) => [x.by, x.words, x.cards.length]), [['owner', 'take all ten', 10]]);
  e.ok(page(11, '--words', 'take all ten'));
  assert.equal(e.events().at(-1).words, 'take all ten', 'within the hour the same words sign another act');

  yesterday(e);
  const before = e.events().length;
  const spent = e.run(page(12, '--words', '  take  all ten '));
  assert.equal(spent.code, 1, spent.all);
  assert.match(spent.err, /the owner's words "take all ten" first signed an act at \d{4}-\d\d-\d\d \d\d:\d\d UTC, and his words sign acts for one hour after their first use: they do not sign this one; when he gave the same words again for this act, --said gives the moment he gave them; nothing is recorded/);
  assert.match(spent.err, /^try: .*--words "<what the owner says about this act now>" --said "<the moment he said it>"$/m);
  assert.equal(e.events().length, before);
  e.ok(page(12, '--words', 'and page twelve too'));
  assert.equal(e.events().at(-1).words, 'and page twelve too');
}));
