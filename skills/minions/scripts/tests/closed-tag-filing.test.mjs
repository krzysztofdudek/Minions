import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const count = (e) => e.events().length;
const titled = (e, title) => e.json(['list', 'cards']).cards.find((c) => c.title === title);

// The command refuses to close a tag with an unfinished card under it, so the closed state is written to the record here.
function closedOnRecord(e, tag) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append([{ do: 'tag', tag, state: 'closed' }]);
}

function closedRelease(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
  closedOnRecord(e, 'release:0.2');
}

test('a card cannot be added to a closed tag, or to one under it: the add is refused, names the tag to reopen, and records nothing', withEnv({}, (e) => {
  closedRelease(e);
  const before = count(e);
  const direct = e.run(['add', 'b', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  assert.equal(direct.code, 1, direct.all);
  assert.match(direct.err, /the tag release:0\.2 is closed: a card cannot be filed into it, since the rules of release:0\.2 have ended; nothing is recorded/);
  assert.match(direct.err, /do: .* tag release:0\.2 --reopen --words "<the owner's exact words>", then run the command again/);
  const under = e.run(['add', 'c', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  assert.equal(under.code, 1, under.all);
  assert.match(under.err, /the tag feature:x stands under release:0\.2, which is closed: a card cannot be filed under it, since the rules of release:0\.2 have ended; nothing is recorded/);
  const agent = e.run(['add', 'd', '--c', '[see] ok', '--tag', 'release:0.2']);
  assert.equal(agent.code, 1, agent.all);
  assert.match(agent.err, /ask the owner whether to reopen release:0\.2; if he does, .* tag release:0\.2 --reopen/);
  assert.equal(count(e), before);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  e.ok(['add', 'b', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  assert.deepEqual(titled(e, 'b').tags, ['release:0.2']);
}));

test('a tag with an unfinished card cannot be put under a closed tag, or under one that stands under it: the move is refused, names the tag to reopen, and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['tag', 'feature:z', '--parent', 'release:0.2', '--words', 'w']);
  closedOnRecord(e, 'release:0.2');
  e.ok(['add', 'open work', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  const before = count(e);
  const direct = e.run(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
  assert.equal(direct.code, 1, direct.all);
  assert.match(direct.err, /the tag release:0\.2 is closed, so feature:x with 1 unfinished card cannot be put under it, since the rules of release:0\.2 have ended; nothing is recorded/);
  assert.match(direct.err, /do: .* tag release:0\.2 --reopen --words "<the owner's exact words>", then run the command again/);
  const under = e.run(['tag', 'feature:x', '--parent', 'feature:z', '--words', 'w']);
  assert.equal(under.code, 1, under.all);
  assert.match(under.err, /the tag feature:z stands under release:0\.2, which is closed, so feature:x with 1 unfinished card cannot be put under it, since the rules of release:0\.2 have ended; nothing is recorded/);
  assert.equal(count(e), before);
}));

test('a tag with no unfinished card moves under a closed tag, and a tag with one moves once the closed tag is open again', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:0.2', '--words', 'w']);
  closedOnRecord(e, 'release:0.2');
  assert.match(e.ok(['tag', 'feature:y', '--parent', 'release:0.2', '--title', 'Y', '--words', 'w']), /^tag feature:y put under release:0\.2$/m);
  e.ok(['add', 'open work', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  assert.equal(e.run(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']).code, 1);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']), /^tag feature:x put under release:0\.2$/m);
}));

test('a bulk add into a closed tag is refused as a whole', withEnv({}, (e) => {
  closedRelease(e);
  const before = count(e);
  const r = e.run(['add', '-', '--words', 'w'], { input: JSON.stringify([{ title: 'x', criteria: ['[see] ok'] }, { title: 'y', criteria: ['[see] ok'], tags: ['release:0.2'] }]) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag release:0\.2 is closed/);
  assert.equal(count(e), before);
}));

test('an edit cannot file a card into a closed tag, and keeps the closed tag a card already has', withEnv({}, (e) => {
  closedRelease(e);
  e.ok(['add', 'b', '--c', '[see] ok', '--tag', 'one', '--words', 'w']);
  const kept = e.run(['edit', '1', '--tag', 'release:0.2', '--title', 'still here', '--words', 'w']);
  assert.equal(kept.code, 0, kept.all);
  const moved = e.run(['edit', '2', '--tag', 'release:0.2', '--words', 'w']);
  assert.equal(moved.code, 1, moved.all);
  assert.match(moved.err, /the tag release:0\.2 is closed: a card cannot be filed into it/);
  assert.deepEqual(titled(e, 'b').tags, ['one']);
}));

test('a found entry cannot go into a closed tag: the report is refused and nothing is recorded', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'b', '--c', '[see] ok', '--tag', 'old', '--words', 'w']);
  closedOnRecord(e, 'old');
  e.ok(['dispatch', '1', '--here']);
  const before = count(e);
  const r = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', tags: 'old' }] }) });
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag old is closed: a card cannot be filed into it, since the rules of old have ended; nothing is recorded/);
  assert.match(r.err, /then report again/);
  assert.equal(count(e), before);
}));
