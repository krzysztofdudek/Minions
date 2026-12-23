import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

test('One command prints each card and requirement that is new, reworded, moved, put away or dropped since the start of today, with the earlier value of a changed field. A card going into work or landing is no such change. The command records nothing.', withEnv({}, (e) => {
  e.board('g');
  const paper = e.matter('Print the invoice', ['--tag', 'release:0.1']);
  const away = e.matter('Sign the invoice');
  const gone = e.matter('Store the invoice');
  const moved = e.matter('Mail the invoice');
  const worked = e.matter('Worked on', ['--c', '[see] ok']);
  const asked = e.leaf('Invoices are paid on time', '[see] ok');
  e.clock.shift(24 * 3600 * 1000);
  assert.match(e.ok(['today']), /^Nothing in the plan changed\. Since the start of today\.$/m);

  const fresh = e.matter('Archive the invoice');
  e.ok(['edit', String(paper), '--title', 'Print the invoice on paper', '--words', 'on paper']);
  e.ok(['edit', String(asked), '--title', 'Invoices are paid within a week', '--words', 'a week']);
  e.ok(['move', String(moved), '--top']);
  e.ok(['defer', String(away), '--why', 'later', '--words', 'later']);
  e.ok(['drop', String(gone), '--why', 'no', '--words', 'no']);
  e.ok(['dispatch', String(worked), '--here']);

  let out;
  assert.equal(e.wrote(() => { out = e.ok(['today']); }), false);
  assert.match(out, new RegExp(`^${fresh} Archive the invoice · \\[new\\]$`, 'm'));
  assert.match(out, new RegExp(`^${paper} .*\\[reworded: title\\]\\n    - title: Print the invoice\\n    \\+ title: Print the invoice on paper$`, 'm'));
  assert.match(out, new RegExp(`^${asked} .* \\(requirement\\) · \\[reworded: title\\]\\n    - title: Invoices are paid on time\\n`, 'm'));
  assert.match(out, new RegExp(`^${moved} .*\\[moved: (was after card \\d+|was first)\\]$`, 'm'));
  assert.match(out, new RegExp(`^${away} .*\\[put away · was ready\\]$`, 'm'));
  assert.match(out, new RegExp(`^${gone} .*\\[dropped\\]$`, 'm'));
  assert.doesNotMatch(out, new RegExp(`^${worked} `, 'm'));
  assert.deepEqual(e.json(['today']).cards.map((c) => c.no).sort((a, b) => a - b), [paper, away, gone, moved, asked, fresh].sort((a, b) => a - b));
}));
