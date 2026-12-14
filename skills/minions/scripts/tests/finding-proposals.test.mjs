import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, probeScript } from './helpers.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;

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
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  return e.ok(['review', '--debt']);
}

const finding = (more) => ({ plain: PLAIN, title: 'long invoices drop their last line', why: 'twelve lines or more', blocks: false, about: 2, kind: 'defect', done: ['[see] every line is counted'], ...more });
const asked = (e) => e.json(['owner']);
const waitingNos = (o) => o.waiting.flatMap((x) => x.cards ?? []);
const leadNos = (o) => o.to_write_up.flatMap((x) => x.cards ?? []);

test("a reviewer's finding that names what it breaks, with a probe that fails now or without one, is a defect that waits on the list of findings, not for the lead or the owner", withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { covered: 'all', findings: [
    finding({ probe: fail, breaks: { card: 2, quote: 'adds up every line' } }),
    finding({ title: 'a rounding cent', breaks: { requirement: 1, quote: 'its total is the sum of its lines' } }),
  ] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /2 cards filed \(3 4\)/);
  const three = e.json(['show', '3']);
  assert.equal(three.column, 'ideas', 'named and shown by a failing probe, it is still a finding');
  assert.equal(three.kind, 'defect');
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 1);
  assert.equal(col(e, 4), 'ideas', 'named, but no command shows it: it waits too');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [3, 4]);
  const o = asked(e);
  assert.ok(![3, 4].some((n) => waitingNos(o).includes(n) || leadNos(o).includes(n)), 'neither the owner\'s list nor the lead\'s holds them');
}));

test('a beyond finding is no requirement: it becomes a task under its branch on the list of findings, and starts no work and no question', withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { covered: 'all', findings: [finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement', probe: fail })] });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(out, /^V1 findings: 1 batch leaves the debt · 1 card filed \(3\)$/m);
  assert.doesNotMatch(out, /proposed as a requirement/);
  const three = e.json(['show', '3']);
  assert.equal(three.kind, 'task', 'an agent files no requirement');
  assert.equal(three.column, 'ideas');
  assert.equal(three.beyond, true);
  assert.deepEqual(three.links.from, [1]);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0, 'a finding beyond what is written carries no probe: it is no work');
  assert.ok(!e.events().some((x) => x.do === 'question'));
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(3), 'not a question to the owner');
  assert.ok(!leadNos(o).includes(3), 'no call of the lead');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [3]);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · /m);
  assert.match(e.ok(['show', '3']), /^beyond: it breaks nothing written$/m);
}));

test('a found entry of a worker follows the same rule: named with a failing probe it waits on the list of findings, beyond it becomes a task there and no requirement; the brief says so', withEnv({}, (e) => {
  landedUnderRequirement(e);
  e.ok(['add', '--tag', 'feature:work', 'credit notes', '--from', '1', '--c', '[see] a credit note lowers the total', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  const brief = e.ok(['brief', 'B2'], { cwd: wt });
  assert.doesNotMatch(brief, /straight to Ready/);
  assert.match(brief, /^4\. Something outside your cards goes into `found`\. Do not fix it: it is not work, and waits on the list the owner reads at the release\. Each needs a \[run\] or \[see\] criterion\.$/m);
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [
    { title: 'a credit note on a paid invoice is lost', plain: PLAIN, kind: 'defect', probe: fail, breaks: { card: 3, quote: 'a credit note lowers the total' } },
    { criteria: ['[see] it is settled'], title: 'credit notes could be printed', plain: PLAIN, kind: 'requirement', beyond: true },
  ] }) });
  assert.doesNotMatch(out, /proposed as a requirement/);
  assert.match(out, /^filed 4 ideas \(waits for the owner: minions accept 4 --words "…"\) · 5 ideas \(waits for the owner: minions accept 5 --words "…"\)$/m);
  assert.equal(e.json(['show', '4']).kind, 'defect');
  assert.equal(e.json(['show', '5']).kind, 'task', 'an agent files no requirement');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no).filter((n) => n > 3), [4, 5]);
  assert.equal(col(e, 5), 'ideas');
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(5) && !leadNos(o).includes(5));
}));

test('a finding that argues with a written requirement is a task on the list of findings, no requirement, and starts no work', withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  inbox(e, 'V1', { covered: 'all', findings: [finding({ argues: { requirement: 1, quote: 'its total is the sum of its lines' }, breaks: { card: 2, quote: 'adds up every line' } })] });
  const r = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /it says both what it breaks and what it argues with: give one/);
  inbox(e, 'V1', { covered: 'all', findings: [finding({ title: 'a total should leave out the tax', argues: { requirement: 1, quote: 'its total is the sum of its lines' }, kind: 'requirement' })] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 findings: 1 batch leaves the debt · 1 card filed \(3\)$/m);
  const three = e.json(['show', '3']);
  assert.equal(three.kind, 'task', 'an agent files no requirement');
  assert.equal(three.column, 'ideas');
  assert.deepEqual(three.argues, { requirement: 1, quote: 'its total is the sum of its lines' });
  assert.match(e.ok(['show', '3']), /^argues with requirement 1: "its total is the sum of its lines"$/m);
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(3) && !leadNos(o).includes(3));
  assert.equal(col(e, 1), 'agreed', 'the requirement it argues with stands as it was');
}));

test('a task a finding beyond or against what is written filed waits on the list of findings and never on the list of the owner, also when it came back three times, goes against his words or stops work he ordered', withEnv({}, (e) => {
  const d1 = landedUnderRequirement(e);
  e.ok(['decide', 'a customer never pays more than the lines say', '--words', 'nikt nie płaci więcej niż wynika z pozycji', '--scope', 'all']);
  let open = d1;
  let k = 0;
  // each round reviews fresh landed work, so each finding comes from a review of its own
  const round = (findings) => {
    const d = open ?? (() => {
      k++;
      const no = Number(e.ok(['add', '--tag', 'feature:work', `piece ${k}`, '--from', '1', '--c', `[see] piece ${k} is there`, '--area', `p${k}`, '--words', 'w']).match(/^(\d+)\b/m)[1]);
      const out = e.ok(['dispatch', String(no)]);
      const wt = wtOf(out);
      commitFile(wt, `piece-${k}.txt`, 'x\n', `${no}: piece`);
      e.ok(['report', out.match(/^(B\d+) open/m)[1], '--done', 'all'], { cwd: wt });
      return e.ok(['review', '--debt']);
    })();
    open = null;
    const label = d.match(/^(V\d+) open/m)[1];
    inbox(e, label, { covered: 'all', findings });
    return e.ok(['verdict', label, '--code', codeOf(d)]);
  };
  const filedNo = (out) => Number(out.match(/^V\d+ findings: .* · 1 card filed \((\d+)\)$/m)[1]);
  const item = (no) => asked(e).waiting.find((x) => (x.cards ?? []).includes(no));

  const no = filedNo(round([finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement' })]));
  assert.equal(item(no), undefined, 'once: it stays on its branch');
  assert.match(round([finding({ title: 'Invoices could be sent by post!', beyond: true, kind: 'requirement' })]), new RegExp(`^added to ${no}: Invoices could be sent by post!$`, 'm'));
  assert.equal(item(no), undefined, 'twice: it still stays');
  assert.doesNotMatch(round([finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement' })]), /goes to the owner/);
  assert.equal(item(no), undefined, 'the third time it still waits on the list of findings');
  assert.equal(e.ok(['show', String(no)]).match(/^added by a finding of V\d+ /gm).length, 2, 'it came back twice and was added to the first each time');

  const against = filedNo(round([finding({ title: 'a fee on top of the lines', argues: { owner: 'D1', quote: 'nikt nie płaci więcej' }, kind: 'requirement' })]));
  assert.equal(item(against), undefined, 'one that goes against his words waits there too');

  const ordered = Number(e.ok(['add', '--tag', 'feature:work', 'statements', '--from', '1', '--c', '[see] a statement lists every invoice', '--area', 'c', '--words', 'w']).match(/^(\d+)\b/m)[1]);
  const stopping = filedNo(round([finding({ title: 'a statement needs a cut-off day', beyond: true, kind: 'requirement', stops: ordered })]));
  e.ok(['edit', String(ordered), '--plain', 'A customer gets one statement of every invoice.']);
  assert.equal(item(stopping), undefined, 'one that stops work he ordered waits there too');

  const quiet = filedNo(round([finding({ title: 'a second currency', beyond: true, kind: 'requirement' })]));
  assert.equal(item(quiet), undefined);
  for (const n of [no, against, stopping, quiet]) assert.ok(e.json(['list', 'findings']).findings.some((c) => c.no === n), `proposal ${n} is on the list of findings`);
  assert.ok(!e.events().some((x) => x.do === 'question'));
  for (const n of [no, against, stopping, quiet]) assert.equal(e.json(['show', String(n)]).kind, 'task', 'an agent files no requirement');
}));
