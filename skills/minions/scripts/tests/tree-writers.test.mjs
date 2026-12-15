import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, beforeTracing } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// requirement 1 is the owner's under feature:x; requirement 2, proposed under it by the lead, waits; card 3 from 1 is in work
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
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
    assert.match(r.err, new RegExp(`^minions: ${who} only proposes a requirement: agreeing requirement 2 takes the owner's words, or the session in a branch he set to decide; nothing is recorded$`, 'm'));
  };
  e.ok(['branch', 'tag:release:2.2.0', 'decide', '--words', 'sesja decyduje w tym wydaniu']);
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

test('a branch is written only by default; the owner\'s words set it to the session decides or ask me, and the session agrees only in a branch set to decide', withEnv({}, (e) => {
  tree(e);
  assert.match(e.ok(['branch', '1']), /^requirement 1 \(invoices show the tax\): written only: only the owner's words agree a requirement here \(the default\)$/m);
  const closed = e.run(['accept', '2']);
  assert.equal(closed.code, 1);
  assert.match(closed.err, /^minions: requirement 2 stands in a branch that is written only, as every branch is until the owner sets it: only the owner's words agree it; nothing is recorded$/m);
  assert.equal(stage(e, 2), 'proposed');

  const unsaid = e.run(['branch', '1', 'decide']);
  assert.equal(unsaid.code, 1);
  assert.match(unsaid.err, /the setting of a branch is the owner's: it needs his exact words/);
  const writer = e.events()[0].id.split('.')[0];
  const agent = e.run(['branch', '1', 'decide', '--words', 'decyduj'], { env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } });
  assert.equal(agent.code, 1, 'an agent records nothing in his name');
  assert.equal(e.events().filter((x) => x.do === 'branch.set').length, 0);

  assert.match(e.ok(['branch', 'tag:feature:x', 'ask', '--words', 'pytaj mnie o feature x']), /^tag feature:x is set: ask me: /m);
  assert.match(e.ok(['branch', '2']), /^requirement 2 \(the tax per line\): ask me: .* \(from tag feature:x\)$/m);
  assert.equal(e.run(['accept', '2']).code, 1, 'ask me: the session does not agree');
  assert.match(e.run(['accept', '2']).err, /stands in a branch that is set to ask me \(tag feature:x\)/);

  e.ok(['branch', '1', 'decide', '--words', 'w tym wymaganiu decyduj sam']);
  assert.equal(e.json(['branch', '2']).setting, 'decide', 'the nearest setting holds: requirement 1 sits below the tag');
  assert.match(e.ok(['accept', '2']), /^accepted 2: /m);
  assert.equal(stage(e, 2), 'agreed');
  assert.match(e.ok(['show', '2']), /^accepted: session \(lead\)$/m);

  e.ok(['add', 'invoices in euro', '--kind', 'requirement', '--tag', 'feature:y', '--plain', 'Invoices can be made out in euro.']);
  assert.equal(e.run(['accept', '4']).code, 1, 'feature:y is written only');
  e.ok(['branch', '1', 'written', '--words', 'jednak tylko moje słowa']);
  e.ok(['add', 'the tax rounding', '--kind', 'requirement', '--from', '1', '--plain', 'The tax is rounded once per invoice.']);
  assert.equal(e.run(['accept', '5']).code, 1, 'set back to written only');
  assert.match(e.ok(['accept', '5', '--words', 'tak, to przyjmuję']), /^accepted 5: /m, 'the owner\'s words agree in any branch');
  assert.match(e.ok(['show', '5']), /^accepted: owner$/m);
  assert.match(e.run(['branch', '1', 'maybe', '--words', 'x']).err, /a branch is written, decide or ask, got maybe/);
}));

test('a finding beyond what is written that a review finds under a branch set to ask me is a task, no requirement, that waits for the owner on the list of findings, and no lead decides it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoices are right', '--kind', 'requirement', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  e.ok(['branch', '1', 'ask', '--words', 'o fakturach pytaj']);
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
