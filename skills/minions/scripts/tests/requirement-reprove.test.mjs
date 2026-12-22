import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, git, wtOf } from './helpers.mjs';

function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function land(e, no, file, { review = false } = {}) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  const batch = e.json(['show', String(no)]).batch;
  const brief = review ? (e.ok(['review', batch]), e.ok(['brief', e.json(['board']).reviews.at(-1).label])) : null;
  return { out: e.ok(['land', batch]), brief, batch };
}

const tip = (e) => git(e.dir, 'rev-parse', 'main').trim();
const DAY = /\d{4}-\d{2}-\d{2}/.source;

test('a landing that changes a delivered requirement\'s places, or any landing for one with no places, marks nothing to re-prove: the landing, the gate and the review brief name nothing, and both stay delivered', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--words', 'what the app does already']);
  e.ok(['tick', '3', '--words', 'it does']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax rounding', '--c', '[see] ok', '--words', 'w']);

  const other = land(e, 4, 'footer.txt');
  assert.doesNotMatch(other.out, /re-prove/);
  const touching = land(e, 5, 'tax.txt', { review: true });
  assert.doesNotMatch(touching.out, /re-prove/);
  assert.doesNotMatch(touching.brief, /re-prove/);
  for (const no of ['1', '3']) {
    const one = e.json(['show', no]);
    assert.equal(one.column, 'delivered');
    assert.equal('reprove' in one.delivery, false);
  }
  assert.ok(!e.events().some((x) => x.do === 'batch.land' && x.reprove), 'no landing records a mark');
  const gate = e.run(['gate']);
  assert.doesNotMatch(gate.out, /re-prove/);
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.kind === 'reprove'), []);
}));

test('every requirement shows the day and the target commit it was delivered at, in text and in JSON', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  const proven = tip(e);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--words', 'what the app does already']);
  commitFile(e.dir, 'readme.txt', 'by hand\n', 'a commit by hand');
  const ticked = tip(e);
  e.ok(['tick', '3', '--words', 'it does']);

  const one = e.json(['show', '1']).delivery;
  assert.equal(one.by, 'proof');
  assert.equal(one.delivered.commit, proven);
  assert.match(one.delivered.day, new RegExp(`^${DAY}$`));
  const three = e.json(['show', '3']).delivery;
  assert.equal(three.by, 'proof');
  assert.equal(three.delivered.commit, ticked);

  assert.match(e.ok(['show', '1']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${proven.slice(0, 7)} · 1 card came from it, all done$`, 'm'));
  assert.match(e.ok(['show', '3']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${ticked.slice(0, 7)} · nothing cut from it yet$`, 'm'));
  assert.match(e.ok(['requirements']), new RegExp(`^3 · the app opens · requirement, delivered on ${DAY} at ${ticked.slice(0, 7)}$`, 'm'));
  assert.match(e.ok(['board']), new RegExp(`its own criteria proven on the target on ${DAY} at ${ticked.slice(0, 7)}`));

  const rows = Object.fromEntries(e.json(['board']).requirements.map((r) => [r.no, r.delivery.delivered]));
  assert.equal(rows[1].commit, proven);
  assert.equal(rows[3].commit, ticked);
  const tree = e.json(['requirements']).tree;
  assert.equal(tree.find((n) => n.card === 3).delivery.delivered.commit, ticked);
}));

test("the release gate proves every delivered requirement's [run] criteria again with the runs of their own tests at the tip and adds no run of a check for them; at a new tip it runs none of their tests again and holds on the check red there and on each requirement whose named result fails there", withEnv({}, (e) => {
  const reads = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('state.txt') && fs.readFileSync('state.txt', 'utf8').trim() === 'red' ? 1 : 0);\n";
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', reads)}`]);
  for (const [title, from] of [['invoices show the tax', 1], ['the app starts', 3]]) {
    e.ok(['add', title, '--kind', 'requirement', '--c', '[run] its tests pass', '--words', 'agreed']);
    e.ok(['probe', String(from), '--test', 'fast']);
    e.ok(['add', `a card of ${title}`, '--from', String(from), '--c', '[see] ok', '--words', 'w']);
    e.ok(['done', String(from + 1), '--note', 'built']);
    e.ok(['see', String(from + 1), '--note', 'looked', '--by', 'tester']);
  }
  e.run(['gate']);
  assert.deepEqual(['1', '3'].map((no) => e.json(['show', no]).column), ['delivered', 'delivered']);
  const fastRuns = () => e.events().filter((x) => x.do === 'run' && x.check === 'fast').length;

  let before = fastRuns();
  const green = e.run(['gate']);
  assert.equal(green.code, 0, green.all);
  assert.match(green.out, new RegExp(`^delivered requirements proven again at ${tip(e).slice(0, 7)} by the runs of this gate: 1 3$`, 'm'));
  assert.equal(fastRuns(), before, 'the gate at the same tip runs no check again');

  commitFile(e.dir, 'state.txt', 'red\n', 'the tax breaks');
  before = fastRuns();
  const probeRuns = () => e.events().filter((x) => x.do === 'run' && x.asked).length;
  const probesBefore = probeRuns();
  const red = e.run(['gate']);
  assert.equal(red.code, 1, red.all);
  assert.equal(fastRuns(), before + 1, 'one run of fast at the new tip, none added for the requirements');
  assert.equal(probeRuns(), probesBefore, 'no test of a delivered requirement runs again');
  assert.match(red.out, /^not ready: fast red at the tip, 2 requirements built and not proven$/m);
  assert.doesNotMatch(red.out, /proven again/);
  assert.match(red.out, /^no longer proven at [0-9a-f]{7}: 2, a test or check of their own red there$/m, 'both name the result of the check that is red there');
}));
