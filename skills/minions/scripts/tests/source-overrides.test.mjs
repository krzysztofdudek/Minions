import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const EARLIER = ['Invoices', '', 'Every invoice shows the tax.', 'Invoices go out on paper.', 'Prices are in euro.'].join('\n');
const LATER = ['Change to ABC-12', 'Invoices go out by e-mail only.', 'Prices may be in dollars too.'].join('\n');

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, `copy-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

test('a source overrides lines of another: show source marks each overridden line, and the overriding source lists what it overrides', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'jira:ABC-12', EARLIER, ['--day', '2026-12-01']);
  copy(e, 'jira:ABC-40', LATER, ['--day', '2026-12-05']);

  assert.match(e.ok(['source', 'jira:ABC-40#2', '--overrides', 'jira:ABC-12#4']), /^jira:ABC-40, line 2, overrides jira:ABC-12, line 4 of the copy of 2026-12-01$/m);
  e.ok(['source', 'jira:ABC-40#3', '--overrides', 'jira:ABC-12#4-5']);
  assert.equal(e.events().filter((x) => x.do === 'source.override').length, 2, 'the relation is its own act, not a pruning');
  assert.equal(e.events().filter((x) => x.do === 'source.copy').length, 2, 'recording it makes no new copy');

  const earlier = e.ok(['show', 'source', 'jira:ABC-12']);
  assert.match(earlier, /^ {2}4 · not decomposed yet · overridden by jira:ABC-40 line 2, jira:ABC-40 line 3 · Invoices go out on paper\.$/m, 'each pair of lines stays: line 4 is overridden by a line of each of the two overrides');
  assert.match(earlier, /^ {2}5 · not decomposed yet · overridden by jira:ABC-40 line 3 · Prices are in euro\.$/m);
  assert.match(earlier, /^ {2}3 · not decomposed yet · Every invoice shows the tax\.$/m, 'a line nobody overrides says nothing of it');
  const j = e.json(['show', 'source', 'jira:ABC-12']);
  assert.deepEqual(j.lines.find((l) => l.no === 4).overridden_by, [{ ref: 'jira:ABC-40', lines: [2] }, { ref: 'jira:ABC-40', lines: [3] }]);
  assert.equal(j.lines.find((l) => l.no === 3).overridden_by, undefined);

  const later = e.ok(['show', 'source', 'jira:ABC-40']);
  assert.match(later, /^overrides: jira:ABC-12, line 4 \(by line 2\)$/m);
  assert.match(later, /^overrides: jira:ABC-12, lines 4-5 \(by line 3\)$/m);
  assert.match(later, /^ {2}3 · not decomposed yet · overrides jira:ABC-12 lines 4-5 · Prices may be in dollars too\.$/m);
  assert.deepEqual(e.json(['show', 'source', 'jira:ABC-40']).overrides.map((o) => [o.lines, o.by_lines]), [[[4], [2]], [[4, 5], [3]]]);

  const moved = ['Invoices', 'A note on top.', '', 'Every invoice shows the tax.', 'Invoices go out on paper.', 'Prices are in euro.'].join('\n');
  copy(e, 'jira:ABC-12', moved, ['--day', '2026-12-06']);
  assert.match(e.ok(['show', 'source', 'jira:ABC-12']), /^ {2}5 · not decomposed yet · overridden by jira:ABC-40 line 2, jira:ABC-40 line 3 · Invoices go out on paper\.$/m, 'a line that moved keeps its overrides');

  e.ok(['source', 'jira:ABC-40', '--overrides', 'jira:ABC-12#none']);
  assert.doesNotMatch(e.ok(['show', 'source', 'jira:ABC-12']), /overridden/);
  assert.doesNotMatch(e.ok(['show', 'source', 'jira:ABC-40']), /^overrides:/m);

  assert.match(e.run(['source', 'jira:ABC-40', '--overrides', 'jira:ABC-40#1']).err, /cannot override itself/);
  assert.match(e.run(['source', 'jira:ABC-40', '--overrides', 'jira:NOPE-1#1']).err, /no copy of jira:NOPE-1 is kept/);
  assert.match(e.run(['source', 'jira:ABC-40', '--overrides', 'jira:ABC-12']).err, /needs the lines overridden/);
  assert.match(e.run(['source', 'jira:NEW-1', '--overrides', 'jira:ABC-12#4']).err, /no copy of jira:NEW-1 is kept/);
  assert.match(e.run(['source', 'jira:ABC-40#2']).err, /goes with --overrides/);
}));

test('a source stands under another with its own day, and each names the other', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'jira:ABC-12', EARLIER, ['--day', '2026-12-01']);
  copy(e, 'jira:ABC-12.c3', 'Paper is fine for the old customers.', ['--day', '2026-12-03', '--under', 'jira:ABC-12']);
  assert.match(e.ok(['show', 'source', 'jira:ABC-12.c3']), /^source jira:ABC-12\.c3 · the copy of 2026-12-03 · [^\n]*\nunder: jira:ABC-12$/m);
  assert.match(e.ok(['show', 'source', 'jira:ABC-12']), /^sources under it: jira:ABC-12\.c3$/m);
  assert.match(e.run(['source', 'jira:ABC-12', '--under', 'jira:ABC-12.c3']).err, /never under itself/);
  e.ok(['source', 'jira:ABC-12.c3', '--under', 'none']);
  assert.doesNotMatch(e.ok(['show', 'source', 'jira:ABC-12']), /sources under it/);
}));

test('two overrides between the same two sources both stand, naming a pair again replaces it, and taking the override off takes them all off', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'jira:ABC-12', EARLIER, ['--day', '2026-12-01']);
  copy(e, 'jira:ABC-40', LATER, ['--day', '2026-12-05']);
  e.ok(['source', 'jira:ABC-40#2', '--overrides', 'jira:ABC-12#4']);
  e.ok(['source', 'jira:ABC-40#3', '--overrides', 'jira:ABC-12#5']);
  e.ok(['source', 'jira:ABC-40#2', '--overrides', 'jira:ABC-12#4']);
  assert.equal(e.json(['show', 'source', 'jira:ABC-40']).overrides.length, 2, 'a pair named again is replaced, not repeated');

  const earlier = e.ok(['show', 'source', 'jira:ABC-12']);
  assert.match(earlier, /^ {2}4 · not decomposed yet · overridden by jira:ABC-40 line 2 · Invoices go out on paper\.$/m);
  assert.match(earlier, /^ {2}5 · not decomposed yet · overridden by jira:ABC-40 line 3 · Prices are in euro\.$/m);
  assert.match(e.ok(['show', 'source', 'jira:ABC-40']), /^ {2}3 · not decomposed yet · overrides jira:ABC-12 line 5 · Prices may be in dollars too\.$/m);

  e.ok(['source', 'jira:ABC-40', '--overrides', 'jira:ABC-12#none']);
  assert.doesNotMatch(e.ok(['show', 'source', 'jira:ABC-12']), /overridden/);
  assert.doesNotMatch(e.ok(['show', 'source', 'jira:ABC-40']), /^overrides:/m);
}));
