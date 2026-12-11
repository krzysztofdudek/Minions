import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const TEXT = ['Invoices', 'Every invoice shows the tax.', 'Thanks for the order.', 'Prices are in euro.', 'Invoices go out by e-mail.'].join('\n');

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, `copy-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

test('a line that asks for nothing is marked as context: its own state, counted neither as quoted nor as not decomposed yet, back to not decomposed yet when the mark is taken off', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'jira:ABC-12', TEXT, ['--day', '2026-12-01']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['quote', '1', 'jira:ABC-12#2']);
  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#3,5']), /^jira:ABC-12: lines 3,5 of the copy of 2026-12-01 are context: counted as neither quoted nor not decomposed yet$/m);
  assert.equal(e.ok(['show', 'source', 'jira:ABC-12']), [
    'source jira:ABC-12 · the copy of 2026-12-01 · 1 quoted · 0 pruned · 0 proposed · 2 context · 2 not decomposed yet',
    '  1 · not decomposed yet · Invoices',
    '  2 · quoted by requirement 1 · Every invoice shows the tax.',
    '  3 · context · Thanks for the order.',
    '  4 · not decomposed yet · Prices are in euro.',
    '  5 · context · Invoices go out by e-mail.',
    '',
  ].join('\n'));
  const j = e.json(['show', 'source', 'jira:ABC-12']);
  assert.deepEqual(j.counts, { quoted: 1, pruned: 0, proposed: 0, context: 2, 'not decomposed yet': 2 });
  assert.deepEqual(j.lines.map((l) => [l.no, l.state]), [[1, 'not decomposed yet'], [2, 'quoted'], [3, 'context'], [4, 'not decomposed yet'], [5, 'context']]);
  assert.equal(e.ok(['list', 'sources']).trim(), 'jira:ABC-12 · the copy of 2026-12-01 · 1 quoted · 0 pruned · 0 proposed · 2 context · 2 not decomposed yet');
  assert.deepEqual(e.json(['list', 'sources']).sources, [{ ref: 'jira:ABC-12', day: '2026-12-01', copies: 1, counts: { quoted: 1, pruned: 0, proposed: 0, context: 2, 'not decomposed yet': 2 } }]);

  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#5']), /^jira:ABC-12: lines 3,5 of the copy of 2026-12-01 are context: counted as neither quoted nor not decomposed yet$/m, 'a new mark adds to the marks its source had, and the answer lists them all');
  assert.equal(e.json(['show', 'source', 'jira:ABC-12']).lines.find((l) => l.no === 3).state, 'context');

  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#none']), /^jira:ABC-12: no line is marked context any more$/m);
  assert.equal(e.ok(['list', 'sources']).trim(), 'jira:ABC-12 · the copy of 2026-12-01 · 1 quoted · 0 pruned · 0 proposed · 0 context · 4 not decomposed yet');
  assert.deepEqual(e.json(['show', 'source', 'jira:ABC-12']).lines.map((l) => l.state), ['not decomposed yet', 'quoted', 'not decomposed yet', 'not decomposed yet', 'not decomposed yet']);
}));

test('a context mark adds to the marks its source has: line 1 then line 3 leave both as context, the answer lists both, and #none takes both off', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'jira:ABC-12', TEXT, ['--day', '2026-12-01']);
  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#1']), /^jira:ABC-12: line 1 of the copy of 2026-12-01 is context: counted as neither quoted nor not decomposed yet$/m);
  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#3']), /^jira:ABC-12: lines 1,3 of the copy of 2026-12-01 are context: counted as neither quoted nor not decomposed yet$/m);
  assert.deepEqual(e.json(['show', 'source', 'jira:ABC-12']).lines.map((l) => l.state), ['context', 'not decomposed yet', 'context', 'not decomposed yet', 'not decomposed yet']);
  assert.deepEqual(e.json(['show', 'source', 'jira:ABC-12']).counts, { quoted: 0, pruned: 0, proposed: 0, context: 2, 'not decomposed yet': 3 });

  assert.match(e.ok(['quote', 'context', 'jira:ABC-12#none']), /^jira:ABC-12: no line is marked context any more$/m);
  assert.deepEqual(e.json(['show', 'source', 'jira:ABC-12']).counts, { quoted: 0, pruned: 0, proposed: 0, context: 0, 'not decomposed yet': 5 });
}));

test('a quoted line is no context, a mark needs a copy the session brought, and taking off a mark that is not there is refused', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.run(['quote', 'context', 'jira:ABC-12#1']).err, /no copy of jira:ABC-12 is kept, so there is nothing to mark/);
  assert.match(e.run(['quote', 'context']).err, /quote needs what quotes and the lines it quotes/);
  copy(e, 'jira:ABC-12', TEXT, ['--day', '2026-12-01']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['quote', '1', 'jira:ABC-12#2']);
  assert.match(e.run(['quote', 'context', 'jira:ABC-12#none']).err, /no line of jira:ABC-12 is marked context/);

  const quoted = e.run(['quote', 'context', 'jira:ABC-12#2,3']);
  assert.equal(quoted.code, 1);
  assert.match(quoted.err, /line 2 of jira:ABC-12 is quoted, and a quoted line asks for something: it is no context; nothing is recorded/);
  assert.equal(e.json(['show', 'source', 'jira:ABC-12']).counts.context, 0, 'the refused mark recorded nothing, not even line 3');
}));
