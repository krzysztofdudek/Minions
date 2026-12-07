import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from './helpers.mjs';
import { act } from '../lib/server.mjs';
import { engineCtx, engineTick } from '../lib/engine.mjs';
import { sessionContext } from '../lib/hook.mjs';

const PLAIN = 'The ticket in the tracker would lag behind the work.';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

const duties = (e, all = false) => e.json(['duties', ...(all ? ['--all'] : [])]).duties;

test('the table of what is owed outside is the owner\'s: without his words, or with a moment, column or system that does not exist, nothing is recorded', withEnv({}, (e) => {
  board(e);
  const before = e.events().length;
  for (const [args, why, code] of [
    [['owed', 'jira', 'enter:doing', 'Move {key}'], /is the owner's: it needs his exact words/, 1],
    [['owed', 'jira', 'enter:doing', 'Move {key}', '--by', 'owner'], /is the owner's: it needs his exact words/, 1],
    [['owed', 'jira', 'enter:nowhere', 'Move {key}', '--words', 'w'], /nowhere is no column/, 1],
    [['owed', 'jira', 'sideways', 'Move {key}', '--words', 'w'], /is no moment/, 1],
    [['owed', 'two words', 'done', 'Close', '--words', 'w'], /is no system/, 1],
    [['owed', 'jira', 'done', '--words', 'w'], /needs the text/, 2],
    [['owed', 'jira', 'done', '--off', '--words', 'w'], /has no line for jira when all its cards are done/, 1],
  ]) {
    const r = e.run(args);
    assert.equal(r.code, code, args.join(' '));
    assert.match(r.err, why);
  }
  const agent = e.run(['owed', 'jira', 'done', 'Close {key}'], { env: { MINIONS_BY: 'owner' } });
  assert.equal(agent.code, 1);
  assert.equal(e.events().length, before);
  assert.match(e.ok(['owed']), /^no line: nothing is owed outside when cards move$/m);

  assert.match(e.ok(['owed', 'JIRA', 'enters:doing', 'Move {key} to In Progress', '--words', 'jira moves when work starts']), /^jira · when the first card enters doing: "Move \{key\} to In Progress" is owed outside$/m);
  e.ok(['owed', 'jira', 'done', 'Close {ref}', '--words', 'and closes when all is done']);
  assert.deepEqual(e.ok(['owed']).trimEnd().split('\n'), [
    'owed outside when cards move (the owner\'s table):',
    'jira · when the first card enters doing: "Move {key} to In Progress" (owner via lead: "jira moves when work starts")',
    'jira · when all its cards are done: "Close {ref}" (owner via lead: "and closes when all is done")',
  ]);
  const line = e.events().filter((x) => x.do === 'owed.line');
  assert.deepEqual(line.map((x) => [x.by, x.system, x.moment]), [['owner', 'jira', 'enter:doing'], ['owner', 'jira', 'done']]);
  assert.match(e.ok(['owed', 'jira', 'done', '--off', '--words', 'no closing']), /the line is off/);
  assert.deepEqual(e.json(['owed']).lines.map((l) => l.moment), ['enter:doing']);
}));

test('the first card of a reference that enters a column owes one duty for the reference, not repeated while it is open; it lists oldest first and only a caller closes it', withEnv({}, (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] ok', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  e.ok(['add', 'three', '--c', '[see] ok', '--ref', 'mail:7', '--words', 'w']);
  assert.deepEqual(duties(e), []);

  e.ok(['dispatch', '1', '--here']);
  let open = duties(e);
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].label, open[0].ref, open[0].key, open[0].text, open[0].when, open[0].cards], ['O1', 'jira:A-1', 'A-1', 'Move A-1 to In Progress', 'the first card entered doing', [1, 2]]);

  e.ok(['cancel', 'B1', '--why', 'again with both']);
  e.ok(['dispatch', '2', '--here']);
  open = duties(e);
  assert.deepEqual(open.map((d) => [d.label, d.ref]), [['O1', 'jira:A-1'], ['O2', 'jira:A-2']], 'the same state is not owed twice');
  e.ok(['dispatch', '3', '--here', '--force']);
  assert.equal(duties(e).length, 2, 'a system with no line owes nothing');
  e.ok(['next']);
  e.ok(['board', '--json']);
  assert.equal(duties(e).length, 2, 'looking at the board records nothing more');

  assert.match(e.ok(['duties']), /^O1 jira:A-1: "Move A-1 to In Progress" · the first card entered doing · since \S+ · cards 1 2   → .* duty done O1 --note "…"$/m);
  assert.equal(e.run(['duty', 'done', 'O1']).code, 2);
  assert.match(e.ok(['duty', 'done', 'O1', '--note', 'moved in the tracker'], { env: { MINIONS_BY: 'console' } }), /^O1 jira:A-1: done: moved in the tracker$/m);
  assert.match(e.ok(['duty', 'skip', '2', '--why', 'moved with O1 already']), /^O2 jira:A-2: skipped/m);
  const again = e.run(['duty', 'done', '1', '--note', 'twice']);
  assert.equal(again.code, 1);
  assert.match(again.err, /O1 is done already, by console/);
  assert.deepEqual(duties(e).map((d) => d.label), []);
  assert.deepEqual(duties(e, true).map((d) => [d.label, d.state]), [['O1', 'done'], ['O2', 'skipped']]);
  assert.match(e.ok(['show', 'O1']), /^done by console at \S+: moved in the tracker$/m);
  assert.ok(!e.events().some((x) => (x.do === 'duty.done' || x.do === 'duty.skip') && x.by === 'minions'), 'the tool closes no duty by itself');
}));

test('a reference whose cards are all done owes its line once, and a line set later does not reach back', withEnv({}, (e) => {
  board(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'dropped', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['drop', '3', '--why', 'not ours', '--words', 'not ours']);
  assert.match(e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']), /^1 reference stands there already, so nothing is owed for it until it leaves and comes back: jira:A-1$/m);
  e.ok(['owed', 'jira', 'done', 'Close {key}', '--words', 'the table']);
  assert.deepEqual(duties(e), []);

  commitFile(e.dir, 'a.txt', '1\n', 'first');
  e.ok(['land', '--here', '1', '--since', start]);
  assert.deepEqual(duties(e), [], 'one card of two done is not all done');
  const mid = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'b.txt', '2\n', 'second');
  e.ok(['land', '--here', '2', '--since', mid]);
  const open = duties(e);
  assert.deepEqual(open.map((d) => [d.ref, d.moment, d.text, d.cards]), [['jira:A-1', 'done', 'Close A-1', [1, 2]]]);
  e.ok(['next']);
  assert.equal(duties(e).length, 1);
}));

test('a reference holds one open duty: a newer state replaces it, a revert or a return owes the line for going back, and a state reached again owes again', withEnv({}, (e) => {
  board(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['owed', 'jira', 'back', 'Reopen {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'done', 'Close {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  const open = () => duties(e).map((d) => d.text);
  const all = () => duties(e, true).map((d) => d.text);
  assert.deepEqual(open(), ['Select A-1'], 'a reference filed later starts from nothing');

  commitFile(e.dir, 'a.txt', '1\n', 'first');
  e.ok(['land', '--here', '1', '--since', start]);
  assert.deepEqual(open(), ['Close A-1']);

  e.ok(['revert', 'B1', '--why', 'not wanted']);
  assert.deepEqual(open(), ['Reopen A-1']);

  const tip = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'a.txt', '2\n', 'again');
  e.ok(['land', '--here', '1', '--since', tip]);
  assert.deepEqual(open(), ['Close A-1']);
  e.ok(['return', '1', '--words', 'not this']);
  assert.deepEqual(open(), ['Reopen A-1']);
  assert.deepEqual(all(), ['Select A-1', 'Close A-1', 'Reopen A-1', 'Close A-1', 'Reopen A-1']);
  assert.deepEqual(duties(e, true).slice(0, 4).map((d) => [d.state, d.closed.by]), Array(4).fill(['skipped', 'minions']));
  e.ok(['list', 'cards']);
  assert.equal(all().length, 5, 'no duty twice for one moment');
}));

test('a duty for all done is withdrawn when the reference is no longer all done, and a further state is not undone by a card that enters an earlier column', withEnv({}, (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['dispatch', '1', '--here']);
  e.ok(['add', 'two', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress']);

  e.ok(['owed', 'mail', 'done', 'Answer {key}', '--words', 'the table']);
  e.ok(['add', 'three', '--c', '[see] ok', '--ref', 'mail:7', '--done', '--words', 'w']);
  e.ok(['see', '3', '--note', 'looked'], { env: { MINIONS_BY: 'someone' } });
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress', 'Answer 7']);
  e.ok(['add', 'four', '--c', '[see] ok', '--ref', 'mail:7', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress']);

  e.ok(['add', 'five', '--c', '[see] ok', '--ref', 'mail:8', '--done', '--words', 'w']);
  e.ok(['add', 'six', '--c', '[see] ok', '--words', 'w']);
  e.ok(['see', '5', '--note', 'looked'], { env: { MINIONS_BY: 'someone' } });
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress', 'Answer 8']);
  e.ok(['edit', '6', '--ref', 'mail:8']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress'], 'a card still to do pointed at the reference withdraws it too');
}));

test('a change of references records no duty, whether a card is pointed at another reference or loses one', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] ok', '--words', 'w']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'leave:ready', 'Unselect {key}', '--words', 'the table']);
  e.ok(['edit', '1', '--replace-ref', 'jira:B-2']);
  e.ok(['edit', '2', '--replace-ref', 'jira:C-3']);
  e.ok(['edit', '2', '--replace-ref', '']);
  e.ok(['edit', '1', '--replace-ref', 'jira:A-1']);
  assert.deepEqual(duties(e, true), []);

  e.ok(['dispatch', '1', '--here']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Unselect A-1'], 'a card that moves afterwards owes as before');
  e.ok(['add', 'three', '--c', '[see] ok', '--ref', 'jira:C-3', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Unselect A-1', 'Select C-3'], 'a reference that lost every card starts from nothing');
}));

test('open duties show apart from what waits on the owner in next, owner, board --json, the session start and the page; an act on the page and the engine record them too', withEnv({}, async (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['add', 'idea', '--plain', PLAIN, '--ref', 'jira:A-9']);
  assert.deepEqual(duties(e), [], 'an idea is not in ready');
  assert.equal((await act(e.dir, { do: 'accept', cards: '1' })).ok, true);
  assert.deepEqual(e.events().filter((x) => x.do === 'duty').map((x) => x.text), ['Select A-9'], 'the page records the duty');

  const next = e.ok(['next']);
  assert.match(next, /^owed outside: 1 duty, for a caller with access to that system {5}→ .* duties$/m);
  assert.match(next, /^- O1 jira:A-9: "Select A-9" · the first card entered ready · since \S+ · cards 1$/m);
  assert.doesNotMatch(next, /^on the owner:/m);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you: nothing$/m);
  assert.match(owner, /^owed outside: 1 duty/m);
  assert.deepEqual(e.json(['owner']).owed.map((d) => d.label), ['O1']);
  const j = e.json(['board']);
  assert.deepEqual(j.owed.map((d) => [d.label, d.ref, d.text, d.state]), [['O1', 'jira:A-9', 'Select A-9', 'open']]);
  assert.deepEqual(j.waiting, []);
  assert.equal(j.board.engine.waitsOnOwner ?? 0, 0);
  assert.ok(!j.feed.some((f) => /ref\.state/.test(f.text)));
  assert.ok(j.feed.some((f) => f.text === 'O1 owed outside for jira:A-9: Select A-9'));
  assert.match(sessionContext(engineCtx(e.dir)), /^owed outside: 1 duty/m);

  e.ok(['add', 'from the engine', '--plain', PLAIN, '--ref', 'jira:B-1']);
  const ctx = engineCtx(e.dir);
  ctx.append([{ do: 'card.accept', cards: [e.events().find((x) => x.do === 'card.add' && x.title === 'from the engine').id] }], { by: 'owner', via: 'test', words: 'take it' });
  assert.equal(e.events().filter((x) => x.do === 'duty').length, 1);
  engineTick(engineCtx(e.dir));
  assert.deepEqual(e.events().filter((x) => x.do === 'duty').map((x) => x.ref), ['jira:A-9', 'jira:B-1'], 'the engine records it at its pass');
}));
