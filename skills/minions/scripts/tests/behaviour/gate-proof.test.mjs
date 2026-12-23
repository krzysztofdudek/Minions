import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, probeScript, commitFile, wtOf, parts, handedIn } from '../board.mjs';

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

function landCard(e, no, file, wt = wtOf(e.ok(['dispatch', String(no)]))) {
  commitFile(wt, file, `${no}\n`, `work of ${file}`);
  const batch = e.json(['show', String(no)]).batch;
  e.ok(['report', batch, '-'], { cwd: wt, input: handedIn(e.json(['show', batch]).cards) });
  return { batch, out: e.ok(['land', batch]) };
}

function deliveredBoard(e) {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  e.ok(['add', '--under', '2.1', '--words', 'w']);
  landCard(e, 3, 'tax.txt');
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '2', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
  e.ok(['add', '--under', '2.1', '--again', '--words', 'w']);
}

test('a landing on a place of a delivered requirement leaves no mark on it', withEnv({}, (e) => {
  deliveredBoard(e);
  const { out } = landCard(e, 4, 'tax.txt');
  assert.doesNotMatch(out, /re-prove/);
  assert.equal('reprove' in e.json(['show', e.json(['show', '4']).batch]).landed, false, 'no landing writes a mark');
  const node = e.json(['requirements']).tree[0].children.find((n) => n.card === 2);
  assert.equal('reprove' in node.delivery, false, 'a delivery carries no re-prove mark at all');
  assert.equal(node.column, 'delivered');
  assert.doesNotMatch(e.run(['gate']).all, /re-prove/);
}));

// each row leaves one of the gate's former reasons on the board: the gate says ready and prints a line for it
const FORMER = [
  ['the gate is ready with a requirement not delivered on the board, and prints a line for it', (e) => {
    e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Every invoice shows its tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  }, /^not delivered, holding nothing: 1 requirement$/m],
  ['the gate is ready with entries not in the tree on the board, and prints a line for it', (e) => {
    e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', 'Every invoice shows its tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
    commitFile(e.dir, 'loose.txt', 'x\n', 'a file no requirement claims');
  }, /^not in the tree at [0-9a-f]{7}: .*[1-9]\d* files? no requirement claims/m],
  ['the gate is ready with a question that blocks no card on the board, and prints a line for it', (e) => {
    e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'blue' })]);
  }, /^questions that block no card, holding nothing: Q1$/m],
];

for (const [name, make, line] of FORMER) {
  test(name, withEnv({}, (e) => {
    e.board('g');
    make(e);
    const gate = e.run(['gate']);
    assert.equal(gate.code, 0, gate.all);
    assert.match(gate.all, line);
    assert.match(gate.all, /^ready$/m);
  }));
}

test('the gate holds on a question that blocks an open card', withEnv({}, (e) => {
  e.board('g');
  const footer = e.card('the footer', '[see] ok');
  e.ok(['ask', 'which size?', ...parts({ blocks: String(footer) })]);
  const gate = e.run(['gate']);
  assert.equal(gate.code, 1);
  assert.match(reasonsOf(gate.all), /1 open question blocking a card/);
}));

test("a card's named test passing in a run where another test failed closes its criterion; its own test failing does not", withEnv({}, (e) => {
  const cmd = suite(e);
  e.board('g', ['--check', 'land=node -e 0', '--check', `fast=${cmd}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  for (const [no, own] of [[1, 'passed'], [2, 'failed']]) {
    const leaf = e.leaf(`card ${no}`, `[run:fast] the test t${no} passes`);
    e.ok(['probe', String(leaf), '--test', `t${no}`, '--criterion', '1']);
    const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--area', `a${no}`, '--words', 'w']).match(/^(\d+) /m)[1]);
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    commitFile(wt, `f${no}.txt`, 'x\n', `work ${no}`);
    const batch = e.json(['show', String(card)]).batch;
    e.ok(['report', batch, '-'], { cwd: wt, input: handedIn(e.json(['show', batch]).cards) });
    e.ok(['land', batch]);
    results([`t${no} ${own}`, 'other failed'], e.dir);
    const run = e.run(['run', 'fast']);
    assert.notEqual(run.code, 0, 'the run is red: another test failed');
    assert.equal(e.json(['show', String(card)]).column, own === 'passed' ? 'done' : 'checking');
  }
}));

test('a landing that adds a test named on no criterion is not refused, and no event or take follows it', withEnv({}, (e) => {
  const cmd = suite(e);
  e.board('g', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  e.leaf('invoices show the tax', ['[run] the tax test passes', '[see] the footer is there']);
  e.ok(['probe', '2', '--test', 'tax', '--criterion', '1']);
  e.ok(['add', '--under', '2.1', '--under', '2.2', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  fs.mkdirSync(path.join(wt, 'tests'), { recursive: true });
  // split, so a report of a branch that holds this file does not read the fixture's test as one of the suite
  commitFile(wt, 'tests/footer.test.mjs', 'test' + "('the footer shows', () => {});\n", 'a test of the footer');
  const batch = e.json(['show', '3']).batch;
  const named = e.json(['impact', '2']).asItIs.tests;
  const taken = e.json(['outside']).taken;
  e.ok(['report', batch, '-'], { cwd: wt, input: handedIn(e.json(['show', batch]).cards) });
  e.ok(['land', batch]);
  assert.deepEqual(e.json(['impact', '2']).asItIs.tests, named);
  assert.equal(e.json(['outside']).taken, taken, 'nothing was taken from the lists of what is outside the tree');
  assert.deepEqual(e.json(['show', batch]).landed.served['3'].tests.map((x) => x.tests), [['tax']], 'only the test named on the criterion the landing brings');
}));

test('no command yields a standing probe: a probe of a done card is run by no gate or landing and holds nothing, and retiring it takes no words', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const probe = probeScript(e, 'reads.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('footer.txt') && !fs.existsSync('broken') ? 0 : 1);\n");
  const leaf = e.leaf('the footer');
  const footer = Number(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--probe', probe, '--words', 'w']).match(/^(\d+) /m)[1]);
  landCard(e, footer, 'footer.txt');
  e.ok(['see', String(footer), '--note', 'looked', '--by', 'tester']);
  assert.equal(e.json(['show', String(footer)]).column, 'done');
  assert.equal('standing' in e.json(['stats']).probes, false, 'no count of standing probes is kept');
  commitFile(e.dir, 'broken', 'x\n', 'break what the probe reads');
  const probeRuns = () => e.json(['list', 'runs']).runs.filter((x) => x.probe).length;
  const runs = probeRuns();
  const header = e.card('the header');
  const { out } = landCard(e, header, 'header.txt');
  assert.match(out, /landed/);
  const gate = e.run(['gate']);
  assert.doesNotMatch(gate.all, /probe/i);
  assert.doesNotMatch(reasonsOf(gate.all), /probe/);
  assert.equal(probeRuns(), runs, 'neither the landing nor the gate ran the probe');
  assert.equal(e.json(['show', String(footer)]).column, 'done');
  assert.match(e.ok(['show', 'P1']), /the defect was shown by a command and is mended/);
  assert.match(e.run(['probe', 'retire', 'P1', '--why', 'it guards nothing now']).all, /P1 is retired already/);
}));
