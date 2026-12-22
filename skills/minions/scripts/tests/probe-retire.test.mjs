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
  return e.run(['ask', '--scope', 'once', 'Should the probe of the old screen be retired?', '--context', 'The screen it guards was removed on purpose.',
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

