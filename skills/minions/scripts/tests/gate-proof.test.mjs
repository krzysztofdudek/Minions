import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, probeScript, commitFile, wtOf, parts, codeOf, beforeTracing } from './helpers.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + all.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = all.some((c) => c.o === 'failed') ? 1 : 0;
`);
}

const results = (lines, dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');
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
  beforeTracing(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  landCard(e, 2, 'tax.txt');
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['add', 'the tax rounding', '--c', '[see] ok', '--words', 'w']);
}

test('a landing on a place of a delivered requirement leaves no mark on it', withEnv({}, (e) => {
  deliveredBoard(e);
  const { out } = landCard(e, 3, 'tax.txt');
  assert.doesNotMatch(out, /re-prove/);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').some((x) => 'reprove' in x), false, 'no landing writes a mark');
  const node = e.json(['requirements']).tree.find((n) => n.card === 1);
  assert.equal('reprove' in node.delivery, false, 'a delivery carries no re-prove mark at all');
  assert.equal(node.column, 'delivered');
  assert.doesNotMatch(e.run(['gate']).all, /re-prove/);
}));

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

// each row leaves one of the gate's former reasons on the board: the gate says ready and prints a line for it
const FORMER = [
  ['the gate is ready with a requirement not delivered on the board, and prints a line for it', (e) => {
    e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  }, /^not delivered, holding nothing: 1 requirement$/m],
  ['the gate is ready with entries not in the tree on the board, and prints a line for it', (e) => {
    e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
    commitFile(e.dir, 'loose.txt', 'x\n', 'a file no requirement claims');
  }, /^not in the tree at [0-9a-f]{7}: .*[1-9]\d* files? no requirement claims/m],
  ['the gate is ready with a question that blocks no card on the board, and prints a line for it', (e) => {
    e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'blue' })]);
  }, /^questions that block no card, holding nothing: Q1$/m],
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
    beforeTracing(e);
    make(e);
    const gate = e.run(['gate']);
    assert.equal(gate.code, 0, gate.all);
    assert.match(gate.all, line);
    assert.match(gate.all, /^ready$/m);
  }));
}

test('the gate holds on a question that blocks an open card', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['ask', 'which size?', ...parts({ blocks: '1' })]);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1);
  assert.match(reasonsOf(gate.all), /1 open question blocking a card/);
}));

test("a card's named test passing in a run where another test failed closes its criterion; its own test failing does not", withEnv({}, (e) => {
  const cmd = suite(e);
  e.ok(['init', 'g', '--words', 'go', '--check', 'land=node -e 0', '--check', `fast=${cmd}`]);
  beforeTracing(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  for (const [no, own] of [[1, 'passed'], [2, 'failed']]) {
    e.ok(['add', `card ${no}`, '--c', `[run:fast] the test t${no} passes`, '--area', `a${no}`, '--words', 'w']);
    e.ok(['probe', String(no), '--test', `t${no}`]);
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    commitFile(wt, `f${no}.txt`, 'x\n', `work ${no}`);
    const batch = e.json(['show', String(no)]).batch;
    e.ok(['report', batch, '--done', 'all'], { cwd: wt });
    e.ok(['land', batch]);
    results([`t${no} ${own}`, 'other failed'], e.dir);
    const run = e.run(['run', 'fast']);
    assert.notEqual(run.code, 0, 'the run is red: another test failed');
    assert.equal(e.json(['show', String(no)]).column, own === 'passed' ? 'done' : 'checking');
  }
}));

// a tree: the shop on top, and the invoices under it
function tree(e) {
  e.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.', '--words', 'agreed']);
  const top = e.json(['list', 'cards']).cards.at(-1).no;
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', String(top), '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  return e.json(['list', 'cards']).cards.at(-1).no;
}

test('on a board that traces its work, a defect naming the card that caused it is backed, handed out and lands', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const req = tree(e);
  e.ok(['add', 'the tax line', '--from', String(req), '--c', '[see] ok', '--words', 'w']);
  landCard(e, 3, 'tax.txt');
  assert.equal(e.json(['trace']).state, 'on');
  e.ok(['add', 'the total drops the tax', '--kind', 'defect', '--caused-by', '3', '--c', '[see] the total holds the tax', '--plain', 'The invoice total leaves the tax out.']);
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
  beforeTracing(e);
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

test('a landing that adds a test named on no criterion is not refused, and no event or take follows it', withEnv({}, (e) => {
  const cmd = suite(e);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  beforeTracing(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'tax', '--criterion', '1']);
  e.ok(['add', 'the footer', '--from', '1', '--c', '[see] the footer is there', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  fs.mkdirSync(path.join(wt, 'tests'), { recursive: true });
  // split, so a report of a branch that holds this file does not read the fixture's test as one of the suite
  commitFile(wt, 'tests/footer.test.mjs', 'test' + "('the footer shows', () => {});\n", 'a test of the footer');
  const batch = e.json(['show', '2']).batch;
  const before = e.events().length;
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  e.ok(['land', batch]);
  const after = e.events().slice(before);
  assert.deepEqual(after.filter((x) => x.do === 'outside.taken' || x.do === 'outside.take' || x.do === 'criterion.tests'), []);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').at(-1).served?.[idOf(e, 'the footer')]?.tests?.length ?? 0, 0);
}));

test('no command yields a standing probe: a probe of a done card is run by no gate or landing and holds nothing, and retiring it takes no words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  beforeTracing(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const probe = probeScript(e, 'reads.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('footer.txt') && !fs.existsSync('broken') ? 0 : 1);\n");
  e.ok(['add', 'the footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['probe', '1', probe]);
  landCard(e, 1, 'footer.txt');
  e.ok(['see', '1', '--note', 'looked', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal('standing' in e.json(['stats']).probes, false, 'no count of standing probes is kept');
  commitFile(e.dir, 'broken', 'x\n', 'break what the probe reads');
  const probeRuns = () => e.events().filter((x) => x.do === 'run' && x.probe).length;
  const runs = probeRuns();
  e.ok(['add', 'the header', '--c', '[see] ok', '--words', 'w']);
  const { out } = landCard(e, 2, 'header.txt');
  assert.match(out, /landed/);
  const gate = e.run(['gate']);
  assert.doesNotMatch(gate.all, /probe/i);
  assert.doesNotMatch(reasonsOf(gate.all), /probe/);
  assert.equal(probeRuns(), runs, 'neither the landing nor the gate ran the probe');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['probe', 'retire', 'P1', '--why', 'it guards nothing now']), /^P1 retired/m);
}));
