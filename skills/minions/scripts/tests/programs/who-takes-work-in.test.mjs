import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, script } from '../board.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';

const findings = (e) => e.json(['list', 'findings']).findings.map((c) => c.no);
const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);

test('an entry of a worker\'s report adds only to a finding or a proposal: one naming an accepted card is refused with its reason', withEnv({}, (e) => {
  e.board('g');
  const totals = e.leaf('the totals add up', '[see] ok');
  const off = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${totals}.1`, '--test', 'the total is off by a cent', '--by', 'w9']));
  const accepted = e.card('an accepted task', '[see] ok', ['--words', 'w']);
  const tried = e.card('try the invoice screens', '[see] tried', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(tried)]));
  commitFile(wt, 'tried.txt', 'tried\n', '3: tried');
  const entry = (adds) => JSON.stringify({ cards: { [tried]: { state: 'done', proof: 'tried.txt' } }, found: [{ beyond: true, plain: PLAIN, title: 'off by a cent on long invoices', why: 'twelve lines or more', adds_to: adds }] });
  const refused = e.run(['report', 'B1', '-'], { cwd: wt, input: entry(accepted) });
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, new RegExp(`found entry 1: card ${accepted} is accepted work: what is added to it would join that work with nobody taking it in, so adds_to names only a finding or a proposal; file the entry on its own`));
  assert.equal((e.json(['show', String(accepted)]).findings ?? []).length, 0);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: entry(off) }), new RegExp(`^added to ${off}: off by a cent on long invoices$`, 'm'));
}));

test('a rule\'s by: selector matches only an agent the tool raised: a card filed with --by r9 by a caller the tool did not raise as r9 is not matched, one filed by a raised reviewer is', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['decide', 'what reviewers find goes into work', '--scope', 'all', '--accepts', 'by:r* kind:defect', '--words', 'let them in']);
  const made = e.card('invoice totals', '[see] the total adds up every line', ['--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', String(made)]));
  const leaf = made - 1;
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];

  const named = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'a total drops its last line', '--by', 'r9', '--again']));
  assert.equal(e.json(['show', String(named)]).column, 'ideas', 'r9 is a name the caller gave itself: no rule matches it');
  assert.ok(findings(e).includes(named));
  const posing = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'a total rounds the wrong way', '--by', 'r1', '--again']));
  assert.equal(e.json(['show', String(posing)]).column, 'ideas', 'a caller outside the reviewer\'s checkout that names itself r1 is not r1');

  const v = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ covered: 'all', findings: [{ title: 'a total skips a discount', plain: PLAIN, kind: 'defect', difficulty: 'ordinary', blocks: false, breaks: { requirement: leaf, quote: 'adds up every line' }, test: 'a total skips a discount' }] }) });
  assert.equal(v.code, 0, v.all);
  const raised = e.json(['list', 'cards']).cards.find((c) => c.title.includes('"a total skips a discount"'));
  assert.equal(raised.column, 'ready', 'the reviewer the tool raised as r1 is matched by the rule');
}));
