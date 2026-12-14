import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript } from './helpers.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

function board(e, probes = 1) {
  e.ok(['init', 'keep the screens honest', '--words', 'keep the screens honest']);
  for (let i = 1; i <= probes; i++) {
    const fail = probeScript(e, `fail${i}.mjs`, 'process.exit(1)\n');
    e.ok(['add', '--plain', `The owner would lose time on screen ${i}.`, `with probe ${i}`, '--kind', 'defect', '--probe', fail]);
  }
}

function ask(e, extra) {
  return e.run(['ask', 'Should the probe of the old screen be retired?', '--context', 'The screen it guards was removed on purpose.',
    '--option', 'retire it => the probe leaves and the screen stays gone', '--option', 'keep it => the probe stays on guard',
    '--recommend', '1', '--because', 'the screen is gone', '--nothing-waits', ...extra], AGENT);
}

const count = (e, what) => e.events().filter((x) => x.do === what).length;

test('an option that names a probe retires it in the same act, with the words of the answer, and asks nothing more', withEnv({}, (e) => {
  board(e);
  assert.equal(ask(e, ['--act', '1 retire P1']).code, 0);
  const asked = count(e, 'question');
  assert.match(e.ok(['answer', 'Q1', 'retire it', '--pick', '1', '--words', 'retire it']), /^Q1 answered with option 1: “retire it” · recorded as D\d+ · option 1 retires the check on “The owner would lose time on screen 1”$/m);
  const [retire] = e.events().filter((x) => x.do === 'probe.retire');
  assert.deepEqual([retire.by, retire.via, retire.words, retire.why], ['owner', 'lead', 'retire it', 'retire it']);
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · retired/m);
  assert.equal(count(e, 'question'), asked);
}));

test('one act retires every probe it names, each with the words of the answer', withEnv({}, (e) => {
  board(e, 2);
  assert.equal(ask(e, ['--act', '1 retire P1 P2']).code, 0);
  assert.match(e.ok(['answer', 'Q1', 'retire both', '--pick', '1', '--words', 'retire both']), /option 1 retires the checks on “The owner would lose time on screen 1” and “The owner would lose time on screen 2”$/m);
  assert.deepEqual(e.events().filter((x) => x.do === 'probe.retire').map((x) => [x.by, x.words]), [['owner', 'retire both'], ['owner', 'retire both']]);
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · retired/m);
  assert.match(e.ok(['list', 'probes']), /^P2 card 2 · retired/m);
}));

test('an act that names no probe, or one that is not there, is refused when the question is asked, and records nothing', withEnv({}, (e) => {
  board(e);
  const before = e.events().length;
  for (const [spec, said] of [
    ['1 retire', /the act of option 1 does not stand: it names one or more probes/],
    ['1 retire P9', /the act of option 1 does not stand: there is no probe P9/],
    ['1 retire B1', /the act of option 1 does not stand: B1 is not a probe/],
  ]) {
    const r = ask(e, ['--act', spec]);
    assert.equal(r.code, 1, spec);
    assert.match(r.all, said, spec);
  }
  assert.equal(e.events().length, before);
}));

test('the lead retires a probe under a standing decision of the owner: the record cites the decision, and the owner is not asked', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'the probes of screens that are gone are retired', '--scope', 'all', '--words', 'the probes of screens that are gone are retired']);
  const asked = count(e, 'question');
  assert.match(e.ok(['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'the screen is gone']), /^P1 retired under D1: it guards nothing now$/m);
  const [retire] = e.events().filter((x) => x.do === 'probe.retire');
  assert.deepEqual([retire.by, retire.decision, retire.words], ['lead', e.events().find((x) => x.do === 'decision').id, undefined]);
  assert.equal(e.run(['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'again']).code, 1);
  assert.equal(count(e, 'question'), asked);
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · retired/m);
}));

test('a retirement under a decision is refused for a decision that is not the owner\'s, one not in force, one that reaches nobody, and for a call that is not the lead\'s', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'the probes of gone screens are retired', '--scope', 'all', '--words', 'retire them']);
  e.ok(['decide', 'the lead retires probes', '--scope', 'all']);
  e.ok(['decide', 'only this once', '--scope', 'once', '--words', 'once']);
  e.ok(['overturn', 'D1', '--words', 'no longer']);
  for (const [args, said, opts] of [
    [['probe', 'retire', 'P1', '--decision', 'D2', '--why', 'x'], /D2 is not the owner's: only a standing decision of his covers a probe's retirement/],
    [['probe', 'retire', 'P1', '--decision', 'D3', '--why', 'x'], /D3 reaches nobody who would retire P1, so it covers nothing/],
    [['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'x'], /D1 is not in force, so it covers nothing/],
    [['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'x', '--words', 'retire it'], /only the lead retires a probe under a decision: this call comes from the owner/],
    [['probe', 'retire', 'P1', '--decision', 'D2', '--why', 'x'], /only the lead retires a probe under a decision: this call comes from w1/, AGENT],
  ]) {
    const r = e.run(args, opts);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.all, said, args.join(' '));
  }
  assert.equal(count(e, 'probe.retire'), 0);
}));
