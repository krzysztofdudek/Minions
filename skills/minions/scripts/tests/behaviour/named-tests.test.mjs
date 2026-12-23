import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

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
  e.board('g', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  if (only) e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  return cmd;
}

const results = (e, lines, dir = e.dir) => commitFile(dir, 'results.txt', `${lines.join('\n')}\n`, 'results');
const testRuns = (e) => e.state().record.filter((x) => x.do === 'run' && x.check === 'fast');

function cutAndFinish(e, req, criteria = 1) {
  const under = Array.from({ length: criteria }, (_, i) => ['--under', `${req}.${i + 1}`]).flat();
  const card = e.ok(['add', ...under, '--words', 'w']).match(/^(\d+) /m)[1];
  e.ok(['done', card, '--note', 'built']);
  e.ok(['see', card, '--note', 'looked', '--by', 'tester']);
}

test('a requirement names the tests of a check for a [run] criterion; naming them runs only those tests on the target', withEnv({}, (e) => {
  board(e);
  results(e, ['tax passed', 'rounding passed', 'other failed']);
  const req = e.leaf('invoices show the tax', ['[run] the tax tests pass', '[run] the rounding test passes'], ['--words', 'agreed']);
  const out = e.ok(['probe', String(req), '--test', 'tax', '--test', 'gone', '--criterion', '1']);
  assert.match(out, new RegExp(`^\\[run\\] 1 of requirement ${req} is proven by the tests "tax", "gone" of fast: every one passed in a run of fast proves it, one failed makes it red$`, 'm'));
  assert.match(out, /^R1 on the target: its tests "tax", "gone" of fast: "gone" not listed in R1$/m);
  const ev = e.state().record.find((x) => x.do === 'criterion.tests');
  assert.deepEqual({ criterion: ev.criterion, check: ev.check, tests: ev.tests }, { criterion: 0, check: 'fast', tests: ['tax', 'gone'] });
  assert.deepEqual(testRuns(e).map((r) => r.asked), [['tax', 'gone']], 'only the named tests ran');
  assert.match(e.ok(['show', String(req)]), /^requirement: agreed · .* · no test of its own: \[run\] 2$/m, 'a criterion that names tests has a test of its own');
  assert.deepEqual(e.json(['show', String(req)]).delivery.tests[0].named, { check: 'fast', tests: ['tax', 'gone'], run: 'R1', commit: testRuns(e)[0].commit ?? e.json(['show', 'R1']).commit, verdict: 'unproven', outcomes: [{ name: 'tax', outcome: 'passed' }, { name: 'gone', outcome: 'missing' }] });

  const again = e.ok(['probe', String(req), '--test', 'tax', '--criterion', '1']);
  assert.match(again, /^R2 on the target: its tests "tax" of fast passed in R2$/m, 'naming again replaces the names');
  assert.equal(e.json(['show', String(req)]).delivery.tests[0].named.tests.length, 1);
}));

test('a whole run settles a criterion that names tests and starts nothing more: all passed proves it, a failed one makes it red, one not listed or skipped leaves it not proven', withEnv({}, (e) => {
  board(e);
  results(e, ['tax failed', 'wide skipped', 'other failed']);
  const req = e.leaf('invoices show the tax', ['[run] the tax tests pass'], ['--words', 'agreed']);
  e.ok(['probe', String(req), '--test', 'tax', '--test', 'wide', '--test', 'gone']);
  cutAndFinish(e, req);
  const before = testRuns(e).length;
  e.run(['run', 'fast']);
  assert.equal(testRuns(e).length, before + 1, 'the whole run is the only run: nothing more starts for the named tests');
  const no = testRuns(e).at(-1).no;
  let show = e.ok(['show', String(req)]);
  assert.match(show, new RegExp(`^ {2}1\\. pending: \\[run\\] the tax tests pass: its tests "tax", "wide", "gone" of fast: "tax" failed, "gone" not listed, "wide" skipped in R${no} on the target at [0-9a-f]{7} · not met while defect \\d+ is open on it$`, 'm'));
  assert.equal(e.json(['show', String(req)]).column, 'agreed');
  assert.equal(e.json(['show', String(req)]).delivery.tests[0].named.verdict, 'red');

  results(e, ['tax passed', 'wide skipped', 'gone passed', 'other failed']);
  e.run(['run', 'fast']);
  assert.match(e.ok(['show', String(req)]), /^ {2}1\. pending: \[run\] the tax tests pass: its tests "tax", "wide", "gone" of fast: "wide" skipped in R\d+ on the target at [0-9a-f]{7}$/m, 'a skipped test leaves it not proven');
  assert.equal(e.json(['show', String(req)]).column, 'agreed');

  results(e, ['tax passed', 'wide passed', 'gone passed', 'other failed']);
  const red = e.run(['run', 'fast']);
  assert.equal(red.code, 1, 'the suite fails on another test');
  show = e.ok(['show', String(req)]);
  assert.match(show, /^ {2}1\. seen: \[run\] the tax tests pass: its tests "tax", "wide", "gone" of fast passed in R\d+ on the target at [0-9a-f]{7}$/m);
  assert.equal(e.json(['show', String(req)]).column, 'delivered', 'its named tests passed in a run whose suite failed elsewhere');
  assert.doesNotMatch(show, /no test of its own/);
  assert.match(e.ok(['requirements']), new RegExp(`^ {2}${req} · invoices show the tax · requirement, delivered on .*$`, 'm'));
  assert.doesNotMatch(e.ok(['requirements']), /no test of its own/);
}));

test('a check with no command for chosen tests runs nothing when tests are named: the criterion waits for its next whole run', withEnv({}, (e) => {
  board(e, { only: false });
  results(e, ['tax passed']);
  const req = e.leaf('invoices show the tax', ['[run] the tax test passes'], ['--words', 'agreed']);
  const out = e.ok(['probe', String(req), '--test', 'tax']);
  assert.match(out, new RegExp(`^nothing runs now: check fast has no command for chosen tests \\(checks\\.fast\\.only\\): \\[run\\] 1 of requirement ${req} waits for its next whole run$`, 'm'));
  assert.equal(testRuns(e).length, 0);
  assert.match(e.ok(['show', String(req)]), /^ {2}1\. pending: \[run\] the tax test passes: its tests "tax" of fast: no run of fast has listed them yet$/m);
  cutAndFinish(e, req);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', String(req)]).column, 'delivered');
}));

test('naming tests is refused for a check that reads no outcomes, a check the criterion does not ask for, a criterion that is not [run], and together with a command', withEnv({}, (e) => {
  const cmd = suite(e);
  e.board('g', ['--check', `fast=${cmd}`, '--check', `slow=${cmd}`]);
  const req = e.leaf('invoices show the tax', ['[run:fast] the tax test passes', '[see] it reads well'], ['--words', 'agreed']);
  const blind = e.run(['probe', String(req), '--test', 'tax']);
  assert.notEqual(blind.code, 0);
  assert.match(blind.err, /check fast names no way to read the outcome of each test \(checks\.fast\.outcomes\): no run of it could say whether these tests passed; nothing is recorded/);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.slow.outcomes', 'junit out/junit.xml', '--words', 'w']);
  assert.match(e.run(['probe', String(req), '--test', 'tax', '--check', 'slow']).err, new RegExp(`\\[run\\] 1 of requirement ${req} asks for check fast: its tests are tests of fast, not of slow; nothing is recorded`, ''));
  assert.match(e.run(['probe', String(req), '--test', 'tax', '--criterion', '2']).err, new RegExp(`criterion 2 of requirement ${req} is no \\[run\\] criterion: its \\[run\\] criteria are 1; nothing is recorded`, ''));
  assert.match(e.run(['probe', String(req), 'node -e 0', '--test', 'tax']).err, /a test of a criterion is a command or the names of tests of a check, not both/);
  assert.equal(e.state().record.filter((x) => x.do === 'criterion.tests').length, 0);
}));

test('a requirement may name the result of the check itself on one criterion and a test of it on another', withEnv({}, (e) => {
  board(e);
  results(e, ['rounding passed']);
  const req = e.leaf('invoices show the tax', ['[run] the tax test passes', '[run] the rounding test passes'], ['--words', 'agreed']);
  assert.match(e.ok(['probe', String(req), '--test', 'fast', '--criterion', '1']), new RegExp(`^\\[run\\] 1 of requirement ${req} is proven by the result of check fast itself: a whole run of it that ends green proves it, a red one makes it red$`, 'm'));
  e.ok(['probe', String(req), '--test', 'rounding']);
  assert.equal(e.state().record.filter((x) => x.do === 'criterion.tests').at(-1).criterion, 1, 'left out, --criterion takes the one without a test');
  cutAndFinish(e, req);
  e.ok(['run', 'fast']);
  const show = e.json(['show', String(req)]);
  assert.equal(show.column, 'delivered');
  assert.deepEqual(show.delivery.tests.map((t) => [t.tests, t.named?.tests ?? null, t.proven]), [[[], ['fast'], true], [[], ['rounding'], true]]);
}));

function cardBoard(e, { landCheck = 'fast' } = {}) {
  const cmd = suite(e);
  const checks = landCheck === 'fast' ? ['--check', `fast=${cmd}`] : ['--check', `${landCheck}=node -e 0`, '--check', `fast=${cmd}`];
  e.board('g', checks);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'checks.fast.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, '--words', 'w']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

test("a card's [run] criterion names its tests: the report runs only them in the batch's checkout and sends the batch back when one fails; the landing's whole run settles them", withEnv({}, (e) => {
  cardBoard(e);
  const card = String(e.card('pin a card', ['[run:fast] the pin test passes'], ['--area', 'a', '--words', 'w']));
  assert.match(e.ok(['probe', card, '--test', 'pin']), new RegExp(`^nothing runs now: card ${card} is not built yet; its tests run when it is reported or lands$`, 'm'));
  assert.equal(testRuns(e).length, 0);
  const wt = wtOf(e.ok(['dispatch', card]));
  results(e, ['pin failed', 'drag passed'], wt);
  const back = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(back.out, new RegExp(`^B1 back to you: the named tests of \\[run\\] 1 of card ${card} fail: "pin" \\(R\\d+\\)$`, 'm'));
  assert.deepEqual(testRuns(e).map((r) => [r.asked, r.where, r.batch != null]), [[['pin'], 'batch', true]], 'only the named test ran, in the batch');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`^- the named tests of \\[run\\] 1 of card ${card} fail: "pin" \\(R\\d+\\): make them pass on your branch, commit, report again`, 'm'));

  results(e, ['pin passed', 'drag passed'], wt);
  const reported = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(reported, new RegExp(`^\\[run\\] 1 of card ${card}: its tests "pin" of fast passed in R\\d+$`, 'm'));
  assert.equal(e.json(['show', card]).column, 'doing');
  const landed = e.ok(['land', 'B1']);
  assert.match(landed, /landed/);
  const whole = testRuns(e).at(-1);
  assert.equal(whole.asked, undefined, "the landing's run of the whole check settles them, and nothing more starts");
  assert.equal(e.json(['show', card]).column, 'done');
  assert.match(e.ok(['show', card]), new RegExp(`^ {2}1\\. seen: \\[run:fast\\] the pin test passes: its tests "pin" of fast passed in R${whole.no} at [0-9a-f]{7}$`, 'm'));
}));

test('a landing whose own check is another runs only the named tests of the cards it carries, and a card whose test is a command works as before', withEnv({}, (e) => {
  cardBoard(e, { landCheck: 'land' });
  const card = String(e.card('pin a card', ['[run:fast] the pin test passes', '[run] it builds'], ['--area', 'a', '--words', 'w']));
  e.ok(['probe', card, '--test', 'pin', '--criterion', '1']);
  e.ok(['probe', card, '--test', 'land', '--criterion', '2']);
  const wt = wtOf(e.ok(['dispatch', card]));
  results(e, ['pin passed', 'drag failed'], wt);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const before = testRuns(e).length;
  e.ok(['land', 'B1']);
  const runs = testRuns(e).slice(before);
  assert.deepEqual(runs.map((r) => [r.asked, r.where]), [[['pin'], 'landing']], 'only the named test ran at the landing');
  const show = e.ok(['show', card]);
  assert.match(show, /^ {2}1\. seen: \[run:fast\] the pin test passes: its tests "pin" of fast passed in R\d+ at [0-9a-f]{7}$/m);
  assert.match(show, /^ {2}2\. seen: \[run\] it builds: the result of check land itself: passed in R\d+ at [0-9a-f]{7}$/m);
  assert.equal(e.json(['show', card]).column, 'done');
}));

test('a landing leaves a delivered requirement whose criterion names tests delivered with no mark to prove again, and the release gate reads its check run at the tip and holds for a failed named test', withEnv({}, (e) => {
  cardBoard(e, { landCheck: 'land' });
  results(e, ['tax passed']);
  const req = e.leaf('invoices show the tax', ['[run] the tax test passes'], ['--words', 'agreed']);
  e.ok(['probe', String(req), '--test', 'tax', '--check', 'fast']);
  cutAndFinish(e, req);
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', String(req)]).column, 'delivered');

  const footer = e.card('the footer', '[see] ok', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(footer)]));
  commitFile(wt, 'footer.txt', 'f\n', 'footer');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.doesNotMatch(e.ok(['land', 'B1']), /re-prove/);
  e.ok(['see', String(footer), '--note', 'the footer is there', '--by', 'tester']);
  assert.equal('reprove' in e.json(['show', String(req)]).delivery, false);
  assert.doesNotMatch(e.ok(['owner']), /re-prove/);
  assert.equal(e.json(['show', String(req)]).column, 'delivered');

  results(e, ['tax failed']);
  const gate = e.run(['gate']);
  assert.match(gate.out, new RegExp(`^no longer proven at [0-9a-f]{7}: 1, a test or check of their own red there$`, 'm'));
  assert.match(gate.out, /^ {4}criterion 1 "the tax test passes" · lacks the proof: defect \d+ is open on it, and its result fails on the target$/m);
  assert.match(gate.out, /^not ready: .*1 requirement built and not proven/m);
  assert.match(gate.out, new RegExp(`^ {2}${req} · invoices show the tax · \\[run\\] 1: "tax" failed \\(R\\d+\\)$`, 'm'), 'the release gate settles it from its own run of the check');
}));

// a requirement under one of its own top, delivered by its named test "tax"; its number
function deliveredByName(e) {
  board(e);
  results(e, ['tax passed']);
  const top = e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money is right.', '--words', 'agreed']).match(/^(\d+) /m)[1];
  const req = e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', top, '--plain', 'Invoices show the tax.', '--c', '[run] the tax test passes', '--words', 'agreed']).match(/^(\d+) /m)[1];
  e.ok(['probe', req, '--test', 'tax']);
  cutAndFinish(e, req);
  e.run(['run', 'fast']);
  assert.equal(e.json(['show', req]).column, 'delivered');
  return req;
}

test('a delivered requirement whose named test a later run on the target lists as failed or not at all reads in force, not met in show, list and requirements alike', withEnv({}, (e) => {
  const req = deliveredByName(e);
  const reads = (outcome, word) => {
    const no = testRuns(e).at(-1).no;
    const text = `in force, not met: \\[run\\] 1: "tax" ${word} in R${no} at [0-9a-f]{7}`;
    const shown = e.json(['show', req]);
    assert.equal(shown.column, 'agreed', 'an older green run no longer keeps it delivered');
    assert.deepEqual(shown.delivery.notMet.map((x) => [x.criterion, x.run, x.tests]), [[1, `R${no}`, [{ name: 'tax', outcome }]]]);
    assert.match(e.ok(['show', req]), new RegExp(`^requirement: agreed · ${text} · `, 'm'));
    assert.match(e.ok(['list']), new RegExp(`^${req} · invoices show the tax .* · agreed: ${text} · `, 'm'));
    assert.match(e.ok(['requirements']), new RegExp(`^ {2}${req} · invoices show the tax · requirement, ${text}$`, 'm'));
  };
  results(e, ['tax failed']);
  e.run(['run', 'fast']);
  reads('failed', 'failed');
  results(e, ['other passed']);
  e.run(['run', 'fast']);
  reads('missing', 'gone');
}));

test('a requirement in force and not met reads delivered again everywhere once a later run on the target lists its named test as passed', withEnv({}, (e) => {
  const req = deliveredByName(e);
  results(e, ['tax failed']);
  e.run(['run', 'fast']);
  assert.equal(e.json(['show', req]).column, 'agreed');
  results(e, ['tax passed']);
  e.run(['run', 'fast']);
  const back = e.json(['show', req]);
  assert.equal(back.column, 'delivered', 'a later run that lists it as passed delivers it again, with no command by hand');
  assert.equal(back.delivery.notMet, null);
  assert.match(e.ok(['show', req]), /^requirement: delivered · its own criteria proven on the target on /m);
  assert.match(e.ok(['requirements']), new RegExp(`^ {2}${req} · invoices show the tax · requirement, delivered on `, 'm'));
}));

test('a batch sent back for its named tests says which tests failed, and counts as a red landing in health and stats', withEnv({}, (e) => {
  cardBoard(e);
  const card = String(e.card('pin a card', ['[run:fast] the pin test passes'], ['--area', 'a', '--words', 'w']));
  e.ok(['probe', card, '--test', 'pin']);
  const wt = wtOf(e.ok(['dispatch', card]));
  results(e, ['pin failed'], wt);
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  const why = `the named tests of \\[run\\] 1 of card ${card} fail: "pin" \\(R\\d+\\)`;
  assert.match(e.ok(['next']), new RegExp(`B1 came back: ${why}`));
  assert.doesNotMatch(e.ok(['next']), /came back: tests/);
  assert.equal(e.json(['health']).landings.value, 1);
  assert.match(e.json(['health']).landings.detail, /^red 0, tests 1, /);
  assert.deepEqual(e.json(['health', 'landings']).items.map((x) => [x.label, x.kind]), [['B1', 'tests']]);
  assert.equal(e.json(['stats']).landings.tests, 1);
}));
