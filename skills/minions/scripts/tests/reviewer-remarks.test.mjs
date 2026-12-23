import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf, inlineScript } from './helpers.mjs';

const PLAIN = 'A customer would pay the wrong amount.';
const words = ['--words', 'tak'];
const column = (e, no) => e.json(['show', String(no)]).column;
const titled = (e, title) => {
  const c = e.json(['list', 'cards']).cards.find((x) => x.title === title);
  return c && e.json(['show', String(c.no)]);
};

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// the repository holds the test 'an invoice of twelve lines adds up' where the batch starts, and the batch adds 'a total of a new kind adds up'
// 1 the shop, 2 invoices add up (agreed, under 1), 3 receipts print (agreed, under 1), 4 the batch's card under 2, 5 an accepted card outside it, D1 his words, D2 his boundary
function reviewed(e) {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['set', 'product', 'repo']);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale', ...words]);
  e.older(['add', 'invoice totals', '--from', '2', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--class', 'critical', '--plain', 'Totals add up.', ...words]);
  e.older(['add', 'refund totals', '--from', '2', '--c', '[see] a refund lowers the total', '--area', 'b', '--plain', 'Refunds.', ...words]);
  e.ok(['decide', 'a customer never pays more than the lines say', '--scope', 'all', '--words', 'nikt nie płaci więcej niż wynika z pozycji']);
  e.ok(['decide', 'nothing in the repository names the board', '--scope', 'all', '--boundary', '--words', 'w repozytorium zero śladów']);
  commitFile(e.dir, 'tests/invoice.test.mjs', "test('an invoice of twelve lines adds up', () => {});\n", 'Invoice test');
  const wt = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt, 'totals.txt', 'x\n', 'Totals add up');
  commitFile(wt, 'tests/totals.test.mjs', "test('a total of a new kind adds up', () => {});\n", 'Totals test');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'totals.txt'], { cwd: wt });
  return { wt, code: codeOf(e.ok(['review', 'B1'])) };
}

const blocking = (e, breaks, more = {}) => ({ title: 'the last line is dropped', plain: PLAIN, why: 'twelve lines or more', blocks: true, about: 4, kind: 'defect', done: ['[see] every line is counted'], probe: inlineScript('process.exit(1)\n'), breaks, ...more });

test('a verdict of changes is refused unless each change it asks names an unmet criterion of a card in the batch or of an agreed requirement the batch touches, or a test the change broke; a remark that blocks nothing waits in Ideas as the reviewer\'s, as a defect on a criterion of an agreed requirement with its failing test or as a proposed requirement, and does not send the batch back', withEnv({}, (e) => {
  const { code } = reviewed(e);
  const refused = (breaks, what) => {
    inbox(e, 'V1', { findings: [blocking(e, breaks)], covered: 'all' });
    const before = e.events().length;
    const r = e.run(['verdict', 'V1', '--code', code]);
    assert.equal(r.code, 1, what);
    assert.match(r.all, new RegExp(`finding 1 \\("the last line is dropped"\\) sends the batch back for ${what}, which this batch does not owe: a change is asked only for an unmet criterion of a card in the batch or of an agreed requirement it touches, a test the change broke, or a boundary of the owner; any other remark waits in Ideas as the reviewer's, and the batch goes on; nothing is recorded`));
    assert.match(r.all, /do: give it "blocks": false, then /);
    assert.deepEqual(e.events().slice(before).filter((x) => x.do !== 'run'), [], 'a refusal records nothing but the run that shows why');
  };
  refused({ owner: 'D1', quote: 'nikt nie płaci więcej niż wynika z pozycji' }, "the owner's words in D1");
  refused({ card: 5, quote: 'a refund lowers the total' }, 'card 5');
  refused({ requirement: 3, quote: 'a receipt prints for each sale' }, 'requirement 3');
  refused({ requirement: 2, quote: 'Every invoice adds up.' }, 'requirement 2');

  inbox(e, 'V1', { covered: 'all', findings: [{ title: 'a refund remark', plain: PLAIN, why: 'a refund shows the wrong total', blocks: false, breaks: { card: 5, quote: 'a refund lowers the total' } }] });
  const before = e.events().length;
  const notLeaf = e.run(['verdict', 'V1', '--code', code]);
  assert.equal(notLeaf.code, 1);
  assert.match(notLeaf.all, /finding 1 \("a refund remark"\) names what it breaks, and that is no criterion of a requirement: a finding that blocks nothing takes one of three forms/);
  assert.equal(e.events().length, before, 'a refusal records nothing');

  inbox(e, 'V1', { covered: 'all', findings: [
    { blocks: false, title: 'a rounding remark', plain: PLAIN, why: 'a total rounds per line', beyond: true, done: ['[see] a total rounds to the cent'] },
    { title: 'a refund remark', plain: PLAIN, why: 'a refund shows the wrong total', blocks: false, breaks: { requirement: 2, quote: 'every invoice total adds up' }, test: 'a refund total adds up' },
  ] });
  const v = e.ok(['verdict', 'V1', '--code', code]);
  assert.match(v, /^V1 approve: B1 · 2 cards filed \(6 7\)$/m, 'remarks do not send the batch back');
  assert.equal(titled(e, 'a rounding remark').kind, 'requirement', 'a proposed requirement waits in Ideas for his yes');
  assert.equal(titled(e, 'invoices add up (criterion 1): the test "a refund total adds up" fails').kind, 'defect');
  for (const no of [6, 7]) {
    assert.equal(column(e, no), 'ideas');
    assert.match(e.ok(['show', String(no)]), /^ideas · .* · by r1\n[\s\S]*^from: V1$/m, 'marked as the reviewer\'s: by its reviewer, from its review');
  }
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [6, 7]);
  assert.equal(e.events().find((x) => x.do === 'card.add' && x.no === 6).by, 'r1');
}));

for (const [what, breaks] of [
  ['a criterion of a card in the batch', { card: 4, quote: 'the total of an invoice adds up every line' }],
  ['a criterion of an agreed requirement the batch stands under, quoted', { requirement: 2, quote: 'every invoice total adds up' }],
  ['a criterion of an agreed requirement the batch stands under, by number', { card: 2, criterion: 1, quote: 'every invoice total adds up' }],
  ['a test the change broke', { test: 'an invoice of twelve lines adds up' }],
  ['a boundary of the owner', { owner: 'D2', quote: 'w repozytorium zero śladów' }],
]) {
  test(`a change that names ${what} sends the batch back`, withEnv({}, (e) => {
    const { code } = reviewed(e);
    inbox(e, 'V1', { findings: [blocking(e, breaks)], covered: 'all' });
    assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\)$/m);
  }));
}

test('a change that names a test sends the batch back only when the repository held that test where the batch started and its result, or a command, fails at the tip', withEnv({}, (e) => {
  const { code } = reviewed(e);
  const refused = (finding, why) => {
    inbox(e, 'V1', { findings: [finding], covered: 'all' });
    const before = e.events().length;
    const r = e.run(['verdict', 'V1', '--code', code]);
    assert.equal(r.code, 1);
    assert.match(r.all, why);
    assert.match(r.all, /do: name a test of the repository that the change broke, or give it "blocks": false, then |do: show it with "probe": /);
    assert.deepEqual(e.events().slice(before).filter((x) => x.do !== 'run'), [], 'a refusal records nothing but the run that shows why');
  };
  refused(blocking(e, { test: 'a test nobody ever wrote' }), /finding 1 \("the last line is dropped"\) sends the batch back for the test "a test nobody ever wrote", which no file held at [0-9a-f]{7}, where the batch started: only a test the change broke sends it back; nothing is recorded/);
  refused(blocking(e, { test: 'a total of a new kind adds up' }), /sends the batch back for the test "a total of a new kind adds up", which no file held at /);
  refused(blocking(e, { test: 'an invoice of twelve lines adds up' }, { probe: undefined }), /"the last line is dropped" blocks, and no check of this board says how each test went, so the result "an invoice of twelve lines adds up" can be read nowhere: a command can show the finding instead: nothing shows it at [0-9a-f]{7}; nothing is recorded/);
  refused(blocking(e, { test: 'an invoice of twelve lines adds up' }, { probe: inlineScript('process.exit(0)\n') }), /"the last line is dropped" blocks, and its command passes \(R\d+\): nothing shows it at [0-9a-f]{7}; nothing is recorded/);
}));

test('a defect filed by the console under a criterion of an agreed requirement enters Ready with no words; one filed by any agent, or under nothing agreed, waits in Ideas', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints for each sale']);
  const filed = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'totals match to the cent']);
  assert.match(filed, /^4 breaks criterion 1 of requirement 2, which the owner agreed: it goes into Ready with no words of his$/m);
  assert.equal(column(e, 4), 'ready');
  const shown = e.ok(['show', '4']);
  assert.match(shown, /^breaks criterion 1 of requirement 2: "every invoice total adds up"$/m);
  assert.equal(e.events().find((x) => x.do === 'card.add' && x.no === 4).words, undefined);

  const unagreed = e.ok(['add', '--kind', 'defect', '--under', '3.1', '--test', 'a receipt comes out']);
  assert.match(unagreed, /^5 breaks criterion 1 of requirement 3, and waits in Ideas: requirement 3 is proposed, not agreed$/m);
  assert.equal(column(e, 5), 'ideas');
  e.older(['add', 'a cent lost on refunds', '--kind', 'defect', '--c', '[see] refunds exact', '--plain', 'Grosz ginie.']);
  assert.equal(column(e, 6), 'ideas', 'a defect under nothing agreed waits');

  e.ok(['add', '--under', '2.1', '--area', 'a', '--again', ...words]);
  const wt = wtOf(e.ok(['dispatch', '7']));
  const agent = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'totals match to two cents', '--again'], { cwd: wt });
  assert.match(agent, /^8 breaks criterion 1 of requirement 2, and waits in Ideas: w1, an agent of this board, filed it$/m);
  assert.equal(column(e, 8), 'ideas');

  const his = e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'totals match to three cents', '--again', ...words]);
  assert.match(his, /^9 breaks criterion 1 of requirement 2, and is in ready: the owner's words took it in$/m);
  assert.doesNotMatch(his, /waits in Ideas/);
  assert.equal(column(e, 9), 'ready');

  assert.match(e.run(['add', 'a task', '--under', '2.1', '--c', '[see] x', '--plain', 'x']).all, /a card that changes the product holds no text of its own: .*; this one gives a title, a plain line and criteria beside what it names; nothing is recorded/);
  assert.match(e.run(['add', '--kind', 'defect', '--under', '2.4', '--test', 'x']).all, /requirement 2 has criteria 1 to 1, got 4; nothing is recorded/);
}));

test('a decision of the owner with scope reviewer that names an aspect reaches the reviewer brief, and a decision of his whose --accepts selects the reviewer\'s remarks lets them into Ready by themselves', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', ...words]);
  e.ok(['add', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--class', 'critical', '--plain', 'Totals add up.', ...words]);
  e.ok(['decide', 'reviewers also look at speed: an invoice page opens within a second', '--scope', 'reviewer', '--words', 'recenzenci patrzą na wydajność: strona faktury otwiera się w sekundę']);
  assert.match(e.run(['decide', 'x', '--scope', 'all', '--accepts', 'from:reviews', '--words', 'w']).all, /selector from:reviews means nothing: use kind:, area:, tag:, by:, class:, ref:, from:remark or from:review/);
  e.ok(['decide', 'what reviewers say about speed goes into work', '--scope', 'all', '--accepts', 'from:review', '--words', 'uwagi recenzentów o wydajności wchodzą do pracy']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'x\n', 'Totals add up');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'totals.txt'], { cwd: wt });
  const code = codeOf(e.ok(['review', 'B1']));
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^- D1 \(owner: "recenzenci patrzą na wydajność: strona faktury otwiera się w sekundę"\): reviewers also look at speed: an invoice page opens within a second$/m);
  assert.match(brief, /^4\. A finding blocks only when it breaks a test, a boundary or a criterion listed here, a real user hits it, and a result or a command that fails now shows it\./m);
  assert.match(brief, /"breaks": \{"card": <n>, "quote": "…"\} for a criterion, \{"requirement": <n>, "quote": "…"\}, \{"owner": "D<n>", "quote": "…"\} or \{"test": "<name>"\}; if it breaks nothing written/);
  inbox(e, 'V1', { covered: 'all', findings: [{ title: 'the invoice page takes three seconds', plain: 'An invoice opens slowly.', why: 'a long invoice', blocks: false, about: 1, kind: 'defect', done: ['[see] it opens within a second'], breaks: { owner: 'D1', quote: 'strona faktury otwiera się w sekundę' } }] });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1 · 1 card filed \(2\)$/m);
  assert.equal(column(e, 2), 'ready', 'his rule lets the reviewer\'s remark in');
  assert.match(e.ok(['show', '2']), /^accepted: decision \(r1\)$/m);
  assert.equal(e.events().find((x) => x.do === 'card.add' && x.no === 2).let_in, e.events().filter((x) => x.do === 'decision')[1].id);
}));
