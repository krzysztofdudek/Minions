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

test('a reviewer\'s finding that names what it breaks, with a probe that fails now, goes to Ready as a defect; named without one it waits for the lead', withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { covered: 'all', findings: [
    finding({ probe: fail, breaks: { card: 2, quote: 'adds up every line' } }),
    finding({ title: 'a rounding cent', breaks: { requirement: 1, quote: 'its total is the sum of its lines' } }),
  ] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /2 cards filed \(3 4\)/);
  const three = e.json(['show', '3']);
  assert.equal(three.column, 'ready', 'named and shown by a failing probe: a defect in Ready');
  assert.equal(three.kind, 'defect');
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 1);
  assert.equal(col(e, 4), 'ideas', 'named, but no command shows it: it waits');
  const stored = e.events().find((x) => x.do === 'review.verdict').findings;
  assert.equal(stored[0].waits, undefined);
  assert.equal(stored[1].waits, true);
  assert.ok(!waitingNos(asked(e)).includes(4), 'the lead decides the named one, not the owner');
}));

test('a beyond finding becomes a proposed requirement under its branch, counted there, and starts no work and no question', withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { covered: 'all', findings: [finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement', probe: fail })] });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(out, /^3 proposed as a requirement under requirement 1 \(1 proposal there\): no work and no question by itself$/m);
  const three = e.json(['show', '3']);
  assert.equal(three.kind, 'requirement');
  assert.equal(three.column, 'ideas');
  assert.equal(three.beyond, true);
  assert.deepEqual(three.links.from, [1]);
  assert.deepEqual(three.proposal, { times: 1, asks: [] });
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0, 'a proposal carries no probe: it is no work');
  assert.ok(!e.events().some((x) => x.do === 'question'));
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(3), 'not a question to the owner');
  assert.ok(!leadNos(o).includes(3), 'no call of the lead');
  assert.deepEqual(e.json(['show', '1']).proposed, [3]);
  assert.match(e.ok(['show', '1']), /^proposed under it: 1 proposal that findings left, no work until agreed: 3$/m);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · /m);
  assert.doesNotMatch(e.ok(['show', '1']), /^requirement: .*came from it: 2 /m, 'the proposal is not a card cut from it');
  assert.deepEqual(e.json(['show', 'tag:feature:work']).proposed, [3]);
  assert.match(e.ok(['show', '3']), /^proposal: a finding proposed it; no work and no question by itself: /m);
  assert.match(e.ok(['show', '3']), /^beyond: it breaks nothing written$/m);
}));

test('a worker\'s found entry follows the same rule: named with a failing probe goes to Ready, beyond becomes a proposed requirement; the brief says so', withEnv({}, (e) => {
  landedUnderRequirement(e);
  e.ok(['add', '--tag', 'feature:work', 'credit notes', '--from', '1', '--c', '[see] a credit note lowers the total', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  const brief = e.ok(['brief', 'B2'], { cwd: wt });
  assert.doesNotMatch(brief, /straight to Ready/);
  assert.match(brief, /^4\. Something outside your cards goes into `found`\. Do not fix it\. One that quotes what it "breaks", with a `probe` command that exits 1, goes to Ready; one "beyond" what is written, or that "argues" it is wrong, is a task \(or the "kind" you name\) that waits for a yes, never work by itself; anything else waits for the lead\. Each says how its fix is checked: "criteria" with a \[run\] or \[see\] line \(a failing probe does for one that breaks\)\.$/m);
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const out = e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: 'done' }, found: [
    { title: 'a credit note on a paid invoice is lost', plain: PLAIN, kind: 'defect', probe: fail, breaks: { card: 3, quote: 'a credit note lowers the total' } },
    { criteria: ['[see] it is settled'], title: 'credit notes could be printed', plain: PLAIN, kind: 'requirement', beyond: true },
  ] }) });
  assert.match(out, /^4 proposed as a requirement under requirement 1 \(1 proposal there\): no work and no question by itself$/m);
  assert.match(out, /^filed 5 ready \(defect from B2\)$/m);
  assert.equal(e.json(['show', '5']).kind, 'defect');
  assert.equal(e.json(['show', '4']).kind, 'requirement');
  assert.equal(col(e, 4), 'ideas');
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(4) && !leadNos(o).includes(4));
}));

test('a finding that argues with a written requirement is a proposal to change it and starts no work', withEnv({}, (e) => {
  const d = landedUnderRequirement(e);
  inbox(e, 'V1', { covered: 'all', findings: [finding({ argues: { requirement: 1, quote: 'its total is the sum of its lines' }, breaks: { card: 2, quote: 'adds up every line' } })] });
  const r = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /it says both what it breaks and what it argues with: give one/);
  inbox(e, 'V1', { covered: 'all', findings: [finding({ title: 'a total should leave out the tax', argues: { requirement: 1, quote: 'its total is the sum of its lines' }, kind: 'requirement' })] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^3 proposed as a requirement under requirement 1 \(1 proposal there\)/m);
  const three = e.json(['show', '3']);
  assert.equal(three.kind, 'requirement');
  assert.equal(three.column, 'ideas');
  assert.deepEqual(three.argues, { requirement: 1, quote: 'its total is the sum of its lines' });
  assert.match(e.ok(['show', '3']), /^argues with requirement 1: "its total is the sum of its lines"$/m);
  const o = asked(e);
  assert.ok(!waitingNos(o).includes(3) && !leadNos(o).includes(3));
  assert.equal(col(e, 1), 'agreed', 'the requirement it argues with stands as it was');
}));

test('a proposal reaches the owner only when ordered work cannot finish without it, when it came back three times, or when it goes against his words', withEnv({}, (e) => {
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
  const filedNo = (out) => Number(out.match(/^(\d+) proposed as a requirement/m)[1]);
  const item = (no) => asked(e).waiting.find((x) => (x.cards ?? []).includes(no));

  const no = filedNo(round([finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement' })]));
  assert.equal(item(no), undefined, 'once: it stays on its branch');
  assert.match(round([finding({ title: 'Invoices could be sent by post!', beyond: true, kind: 'requirement' })]), new RegExp(`it came back, added to proposal ${no} \\(2 times\\)`));
  assert.equal(item(no), undefined, 'twice: it still stays');
  assert.match(round([finding({ title: 'invoices could be sent by post', beyond: true, kind: 'requirement' })]), new RegExp(`proposal ${no} goes to the owner, since it came back 3 times`));
  assert.match(item(no).line, new RegExp(`^${no} · proposal, since it came back 3 times · `), 'the third time it reaches him');
  assert.match(e.ok(['show', String(no)]), /^proposal: a finding proposed it, and it came back 3 times; it waits on the owner, since it came back 3 times$/m);

  const against = filedNo(round([finding({ title: 'a fee on top of the lines', argues: { owner: 'D1', quote: 'nikt nie płaci więcej' }, kind: 'requirement' })]));
  assert.match(item(against).line, /proposal, since it goes against your words in D1/);
  assert.ok(item(against).told.includes('It goes against what you said: "nikt nie płaci więcej niż wynika z pozycji".'), 'his own words, not the label of his rule');
  assert.equal(item(against).name, String(against), 'a proposal is named by its card number, as an idea is');
  assert.deepEqual(item(against).say.map((s) => s.said), [`${against}: accept`, `${against}: put away`, `${against}: drop`]);
  assert.equal(item(against).say[0].means, 'it is agreed, and cards can be cut from it', 'accepting a proposed requirement agrees it');

  const ordered = Number(e.ok(['add', '--tag', 'feature:work', 'statements', '--from', '1', '--c', '[see] a statement lists every invoice', '--area', 'c', '--words', 'w']).match(/^(\d+)\b/m)[1]);
  const stopping = filedNo(round([finding({ title: 'a statement needs a cut-off day', beyond: true, kind: 'requirement', stops: ordered })]));
  assert.equal(item(stopping), undefined, 'the work it stops has no line for the owner, so he is not told of it yet');
  assert.ok(asked(e).to_write_up.some((x) => x.kind === 'plain' && x.cards.includes(ordered)), 'the lead is asked to write that line');
  e.ok(['edit', String(ordered), '--plain', 'A customer gets one statement of every invoice.']);
  assert.match(item(stopping).line, new RegExp(`proposal, since work you ordered cannot be finished without deciding it: card ${ordered}`));
  assert.match(item(stopping).told.join(' '), /^A proposed requirement, not agreed yet: Invoices would show a wrong total, so a customer pays too much\. Work you ordered cannot be finished until it is decided: A customer gets one statement of every invoice\./);
  e.ok(['drop', String(ordered), '--why', 'not now', '--words', 'nie teraz']);
  assert.equal(item(stopping), undefined, 'once that work is gone, nothing waits on it');

  const quiet = filedNo(round([finding({ title: 'a second currency', beyond: true, kind: 'requirement' })]));
  assert.equal(item(quiet), undefined, 'none of the three: it never reaches him');
  assert.ok(!e.events().some((x) => x.do === 'question'));
}));
