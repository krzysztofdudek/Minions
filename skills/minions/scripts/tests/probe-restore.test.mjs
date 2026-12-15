import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript } from './helpers.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

const count = (e, what) => e.events().filter((x) => x.do === what).length;
const probeLine = (e, label) => e.ok(['list', 'probes']).split('\n').find((l) => l.startsWith(`${label} `));

// card 1 carries probe P1, which the owner retires with his words
function retiredProbe(e) {
  e.ok(['init', 'keep the screens honest', '--words', 'keep the screens honest']);
  const fail = probeScript(e, 'fail1.mjs', 'process.exit(1)\n');
  e.ok(['add', '--plain', 'The owner would lose time.', 'with probe 1', '--kind', 'defect', '--probe', fail]);
  e.ok(['probe', 'retire', 'P1', '--words', 'the screen is gone', '--why', 'the screen is gone']);
}

// the card that asks for the check back, which names it
function asking(e, title = 'Bring back the probe P1 that was retired', criterion = '[see] resolved: the probe P1 guards its card again') {
  e.ok(['add', title, '--c', criterion, '--plain', 'A check that guarded finished work was taken out. You asked for it back.', '--why', 'The owner asked for the check back', '--kind', 'defect', '--words', 'bring it back']);
}

test('the lead brings a retired probe back under the owner\'s decision for the card that asks for it: the probe guards its card again, and the record cites the decision', withEnv({}, (e) => {
  retiredProbe(e);
  asking(e);
  e.ok(['decide', 'bring the check back for card 2', '--scope', 'card:2', '--words', 'bring the check back for card 2']);
  assert.match(e.ok(['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--why', 'the owner asked for it back']), /^P1 guards card 1 again under D1$/m);
  const [back] = e.events().filter((x) => x.do === 'probe.unretire');
  assert.equal(back.by, 'lead');
  assert.equal(back.decision, e.events().find((x) => x.do === 'decision').id);
  assert.doesNotMatch(probeLine(e, 'P1'), /retired/);
}));

test('a restore is refused for a call that is not the lead\'s, a decision that is not the owner\'s, one that reaches nobody, and a card that does not name the probe; nothing is recorded', withEnv({}, (e) => {
  retiredProbe(e);
  asking(e);
  e.ok(['add', 'Bring back the check of the other screen', '--c', '[see] resolved: the other screen is back', '--plain', 'The other screen is back.', '--why', 'The owner asked', '--kind', 'defect', '--words', 'back']);
  e.ok(['decide', 'bring the check back for card 2', '--scope', 'card:2', '--words', 'bring the check back for card 2']);
  e.ok(['decide', 'the lead brings checks back for card 2', '--scope', 'card:2']);
  e.ok(['decide', 'bring the check back for card 3', '--scope', 'card:3', '--words', 'bring it back for card 3']);
  e.ok(['decide', 'bring it back once', '--scope', 'once', '--words', 'once']);
  const before = e.events().length;
  for (const [args, said, opts] of [
    [['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--words', 'bring it back'], /only the lead brings a probe back under a decision: this call comes from the owner/],
    [['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--why', 'x'], /only the lead brings a probe back under a decision: this call comes from w1/, AGENT],
    [['probe', 'restore', 'P1', '--decision', 'D2', '--card', '2', '--why', 'x'], /D2 is not the owner's: only a standing decision of his brings a probe back/],
    [['probe', 'restore', 'P1', '--decision', 'D1', '--card', '3', '--why', 'x'], /D1 reaches nobody who would bring P1 back on card 3, so it covers nothing/],
    [['probe', 'restore', 'P1', '--decision', 'D4', '--card', '2', '--why', 'x'], /D4 reaches nobody who would bring P1 back on card 2/],
    [['probe', 'restore', 'P1', '--decision', 'D3', '--card', '3', '--why', 'x'], /card 3 does not name P1/],
  ]) {
    const r = e.run(args, opts);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.all, said, args.join(' '));
  }
  assert.equal(e.events().length, before);
  assert.match(probeLine(e, 'P1'), /retired/);
}));

test('a restore is refused under a decision that has been overturned', withEnv({}, (e) => {
  retiredProbe(e);
  asking(e);
  e.ok(['decide', 'bring the check back for card 2', '--scope', 'card:2', '--words', 'bring the check back for card 2']);
  e.ok(['overturn', 'D1', '--words', 'no longer']);
  const r = e.run(['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--why', 'x']);
  assert.equal(r.code, 1);
  assert.match(r.all, /D1 is not in force, so it covers nothing/);
  assert.equal(count(e, 'probe.unretire'), 0);
  assert.match(probeLine(e, 'P1'), /retired/);
}));

test('a probe that is not retired has nothing to bring back', withEnv({}, (e) => {
  e.ok(['init', 'keep the screens honest', '--words', 'keep the screens honest']);
  const fail = probeScript(e, 'fail1.mjs', 'process.exit(1)\n');
  e.ok(['add', '--plain', 'The owner would lose time.', 'with probe 1', '--kind', 'defect', '--probe', fail]);
  e.ok(['decide', 'bring the check back for card 1', '--scope', 'card:1', '--words', 'bring it back for card 1']);
  const r = e.run(['probe', 'restore', 'P1', '--decision', 'D1', '--card', '1', '--why', 'x']);
  assert.equal(r.code, 1);
  assert.match(r.all, /P1 is not retired: there is nothing to bring back/);
  assert.equal(count(e, 'probe.unretire'), 0);
}));
