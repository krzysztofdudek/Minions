import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, yesterday, commitFile } from './helpers.mjs';
import { act } from '../lib/server.mjs';
import { testClock } from '../lib/clock.mjs';

const page = (n, ...more) => ['add', `page ${n}`, '--c', '[see] the page shows', '--plain', 'A reader would miss this page.', ...more];
const at = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';

test('a short answer of the owner said again a day later signs the act it is given for with the moment he said it, and an old quote of his reused for a new act is still refused', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (let n = 1; n <= 3; n++) e.ok(page(n));
  const monday = at(Date.now() - 86400000 - 60000);
  e.ok(['accept', '1', '--words', 'Tak', '--said', monday]);
  assert.deepEqual([e.events().at(-1).words, e.events().at(-1).words_at], ['Tak', monday]);
  yesterday(e);

  const refused = (args, why) => {
    const before = e.events().length;
    const r = e.run(args);
    assert.equal(r.code, 1, `${args.join(' ')}: ${r.all}`);
    assert.match(r.err, why, args.join(' '));
    assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
    return r;
  };
  const bare = refused(['accept', '2', '--words', 'Tak'], /the owner's words "Tak" first signed an act at .* UTC, and his words sign acts for one hour after their first use: they do not sign this one; when he gave the same words again for this act, --said gives the moment he gave them; nothing is recorded/);
  assert.match(bare.err, /^try: .*accept 2 --words "<what the owner says about this act now>" --said "<the moment he said it>"$/m);
  refused(['accept', '2', '--words', 'Tak', '--said', monday], /the owner's words "Tak", said at .* UTC, first signed an act at .* UTC/);
  refused(['accept', '2', '--words', 'Tak', '--said', 'last tuesday'], /--said "last tuesday" is no moment: it gives when the owner said the words of --words; nothing is recorded/);
  refused(['accept', '2', '--words', 'Tak', '--said', at(Date.now() + 86400000)], /lies ahead of now: it gives when the owner said the words of --words; nothing is recorded/);

  const today = at(Date.now() - 60000);
  e.ok(['accept', '2', '--words', 'Tak', '--said', today]);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words, e.events().at(-1).words_at], ['owner', 'Tak', today]);
  e.ok(['accept', '3', '--words', 'Tak', '--said', today]);
  assert.deepEqual(e.json(['list', 'cards']).cards.map((c) => c.column), ['ready', 'ready', 'ready']);
}));

test('an act refused because the words of the owner are spent writes nothing first: release --write leaves the changelog as it was', withEnv({}, (e) => {
  commitFile(e.dir, 'CHANGELOG.md', '# Changelog\n', 'start');
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['goal', 'a second goal', '--words', 'ship it']);
  yesterday(e);
  const before = e.events().length;
  const r = e.run(['release', '0.1.0', '--write', '--words', 'ship it']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the owner's words "ship it" first signed an act/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'CHANGELOG.md'), 'utf8'), '# Changelog\n');
  assert.equal(e.events().length, before);
}));

test('the engine switch of the page is an act of the console without words: pressed again a day later it records, and words typed on the page sign as his at the moment he sent them', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  try {
    const press = async (words) => {
      const r = await act(e.dir, { do: 'engine', on: false, ...(words ? { words } : {}) });
      assert.equal(r.ok, true, r.said);
      testClock.shift(86400000);
    };
    await press();
    await press();
    assert.deepEqual(e.events().filter((x) => x.do === 'engine').map((x) => [x.by, x.words]), [['lead', undefined], ['lead', undefined]]);
    await press('stop it');
    await press('stop it');
    const signed = e.events().filter((x) => x.do === 'engine' && x.by === 'owner');
    assert.deepEqual(signed.map((x) => [x.via, x.words]), [['board', 'stop it'], ['board', 'stop it']]);
    assert.ok(signed.every((x) => Math.abs(Date.parse(x.words_at) - Date.parse(x.at)) < 60000), 'he said them when he sent them');
    assert.notEqual(signed[0].words_at, signed[1].words_at);
  } finally {
    testClock.reset();
  }
}));
