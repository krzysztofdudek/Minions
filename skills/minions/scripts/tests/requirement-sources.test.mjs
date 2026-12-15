import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, beforeTracing } from './helpers.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';
const FIRST = ['Invoices', '', 'Every invoice shows the tax.', 'A credit note cancels an invoice.', 'Prices are in euro.', 'Invoices go out by e-mail.'].join('\n');

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, `copy-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

test('a requirement records the owner\'s words or a quote with its source reference and the day of the copy', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'the client wants the tax shown']);
  assert.match(e.ok(['show', '1']), /^comes from: the owner's words on \d{4}-\d{2}-\d{2}: "the client wants the tax shown"$/m);
  assert.deepEqual(e.json(['show', '1']).origin.words.words, 'the client wants the tax shown');

  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--plain', PLAIN]);
  assert.match(e.ok(['show', '2']), /^comes from: no words of the owner and no quote of a source recorded$/m);

  assert.match(e.run(['quote', '2', 'jira:ABC-12#4']).err, /no copy of jira:ABC-12 is kept/, 'the tool reads no outside system: the session brings the text first');
  assert.match(copy(e, 'jira:ABC-12', FIRST, ['--day', '2026-12-01']), /^jira:ABC-12: the copy of 2026-12-01 is kept, 5 lines$/m);
  assert.match(e.run(['quote', '2', 'jira:ABC-12#9']).err, /the copy has 6 lines, and 9 goes past them/);
  assert.match(e.run(['quote', '2', 'jira:ABC-12#2']).err, /hold no words/);
  assert.match(e.ok(['quote', '2', 'jira:ABC-12#4']), /^requirement 2 quotes jira:ABC-12, line 4 of the copy of 2026-12-01$/m);
  assert.match(e.ok(['show', '2']), /^comes from: jira:ABC-12, line 4 of the copy of 2026-12-01: "A credit note cancels an invoice\."$/m);
  assert.deepEqual(e.json(['show', '2']).origin.quotes, [{ ref: 'jira:ABC-12', day: '2026-12-01', lines: [4], text: ['A credit note cancels an invoice.'], stale: false }]);
  e.ok(['quote', '1', 'JIRA:ABC-12#3,5-5']);
  assert.match(e.ok(['show', '1']), /^comes from: jira:ABC-12, lines 3,5 of the copy of 2026-12-01: "Every invoice shows the tax\." "Prices are in euro\."$/m, 'a quote stands in place of the words');
  e.ok(['quote', '1', 'jira:ABC-12#none']);
  assert.match(e.ok(['show', '1']), /^comes from: the owner's words on /m, 'taken off, the words show again');
  assert.match(e.run(['source', 'jira:ABC-12', '--file', path.join(e.dir, 'missing.txt')]).err, /cannot read/);
  assert.match(e.run(['source', 'jira:ABC-12']).err, /needs its text/);
}));

test('for a source, every line reads as quoted, pruned, proposed or not decomposed yet', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  copy(e, 'confluence:Billing', FIRST, ['--day', '2026-12-01']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--plain', PLAIN]);
  e.ok(['add', 'invoices by e-mail', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['quote', '1', 'confluence:Billing#3']);
  e.ok(['quote', '2', 'confluence:Billing#4']);
  e.ok(['prune', '--branch', '3', 'paper invoices', '--why', 'every customer has e-mail', '--words', 'tylko mail']);
  e.ok(['quote', '3', 'confluence:Billing#6']);
  e.ok(['add', 'prices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['prune', '--branch', '4', 'other currencies', '--why', 'one currency', '--words', 'jedna waluta']);
  e.ok(['quote', 'X2', 'confluence:Billing#5']);
  e.ok(['edit', '4', '--title', 'prices in euro']);
  assert.equal(e.ok(['show', 'source', 'confluence:Billing']), [
    'source confluence:Billing · the copy of 2026-12-01 · 1 quoted · 2 pruned · 1 proposed · 0 context · 1 not decomposed yet',
    '  1 · not decomposed yet · Invoices',
    '  3 · quoted by requirement 1 · Every invoice shows the tax.',
    '  4 · proposed by requirement 2 · A credit note cancels an invoice.',
    '  5 · pruned by X2 · Prices are in euro.',
    '  6 · pruned by requirement 3 · Invoices go out by e-mail.',
    '',
  ].join('\n'));
  const j = e.json(['show', 'source', 'confluence:Billing']);
  assert.deepEqual(j.counts, { quoted: 1, pruned: 2, proposed: 1, context: 0, 'not decomposed yet': 1 });
  assert.deepEqual(j.lines.map((l) => [l.no, l.state, l.by]), [[1, 'not decomposed yet', []], [3, 'quoted', [1]], [4, 'proposed', [2]], [5, 'pruned', ['X2']], [6, 'pruned', [3]]]);
  e.ok(['accept', '2', '--words', 'yes']);
  assert.equal(e.json(['show', 'source', 'confluence:Billing']).lines.find((l) => l.no === 4).state, 'quoted', 'agreed, the proposed line is quoted');
  assert.match(e.ok(['show', 'X2']), /^quotes: confluence:Billing, line 5 of the copy of 2026-12-01$/m);
  assert.match(e.run(['show', 'source', 'jira:NOPE-1']).err, /no copy of jira:NOPE-1 is kept/);
}));

test('a new copy that changes a quoted line makes the requirements quoting it stale', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  copy(e, 'jira:ABC-12', FIRST, ['--day', '2026-12-01']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] shown', '--words', 'w']);
  e.ok(['quote', '1', 'jira:ABC-12#3']);
  e.ok(['quote', '2', 'jira:ABC-12#4']);
  assert.equal(e.json(['show', '1']).stage, 'agreed');

  const moved = ['Invoices', '', 'A note on top.', 'Every invoice shows the tax.', 'A credit note cancels an invoice.', 'Prices are in euro.', 'Invoices go out by e-mail.'].join('\n');
  const same = copy(e, 'jira:ABC-12', moved, ['--day', '2026-12-05']);
  assert.doesNotMatch(same, /stale/, 'a line that only moved is the same line');
  assert.equal(e.json(['show', '1']).stage, 'agreed');

  const changed = ['Invoices', '', 'Every invoice shows the tax per line.', 'A credit note cancels an invoice.', 'Prices are in euro.'].join('\n');
  const said = copy(e, 'jira:ABC-12', changed);
  assert.match(said, /^jira:ABC-12: the copy of \d{4}-\d{2}-\d{2} is kept, 4 lines \(copy 3; the one before is of 2026-12-05\)$/m);
  assert.match(said, /^requirement 1 \(invoices show the tax\) is stale: this copy no longer holds the line it quotes \("Every invoice shows the tax\."\); nobody builds toward it until it quotes this copy again/m);
  assert.doesNotMatch(said, /requirement 2/, 'a requirement whose quoted line is still there stays as it was');
  assert.equal(e.json(['show', '1']).stage, 'stale');
  assert.equal(e.json(['show', '2']).stage, 'agreed');
  assert.match(e.ok(['show', '1']), /^requirement: stale · /m);
  assert.match(e.ok(['show', '1']), /^ {2}stale: the copy of \d{4}-\d{2}-\d{2} no longer holds "Every invoice shows the tax\."/m);
  assert.match(e.ok(['show', 'source', 'jira:ABC-12']), /^stale: requirement 1 \(invoices show the tax\) quotes lines this copy no longer holds/m);
  assert.match(e.ok(['requirements']), /^1 · invoices show the tax · requirement, stale$/m);
  assert.match(e.ok(['show', '3']), /^blocked by: requirement 1, stale: suspended until it quotes the newest copy of its source again, is rewritten or pruned$/m, 'a stale requirement is suspended: the card cut from it waits');
  assert.equal(e.json(['show', 'source', 'jira:ABC-12']).lines.find((l) => l.no === 3).state, 'not decomposed yet', 'the new line waits to be decomposed');

  e.ok(['quote', '1', 'jira:ABC-12#3']);
  assert.equal(e.json(['show', '1']).stage, 'agreed', 'quoted from the new copy, it holds again');
  assert.doesNotMatch(e.ok(['show', '3']), /^blocked by:/m, 'agreed again, it holds its card no longer');
}));

test('the list of sources gives each one its newest copy and the five counts of its lines', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.ok(['list', 'sources']).trim(), 'no sources');
  copy(e, 'confluence:Billing', FIRST, ['--day', '2026-12-01']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'credit notes cancel invoices', '--kind', 'requirement', '--plain', PLAIN]);
  e.ok(['add', 'invoices by e-mail', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['quote', '1', 'confluence:Billing#3']);
  e.ok(['quote', '2', 'confluence:Billing#4']);
  e.ok(['prune', '--branch', '3', 'paper invoices', '--why', 'every customer has e-mail', '--words', 'tylko mail']);
  e.ok(['quote', '3', 'confluence:Billing#6']);
  copy(e, 'jira:ABC-12', ['Customers pay within thirty days.', 'Invoices are numbered.'].join('\n'), ['--day', '2026-12-03']);
  e.ok(['add', 'payment terms', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['quote', '4', 'jira:ABC-12#1']);
  assert.deepEqual(e.ok(['list', 'sources']).split('\n').filter(Boolean), [
    'confluence:Billing · the copy of 2026-12-01 · 1 quoted · 1 pruned · 1 proposed · 0 context · 2 not decomposed yet',
    'jira:ABC-12 · the copy of 2026-12-03 · 1 quoted · 0 pruned · 0 proposed · 0 context · 1 not decomposed yet',
  ]);
  assert.deepEqual(e.json(['list', 'sources']).sources, [
    { ref: 'confluence:Billing', day: '2026-12-01', copies: 1, counts: { quoted: 1, pruned: 1, proposed: 1, context: 0, 'not decomposed yet': 2 } },
    { ref: 'jira:ABC-12', day: '2026-12-03', copies: 1, counts: { quoted: 1, pruned: 0, proposed: 0, context: 0, 'not decomposed yet': 1 } },
  ]);
}));
