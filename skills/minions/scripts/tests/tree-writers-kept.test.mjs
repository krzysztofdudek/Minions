import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a finding beyond what is written that a review finds is a task, no requirement, that waits for the owner on the list of findings, and no lead decides it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoices are right', '--kind', 'requirement', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'V1.json'), JSON.stringify({ covered: 'all', findings: [{ done: ['[see] it is settled'], title: 'invoices could be sent by post', plain: 'A customer who wants paper gets none.', blocks: false, about: 2, beyond: true, kind: 'requirement' }] }));
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(v, /^V1 findings: 1 batch leaves the debt · 1 card filed \(3\)$/m);
  assert.doesNotMatch(v, /goes to the owner/);
  assert.equal(e.json(['show', '3']).kind, 'task', 'an agent files no requirement');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [3]);
  assert.ok(!e.json(['owner']).waiting.some((x) => (x.cards ?? []).includes(3)));
  assert.equal(e.events().filter((x) => x.do === 'lead.open').length, 0);
}));
