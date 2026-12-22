import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript } from '../board.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

function board(e, probes = 1) {
  e.board('keep the screens honest', ['--words', 'keep the screens honest']);
  return Array.from({ length: probes }, (_, at) => {
    const fail = probeScript(e, `fail${at + 1}.mjs`, 'process.exit(1)\n');
    const leaf = e.leaf(`The owner would lose time on screen ${at + 1}`);
    return Number(e.ok(['add', '--under', `${leaf}.1`, '--kind', 'defect', '--probe', fail, '--words', 'w']).match(/^(\d+) /m)[1]);
  });
}

function ask(e, extra) {
  return e.run(['ask', '--scope', 'once', 'Should the probe of the old screen be retired?', '--context', 'The screen it guards was removed on purpose.',
    '--option', 'retire it => the probe leaves and the screen stays gone', '--option', 'keep it => the probe stays on guard',
    '--recommend', '1', '--because', 'the screen is gone', '--nothing-waits', ...extra], AGENT);
}

const questions = (e) => e.json(['list', 'questions']).questions.length;
const recorded = (e, words) => e.json(['owner', '--period', 'all']).words.filter((w) => w.words === words);

test('an option that names a probe retires it in the same act, with the words of the answer, and asks nothing more', withEnv({}, (e) => {
  const [no] = board(e);
  assert.equal(ask(e, ['--act', '1 retire P1']).code, 0);
  const asked = questions(e);
  assert.match(e.ok(['answer', 'Q1', 'retire it', '--pick', '1', '--words', 'retire it']), /^Q1 answered with option 1: “retire it” · recorded as D\d+ · option 1 retires the check on “The owner would lose time on screen 1[^”]*”$/m);
  const [act] = recorded(e, 'retire it');
  assert.equal(act.via, 'lead');
  assert.match(act.what, /retired probe/);
  assert.match(e.ok(['filed', '--all']), /probe P1 retired: retire it/);
  assert.match(e.ok(['list', 'probes']), new RegExp(`^P1 card ${no} · retired`, 'm'));
  assert.equal(questions(e), asked);
}));

test('one act retires every probe it names, each with the words of the answer', withEnv({}, (e) => {
  const [first, second] = board(e, 2);
  assert.equal(ask(e, ['--act', '1 retire P1 P2']).code, 0);
  assert.match(e.ok(['answer', 'Q1', 'retire both', '--pick', '1', '--words', 'retire both']), /option 1 retires the checks on “The owner would lose time on screen 1[^”]*” and “The owner would lose time on screen 2[^”]*”$/m);
  assert.match(recorded(e, 'retire both').map((w) => w.what).join(' '), /2 retired probes/);
  assert.match(e.ok(['list', 'probes']), new RegExp(`^P1 card ${first} · retired`, 'm'));
  assert.match(e.ok(['list', 'probes']), new RegExp(`^P2 card ${second} · retired`, 'm'));
}));

test('an act that names no probe, or one that is not there, is refused when the question is asked, and records nothing', withEnv({}, (e) => {
  board(e);
  const acts = [
    ['1 retire', /the act of option 1 does not stand: it names one or more probes/],
    ['1 retire P9', /the act of option 1 does not stand: there is no probe P9/],
    ['1 retire B1', /the act of option 1 does not stand: B1 is not a probe/],
  ];
  assert.equal(e.wrote(() => {
    for (const [spec, said] of acts) {
      const r = ask(e, ['--act', spec]);
      assert.equal(r.code, 1, spec);
      assert.match(r.all, said, spec);
    }
  }), false);
}));

