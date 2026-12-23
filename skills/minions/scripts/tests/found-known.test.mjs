import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from './helpers.mjs';

const PLAIN = 'The owner would lose time.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a worker\'s brief lists the open defects as known; a finding adds to a card that exists, has no area unless it names one, and may name the requirement it is about', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'the totals are off by a cent', '--kind', 'defect', '--area', 'billing', '--plain', PLAIN, '--probe', "node -e \"process.exit(require('fs').existsSync('fixed.txt')?0:1)\"", '--c', '[see] ok', '--by', 'w9']);
  e.ok(['add', 'an old defect, fixed', '--kind', 'defect', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '3', '--note', 'fixed']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['add', 'try the invoice screens as a user', '--from', '1', '--area', 'ui', '--c', '[see] tried', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^## Known already\n2 · the totals are off by a cent {3}\[ideas · area billing\]$/m);
  assert.doesNotMatch(brief, /^3 · an old defect/m);
  assert.match(brief, /^ {3}Do not file again what stands under Known already: to add to one of those cards that waits in ideas, give the entry "adds_to": <its number> instead; an accepted card takes nothing added\. An entry about a requirement names it: "requirement": <its number>\.$/m);

  commitFile(wt, 'tried.txt', 'tried\n', '4: tried');
  const bad = [
    [{ plain: PLAIN, title: 't', adds_to: 99 }, /found entry 1: adds_to names a card that exists, got 99/],
    [{ plain: PLAIN, title: 't', adds_to: 4 }, /found entry 1: card 4 is a card of this batch/],
    [{ plain: PLAIN, title: 't', adds_to: 3 }, /found entry 1: card 3 is done: its work is finished and nobody works it again, so file the entry as a card of its own \(give it "from": 3\)/],
    [{ plain: PLAIN, title: 't', adds_to: 2, probe: 'node -e "process.exit(1)"' }, /found entry 1: an entry that adds to card 2 carries no probe/],
    [{ plain: PLAIN, title: 't', requirement: 2 }, /found entry 1: card 2 is no requirement/],
  ];
  for (const [entry, re] of bad) {
    const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: 'done' }, found: [entry] }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, re);
  }
  const input = JSON.stringify({
    cards: { 4: { state: 'done', proof: 'tried.txt' } },
    found: [
      { beyond: true, plain: 'A customer sees a total one cent off on long invoices.', title: 'off by a cent again on long invoices', why: 'twelve lines or more', adds_to: 2 },
      { criteria: ['[see] it is settled'], beyond: true, plain: 'An invoice in euro shows no tax line.', title: 'no tax line in euro', why: 'currency eur', requirement: 1 },
    ],
  });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, /^added to 2: off by a cent again on long invoices$/m);
  assert.match(out, /^filed 5 ideas /m);
  assert.equal(e.json(['show', '5']).kind, 'task');
  assert.match(e.ok(['show', '2']), /^added by a finding of B1 \(w1\): off by a cent again on long invoices: twelve lines or more · beyond: it breaks nothing written$/m);
  assert.deepEqual(e.json(['show', '2']).findings.map((f) => [f.title, f.from]), [['off by a cent again on long invoices', 'B1']]);
  e.ok(['accept', '2', '--words', 'fix it']);
  e.ok(['dispatch', '2']);
  assert.match(e.ok(['brief', 'B2']), /^2 · the totals are off by a cent .*\n(?: {3}.*\n)*? {3}added by a finding of B1: off by a cent again on long invoices: twelve lines or more$/m);
  const five = e.json(['show', '5']);
  assert.equal(five.area, null);
  assert.match(e.ok(['show', '1']), /came from it: 4 try the invoice screens as a user \(\w+\) · 5 no tax line in euro \(ideas\)/);
  assert.match(e.ok(['show', '5']), /^came from: 1 invoices show the tax/m);
}));

test('a finding does not add to a card whose work is finished and waits only for its look', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show totals', '--kind', 'defect', '--plain', PLAIN, '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '1', '--note', 'built']);
  e.ok(['add', 'try the invoice screens as a user', '--c', '[see] tried', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'tried.txt', 'tried\n', '2: tried');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ beyond: true, plain: PLAIN, title: 't', adds_to: 1 }] }) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /found entry 1: card 1 is checking: its work is finished and nobody works it again, so file the entry as a card of its own \(give it "from": 1\)/);
}));

test('a reviewer\'s brief lists the open defects as known too', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'the totals are off by a cent', '--kind', 'defect', '--plain', PLAIN, '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'a page', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'page.txt', 'page\n', '2: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V1']), /^## Known already\n1 · the totals are off by a cent {3}\[ready\]$/m);
}));

test('a reviewer\'s finding adds to a card that exists instead of filing one, and is refused where a worker\'s entry is', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'the totals are off by a cent', '--kind', 'defect', '--plain', PLAIN, '--c', '[see] ok', '--by', 'w9']);
  e.ok(['add', 'an old defect, fixed', '--kind', 'defect', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'fixed']);
  e.ok(['add', 'a dropped one', '--c', '[see] ok', '--words', 'w']);
  e.ok(['drop', '3', '--why', 'no', '--words', 'w']);
  e.ok(['add', 'a page', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'an accepted one', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt, 'page.txt', 'page\n', '4: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  assert.match(e.ok(['brief', 'V1']), /^5\. .* Do not report again what stands under Known already\.\n {3}To add to one of those cards that waits in ideas, give the finding "adds_to": <its number> and "blocks": false; an accepted card takes nothing added\.$/m);
  const verdict = (finding) => e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [{ beyond: true, plain: PLAIN, blocks: false, title: 't', ...finding }] }) });
  const bad = [
    [{ adds_to: 99 }, /finding 1 \("t"\): adds_to names a card that exists, got 99/],
    [{ adds_to: 4 }, /finding 1 \("t"\): card 4 is in the scope of this review: leave adds_to out/],
    [{ adds_to: 2 }, /finding 1 \("t"\): card 2 is checking: its work is finished and nobody works it again, so leave adds_to out/],
    [{ adds_to: 3 }, /finding 1 \("t"\): card 3 is dropped: leave adds_to out/],
    [{ adds_to: 5 }, /finding 1 \("t"\): card 5 is accepted work: what is added to it would join that work with nobody taking it in, so adds_to names only a finding or a proposal; leave adds_to out/],
    [{ adds_to: 1, probe: 'node -e "process.exit(1)"' }, /finding 1 \("t"\): a finding that adds to card 1 carries no probe/],
    [{ adds_to: 1, blocks: true }, /finding 1 \("t"\): a finding that adds to card 1 does not block this batch/],
  ];
  for (const [finding, re] of bad) {
    const r = verdict(finding);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, re);
    assert.match(r.err, /nothing is recorded/);
  }
  const before = e.json(['list', 'cards']).cards.length;
  const r = verdict({ title: 'off by a cent on long invoices too', why: 'twelve lines or more', where: 'page.txt:1', adds_to: 1, blocks: false });
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^V1 approve: B1$/m);
  assert.match(r.out, /^added to 1: off by a cent on long invoices too$/m);
  assert.equal(e.json(['list', 'cards']).cards.length, before);
  assert.match(e.ok(['show', '1']), /^added by a finding of V1 \(r1\): off by a cent on long invoices too: twelve lines or more · where: page\.txt:1 · beyond: it breaks nothing written$/m);
  assert.match(e.ok(['show', 'V1']), /^- off by a cent on long invoices too → added to card 1$/m);
}));

test('neither a worker\'s entry nor a reviewer\'s finding adds to a requirement, agreed or not: nobody works one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'credit notes show the tax', '--kind', 'requirement', '--plain', PLAIN]);
  e.ok(['add', 'a page', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'page.txt', 'page\n', '3: page');
  for (const no of [1, 2]) {
    const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [{ beyond: true, plain: PLAIN, title: 't', adds_to: no }] }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`found entry 1: card ${no} is a requirement: nobody works it, so file the entry as a card cut from it \\(give it "requirement": ${no}\\)`));
  }
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  const r = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [{ beyond: true, plain: PLAIN, title: 't', adds_to: 1, blocks: false }] }) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /finding 1 \("t"\): card 1 is a requirement: nobody works it, so leave adds_to out/);
}));
