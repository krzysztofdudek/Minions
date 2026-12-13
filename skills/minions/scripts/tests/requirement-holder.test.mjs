import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

// taken out of tracing, the board accepts a card under no requirement as before: the holders are under test here
function board(e) {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function land(e, no, file) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  return e.ok(['land', e.json(['show', String(no)]).batch]);
}

function tree(e) {
  e.ok(['add', 'invoices', '--kind', 'requirement', '--tag', 'billing', '--plain', 'The app makes invoices.', '--words', 'agreed']);
  e.ok(['add', 'tax per line', '--kind', 'requirement', '--from', '1', '--plain', 'Each line of an invoice shows its tax.', '--words', 'agreed']);
  e.ok(['add', 'totals in the footer', '--kind', 'requirement', '--from', '1', '--plain', 'The footer of an invoice shows its totals.', '--words', 'agreed']);
}

test('a requirement with no criteria that holds others is delivered when every agreed requirement under it is, and only then; nobody ticks it', withEnv({}, (e) => {
  board(e);
  tree(e);
  const stage = () => e.json(['show', '1']).stage;
  assert.equal(stage(), 'agreed');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · holds 2 agreed requirements: 0 delivered · delivered when every requirement under it is: waits for 2 3$/m);
  e.ok(['tick', '2', '--words', 'seen']);
  e.ok(['tick', '1', '--words', 'all of it']);
  assert.equal(stage(), 'agreed', 'his tick does not deliver it while a requirement under it is not delivered');
  e.ok(['tick', '3', '--words', 'seen']);
  assert.equal(stage(), 'delivered');
  const one = e.json(['show', '1']).delivery;
  assert.equal(one.by, 'under');
  assert.equal(one.delivered.at, e.json(['show', '3']).delivery.delivered.at, 'delivered at the moment the last requirement under it was');
  assert.match(e.ok(['show', '1']), /^requirement: delivered · by the requirements under it on \d{4}-\d{2}-\d{2} at [0-9a-f]{7} · holds 2 agreed requirements: 2 delivered$/m);

  e.ok(['add', 'a currency per invoice', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  assert.equal(stage(), 'agreed', 'a requirement agreed under it later takes delivered back until it is delivered');
  e.ok(['drop', '4', '--why', 'not needed', '--words', 'drop it']);
  assert.equal(stage(), 'delivered', 'a dropped requirement under it does not count');
  e.ok(['add', 'a discount line', '--kind', 'requirement', '--from', '1', '--why', 'maybe later', '--plain', 'Invoices could show a discount line.']);
  assert.equal(stage(), 'delivered', 'a requirement under it that is not agreed does not count');
}));

test('a landing never marks a holder to re-prove: it reads to re-prove while a requirement under it does, and waits on nobody', withEnv({}, (e) => {
  board(e);
  tree(e);
  e.ok(['tick', '2', '--words', 'seen']);
  e.ok(['tick', '3', '--words', 'seen']);
  e.ok(['add', 'the header', '--plain', 'Every page shows a header.', '--c', '[see] ok', '--words', 'w']);
  const out = land(e, 4, 'header.txt');
  assert.match(out, /^delivered requirements to re-prove: 2 3 \(no places in code: every landing reaches them\)$/m);
  assert.ok(!e.events().some((x) => x.do === 'batch.land' && (x.reprove ?? []).some((r) => r.card === e.json(['show', '1']).id)), 'the landing records no mark on the holder');

  const d = e.json(['show', '1']).delivery;
  assert.deepEqual({ under: d.reprove.under, batch: d.reprove.batch, waits: d.reprove.waits }, { under: [2, 3], batch: null, waits: ['requirements 2 3 under it proven again'] });
  assert.match(e.ok(['show', '1']), /· to re-prove: requirements 2 3 under it are to re-prove on \d{4}-\d{2}-\d{2}.*; waits for requirements 2 3 under it proven again ·/);
  const waiting = e.json(['owner']).waiting.filter((x) => x.kind === 'reprove');
  assert.deepEqual(waiting.map((x) => x.card), [2, 3], 'the holder is not on his list');

  e.ok(['tick', '2', '--words', 'still']);
  assert.deepEqual(e.json(['show', '1']).delivery.reprove.under, [3]);
  e.ok(['tick', '3', '--words', 'still']);
  const after = e.json(['show', '1']);
  assert.equal(after.stage, 'delivered');
  assert.equal(after.delivery.reprove, null);
}));

test('the gate gives a holder no reason of its own: the requirements under it that are not delivered or to re-prove are the reasons, also outside the gate\'s tag', withEnv({}, (e) => {
  board(e);
  tree(e);
  let gate = e.run(['gate', '--tag', 'billing']);
  assert.match(gate.out, /^not ready: .*2 requirements not delivered/m);
  e.ok(['tick', '2', '--words', 'seen']);
  gate = e.run(['gate']);
  assert.match(gate.out, /^not ready: .*1 requirement not delivered/m);
  e.ok(['tick', '3', '--words', 'seen']);
  e.ok(['add', 'the header', '--tag', 'billing', '--c', '[see] ok', '--words', 'w']);
  land(e, 4, 'header.txt');
  e.ok(['see', '4', '--note', 'looked', '--by', 'tester']);
  gate = e.run(['gate', '--tag', 'billing']);
  assert.match(gate.out, /^to re-prove: 2, each changed by a landing after it was delivered/m);
  assert.match(gate.out, /^ {2}2 · tax per line · /m);
  assert.match(gate.out, /^ {2}3 · totals in the footer · /m);
  assert.doesNotMatch(gate.out, /^ {2}1 · invoices/m);
  assert.doesNotMatch(gate.out, /requirements? not delivered/);
  e.ok(['tick', '2', '--words', 'still']);
  e.ok(['tick', '3', '--words', 'still']);
  assert.doesNotMatch(e.run(['gate', '--tag', 'billing']).out, /re-prove|not delivered/);
}));

test('a ticked requirement with no criteria stays delivered while a requirement under it is proposed and not agreed, and the agreed ones under it deliver it once one is agreed', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--plain', 'The app makes invoices.', '--words', 'agreed']);
  e.ok(['tick', '1', '--words', 'all of it']);
  const stage = () => e.json(['show', '1']).stage;
  assert.equal(stage(), 'delivered');
  e.ok(['add', 'a currency per invoice', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices show their currency.']);
  assert.equal(e.json(['show', '2']).stage, 'proposed');
  assert.equal(stage(), 'delivered', 'a requirement proposed under it and not agreed does not take his tick away');
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.card === 1), [], 'his list does not show it again');
  assert.doesNotMatch(e.run(['gate']).out, /^ {2}1 · invoices/m);
  assert.doesNotMatch(e.run(['gate']).out, /requirements? not delivered/);
  e.ok(['drop', '2', '--why', 'not needed', '--words', 'no']);
  assert.equal(stage(), 'delivered', 'turning that proposal down changes nothing on the requirement above');
  e.ok(['add', 'a tax rate per invoice', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices show their tax rate.', '--words', 'agreed']);
  assert.equal(stage(), 'agreed', 'once a requirement under it is agreed, the requirements under it deliver it');
  e.ok(['tick', '3', '--words', 'seen']);
  assert.equal(stage(), 'delivered');
  assert.equal(e.json(['show', '1']).delivery.by, 'under');
}));
