import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from './helpers.mjs';
import { setup, settle } from './engine-kit.mjs';
import { fakeCi, bareRemote, firstRed } from './push-kit.mjs';

// the check that reads a CI result, here a suite that writes its JUnit report from results.txt: each line is a test and its outcome
function suite(e) {
  return script(e, 'suite.mjs', `import fs from 'node:fs';
const all = fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; });
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + all.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = all.some((c) => c.o === 'failed') ? 1 : 0;
`);
}

function board(e, results) {
  setup(e);
  bareRemote(e);
  const ci = fakeCi(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', suite(e), '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.outcomes', 'junit out/junit.xml', '--words', 'w']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', `${results.join('\n')}\n`, 'results');
  return ci;
}

async function landTax(e, env) {
  const no = e.ok(['add', '--tag', 'feature:work', 'invoices show the tax', '--c', '[run:full] the tax is in the invoice', '--area', 'a', '--words', 'w']).match(/^(\d+) /m)[1];
  assert.match(e.ok(['_engine', '--once'], { env }), /dispatched/);
  await settle(e);
  e.ok(['_engine', '--once'], { env });
  return no;
}

const fullRuns = (e) => e.events().filter((x) => x.do === 'run' && x.check === 'full');

test('CI result: when the CI run of the pushed commit ends green, the check that reads it runs once for that commit, and the card waiting for it closes', withEnv({}, async (e) => {
  const ci = board(e, ['tax passed']);
  const no = await landTax(e, ci.env);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  assert.equal(e.json(['show', no]).column, 'checking', 'the card waits for the run of the check that reads the CI result');
  ci.run(at, 11, 'success', [{ name: 'test (ubuntu-latest, 22, 1/3)', conclusion: 'success' }]);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${at.slice(0, 7)} on origin/next is green`));
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`check full at ${at.slice(0, 7)}, after its CI run ended green: green \\(R\\d+\\)`));
  assert.equal(e.json(['show', no]).column, 'done', 'the run closes the card, with no lead call');
  assert.deepEqual(fullRuns(e).map((r) => [r.commit, r.where, r.exit]), [[at, 'target', 0]]);
  e.ok(['_engine', '--once'], { env: ci.env });
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(fullRuns(e).length, 1, 'the check that reads the result runs once for that commit');
}));

test('CI result: when the CI run of the pushed commit ends red, the check that reads it runs once for that commit too, and the red tests file their cards from the CI run as before', withEnv({}, async (e) => {
  const ci = board(e, ['tax failed']);
  const whole = e.ok(['add', 'the shop works', '--kind', 'requirement', '--plain', 'The shop works.', '--c', '[run] the whole suite passes', '--words', 'w']).match(/^(\d+) /m)[1];
  e.ok(['probe', whole, '--test', 'full', '--criterion', '1']);
  firstRed(e, ci.env, (c) => ci.red(c, 90, ['test (ubuntu-latest, 22, 1/3)'], ['tax']));
  await landTax(e, ci.env);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  ci.red(at, 21, ['test (ubuntu-latest, 22, 1/3)'], ['tax']);
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`CI of ${at.slice(0, 7)} on origin/next is red: filed card \\d+: the shop works \\(criterion 1\\): the test "tax" fails`));
  assert.match(e.ok(['_engine', '--once'], { env: ci.env }), new RegExp(`check full at ${at.slice(0, 7)}, after its CI run ended red: red \\(R\\d+\\)`));
  assert.deepEqual(fullRuns(e).filter((r) => r.commit === at).map((r) => [r.commit, r.exit]), [[at, 1]]);
  assert.deepEqual(e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect').map((c) => c.title), ['the shop works (criterion 1): the test "tax" fails'], 'one defect from the CI run, not one more from the check, and no card for the run itself');
  e.ok(['_engine', '--once'], { env: ci.env });
  assert.equal(fullRuns(e).filter((r) => r.commit === at).length, 1, 'the check that reads the result runs once for that commit');
}));

test('CI result: the check that reads a CI result is told the branch that CI ran for, and the same check run by hand is told none', withEnv({}, async (e) => {
  const ci = board(e, ['tax passed']);
  e.ok(['set', 'checks.full.cmd', `node -e "console.log('CI branch: ' + (process.env.MINIONS_CI_BRANCH ?? 'none'))" && ${suite(e)}`, '--words', 'the whole suite, saying the branch it reads']);
  const no = await landTax(e, ci.env);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(at, 11, 'success', [{ name: 'test (ubuntu-latest, 22, 1/3)', conclusion: 'success' }]);
  e.ok(['_engine', '--once'], { env: ci.env });
  const after = e.ok(['_engine', '--once'], { env: ci.env }).match(new RegExp(`check full at ${at.slice(0, 7)}, after its CI run ended green: green \\(R(\\d+)\\)`));
  assert.ok(after, 'the check runs after the CI result');
  assert.match(e.ok(['log', `R${after[1]}`]), /CI branch: next/);
  assert.equal(e.json(['show', no]).column, 'done');
  const byHand = e.ok(['run', 'full']).match(/^R(\d+) full/m);
  assert.match(e.ok(['log', `R${byHand[1]}`]), /CI branch: none/);
}));

test('CI result: the release gate counts the green run of the check made after a CI result of the push branch at the tip, and starts no run of its own', withEnv({}, async (e) => {
  const ci = board(e, ['tax passed']);
  e.ok(['set', 'checks.full.cmd', `node -e "console.log('CI branch: ' + (process.env.MINIONS_CI_BRANCH ?? 'none'))" && ${suite(e)}`, '--words', 'the whole suite, saying the branch it reads']);
  await landTax(e, ci.env);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  ci.run(at, 11, 'success', [{ name: 'test (ubuntu-latest, 22, 1/3)', conclusion: 'success' }]);
  e.ok(['_engine', '--once'], { env: ci.env });
  const after = e.ok(['_engine', '--once'], { env: ci.env }).match(new RegExp(`check full at ${at.slice(0, 7)}, after its CI run ended green: green \\(R(\\d+)\\)`));
  assert.ok(after, 'the check runs after the CI result');
  e.ok(['engine', 'off', '--words', 'stop']);
  const gate = e.run(['gate']);
  const line = gate.all.split('\n').find((l) => /^\s*full \(/.test(l));
  const counted = line?.match(new RegExp(`at ${at.slice(0, 7)} \\(R(\\d+)\\)`));
  assert.ok(counted, `the gate counts a run of full at the tip: ${line}`);
  assert.match(line, /green/);
  assert.equal(counted[1], after[1], 'the gate counts the run made after the CI result');
  assert.equal(fullRuns(e).length, 1, 'the gate starts no run of the check');
}));

test('CI result: when a red CI run names no failed test, what the check that reads it lists is filed once two of its runs in a row failed it, and nothing while no criterion names it', withEnv({}, (e) => {
  const ci = board(e, ['tax passed']);
  const defects = () => e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect').map((c) => c.title);
  const round = () => e.ok(['_engine', '--once'], { env: ci.env });
  const red = (id) => {
    git(e.dir, 'commit', '--allow-empty', '-q', '-m', `red ${id}`);
    ci.red(git(e.dir, 'rev-parse', 'HEAD'), id, ['test'], []);
    return round() + round();
  };
  commitFile(e.dir, 'results.txt', 'tax failed\n', 'the tax breaks');
  assert.match(red(31), /is red: no new card: check full says what failed, as the CI run named no failed test[\s\S]*after its CI run ended red: red \(R\d+\)$/m);
  assert.match(red(32), /no criterion of an agreed requirement names "s > tax" or the result of check full itself, so no defect is filed: .*--test "full"/);
  assert.deepEqual(defects(), []);
  const whole = e.ok(['add', 'the shop works', '--kind', 'requirement', '--plain', 'The shop works.', '--c', '[run] the whole suite passes', '--words', 'w']).match(/^(\d+) /m)[1];
  e.ok(['probe', whole, '--test', 'full', '--criterion', '1']);
  assert.match(red(33), /after its CI run ended red: red \(R\d+\)[\s\S]*filed card \d+ for "s > tax"/);
  assert.doesNotMatch(red(34), /filed card/);
  assert.deepEqual(defects(), ['the shop works (criterion 1): the test "s > tax" fails']);
}));
