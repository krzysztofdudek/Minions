import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';

function board(e) {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function land(e, no, file, { review = false } = {}) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  const batch = e.json(['show', String(no)]).batch;
  const brief = review ? (e.ok(['review', batch]), e.ok(['brief', e.state().reviews.at(-1).label])) : null;
  return { out: e.ok(['land', batch]), brief, batch };
}

const numbered = (out) => Number(out.match(/^(\d+) /m)[1]);
const tip = (e) => git(e.dir, 'rev-parse', 'main').trim();
const DAY = /\d{4}-\d{2}-\d{2}/.source;

test('a landing that changes a delivered requirement\'s places, or any landing for one with no places, marks nothing to re-prove: the landing, the gate and the review brief name nothing, and both stay delivered', withEnv({}, (e) => {
  board(e);
  const tax = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const line = numbered(e.ok(['add', '--under', `${tax}.1`, '--words', 'w']));
  land(e, line, 'tax.txt');
  e.ok(['see', String(line), '--note', 'looked', '--by', 'tester']);
  e.ok(['see', String(tax), '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.thing(tax).column, 'delivered');
  const opens = numbered(e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--words', 'what the app does already']));
  e.ok(['tick', String(opens), '--words', 'it does']);
  const footer = e.card('the footer');
  const rounding = e.card('the tax rounding');

  const other = land(e, footer, 'footer.txt');
  assert.doesNotMatch(other.out, /re-prove/);
  const touching = land(e, rounding, 'tax.txt', { review: true });
  assert.doesNotMatch(touching.out, /re-prove/);
  assert.doesNotMatch(touching.brief, /re-prove/);
  for (const no of [tax, opens]) {
    const one = e.thing(no);
    assert.equal(one.column, 'delivered');
    assert.equal('reprove' in one.delivery, false);
  }
  for (const { batch } of [other, touching]) assert.doesNotMatch(JSON.stringify(e.json(['show', batch]).landed), /reprove/, 'no landing records a mark');
  const gate = e.run(['gate']);
  assert.doesNotMatch(gate.out, /re-prove/);
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.kind === 'reprove'), []);
}));

test('every requirement shows the day and the target commit it was delivered at, in text and in JSON', withEnv({}, (e) => {
  board(e);
  const tax = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const line = numbered(e.ok(['add', '--under', `${tax}.1`, '--words', 'w']));
  land(e, line, 'tax.txt');
  const proven = tip(e);
  e.ok(['see', String(line), '--note', 'looked', '--by', 'tester']);
  e.ok(['see', String(tax), '--note', 'an invoice shows the tax', '--by', 'tester']);
  const opens = numbered(e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--words', 'what the app does already']));
  commitFile(e.dir, 'readme.txt', 'by hand\n', 'a commit by hand');
  const ticked = tip(e);
  e.ok(['tick', String(opens), '--words', 'it does']);

  const one = e.thing(tax).delivery;
  assert.equal(one.by, 'proof');
  assert.equal(one.delivered.commit, proven);
  assert.match(one.delivered.day, new RegExp(`^${DAY}$`));
  const three = e.thing(opens).delivery;
  assert.equal(three.by, 'proof');
  assert.equal(three.delivered.commit, ticked);

  assert.match(e.ok(['show', String(tax)]), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${proven.slice(0, 7)} · 1 card came from it, all done$`, 'm'));
  assert.match(e.ok(['show', String(opens)]), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${ticked.slice(0, 7)} · nothing cut from it yet$`, 'm'));
  assert.match(e.ok(['requirements']), new RegExp(`^${opens} · the app opens · requirement, delivered on ${DAY} at ${ticked.slice(0, 7)}$`, 'm'));

  const rows = Object.fromEntries(e.state().requirements.map((r) => [r.no, r.delivery.delivered]));
  assert.equal(rows[tax].commit, proven);
  assert.equal(rows[opens].commit, ticked);
  const tree = e.json(['requirements']).tree;
  assert.equal(tree.find((n) => n.card === opens).delivery.delivered.commit, ticked);
}));

test("the release gate proves every delivered requirement's [run] criteria again with the runs of their own tests at the tip and adds no run of a check for them; at a new tip it runs none of their tests again and holds on the check red there and on each requirement whose named result fails there", withEnv({}, (e) => {
  const reads = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('state.txt') && fs.readFileSync('state.txt', 'utf8').trim() === 'red' ? 1 : 0);\n";
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', reads)}`]);
  const leaves = [];
  for (const title of ['invoices show the tax', 'the app starts']) {
    const from = e.leaf(title, '[run] its tests pass');
    leaves.push(from);
    e.ok(['probe', String(from), '--test', 'fast']);
    const card = numbered(e.ok(['add', '--under', `${from}.1`, '--words', 'w']));
    e.ok(['done', String(card), '--note', 'built']);
    e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  }
  const both = leaves.join(' ');
  e.run(['gate']);
  assert.deepEqual(leaves.map((no) => e.thing(no).column), ['delivered', 'delivered']);
  const runs = () => e.json(['list', 'runs', '--all']).runs;
  const fastRuns = () => runs().filter((x) => x.check === 'fast').length;

  let before = fastRuns();
  const green = e.run(['gate']);
  assert.equal(green.code, 0, green.all);
  assert.match(green.out, new RegExp(`^delivered requirements proven again at ${tip(e).slice(0, 7)} by the runs of this gate: ${both}$`, 'm'));
  assert.equal(fastRuns(), before, 'the gate at the same tip runs no check again');

  commitFile(e.dir, 'state.txt', 'red\n', 'the tax breaks');
  before = fastRuns();
  const probeRuns = () => runs().filter((x) => x.check !== 'fast').length;
  const probesBefore = probeRuns();
  const red = e.run(['gate']);
  assert.equal(red.code, 1, red.all);
  assert.equal(fastRuns(), before + 1, 'one run of fast at the new tip, none added for the requirements');
  assert.equal(probeRuns(), probesBefore, 'no test of a delivered requirement runs again');
  assert.match(red.out, /^not ready: fast red at the tip, 2 requirements built and not proven$/m);
  assert.doesNotMatch(red.out, /proven again/);
  assert.match(red.out, /^no longer proven at [0-9a-f]{7}: 2, a test or check of their own red there$/m, 'both name the result of the check that is red there');
}));
