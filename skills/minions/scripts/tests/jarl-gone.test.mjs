import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const W = 'cccccccc';
let seq = 0;
const ev = (fields) => {
  seq++;
  return { id: `${W}.${seq}`, n: seq, at: `2026-02-0${1 + Math.floor(seq / 10)}T0${seq % 10}:00:00Z`, ...fields };
};
const id = (k) => `${W}.${k}`;

// a record an older version wrote when it brought a loop over: an issue became a card that kept where it came from and what the loop said about it, and a ruling became a decision
const OLD_EVENTS = [
  ev({ by: 'owner', via: 'cli', words: 'start it', do: 'init', goal: 'A board an older version kept', target: 'main', mode: 'local', loop: 'jrl123', commit: null }),
  ev({ by: 'owner', via: 'cli', words: 'take it over', do: 'card.add', no: 1, title: 'Export the weekly totals', why: 'the week', criteria: [{ text: 'the file opens', by: 'owner' }], kind: 'task', area: null, tags: [], after: [], caused_by: [], rank: 1, imported: 'jarl:issue:20261102T0901-aaaa', source: { state: 'open', agreed: true, title: 'Export the weekly totals', why: 'the week', doc: 'a'.repeat(16), kind: 'gap', tier: 'standard', tags: [], after: [], parent: null, signOffs: ['the file opens'] } }),
  ev({ by: 'jarl', do: 'card.source', card: id(2), source: { state: 'open', agreed: true, title: 'Export the weekly totals', why: 'the week and the month', doc: 'b'.repeat(16), kind: 'gap', tier: 'standard', tags: [], after: [], parent: null, signOffs: ['the file opens'] } }),
  ev({ by: 'owner', do: 'decision', no: 1, text: 'Totals round half up.', scope: ['all'], imported: 'jarl:ruling:2026-11-02:round-half-up', words: 'round it half up', via: 'jarl' }),
];

function writeOldRecord(dir) {
  const rec = path.join(dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), OLD_EVENTS.map((x) => JSON.stringify(x)).join('\n') + '\n');
}

test('help lists no import of a Jarl loop and no series command, and an old record that brought a loop over loads clean', withEnv({}, (e) => {
  const help = e.ok(['help']);
  assert.doesNotMatch(help, /^ {2}import\b/m, 'no command brings a loop over');
  assert.doesNotMatch(help, /^ {2}series\b/m, 'the old name of the tag command is not listed');
  assert.match(help, /^ {2}tag \[<tag>\]/m, 'the tag command is still listed');
  for (const args of [['import', 'jarl', e.dir], ['series', 'rel']]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.all, new RegExp(`unknown command ${args[0]}\\n`), args.join(' '));
  }

  writeOldRecord(e.dir);
  const card = e.json(['list', 'cards']).cards.find((c) => c.title === 'Export the weekly totals');
  assert.ok(card, 'the card that came in with the loop is listed');
  for (const args of [['next'], ['owner'], ['board'], ['health'], ['list', 'cards'], ['list', 'decisions'], ['show', String(card.no)], ['config']]) {
    const r = e.run(args);
    assert.equal(r.err.includes('TypeError') || r.err.includes('ReferenceError'), false, `${args.join(' ')}: ${r.err}`);
    assert.equal(r.code, 0, `${args.join(' ')} exited ${r.code}: ${r.err}`);
  }
  assert.match(e.ok(['list', 'decisions']), /Totals round half up/);
}));
