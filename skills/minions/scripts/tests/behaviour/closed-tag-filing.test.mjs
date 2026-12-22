import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const tags = (e, no) => e.thing(no).tags;
const matter = (e, title, tag) => e.matter(title, ['--c', '[see] ok', ...(tag ? ['--tag', tag] : [])]);
const add = (title, ...flags) => ['add', title, '--result', 'record', '--c', '[see] ok', ...flags];

// A tag closes only when nothing under it is unfinished.
function close(e, tag, no) {
  e.ok(['done', String(no), '--note', 'n']);
  e.ok(['see', String(no), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  e.ok(['tag', tag, '--close', '--words', 'it shipped']);
}

function closedRelease(e) {
  e.board('g');
  const shipped = matter(e, 'a', 'release:0.2');
  e.ok(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
  close(e, 'release:0.2', shipped);
  return shipped;
}

test('a card cannot be added to a closed tag, or to one under it: the add is refused, names the tag to reopen, and records nothing', withEnv({}, (e) => {
  closedRelease(e);
  assert.equal(e.wrote(() => {
    const direct = e.run(add('b', '--tag', 'release:0.2', '--words', 'w'));
    assert.equal(direct.code, 1, direct.all);
    assert.match(direct.err, /the tag release:0\.2 is closed: a card cannot be filed into it, since the rules of release:0\.2 have ended; nothing is recorded/);
    assert.match(direct.err, /do: .* tag release:0\.2 --reopen, then run the command again/);
    const under = e.run(add('c', '--tag', 'feature:x', '--words', 'w'));
    assert.equal(under.code, 1, under.all);
    assert.match(under.err, /the tag feature:x stands under release:0\.2, which is closed: a card cannot be filed under it, since the rules of release:0\.2 have ended; nothing is recorded/);
    const agent = e.run(add('d', '--tag', 'release:0.2'));
    assert.equal(agent.code, 1, agent.all);
    assert.match(agent.err, /do: .* tag release:0\.2 --reopen, then run the command again/);
  }), false);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  const b = matter(e, 'b', 'release:0.2');
  assert.deepEqual(tags(e, b), ['release:0.2']);
}));

test('a tag with an unfinished card cannot be put under a closed tag, or under one that stands under it: the move is refused, names the tag to reopen, and records nothing', withEnv({}, (e) => {
  e.board('g');
  const shipped = matter(e, 'a', 'release:0.2');
  e.ok(['tag', 'feature:z', '--parent', 'release:0.2', '--words', 'w']);
  close(e, 'release:0.2', shipped);
  matter(e, 'open work', 'feature:x');
  assert.equal(e.wrote(() => {
    const direct = e.run(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']);
    assert.equal(direct.code, 1, direct.all);
    assert.match(direct.err, /the tag release:0\.2 is closed, so feature:x with 1 unfinished card cannot be put under it, since the rules of release:0\.2 have ended; nothing is recorded/);
    assert.match(direct.err, /do: .* tag release:0\.2 --reopen, then run the command again/);
    const under = e.run(['tag', 'feature:x', '--parent', 'feature:z', '--words', 'w']);
    assert.equal(under.code, 1, under.all);
    assert.match(under.err, /the tag feature:z stands under release:0\.2, which is closed, so feature:x with 1 unfinished card cannot be put under it, since the rules of release:0\.2 have ended; nothing is recorded/);
  }), false);
}));

test('a tag with no unfinished card moves under a closed tag, and a tag with one moves once the closed tag is open again', withEnv({}, (e) => {
  e.board('g');
  close(e, 'release:0.2', matter(e, 'a', 'release:0.2'));
  assert.match(e.ok(['tag', 'feature:y', '--parent', 'release:0.2', '--title', 'Y', '--words', 'w']), /^tag feature:y put under release:0\.2$/m);
  matter(e, 'open work', 'feature:x');
  assert.equal(e.run(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']).code, 1);
  e.ok(['tag', 'release:0.2', '--reopen', '--words', 'again']);
  assert.match(e.ok(['tag', 'feature:x', '--parent', 'release:0.2', '--words', 'w']), /^tag feature:x put under release:0\.2$/m);
}));

test('a bulk add into a closed tag is refused as a whole', withEnv({}, (e) => {
  closedRelease(e);
  assert.equal(e.wrote(() => {
    const r = e.run(['add', '-', '--words', 'w'], { input: JSON.stringify([{ title: 'x', result: 'record', criteria: ['[see] ok'] }, { title: 'y', result: 'record', criteria: ['[see] ok'], tags: ['release:0.2'] }]) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /the tag release:0\.2 is closed/);
  }), false);
}));

test('an edit cannot file a card into a closed tag, and keeps the closed tag a card already has', withEnv({}, (e) => {
  const shipped = closedRelease(e);
  const b = matter(e, 'b', 'one');
  const kept = e.run(['edit', String(shipped), '--tag', 'release:0.2', '--title', 'still here', '--words', 'w']);
  assert.equal(kept.code, 0, kept.all);
  const moved = e.run(['edit', String(b), '--tag', 'release:0.2', '--words', 'w']);
  assert.equal(moved.code, 1, moved.all);
  assert.match(moved.err, /the tag release:0\.2 is closed: a card cannot be filed into it/);
  assert.deepEqual(tags(e, b), ['one']);
}));

test('a found entry cannot go into a closed tag: the report is refused and nothing is recorded', withEnv({}, (e) => {
  e.board('g');
  const card = e.card('a');
  close(e, 'old', matter(e, 'b', 'old'));
  e.ok(['dispatch', String(card), '--here']);
  assert.equal(e.wrote(() => {
    const r = e.run(['report', 'B1', '-'], { input: JSON.stringify({ cards: { [card]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', tags: 'old' }] }) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /the tag old is closed: a card cannot be filed into it, since the rules of old have ended; nothing is recorded/);
    assert.match(r.err, /then report again/);
  }), false);
}));
