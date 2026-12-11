import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, git, wtOf } from './helpers.mjs';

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

test('a landing that changes a delivered requirement\'s places, or any landing for one with no places, marks it to re-prove; the gate and the review brief name it, and a fresh proof clears it', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--words', 'what the app does already']);
  e.ok(['tick', '3', '--words', 'it does']);
  e.ok(['add', 'the footer', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax rounding', '--c', '[see] ok', '--words', 'w']);

  const other = land(e, 4, 'footer.txt');
  assert.match(other.out, /^delivered requirements to re-prove: 3 \(no places in code: every landing reaches it\)$/m);
  assert.equal(e.json(['show', '1']).delivery.reprove, null, 'a landing that leaves its places alone asks nothing of it');
  assert.equal(e.json(['show', '3']).delivery.reprove.batch, other.batch);

  const touching = land(e, 5, 'tax.txt', { review: true });
  assert.match(touching.out, /^delivered requirements to re-prove: 1 \(it changed its places\); 3 \(no places in code: every landing reaches it\)$/m);
  assert.match(touching.brief, /^## Delivered requirements this work reaches, to re-prove\n- requirement 1 · invoices show the tax: delivered, and this work changes tax\.txt, one of its places\.\n- with no places in code, so every landing reaches them: requirement 3\.\nEach is to be proven again once this lands/m);

  const one = e.json(['show', '1']);
  assert.equal(one.column, 'delivered');
  assert.deepEqual({ batch: one.delivery.reprove.batch, cards: one.delivery.reprove.cards, files: one.delivery.reprove.files, commit: one.delivery.reprove.commit, waits: one.delivery.reprove.waits }, { batch: touching.batch, cards: [5], files: ['tax.txt'], commit: tip(e), waits: ['a fresh look ([see] 1)'] });
  assert.match(e.ok(['show', '1']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at [0-9a-f]{7} · to re-prove: ${touching.batch} \\(card 5\\) changed tax\\.txt, one of its places on ${DAY} at ${tip(e).slice(0, 7)}; waits for a fresh look \\(\\[see\\] 1\\) · `, 'm'));

  const gate = e.run(['gate']);
  assert.equal(gate.code, 1, gate.all);
  assert.match(gate.out, /^to re-prove: 2, each changed by a landing after it was delivered/m);
  assert.match(gate.out, new RegExp(`^  1 · invoices show the tax · ${touching.batch} \\(card 5\\) changed tax\\.txt, one of its places · waits for a fresh look \\(\\[see\\] 1\\)$`, 'm'));
  assert.match(gate.out, /^ {2}3 · the app opens · B\d+ \(card 5\) reached it, since it has no places in code · waits for the owner's tick$/m);
  assert.match(gate.out, /^not ready: .*2 delivered requirements to re-prove/m);

  e.ok(['see', '1', '--note', 'the rounding keeps the tax line', '--by', 'tester']);
  e.ok(['tick', '3', '--words', 'still opens']);
  for (const no of ['1', '3']) {
    const d = e.json(['show', no]).delivery;
    assert.equal(d.reprove, null);
    assert.equal(d.reproven.commit, tip(e));
  }
  assert.match(e.ok(['show', '1']), new RegExp(`· proven again on ${DAY} at ${tip(e).slice(0, 7)} ·`));
  assert.doesNotMatch(e.run(['gate']).out, /re-prove/);
}));

test('every requirement shows the day and the target commit it was delivered at, in text and in JSON', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  land(e, 2, 'tax.txt');
  const proven = tip(e);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows the tax', '--by', 'tester']);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--words', 'what the app does already']);
  commitFile(e.dir, 'readme.txt', 'by hand\n', 'a commit by hand');
  const ticked = tip(e);
  e.ok(['tick', '3', '--words', 'it does']);

  const one = e.json(['show', '1']).delivery;
  assert.equal(one.by, 'proof');
  assert.equal(one.delivered.commit, proven);
  assert.match(one.delivered.day, new RegExp(`^${DAY}$`));
  const three = e.json(['show', '3']).delivery;
  assert.equal(three.by, 'tick');
  assert.equal(three.delivered.commit, ticked);

  assert.match(e.ok(['show', '1']), new RegExp(`^requirement: delivered · its own criteria proven on the target on ${DAY} at ${proven.slice(0, 7)} · 1 card came from it, all done$`, 'm'));
  assert.match(e.ok(['show', '3']), new RegExp(`^requirement: delivered · by the owner's tick on ${DAY} at ${ticked.slice(0, 7)} · nothing cut from it yet$`, 'm'));
  assert.match(e.ok(['requirements']), new RegExp(`^3 · the app opens · requirement, delivered on ${DAY} at ${ticked.slice(0, 7)}$`, 'm'));
  assert.match(e.ok(['board']), new RegExp(`by the owner's tick on ${DAY} at ${ticked.slice(0, 7)}`));

  const rows = Object.fromEntries(e.json(['board']).requirements.map((r) => [r.no, r.delivery.delivered]));
  assert.equal(rows[1].commit, proven);
  assert.equal(rows[3].commit, ticked);
  const tree = e.json(['requirements']).tree;
  assert.equal(tree.find((n) => n.card === 3).delivery.delivered.commit, ticked);
}));

test('the release gate proves every delivered requirement\'s [run] criteria again with the runs of their own tests at the tip, adds no run of a check for them, and lists one whose test is red there as no longer proven', withEnv({}, (e) => {
  const reads = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('state.txt') && fs.readFileSync('state.txt', 'utf8').trim() === 'red' ? 1 : 0);\n";
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', reads)}`]);
  const test = probeScript(e, 'tax.mjs', reads);
  for (const [title, from] of [['invoices show the tax', 1], ['the app starts', 3]]) {
    e.ok(['add', title, '--kind', 'requirement', '--c', '[run] its tests pass', '--words', 'agreed']);
    e.ok(['probe', String(from), test]);
    e.ok(['add', `a card of ${title}`, '--from', String(from), '--c', '[see] ok', '--words', 'w']);
    e.ok(['done', String(from + 1), '--note', 'built']);
    e.ok(['see', String(from + 1), '--note', 'looked', '--by', 'tester']);
    e.ok(['cut', String(from), '--finished', '--note', 'all of it']);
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
  const red = e.run(['gate']);
  assert.equal(red.code, 1, red.all);
  assert.equal(fastRuns(), before + 1, 'one run of fast at the new tip, none added for the requirements');
  assert.match(red.out, new RegExp(`^no longer proven at ${tip(e).slice(0, 7)}: 2, a test or check of their own red there$`, 'm'));
  assert.match(red.out, /^ {2}1 · invoices show the tax · \[run\] 1: P1 red \(R\d+\)$/m);
  assert.match(red.out, /^ {2}3 · the app starts · \[run\] 1: P2 red \(R\d+\)$/m);
  assert.match(red.out, /^not ready: .*2 delivered requirements no longer proven/m);
  assert.doesNotMatch(red.out, /proven again/);
}));

test('For you and next list each delivered requirement to re-prove that waits for the owner\'s tick or a look, with what it waits for; one its own [run] check proves again is not his', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'the app opens', '--kind', 'requirement', '--c', '[owner] the app opens', '--words', 'agreed']);
  e.ok(['tick', '1', '--words', 'it opens']);
  e.ok(['add', 'the logo shows', '--kind', 'requirement', '--c', '[see] the logo is in the corner', '--words', 'agreed']);
  e.ok(['tick', '2', '--words', 'it shows']);
  e.ok(['add', 'the app builds', '--kind', 'requirement', '--c', '[run] its tests pass', '--words', 'agreed']);
  e.ok(['tick', '3', '--words', 'it builds']);
  e.ok(['add', 'the header', '--c', '[see] ok', '--words', 'w']);
  land(e, 4, 'header.txt');
  for (const no of ['1', '2']) assert.ok(e.json(['show', no]).delivery.reprove, `requirement ${no} is to re-prove`);

  const owner = e.ok(['owner']);
  assert.match(owner, /^\d+\. 1 · delivered requirement to re-prove, waits for your tick · the app opens · B\d+ \(card 4\) reached it, since it has no places in code · its criteria: your tick of \[owner\] 1 {3}→ \S.* tick 1 --words "…"$/m);
  assert.match(owner, /^\d+\. 2 · delivered requirement to re-prove, waits for a look · the logo shows · .* its criteria: a fresh look \(\[see\] 1\) {3}→ \S.* see 2 --note "<what you looked at>"$/m);
  assert.match(owner, /^ {3}he answers an agent with: 1: tick · 1: back <what is wrong>$/m);
  assert.match(owner, /^ {3}he answers an agent with: 2: looked · 2: back <what is wrong>$/m);
  assert.doesNotMatch(owner, /the app builds/, 'a requirement whose own [run] check proves it again waits on nobody');

  const waiting = e.json(['owner']).waiting.filter((x) => x.kind === 'reprove');
  assert.deepEqual(waiting.map((x) => [x.card, x.needs, x.waitsFor]), [[1, ['tick'], 'your tick'], [2, ['look'], 'a look']]);

  const next = e.ok(['next']);
  assert.match(next, /^on the owner: .*2 delivered requirements to re-prove by your tick or a look/m);
  assert.match(next, /1 requirement to re-prove "the app opens" \(waits for your tick\)/);
  assert.match(next, /2 requirement to re-prove "the logo shows" \(waits for a look\)/);

  e.ok(['tick', '1', '--words', 'still opens']);
  e.ok(['see', '2', '--note', 'the logo is still in the corner', '--by', 'tester']);
  assert.doesNotMatch(e.ok(['owner']), /to re-prove/);
  assert.doesNotMatch(e.ok(['next']), /to re-prove/);
}));
