import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome; given names, it runs only those it has
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : c.o === 'skipped' ? '<skipped/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`);
}

function board(e, { only = true } = {}) {
  const cmd = suite(e);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  if (only) e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  return cmd;
}

const results = (e, lines, dir = e.dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');
const testRuns = (e) => e.events().filter((x) => x.do === 'run' && x.check === 'fast');

function cutAndFinish(e, req, card) {
  e.older(['add', `a card of requirement ${req}`, '--from', String(req), '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
}

test('a requirement names the tests of a check for a [run] criterion; naming them runs only those tests on the target', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'rounding passed', 'other failed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--c', '[run] the rounding test passes', '--words', 'agreed']);
  const out = e.ok(['probe', '1', '--test', 'tax', '--test', 'gone', '--criterion', '1']);
  assert.match(out, /^\[run\] 1 of requirement 1 is proven by the tests "tax", "gone" of fast: every one passed in a run of fast proves it, one failed makes it red$/m);
  assert.match(out, /^R1 on the target: its tests "tax", "gone" of fast: "gone" not listed in R1$/m);
  const ev = e.events().find((x) => x.do === 'criterion.tests');
  assert.deepEqual({ criterion: ev.criterion, check: ev.check, tests: ev.tests }, { criterion: 0, check: 'fast', tests: ['tax', 'gone'] });
  assert.deepEqual(testRuns(e).map((r) => r.asked), [['tax', 'gone']], 'only the named tests ran');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · .* · no test of its own: \[run\] 2$/m, 'a criterion that names tests has a test of its own');
  assert.deepEqual(e.json(['show', '1']).delivery.tests[0].named, { check: 'fast', tests: ['tax', 'gone'], run: 'R1', commit: testRuns(e)[0].commit ?? e.json(['show', 'R1']).commit, verdict: 'unproven', outcomes: [{ name: 'tax', outcome: 'passed' }, { name: 'gone', outcome: 'missing' }] });

  const again = e.ok(['probe', '1', '--test', 'tax', '--criterion', '1']);
  assert.match(again, /^R2 on the target: its tests "tax" of fast passed in R2$/m, 'naming again replaces the names');
  assert.equal(e.json(['show', '1']).delivery.tests[0].named.tests.length, 1);
}));

test('a whole run settles a criterion that names tests and starts nothing more: all passed proves it, a failed one makes it red, one not listed or skipped leaves it not proven', withEnv({}, (e) => {
  board(e);
  results(e, ['tax failed', 'wide skipped', 'other failed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'tax', '--test', 'wide', '--test', 'gone']);
  cutAndFinish(e, 1, 2);
  const before = testRuns(e).length;
  e.run(['run', 'fast']);
  assert.equal(testRuns(e).length, before + 1, 'the whole run is the only run: nothing more starts for the named tests');
  const no = testRuns(e).at(-1).no;
  let show = e.ok(['show', '1']);
  assert.match(show, new RegExp(`^ {2}1\\. failed: \\[run\\] the tax tests pass: its tests "tax", "wide", "gone" of fast: "tax" failed, "gone" not listed, "wide" skipped in R${no} on the target at [0-9a-f]{7}$`, 'm'));
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.equal(e.json(['show', '1']).delivery.tests[0].named.verdict, 'red');

  results(e, ['tax passed', 'wide skipped', 'gone passed', 'other failed']);
  e.run(['run', 'fast']);
  assert.match(e.ok(['show', '1']), /^ {2}1\. pending: \[run\] the tax tests pass: its tests "tax", "wide", "gone" of fast: "wide" skipped in R\d+ on the target at [0-9a-f]{7}$/m, 'a skipped test leaves it not proven');
  assert.equal(e.json(['show', '1']).column, 'agreed');

  results(e, ['tax passed', 'wide passed', 'gone passed', 'other failed']);
  const red = e.run(['run', 'fast']);
  assert.equal(red.code, 1, 'the suite fails on another test');
  show = e.ok(['show', '1']);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: its tests "tax", "wide", "gone" of fast passed in R\d+ on the target at [0-9a-f]{7}$/m);
  assert.equal(e.json(['show', '1']).column, 'delivered', 'its named tests passed in a run whose suite failed elsewhere');
  assert.doesNotMatch(show, /no test of its own/);
  assert.match(e.ok(['requirements']), /^1 · invoices show the tax · requirement, delivered on .*$/m);
  assert.doesNotMatch(e.ok(['requirements']), /no test of its own/);
}));

test('a check with no command for chosen tests runs nothing when tests are named: the criterion waits for its next whole run', withEnv({}, (e) => {
  board(e, { only: false });
  results(e, ['tax passed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  const out = e.ok(['probe', '1', '--test', 'tax']);
  assert.match(out, /^nothing runs now: check fast has no command for chosen tests \(checks\.fast\.only\): \[run\] 1 of requirement 1 waits for its next whole run$/m);
  assert.equal(testRuns(e).length, 0);
  assert.match(e.ok(['show', '1']), /^ {2}1\. pending: \[run\] the tax test passes: its tests "tax" of fast: no run of fast has listed them yet$/m);
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
}));

test('naming tests is refused for a check that reads no outcomes, a check the criterion does not ask for, a criterion that is not [run], and together with a command', withEnv({}, (e) => {
  const cmd = suite(e);
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${cmd}`, '--check', `slow=${cmd}`]);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run:fast] the tax test passes', '--c', '[see] it reads well', '--words', 'agreed']);
  const blind = e.run(['probe', '1', '--test', 'tax']);
  assert.notEqual(blind.code, 0);
  assert.match(blind.err, /check fast names no way to read the outcome of each test \(checks\.fast\.outcomes\): no run of it could say whether these tests passed; nothing is recorded/);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.slow.outcomes', 'junit out/junit.xml', '--words', 'w']);
  assert.match(e.run(['probe', '1', '--test', 'tax', '--check', 'slow']).err, /\[run\] 1 of requirement 1 asks for check fast: its tests are tests of fast, not of slow; nothing is recorded/);
  assert.match(e.run(['probe', '1', '--test', 'tax', '--criterion', '2']).err, /criterion 2 of requirement 1 is no \[run\] criterion: its \[run\] criteria are 1; nothing is recorded/);
  assert.match(e.run(['probe', '1', 'node -e 0', '--test', 'tax']).err, /a test of a criterion is a command or the names of tests of a check, not both/);
  assert.equal(e.events().filter((x) => x.do === 'criterion.tests').length, 0);
}));

test('a requirement may name the result of the check itself on one criterion and a test of it on another', withEnv({}, (e) => {
  board(e);
  results(e, ['rounding passed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--c', '[run] the rounding test passes', '--words', 'agreed']);
  assert.match(e.ok(['probe', '1', '--test', 'fast', '--criterion', '1']), /^\[run\] 1 of requirement 1 is proven by the result of check fast itself: a whole run of it that ends green proves it, a red one makes it red$/m);
  e.ok(['probe', '1', '--test', 'rounding']);
  assert.equal(e.events().filter((x) => x.do === 'criterion.tests').at(-1).criterion, 1, 'left out, --criterion takes the one without a test');
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  const show = e.json(['show', '1']);
  assert.equal(show.column, 'delivered');
  assert.deepEqual(show.delivery.tests.map((t) => [t.tests, t.named?.tests ?? null, t.proven]), [[[], ['fast'], true], [[], ['rounding'], true]]);
}));

function cardBoard(e, { landCheck = 'fast' } = {}) {
  const cmd = suite(e);
  const checks = landCheck === 'fast' ? ['--check', `fast=${cmd}`] : ['--check', `${landCheck}=node -e 0`, '--check', `fast=${cmd}`];
  e.ok(['init', 'g', '--words', 'go', ...checks]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

test("a card's [run] criterion names its tests: the report runs only them in the batch's checkout and sends the batch back when one fails; the landing's whole run settles them", withEnv({}, (e) => {
  cardBoard(e);
  e.ok(['add', 'pin a card', '--c', '[run:fast] the pin test passes', '--area', 'a', '--words', 'w']);
  assert.match(e.ok(['probe', '1', '--test', 'pin']), /^nothing runs now: card 1 is not built yet; its tests run when it is reported or lands$/m);
  assert.equal(testRuns(e).length, 0);
  const wt = wtOf(e.ok(['dispatch', '1']));
  results(e, ['pin failed', 'drag passed'], wt);
  const back = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(back.out, /^B1 back to you: the named tests of \[run\] 1 of card 1 fail: "pin" \(R\d+\)$/m);
  assert.deepEqual(testRuns(e).map((r) => [r.asked, r.where, r.batch != null]), [[['pin'], 'batch', true]], 'only the named test ran, in the batch');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^- the named tests of \[run\] 1 of card 1 fail: "pin" \(R\d+\): make them pass on your branch, commit, report again/m);

  results(e, ['pin passed', 'drag passed'], wt);
  const reported = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(reported, /^\[run\] 1 of card 1: its tests "pin" of fast passed in R\d+$/m);
  assert.equal(e.json(['show', '1']).column, 'doing');
  const landed = e.ok(['land', 'B1']);
  assert.match(landed, /landed/);
  const whole = testRuns(e).at(-1);
  assert.equal(whole.asked, undefined, "the landing's run of the whole check settles them, and nothing more starts");
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['show', '1']), new RegExp(`^ {2}1\\. seen: \\[run:fast\\] the pin test passes: its tests "pin" of fast passed in R${whole.no} at [0-9a-f]{7}$`, 'm'));
}));

test('a landing whose own check is another runs only the named tests of the cards it carries, and a card whose test is a command works as before', withEnv({}, (e) => {
  cardBoard(e, { landCheck: 'land' });
  e.ok(['add', 'pin a card', '--c', '[run:fast] the pin test passes', '--c', '[run] it builds', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', '--test', 'pin', '--criterion', '1']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  results(e, ['pin passed', 'drag failed'], wt);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const before = testRuns(e).length;
  e.ok(['land', 'B1']);
  const runs = testRuns(e).slice(before);
  assert.deepEqual(runs.map((r) => [r.asked, r.where]), [[['pin'], 'landing']], 'only the named test ran at the landing');
  const show = e.ok(['show', '1']);
  assert.match(show, /^ {2}1\. seen: \[run:fast\] the pin test passes: its tests "pin" of fast passed in R\d+ at [0-9a-f]{7}$/m);
  assert.match(show, /^ {2}2\. seen: \[run\] it builds: R\d+ land green at [0-9a-f]{7}$/m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a landing leaves a delivered requirement whose criterion names tests delivered with no mark to prove again, and the release gate reads its check run at the tip and holds for a failed named test', withEnv({}, (e) => {
  cardBoard(e, { landCheck: 'land' });
  results(e, ['tax passed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['probe', '1', '--test', 'tax', '--check', 'fast']);
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['add', 'the footer', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'footer.txt', 'f\n', '3: footer');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.doesNotMatch(e.ok(['land', 'B1']), /re-prove/);
  assert.equal('reprove' in e.json(['show', '1']).delivery, false);
  assert.doesNotMatch(e.ok(['owner']), /re-prove/);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  results(e, ['tax failed']);
  const gate = e.run(['gate']);
  assert.match(gate.out, /^no longer proven at [0-9a-f]{7}: 1, a test or check of their own red there$/m);
  assert.match(gate.out, /^ {4}criterion 1 "the tax test passes" · lacks the proof: its result fails on the target$/m);
  assert.match(gate.out, /^not ready: .*1 requirement built and not proven/m);
  assert.match(gate.out, /^ {2}1 · invoices show the tax · \[run\] 1: "tax" failed \(R\d+\)$/m, 'the release gate settles it from its own run of the check');
}));

// requirement 2 under requirement 1, delivered by its named test "tax"
function deliveredByName(e) {
  board(e);
  results(e, ['tax passed']);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['probe', '2', '--test', 'tax']);
  cutAndFinish(e, 2, 3);
  e.run(['run', 'fast']);
  assert.equal(e.json(['show', '2']).column, 'delivered');
}

const wallRow = (e, no) => Object.values(e.json(['board']).wall.places).flatMap((p) => p.reqs ?? []).find((q) => q.no === no);

test('a delivered requirement whose named test a later run on the target lists as failed or not at all reads in force, not met in show, list, the tree, the board\'s data and the wall alike', withEnv({}, (e) => {
  deliveredByName(e);
  const reads = (outcome, word) => {
    const no = testRuns(e).at(-1).no;
    const text = `in force, not met: \\[run\\] 1: "tax" ${word} in R${no} at [0-9a-f]{7}`;
    const shown = e.json(['show', '2']);
    assert.equal(shown.column, 'agreed', 'an older green run no longer keeps it delivered');
    assert.deepEqual(shown.delivery.notMet.map((x) => [x.criterion, x.run, x.tests]), [[1, `R${no}`, [{ name: 'tax', outcome }]]]);
    assert.match(e.ok(['show', '2']), new RegExp(`^requirement: agreed · ${text} · `, 'm'));
    assert.match(e.ok(['list']), new RegExp(`^2 · invoices show the tax .* · agreed: ${text} · `, 'm'));
    assert.match(e.ok(['requirements']), new RegExp(`^ {2}2 · invoices show the tax · requirement, ${text}$`, 'm'));
    const row = wallRow(e, 2);
    assert.equal(row.delivered, false);
    assert.equal(row.proof, 'notMet');
    assert.deepEqual(row.notMet, shown.delivery.notMet);
    assert.deepEqual(e.json(['board']).wall.cards['2'].notMet, shown.delivery.notMet, "the requirement's sheet on the page reads the same");
  };
  results(e, ['tax failed']);
  e.run(['run', 'fast']);
  reads('failed', 'failed');
  results(e, ['other passed']);
  e.run(['run', 'fast']);
  reads('missing', 'gone');
}));

test('a requirement in force and not met reads delivered again everywhere once a later run on the target lists its named test as passed', withEnv({}, (e) => {
  deliveredByName(e);
  results(e, ['tax failed']);
  e.run(['run', 'fast']);
  assert.equal(e.json(['show', '2']).column, 'agreed');
  results(e, ['tax passed']);
  e.run(['run', 'fast']);
  const back = e.json(['show', '2']);
  assert.equal(back.column, 'delivered', 'a later run that lists it as passed delivers it again, with no command by hand');
  assert.equal(back.delivery.notMet, null);
  assert.equal(wallRow(e, 2).notMet, null);
  assert.equal(wallRow(e, 2).delivered, true);
  assert.equal(e.json(['board']).wall.cards['2'].notMet, null);
  assert.match(e.ok(['show', '2']), /^requirement: delivered · its own criteria proven on the target on /m);
  assert.match(e.ok(['requirements']), /^ {2}2 · invoices show the tax · requirement, delivered on /m);
}));

test('a batch sent back for its named tests says which tests failed, and counts as a red landing in health and stats', withEnv({}, (e) => {
  cardBoard(e);
  e.ok(['add', 'pin a card', '--c', '[run:fast] the pin test passes', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', '--test', 'pin']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  results(e, ['pin failed'], wt);
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  const why = 'the named tests of \\[run\\] 1 of card 1 fail: "pin" \\(R\\d+\\)';
  assert.match(e.ok(['next']), new RegExp(`B1 came back: ${why}`));
  assert.doesNotMatch(e.ok(['next']), /came back: tests/);
  assert.equal(e.json(['health']).landings.value, 1);
  assert.match(e.json(['health']).landings.detail, /^red 0, tests 1, /);
  assert.deepEqual(e.json(['health', 'landings']).items.map((x) => [x.label, x.kind]), [['B1', 'tests']]);
  assert.equal(e.json(['stats']).landings.tests, 1);
}));
