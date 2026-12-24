import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, inlineScript } from './helpers.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// requirement 1 is the owner's; card 2, cut from it, landed; the debt review it left is open
function landedUnderRequirement(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoices are right', '--kind', 'requirement', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.older(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  return e.ok(['review', '--debt']);
}

const finding = (more) => ({ plain: PLAIN, title: 'long invoices drop their last line', why: 'twelve lines or more', blocks: false, about: 2, kind: 'defect', done: ['[see] every line is counted'], ...more });
const knocks = (e) => e.json(['show', 'X1']).knocks;

// a proposal stands under requirement 1, then the owner prunes the branch; a review, a worker and a second review knock on it after
function knockedThreeWays(e) {
  const d = landedUnderRequirement(e);
  inbox(e, 'V1', { covered: 'all', findings: [finding({ title: 'invoices could be sent by post', kind: 'requirement', beyond: true })] });
  // only a board with a product files such a finding as a proposed requirement
  e.ok(['set', 'product', 'repo']);
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(e.json(['show', '3']).stage, 'proposed');
  e.older(['add', '--tag', 'feature:work', 'credit notes', '--from', '1', '--c', '[see] a credit note lowers the total', '--area', 'b', '--words', 'w']);
  const out = e.ok(['dispatch', '4']);
  const wt = wtOf(out);
  const pruned = e.ok(['prune', '--branch', '1', 'sending invoices on paper', '--why', 'every customer gets them by e-mail', '--words', 'papieru nie wysyłamy']);
  assert.match(pruned, /^closed under X1, each counted there: proposal 3 \(invoices could be sent by post\)$/m);
  assert.equal(e.json(['show', '3']).column, 'dropped', 'the standing proposal is closed');
  assert.equal(knocks(e), 1);

  commitFile(wt, 'card-4.txt', 'x\n', '4: work');
  const reported = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: 'done' }, found: [
    { criteria: ['[see] it is settled'], title: 'credit notes could be printed and posted', plain: PLAIN, beyond: true },
  ] }) });
  assert.match(reported, /^"credit notes could be printed and posted" falls under X1 \(sending invoices on paper\): closed there, no card and no question · X1 knocked on 2 times$/m);
  assert.equal(knocks(e), 2);

  const d2 = e.ok(['review', '--debt']);
  const label = d2.match(/^(V\d+) open/m)[1];
  const fail = inlineScript('process.exit(1)\n');
  inbox(e, label, { covered: 'all', findings: [finding({ title: 'a paper invoice has no stamp', about: 4, pruned: 'X1', probe: fail, breaks: { card: 4, quote: 'a credit note lowers the total' } })] });
  const verdict = e.ok(['verdict', label, '--code', codeOf(d2)]);
  assert.match(verdict, /^"a paper invoice has no stamp" falls under X1 \(sending invoices on paper\): closed there, no card and no question · X1 knocked on 3 times$/m);
  return { label };
}

test('a finding or a proposed requirement under a pruning is closed with a pointer to that pruning, and the pruning\'s count grows by one', withEnv({}, (e) => {
  const before = (kind) => e.events().filter((x) => x.do === kind).length;
  knockedThreeWays(e);
  assert.equal(knocks(e), 3);
  assert.equal(before('prune.knock'), 3);
  assert.equal(e.json(['list', 'cards']).cards.length, 4, 'no card came from the two findings: cards 1 to 4 are all there is');
  assert.equal(before('probe.add'), 0, 'the probe of a closed finding is not run or kept');
  assert.equal(e.json(['show', '3']).column, 'dropped');
  assert.match(e.ok(['show', '3']), /under X1: sending invoices on paper/);
}));

test('a finding that names what it breaks and not the pruning over it is a defect as before, held by that pruning and not counted there', withEnv({}, (e) => {
  landedUnderRequirement(e);
  e.ok(['prune', '--branch', '1', 'sending invoices on paper', '--why', 'every customer gets them by e-mail', '--words', 'papieru nie wysyłamy']);
  e.ok(['add', '--tag', 'feature:work', 'statements', '--c', '[see] a statement lists every invoice', '--area', 'c', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  const fail = inlineScript('process.exit(1)\n');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [
    { title: 'a statement misses a credit note', plain: PLAIN, kind: 'defect', probe: fail, breaks: { card: 2, quote: 'the total of an invoice adds up every line' } },
  ] }) });
  assert.match(out, /^filed 4 ideas \(waits for the owner: /m, 'it waits on the list of findings');
  assert.match(e.ok(['show', '4']), /^blocked by: requirement 1, pruned by X1$/m, 'it stands under the card it breaks, whose branch is pruned');
  assert.equal(knocks(e), 0, 'and is not counted on the pruning');

  const wrong = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [{ title: 'x', plain: PLAIN, beyond: true, pruned: 'X9' }] }) });
  assert.notEqual(wrong.code, 0);
}));

test('the record keeps each closed finding, so the count reads back with the findings behind it', withEnv({}, (e) => {
  const { label } = knockedThreeWays(e);
  const x1 = e.json(['show', 'X1']);
  assert.equal(x1.knocks, 3);
  assert.deepEqual(x1.closed.map((k) => [k.title, k.from, k.proposal]), [
    ['invoices could be sent by post', 'V1', 3],
    ['credit notes could be printed and posted', 'B2', null],
    ['a paper invoice has no stamp', label, null],
  ]);
  assert.equal(x1.closed[0].beyond, true);
  assert.equal(x1.closed[1].beyond, true);
  assert.deepEqual(x1.closed[2].breaks, { card: 4, criterion: 1, quote: 'a credit note lowers the total' });
  assert.equal(x1.closed[2].named, true);
  const shown = e.ok(['show', 'X1']).split('\n');
  assert.ok(shown.includes('knocked on 3 times: each finding closed under it is kept below'), shown.join('\n'));
  assert.ok(shown.some((l) => /^ {2}\d{4}-\d{2}-\d{2} · proposal 3 from V1: invoices could be sent by post · beyond: it breaks nothing written$/.test(l)), shown.join('\n'));
  assert.ok(shown.some((l) => /^ {2}\d{4}-\d{2}-\d{2} · finding from B2: credit notes could be printed and posted · beyond/.test(l)), shown.join('\n'));
  assert.ok(shown.some((l) => new RegExp(`^ {2}\\d{4}-\\d{2}-\\d{2} · finding from ${label}: a paper invoice has no stamp · breaks criterion 1 of card 4: "a credit note lowers the total" · named the pruning itself$`).test(l)), shown.join('\n'));
  assert.match(e.ok(['list', 'prunings']), /^X1 · branch · requirement 1 \(invoices are right\) · sending invoices on paper · in force · knocked on 3$/m);
  assert.match(e.ok(['requirements']), /^ {4}X1 pruned branch: sending invoices on paper \(why: every customer gets them by e-mail\) · knocked on 3$/m);
  e.ok(['prune', 'lift', 'X1', '--words', 'wracamy']);
  assert.equal(e.json(['show', 'X1']).knocks, 3, 'a lifted pruning keeps its count and its findings');
}));

test('the brief of a worker and of a reviewer lists every pruning in reach of its cards, each with its reason, and none outside', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['set', 'engine.tags', 'release:2.2.0', '--words', 'on']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--tag', 'feature:x', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] shown', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--tag', 'feature:y', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '3', '--c', '[see] shown', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  const wt2 = wtOf(e.ok(['dispatch', '4']));
  e.ok(['prune', '1', 'rounding the tax per line', '--why', 'the client rounds once per invoice', '--words', 'raz na fakturę']);
  e.ok(['prune', 'tag:feature:y', 'credit notes in another currency', '--why', 'one currency is sold', '--words', 'jedna waluta']);
  e.ok(['prune', 'tag:release:2.2.0', 'a mobile app', '--why', 'the web is enough', '--words', 'bez aplikacji']);
  e.ok(['prune', '1', 'a tax per country', '--why', 'one country', '--words', 'jeden kraj']);
  e.ok(['prune', 'lift', 'X4', '--words', 'jednak tak']);

  const listed = (brief) => {
    const at = brief.split('\n').indexOf('## Pruned in reach of your cards');
    assert.ok(at >= 0, brief);
    const lines = [];
    for (const l of brief.split('\n').slice(at + 1)) {
      if (!l.startsWith('- ')) break;
      lines.push(l);
    }
    return lines;
  };
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.deepEqual(listed(brief), [
    '- X1 on requirement 1 (invoices show the tax): rounding the tax per line is out, the rest of the branch stays at work · why: the client rounds once per invoice',
    '- X3 on tag release:2.2.0: a mobile app is out, the rest of the branch stays at work · why: the web is enough',
  ], 'X2 stands on another branch, and X4 is lifted');
  assert.match(brief, /^What falls under one of these is not wanted: do not build it, and do not file it as work\. A finding that falls under one names it, "pruned": "X<n>": it is closed there and counted/m);
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const review = e.ok(['brief', d.match(/^(V\d+) open/m)[1]]);
  assert.deepEqual(listed(review), listed(brief), 'the reviewer of the same card is given the same prunings');

  assert.deepEqual(listed(e.ok(['brief', 'B2'], { cwd: wt2 })), [
    '- X2 on tag feature:y: credit notes in another currency is out, the rest of the branch stays at work · why: one currency is sold',
    '- X3 on tag release:2.2.0: a mobile app is out, the rest of the branch stays at work · why: the web is enough',
  ]);
  e.ok(['add', 'a card on no branch', '--c', '[see] shown', '--area', 'c', '--words', 'w']);
  assert.doesNotMatch(e.ok(['brief', 'B2'], { cwd: wt2 }), /X1 on/);
}));

test('health counts each finding once by what it named, and each pruning with the findings it closed', withEnv({}, (e) => {
  knockedThreeWays(e);
  const h = e.json(['health']);
  assert.equal(h.findings.value, 3, 'the proposal filed from the first review, and the two findings closed under X1; the knock that closes that proposal again is not a finding');
  assert.deepEqual([h.findings.breaks, h.findings.beyond, h.findings.argues], [1, 2, 0]);
  assert.deepEqual([h.prunings.value, h.prunings.knocks], [1, 3]);
  assert.equal(h.prunings.text, 'X1 sending invoices on paper, knocked on 3');
  assert.match(e.ok(['health']), /^findings: 1 named what they broke · 2 beyond what is written · 0 argued with what is written   → .+ health findings$/m);
  assert.deepEqual(e.ok(['health', 'findings']).split('\n').filter(Boolean).slice(1), [
    'card 3 · beyond: invoices could be sent by post',
    'X1 · beyond: credit notes could be printed and posted',
    'X1 · breaks: a paper invoice has no stamp',
  ]);
  assert.deepEqual(e.ok(['health', 'prunings']).split('\n').filter(Boolean).slice(1), ['X1 · sending invoices on paper, knocked on 3']);
}));
