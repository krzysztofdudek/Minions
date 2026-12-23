import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

function ask(e, extra, { options = ['A rule. => it is recorded', 'Keep asking me. => I am asked each time'] } = {}) {
  return e.run(['ask', '--scope', 'once', 'May a standing check be replaced when a change to the product makes it red on purpose?', '--context', 'The change is meant to alter what the check guards.',
    ...options.flatMap((o) => ['--option', o]), '--recommend', '1', '--because', 'the card asks for it', '--nothing-waits', ...extra], AGENT);
}

const asked = (e) => e.json(['list', 'questions', '--all']).questions;

test('an option of a question to the owner may make a rule: picking it records the rule for the place it names', withEnv({}, (e) => {
  e.board('g', ['--words', 'make it nice']);
  const top = e.leaf('briefs card', '[see] it is clear');
  e.ok(['add', '--under', `${top}.1`, '--area', 'briefs'], AGENT);
  const rule = 'From now on a lead replaces a standing check that a card changes on purpose, without asking him.';
  const r = ask(e, ['--act', '1 rule lead area:briefs'], { options: [`${rule} => the lead replaces it without asking him`, 'Keep asking me each time. => I decide each one'] });
  assert.equal(r.code, 0, r.err);
  const q = asked(e).at(-1);
  assert.match(e.ok(['show', q.label]), /records a rule for lead area:briefs/);
  e.ok(['answer', q.label, '--pick', '1', '--words', 'Tak']);
  const d = e.thing(e.json(['list', 'decisions']).decisions.at(-1).label);
  assert.equal(d.text, rule);
  assert.deepEqual(d.scope, ['lead', 'area:briefs']);
  assert.equal(d.by, 'owner');
}));

test('a rule on an option names a place a rule can reach: not once, not a card, not an unknown word; a refused ask records nothing', withEnv({}, (e) => {
  e.board('g', ['--words', 'make it nice']);
  for (const [spec, said] of [
    ['1 rule once', /a rule needs whom it reaches/],
    ['1 rule card:9', /a rule names whom it reaches, an area or a tag, not a card/],
    ['1 rule role:reviewer', /scope role:reviewer means nothing/],
  ]) {
    const r = ask(e, ['--act', spec]);
    assert.equal(r.code, 1);
    assert.match(r.err, said);
  }
  assert.equal(asked(e).length, 0);
}));
