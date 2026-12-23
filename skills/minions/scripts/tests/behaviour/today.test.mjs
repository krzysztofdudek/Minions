import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { git, commitFile } from '../helpers.mjs';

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

test('today lists a requirement whose text a travelling change turned or a revert turned back, and one the change retired', withEnv({}, (e) => {
  const owner = (args) => e.ok([...args, '--words', 'yes']);
  const listed = () => Object.fromEntries(e.json(['today']).cards.map((c) => [c.no, c]));
  owner(['init', 'a shop']);
  owner(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--c', '[see] the shop works']);
  for (const title of ['invoices show the tax', 'invoices print']) owner(['add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, '--c', `[see] ${title}`]);
  owner(['add', '--under', '1.1']);
  owner(['edit', '2', '--title', 'invoices show the tax and the rate', '--replace-c', '[see] the tax and the rate show', '--with', '4']);
  owner(['retire', '3', '--in', 'C1']);
  e.clock.shift(24 * 3600 * 1000);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'rate.txt', 'rate\n', 'the rate');
  e.ok(['land', '--here', '4', '--since', start]);

  let now = listed();
  assert.deepEqual([now[2].reworded, now[2].was.title, now[2].was.criteria], [['title', 'criteria'], 'invoices show the tax', ['[see] invoices show the tax']]);
  assert.ok(now[3].kinds.includes('dropped'));
  assert.match(e.ok(['today']), /^2 .*\[reworded: title, criteria\]\n    - title: invoices show the tax\n/m);

  e.clock.shift(24 * 3600 * 1000);
  owner(['revert', 'B1', '--why', 'not this way']);
  now = listed();
  assert.deepEqual([now[2].reworded, now[2].was.title], [['title', 'criteria'], 'invoices show the tax and the rate']);
  assert.ok(now[3].states.includes('brought back'));
}));
