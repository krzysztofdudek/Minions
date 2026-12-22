import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, codeOf } from './helpers.mjs';

const reasonsOf = (out) => out.match(/^not ready: (.*)$/m)?.[1] ?? '';
const idOf = (e, title) => e.events().find((x) => x.do === 'card.add' && x.title === title).id;

function landCard(e, no, file, wt = wtOf(e.ok(['dispatch', String(no)]))) {
  commitFile(wt, file, `${no}\n`, `work of ${file}`);
  const batch = e.json(['show', String(no)]).batch;
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  return { batch, out: e.ok(['land', batch]) };
}

// the writer's file of the record, rewritten in place: the board reads a changed file again whole
function rewriteRecord(e, change) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    fs.writeFileSync(file, lines.map((l) => (l ? JSON.stringify(change(JSON.parse(l))) : l)).join('\n'));
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  }
}

function deliveredBoard(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  landCard(e, 2, 'tax.txt');
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['add', 'the tax rounding', '--c', '[see] ok', '--words', 'w']);
}

const FORMER = [
  ['the gate is ready with work landed with no requirement behind it on the board, and prints a line for it', (e) => {
    e.ok(['set', 'land.auto', 'false', '--words', 'w']);
    e.ok(['set', 'intake', 'open', '--words', 'w']);
    e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Every page has a footer.']);
    // handed out before the board traced its work: a card with no requirement behind it goes out to nobody once it does, and one in work finishes as it is
    const wt = wtOf(e.ok(['dispatch', '1']));
    tree(e);
    e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'w']);
    e.ok(['engine', 'on', '--words', 'w']);
    e.ok(['engine', 'off', '--words', 'w']);
    landCard(e, 1, 'footer.txt', wt);
    e.ok(['see', '1', '--note', 'looked', '--by', 'tester']);
    const debt = e.ok(['review', '--debt']);
    const label = debt.match(/^(V\d+) open/m)[1];
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify({ covered: 'all', not_covered: 'none', findings: [] }));
    e.ok(['verdict', label, '--code', codeOf(debt)]);
  }, /^landed with no requirement behind it, holding nothing: 1 \(the footer\)$/m],
];

for (const [name, make, line] of FORMER) {
  test(name, withEnv({}, (e) => {
    e.ok(['init', 'g', '--words', 'go']);
    make(e);
    const gate = e.run(['gate']);
    assert.equal(gate.code, 0, gate.all);
    assert.match(gate.all, line);
    assert.match(gate.all, /^ready$/m);
  }));
}

test('a record with re-prove marks from before loads clean, and the gate gives no reason for them', withEnv({}, (e) => {
  deliveredBoard(e);
  landCard(e, 3, 'tax.txt');
  const req = idOf(e, 'invoices show the tax');
  rewriteRecord(e, (x) => (x.do === 'batch.land' ? { ...x, reprove: [{ card: req, files: ['tax.txt'] }] } : x));
  assert.equal(e.events().filter((x) => x.do === 'batch.land').at(-1).reprove.length, 1, 'the record holds an old mark');
  const one = e.json(['show', '1']);
  assert.equal(one.column, 'delivered');
  assert.equal('reprove' in one.delivery, false, 'an old mark shows nowhere');
  const gate = e.run(['gate']);
  assert.doesNotMatch(gate.all, /re-prove/);
  assert.doesNotMatch(reasonsOf(gate.all), /requirement/);
}));

test('on a board that traces its work, a defect naming the card that caused it is backed, handed out and lands', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const req = tree(e);
  e.older(['add', 'the tax line', '--from', String(req), '--c', '[see] ok', '--words', 'w']);
  landCard(e, 3, 'tax.txt');
  assert.equal(e.json(['trace']).state, 'on');
  e.older(['add', 'the total drops the tax', '--kind', 'defect', '--caused-by', '3', '--c', '[see] the total holds the tax', '--plain', 'The invoice total leaves the tax out.']);
  e.ok(['accept', '4', '--note', 'it breaks the tax line', '--line', 'The total drops the tax.']);
  assert.equal(e.json(['show', '4']).column, 'ready');
  const { out } = landCard(e, 4, 'total.txt');
  assert.match(out, /landed/);
  assert.equal(e.json(['show', '4']).column, 'checking');
  assert.match(e.ok(['requirements']), /^worked with no requirement behind them: 0 cards$/m);
}));

test('requirements counts the cards worked with no requirement behind them', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'intake', 'open', '--words', 'w']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--plain', 'Every page has a footer.']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  // handed out before the board traced its work: a card with no requirement behind it goes out to nobody once it does, and one in work finishes as it is
  const wt = wtOf(e.ok(['dispatch', '1']));
  tree(e);
  assert.equal(e.json(['trace']).state, 'on');
  landCard(e, 1, 'footer.txt', wt);
  assert.match(e.ok(['requirements']), /^worked with no requirement behind them: 1 card \(1\)$/m);
  assert.deepEqual(e.json(['requirements']).worked_unbacked, [1]);
}));


// a tree: the shop on top, and the invoices under it
function tree(e) {
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'agreed']);
  const top = e.json(['list', 'cards']).cards.at(-1).no;
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', String(top), '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  return e.json(['list', 'cards']).cards.at(-1).no;
}

