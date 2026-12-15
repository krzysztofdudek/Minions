import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { fold } from '../lib/state.mjs';
import { unbacked } from '../lib/door.mjs';

// the goal's top requirement, and requirement 2 under it agreed with no criteria of its own yet
function tree(e) {
  e.ok(['init', 'the goal', '--words', 'tak']);
  e.ok(['add', 'the goal', '--kind', 'requirement', '--plain', 'The goal.', '--words', 'tak']);
  e.ok(['branch', '1', 'decide', '--words', 'tak']);
  e.ok(['add', 'the requirement', '--kind', 'requirement', '--from', '1', '--plain', 'The product does it.']);
  e.ok(['accept', '2', '--words', 'tak']);
}

// card 3 builds the first criterion of requirement 2: a change that travels with it, agreed by the owner's words
function firstCriterion(e) {
  e.ok(['add', 'the card', '--kind', 'task', '--from', '2', '--plain', 'The card does it.']);
  e.ok(['edit', '2', '--add-c', 'The first criterion holds.', '--with', '3']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
}

test('a card that travels with an agreed change giving its requirement its first criteria enters Ready on the owner\'s accept, and is no longer held', withEnv({}, (e) => {
  tree(e);
  firstCriterion(e);
  assert.match(e.ok(['accept', '3', '--words', 'tak']), /^accepted 3: ready/m);
  assert.equal(e.json(['show', '3']).column, 'ready');
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
}));

// his words back any card, so the door is read as the lead's intake reads it
const held = (e, no) => {
  const b = fold(e.events());
  return unbacked(b, b.find('card', no));
};

test('a card that does not travel with that change has no requirement behind it under the same requirement', withEnv({}, (e) => {
  tree(e);
  firstCriterion(e);
  e.ok(['add', 'a card with no change', '--kind', 'task', '--from', '2', '--plain', 'It does it.']);
  assert.equal(held(e, 4)?.kind, 'none');
  assert.equal(held(e, 3), null);
}));

test('a change that travels with a card but gives its requirement no criteria does not back the card', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'the card', '--kind', 'task', '--from', '2', '--plain', 'The card does it.']);
  e.ok(['edit', '2', '--plain', 'The product does it, in words.', '--with', '3']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  assert.equal(held(e, 3)?.kind, 'none');
}));
