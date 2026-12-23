import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile } from '../board.mjs';

const PLAIN = 'The owner would lose time.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const numbered = (out) => Number(out.match(/^(\d+) /m)[1]);
const under = (e, leaf, ...flags) => numbered(e.ok(['add', '--under', `${leaf}.1`, '--again', ...flags]));
const fixed = (e, leaf) => {
  const no = under(e, leaf, '--words', 'w');
  e.ok(['done', String(no), '--note', 'fixed']);
  return no;
};

test('a worker\'s brief lists the open defects as known; a finding adds to a card that exists, has no area unless it names one, and may name the requirement it is about', withEnv({}, (e) => {
  e.board('g');
  const tax = e.leaf('invoices show the tax');
  const cent = under(e, tax, '--kind', 'defect', '--area', 'billing', '--probe', "node -e \"process.exit(require('fs').existsSync('fixed.txt')?0:1)\"", '--by', 'w9');
  const old = e.matter('an old defect, fixed', ['--kind', 'defect', '--c', '[see] ok']);
  e.ok(['done', String(old), '--note', 'fixed']);
  e.ok(['see', String(old), '--note', 'looked', '--by', 'tester']);
  const tried = under(e, tax, '--area', 'ui', '--words', 'w');
  const matter = numbered(e.ok(['add', 'look into the totals', '--result', 'record', '--by', 'w9', '--plain', PLAIN]));
  const wt = wtOf(e.ok(['dispatch', String(tried)]));
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, new RegExp(`^## Known already\\n${cent} · invoices show the tax .* {3}\\[ideas · area billing\\]$`, 'm'));
  assert.doesNotMatch(brief, new RegExp(`^${old} · `, 'm'));
  assert.match(brief, /^ {3}Do not file again what stands under Known already: to add to one of those cards that waits in ideas, give the entry "adds_to": <its number> instead; an accepted card takes nothing added\. Such an entry has a "title", a "plain" line and "beyond": true, or "breaks" with the words it breaks\.$/m);
  assert.match(brief, /"requirement" names the one it concerns/);

  commitFile(wt, 'tried.txt', 'tried\n', 'tried');
  const bad = [
    [{ plain: PLAIN, title: 't', adds_to: 99 }, /found entry 1: adds_to names a card that exists, got 99/],
    [{ plain: PLAIN, title: 't', adds_to: tried }, new RegExp(`found entry 1: card ${tried} is a card of this batch`)],
    [{ plain: PLAIN, title: 't', adds_to: old }, new RegExp(`found entry 1: card ${old} is done: its work is finished and nobody works it again, so file the entry on its own \\(give it "from": ${old}\\)`)],
    [{ plain: PLAIN, title: 't', adds_to: cent, probe: 'node -e "process.exit(1)"' }, new RegExp(`found entry 1: an entry that adds to card ${cent} carries no probe`)],
    [{ plain: PLAIN, title: 't', requirement: cent }, new RegExp(`found entry 1: card ${cent} is no requirement`)],
  ];
  for (const [entry, re] of bad) {
    const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [tried]: 'done' }, found: [entry] }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, re);
  }
  const input = JSON.stringify({
    cards: { [tried]: { state: 'done', proof: 'tried.txt' } },
    found: [
      { beyond: true, plain: 'A customer sees a total one cent off on long invoices.', title: 'off by a cent again on long invoices', why: 'twelve lines or more', adds_to: cent },
      { beyond: true, plain: 'A customer sees a total one cent off on long invoices.', title: 'off by a cent again on long invoices', why: 'twelve lines or more', adds_to: matter },
      { criteria: ['[see] it is settled'], beyond: true, plain: 'An invoice in euro shows no tax line.', title: 'no tax line in euro', why: 'currency eur', requirement: tax },
    ],
  });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, new RegExp(`^added to ${cent}: off by a cent again on long invoices · ${matter}: off by a cent again on long invoices$`, 'm'));
  const euro = Number(out.match(/^filed (\d+) ideas /m)[1]);
  assert.equal(e.thing(euro).kind, 'requirement');
  assert.match(e.ok(['show', String(cent)]), /^added by a finding of B1 \(w1\): off by a cent again on long invoices: twelve lines or more · beyond: it breaks nothing written$/m);
  assert.deepEqual(e.thing(cent).findings.map((f) => [f.title, f.from]), [['off by a cent again on long invoices', 'B1']]);
  e.ok(['accept', String(matter), '--words', 'look into it']);
  e.ok(['dispatch', String(matter)]);
  assert.match(e.ok(['brief', 'B2']), new RegExp(`^${matter} · look into the totals .*\\n(?: {3}.*\\n)*? {3}added by a finding of B1: off by a cent again on long invoices: twelve lines or more$`, 'm'));
  assert.equal(e.thing(euro).area, null);
  assert.match(e.ok(['show', String(tax)]), new RegExp(`came from it: .*${tried} invoices show the tax .*\\(\\w+\\).* · ${euro} no tax line in euro \\(ideas\\)`));
  assert.match(e.ok(['show', String(euro)]), new RegExp(`^came from: ${tax} invoices show the tax`, 'm'));
}));

test('a finding does not add to a card whose work is finished and waits only for its look', withEnv({}, (e) => {
  e.board('g');
  const totals = under(e, e.leaf('invoices show totals'), '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--words', 'w');
  e.ok(['done', String(totals), '--note', 'built']);
  const tried = e.card('try the invoice screens');
  const wt = wtOf(e.ok(['dispatch', String(tried)]));
  commitFile(wt, 'tried.txt', 'tried\n', 'tried');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [tried]: 'done' }, found: [{ beyond: true, plain: PLAIN, title: 't', adds_to: totals }] }) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp(`found entry 1: card ${totals} is checking: its work is finished and nobody works it again, so file the entry on its own \\(give it "from": ${totals}\\)`));
}));

test('a reviewer\'s brief lists the open defects as known too', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const cent = under(e, e.leaf('invoices add up'), '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--words', 'w');
  const page = e.card('a page');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'page\n', 'page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V1']), new RegExp(`^## Known already\\n${cent} · invoices add up .* {3}\\[ready\\]$`, 'm'));
}));

test('a reviewer\'s finding adds to a card that exists instead of filing one, and is refused where a worker\'s entry is', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const cent = under(e, e.leaf('invoices add up'), '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--by', 'w9');
  const old = fixed(e, e.leaf('an old promise'));
  const dropped = e.card('a dropped one');
  e.ok(['drop', String(dropped), '--why', 'no', '--words', 'w']);
  const page = e.card('a page');
  const accepted = e.card('an accepted one');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'page\n', 'page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  assert.match(e.ok(['brief', 'V1']), /^5\. .* Do not report again what stands under Known already\.\n {3}To add to one of those cards that waits in ideas, give the finding "adds_to": <its number> and "blocks": false; an accepted card takes nothing added\.$/m);
  const verdict = (finding) => e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [{ beyond: true, plain: PLAIN, blocks: false, title: 't', ...finding }] }) });
  const bad = [
    [{ adds_to: 99 }, /finding 1 \("t"\): adds_to names a card that exists, got 99/],
    [{ adds_to: page }, new RegExp(`finding 1 \\("t"\\): card ${page} is in the scope of this review: leave adds_to out`)],
    [{ adds_to: old }, new RegExp(`finding 1 \\("t"\\): card ${old} is checking: its work is finished and nobody works it again, so leave adds_to out`)],
    [{ adds_to: dropped }, new RegExp(`finding 1 \\("t"\\): card ${dropped} is dropped: leave adds_to out`)],
    [{ adds_to: accepted }, new RegExp(`finding 1 \\("t"\\): card ${accepted} is accepted work: what is added to it would join that work with nobody taking it in, so adds_to names only a finding or a proposal; leave adds_to out`)],
    [{ adds_to: cent, probe: 'node -e "process.exit(1)"' }, new RegExp(`finding 1 \\("t"\\): a finding that adds to card ${cent} carries no probe`)],
    [{ adds_to: cent, blocks: true }, new RegExp(`finding 1 \\("t"\\): a finding that adds to card ${cent} does not block this batch`)],
  ];
  for (const [finding, re] of bad) {
    const r = verdict(finding);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, re);
    assert.match(r.err, /nothing is recorded/);
  }
  const before = e.json(['list', 'cards']).cards.length;
  const r = verdict({ title: 'off by a cent on long invoices too', why: 'twelve lines or more', where: 'page.txt:1', adds_to: cent, blocks: false });
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^V1 approve: B1$/m);
  assert.match(r.out, new RegExp(`^added to ${cent}: off by a cent on long invoices too$`, 'm'));
  assert.equal(e.json(['list', 'cards']).cards.length, before);
  assert.match(e.ok(['show', String(cent)]), /^added by a finding of V1 \(r1\): off by a cent on long invoices too: twelve lines or more · where: page\.txt:1 · beyond: it breaks nothing written$/m);
  assert.match(e.ok(['show', 'V1']), new RegExp(`^- off by a cent on long invoices too → added to card ${cent}$`, 'm'));
}));

test('neither a worker\'s entry nor a reviewer\'s finding adds to a requirement, agreed or not: nobody works one', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const agreed = e.leaf('invoices show the tax');
  const proposed = numbered(e.ok(['add', 'credit notes show the tax', '--kind', 'requirement', '--from', '1', '--plain', PLAIN]));
  const page = e.card('a page');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'page\n', 'page');
  for (const no of [agreed, proposed]) {
    const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [page]: 'done' }, found: [{ beyond: true, plain: PLAIN, title: 't', adds_to: no }] }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`found entry 1: card ${no} is a requirement: nobody works it, so name the criterion the code breaks \\("under": "${no}\\.<n>", with "test"\\), or propose a requirement under it \\("requirement": ${no}\\)`));
  }
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  const r = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [{ beyond: true, plain: PLAIN, title: 't', adds_to: agreed, blocks: false }] }) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp(`finding 1 \\("t"\\): card ${agreed} is a requirement: nobody works it, so leave adds_to out`));
}));
