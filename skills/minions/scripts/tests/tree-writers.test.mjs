import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// requirement 1 is the owner's under feature:x; requirement 2, proposed under it by the lead, waits; card 3 from 1 is in work
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['set', 'engine.tags', 'release:2.2.0', '--words', 'on']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--plain', 'Each line of an invoice shows its own tax.']);
  e.ok(['add', 'the tax line on screen', '--from', '1', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
}

const stage = (e, no) => e.json(['show', String(no)]).stage;

test('a worker, a reviewer or the lead can only propose a requirement; agreeing one is refused', withEnv({}, (e) => {
  tree(e);
  assert.equal(stage(e, 2), 'proposed', 'what the lead files is a proposal');
  const writer = e.events()[0].id.split('.')[0];
  e.ok(['decide', 'the lead takes requirements in', '--scope', 'all', '--accepts', 'kind:requirement', '--words', 'bierz']);
  e.ok(['add', 'the tax in words', '--kind', 'requirement', '--from', '1', '--plain', 'The tax is also written out in words.']);
  assert.equal(stage(e, 4), 'proposed', 'no rule agrees a requirement an agent files');

  const refused = (opts, who) => {
    const r = e.run(['accept', '2'], opts);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`^minions: ${who} only proposes a requirement: agreeing requirement 2 takes the owner's words; nothing is recorded$`, 'm'));
  };
  refused({ env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } }, 'A7');
  const wt = wtOf(e.ok(['dispatch', '3']));
  const worker = e.events().find((x) => x.do === 'batch.open').worker;
  assert.ok(worker);
  refused({ cwd: wt }, worker);
  const words = e.run(['accept', '2', '--words', 'tak'], { cwd: wt });
  assert.equal(words.code, 1, 'an agent records nothing in his name');
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-3.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  assert.match(d, /^V\d+ open/m);
  const reviewer = e.events().filter((x) => x.do === 'review.open').at(-1).reviewer;
  assert.ok(reviewer);
  refused({ env: { MINIONS_BY: reviewer, MINIONS_ROOT: e.dir } }, reviewer);
  assert.equal(stage(e, 2), 'proposed');
  assert.equal(stage(e, 2), 'proposed');
  assert.ok(!e.events().some((x) => x.do === 'card.accept' && x.cards.includes(e.json(['show', '2']).id)), 'nothing agreed requirement 2');
}));

test('the tool has no move that sets who agrees a branch: only the owner\'s words agree a requirement, and the session only proposes one', withEnv({}, (e) => {
  tree(e);
  for (const args of [['branch', '1', 'decide', '--words', 'decyduj sam'], ['branch', 'tag:feature:x', 'ask', '--words', 'pytaj mnie'], ['branch', '1']]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.err, /^minions: unknown command branch$/m);
  }
  assert.doesNotMatch(e.ok(['help']), /^ *branch /m);
  assert.equal(e.events().filter((x) => x.do === 'branch.set').length, 0);
  const closed = e.run(['accept', '2']);
  assert.equal(closed.code, 1);
  assert.match(closed.err, /^minions: lead only proposes a requirement: agreeing requirement 2 takes the owner's words; nothing is recorded$/m);
  assert.match(closed.err, /^do: show him the requirement and record his yes: minions accept 2 --words "<his exact words>"$/m);
  assert.equal(stage(e, 2), 'proposed');
  assert.match(e.ok(['accept', '2', '--words', 'tak, to przyjmuję']), /^accepted 2: /m);
  assert.match(e.ok(['show', '2']), /^accepted: owner$/m);
}));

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
