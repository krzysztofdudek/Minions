import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { cardWaits } from '../lib/waits.mjs';
import { openLead } from '../lib/briefs.mjs';

const context = (e) => JSON.parse(e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) })).hookSpecificOutput.additionalContext;
const numberOf = (out) => out.match(/^(\d+) ready/m)[1];
const dispatches = (e) => e.json(['next']).moves.map((m) => m.cmd).join('\n');

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

test('the engine tags take tags with the owner\'s words, in their canonical form, and none clears them', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const refused = e.run(['set', 'engine.tags', 'release:0.4.0']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /owner/);
  e.ok(['set', 'engine.tags', 'Release:0.4.0,area:engine', 'release:0.4.0', '--words', 'the release and the engine area']);
  assert.deepEqual(e.json(['config'])['engine.tags'], ['release:0.4.0', 'area:engine']);
  assert.match(e.run(['set', 'engine.tags', 'a:', '--words', 'w']).all, /engine\.tags/);
  e.ok(['set', 'engine.tags', 'none', '--words', 'no list']);
  assert.equal(e.json(['config'])['engine.tags'], null);
}));

test('with no list, nothing about the engine tags is printed and every Ready card is taken as before', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const no = numberOf(e.ok(['add', 'any card', '--c', '[see] ok', '--tag', 'release:0.5.0', '--words', 'w']));
  assert.doesNotMatch(e.ok(['next']), /engine tags|outside the engine/);
  assert.doesNotMatch(context(e), /engine tags|outside the engine/);
  assert.match(dispatches(e), new RegExp(`dispatch ${no}\\b`));
}));

test('a Ready card outside the engine tags waits there: next, show and the session context name the list, and the engine does not take it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const inside = numberOf(e.ok(['add', 'in the release', '--c', '[see] ok', '--tag', 'release:0.4.0', '--words', 'w']));
  const outside = numberOf(e.ok(['add', 'after the release', '--c', '[see] ok', '--tag', 'release:0.5.0', '--words', 'w']));
  const next = e.ok(['next']);
  assert.match(next, /^engine tags: release:0\.4\.0 · the engine and the lead take Ready cards with one of these tags/m);
  assert.match(next, /ready \(1 outside the engine's tags\)/);
  assert.match(e.ok(['show', outside]), /^waits outside the engine's tags \(release:0\.4\.0\): the engine takes Ready cards with one of them/m);
  assert.doesNotMatch(e.ok(['show', outside]), /held by:/);
  assert.doesNotMatch(e.ok(['show', inside]), /outside the engine's tags/);
  assert.match(dispatches(e), new RegExp(`dispatch ${inside}\\b`));
  assert.doesNotMatch(dispatches(e), new RegExp(`dispatch [0-9 ]*\\b${outside}\\b`));
  const text = context(e);
  assert.match(text, /^engine tags: release:0\.4\.0 · /m);
  assert.match(text, /ready \(1 outside the engine's tags\)/);
}));

test('a Ready card outside the engine tags is not a wait with nobody on it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const outside = numberOf(e.ok(['add', 'after the release', '--c', '[see] ok', '--tag', 'release:0.5.0', '--words', 'w']));
  const ctx = libCtx(e);
  const card = [...ctx.board().cards.values()].find((c) => String(c.no) === outside);
  assert.equal(ctx.board().outsideEngine(card), true);
  assert.equal(cardWaits(ctx).some((w) => w.cards.includes(card.id)), false);
}));

test('a tag on the engine tags reaches the tags under it, as a rule does', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.4.0', '--words', 'the feature is in the release']);
  const no = numberOf(e.ok(['add', 'under the release', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']));
  assert.doesNotMatch(e.ok(['show', no]), /outside the engine's tags/);
  assert.match(dispatches(e), new RegExp(`dispatch ${no}\\b`));
}));

test('tagging a card with a tag the engine tags leave out says so, with the command that puts that tag on the list', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const no = numberOf(e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']));
  const tagged = e.ok(['edit', no, '--tag', 'release:0.5.0', '--words', 'w']);
  assert.match(tagged, /^the engine will not take card \d+: none of its tags \(release:0\.5\.0\) is on the engine's list \(release:0\.4\.0\)\. To put release:0\.5\.0 on the list: minions set engine\.tags "release:0\.4\.0 release:0\.5\.0" --words "<the owner's exact words>"$/m);
  assert.doesNotMatch(e.ok(['edit', no, '--tag', 'release:0.4.0', '--words', 'w']), /will not take/);
}));

test('the lead brief names the engine tags when they are set', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  e.ok(['add', 'a card with no criterion', '--plain', 'The owner would lose time.', '--words', 'w']);
  const lead = openLead(libCtx(e), 'shape', null);
  assert.match(e.ok(['brief', `L${lead.no}`]), /^# Lead brief · L1\nYou decide one thing on the board "g" and then stop\. You write no code\.\nengine tags: release:0\.4\.0 · /);
}));

test('a Ready card outside the engine tags that holds a card inside them is named by next, with the edit that puts it under them', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const holder = numberOf(e.ok(['add', 'the blocker', '--c', '[see] ok', '--tag', 'blocker', '--words', 'w']));
  const held = numberOf(e.ok(['add', 'in the release', '--c', '[see] ok', '--tag', 'release:0.4.0', '--after', holder, '--words', 'w']));
  const named = e.json(['next']).moves.find((m) => m.text === `card ${holder} holds card ${held} under the engine's tags, while it is outside them: the engine takes neither`);
  assert.ok(named, 'next names the holder');
  assert.match(named.cmd, new RegExp(`edit ${holder} --tag blocker --tag release:0\\.4\\.0`));
  assert.doesNotMatch(dispatches(e), new RegExp(`dispatch ${holder}\\b`));
  e.ok(['edit', holder, '--tag', 'blocker', '--tag', 'release:0.4.0', '--words', 'w']);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`card ${holder} holds`));
  assert.match(dispatches(e), new RegExp(`dispatch ${holder}\\b`));
}));

test('the board page reads the engine tags and marks a Ready card outside them', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  const outside = numberOf(e.ok(['add', 'after the release', '--c', '[see] ok', '--tag', 'release:0.5.0', '--words', 'w']));
  const board = e.json(['board']);
  assert.deepEqual(board.board.engineTags, ['release:0.4.0']);
  assert.equal(board.columns.ready.find((c) => String(c.no) === outside).outside, true);
}));
