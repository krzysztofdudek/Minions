import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from '../board.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', e.passing(check));
}

const duties = (e) => e.json(['duties']).duties;
// every duty the board ever owed, the oldest first, each read by its number
function everOwed(e) {
  const owed = [];
  for (let no = 1; ; no++) {
    const r = e.run(['show', `O${no}`, '--json']);
    if (r.code) {
      assert.match(r.err, new RegExp(`there is no duty O${no}`));
      return owed;
    }
    owed.push(JSON.parse(r.out));
  }
}

test('the table of what is owed outside is the owner\'s: without his words, or with a moment, column or system that does not exist, nothing is recorded', withEnv({}, (e) => {
  board(e);
  const wrote = e.wrote(() => {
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
  });
  assert.equal(wrote, false);
  assert.match(e.ok(['owed']), /^no line: nothing is owed outside when cards move$/m);

  assert.match(e.ok(['owed', 'JIRA', 'enters:doing', 'Move {key} to In Progress', '--words', 'jira moves when work starts']), /^jira · when the first card enters doing: "Move \{key\} to In Progress" is owed outside$/m);
  e.ok(['owed', 'jira', 'done', 'Close {ref}', '--words', 'and closes when all is done']);
  assert.deepEqual(e.ok(['owed']).trimEnd().split('\n'), [
    'owed outside when cards move (the owner\'s table):',
    'jira · when the first card enters doing: "Move {key} to In Progress" (owner via lead: "jira moves when work starts")',
    'jira · when all its cards are done: "Close {ref}" (owner via lead: "and closes when all is done")',
  ]);
  const line = e.json(['owed']).lines;
  assert.deepEqual(line.map((x) => [x.via, x.system, x.moment]), [['lead', 'jira', 'enter:doing'], ['lead', 'jira', 'done']]);
  assert.match(e.ok(['owed', 'jira', 'done', '--off', '--words', 'no closing']), /the line is off/);
  assert.deepEqual(e.json(['owed']).lines.map((l) => l.moment), ['enter:doing']);
}));

test('the first card of a reference that enters a column owes one duty for the reference, not repeated while it is open; it lists oldest first and only a caller closes it', withEnv({}, (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  const one = e.card('one', '[see] ok', ['--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[see] ok', ['--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  const three = e.card('three', '[see] ok', ['--ref', 'mail:7', '--words', 'w']);
  assert.deepEqual(duties(e), []);

  e.ok(['dispatch', String(one), '--here']);
  let open = duties(e);
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].label, open[0].ref, open[0].key, open[0].text, open[0].when, open[0].cards], ['O1', 'jira:A-1', 'A-1', 'Move A-1 to In Progress', 'the first card entered doing', [one, two]]);

  e.ok(['cancel', 'B1', '--why', 'again with both']);
  e.ok(['dispatch', String(two), '--here']);
  open = duties(e);
  assert.deepEqual(open.map((d) => [d.label, d.ref]), [['O1', 'jira:A-1'], ['O2', 'jira:A-2']], 'the same state is not owed twice');
  e.ok(['dispatch', String(three), '--here', '--force']);
  assert.equal(duties(e).length, 2, 'a system with no line owes nothing');
  e.ok(['next']);
  e.ok(['next', '--json']);
  assert.equal(duties(e).length, 2, 'looking at the board records nothing more');

  assert.match(e.ok(['duties']), new RegExp(`^O1 jira:A-1: "Move A-1 to In Progress" · the first card entered doing · since \\S+ · cards ${one} ${two}   → .* duty done O1 --note "…"$`, 'm'));
  assert.equal(e.run(['duty', 'done', 'O1']).code, 2);
  assert.match(e.ok(['duty', 'done', 'O1', '--note', 'moved in the tracker'], { env: { MINIONS_BY: 'console' } }), /^O1 jira:A-1: done: moved in the tracker$/m);
  assert.match(e.ok(['duty', 'skip', '2', '--why', 'moved with O1 already']), /^O2 jira:A-2: skipped/m);
  const again = e.run(['duty', 'done', '1', '--note', 'twice']);
  assert.equal(again.code, 1);
  assert.match(again.err, /O1 is done already, by console/);
  assert.deepEqual(duties(e).map((d) => d.label), []);
  assert.deepEqual(everOwed(e).map((d) => [d.label, d.state]), [['O1', 'done'], ['O2', 'skipped']]);
  assert.match(e.ok(['show', 'O1']), /^done by console at \S+: moved in the tracker$/m);
  assert.ok(!everOwed(e).some((d) => d.closed?.by === 'minions'), 'the tool closes no duty by itself');
}));

test('a reference whose cards are all done owes its line once, and a line set later does not reach back', withEnv({}, (e) => {
  board(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const dropped = e.card('dropped', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['drop', String(dropped), '--why', 'not ours', '--words', 'not ours']);
  assert.match(e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']), /^1 reference stands there already, so nothing is owed for it until it leaves and comes back: jira:A-1$/m);
  e.ok(['owed', 'jira', 'done', 'Close {key}', '--words', 'the table']);
  assert.deepEqual(duties(e), []);

  commitFile(e.dir, 'a.txt', '1\n', 'first');
  e.ok(['land', '--here', String(one), '--since', start]);
  assert.deepEqual(duties(e), [], 'one card of two done is not all done');
  const mid = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'b.txt', '2\n', 'second');
  e.ok(['land', '--here', String(two), '--since', mid]);
  const open = duties(e);
  assert.deepEqual(open.map((d) => [d.ref, d.moment, d.text, d.cards]), [['jira:A-1', 'done', 'Close A-1', [one, two]]]);
  e.ok(['next']);
  assert.equal(duties(e).length, 1);
}));

test('a reference holds one open duty: a newer state replaces it, a revert or a return owes the line for going back, and a state reached again owes again', withEnv({}, (e) => {
  board(e);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['owed', 'jira', 'back', 'Reopen {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'done', 'Close {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const open = () => duties(e).map((d) => d.text);
  const all = () => everOwed(e).map((d) => d.text);
  assert.deepEqual(open(), ['Select A-1'], 'a reference filed later starts from nothing');

  commitFile(e.dir, 'a.txt', '1\n', 'first');
  e.ok(['land', '--here', String(one), '--since', start]);
  assert.deepEqual(open(), ['Close A-1']);

  e.ok(['revert', 'B1', '--why', 'not wanted']);
  assert.deepEqual(open(), ['Reopen A-1']);

  const tip = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'a.txt', '2\n', 'again');
  e.ok(['land', '--here', String(one), '--since', tip]);
  assert.deepEqual(open(), ['Close A-1']);
  e.ok(['return', String(one), '--words', 'not this']);
  assert.deepEqual(open(), ['Reopen A-1']);
  assert.deepEqual(all(), ['Select A-1', 'Close A-1', 'Reopen A-1', 'Close A-1', 'Reopen A-1']);
  assert.deepEqual(everOwed(e).slice(0, 4).map((d) => [d.state, d.closed.by]), Array(4).fill(['skipped', 'minions']));
  e.ok(['list', 'cards']);
  assert.equal(all().length, 5, 'no duty twice for one moment');
}));

test('a duty for all done is withdrawn when the reference is no longer all done, and a further state is not undone by a card that enters an earlier column', withEnv({}, (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  const one = e.card('one', '[see] ok', ['--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['dispatch', String(one), '--here']);
  e.card('two', '[see] ok', ['--ref', 'jira:A-1', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress']);

  e.ok(['owed', 'mail', 'done', 'Answer {key}', '--words', 'the table']);
  const three = e.card('three', '[see] ok', ['--ref', 'mail:7', '--done', '--words', 'w']);
  e.ok(['see', String(three), '--note', 'looked'], { env: { MINIONS_BY: 'someone' } });
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress', 'Answer 7']);
  e.card('four', '[see] ok', ['--ref', 'mail:7', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress']);

  const five = e.card('five', '[see] ok', ['--ref', 'mail:8', '--done', '--words', 'w']);
  const six = e.card('six', '[see] ok', ['--words', 'w']);
  e.ok(['see', String(five), '--note', 'looked'], { env: { MINIONS_BY: 'someone' } });
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress', 'Answer 8']);
  e.ok(['edit', String(six), '--ref', 'mail:8']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Move A-1 to In Progress'], 'a card still to do pointed at the reference withdraws it too');
}));

test('a change of references records no duty, whether a card is pointed at another reference or loses one', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[see] ok', ['--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[see] ok', ['--words', 'w']);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['owed', 'jira', 'leave:ready', 'Unselect {key}', '--words', 'the table']);
  e.ok(['edit', String(one), '--replace-ref', 'jira:B-2']);
  e.ok(['edit', String(two), '--replace-ref', 'jira:C-3']);
  e.ok(['edit', String(two), '--replace-ref', '']);
  e.ok(['edit', String(one), '--replace-ref', 'jira:A-1']);
  assert.deepEqual(everOwed(e), []);

  e.ok(['dispatch', String(one), '--here']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Unselect A-1'], 'a card that moves afterwards owes as before');
  e.card('three', '[see] ok', ['--ref', 'jira:C-3', '--words', 'w']);
  assert.deepEqual(duties(e).map((d) => d.text), ['Unselect A-1', 'Select C-3'], 'a reference that lost every card starts from nothing');
}));
