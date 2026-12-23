import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, makeRepo, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard, workspaces } from '../Shared present kit.mjs';

const HIS_WORDS = /the owner's: it needs his exact words/;
const boards = (origin) => git(origin, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads/minions-board').split('\n').filter(Boolean);

test('a board is shared only with the owner\'s words, by init as by share, and from then on each act of each command is on the remote when the command ends, with no setting', withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two] } = workspaces(e);
  assert.match(one.refused('init', 'sell shoes', '--shared'), HIS_WORDS);
  assert.ok(!fs.existsSync(path.join(one.dir, '.minions')));
  one.ok('init', 'sell shoes', '--local', '--words', 'go');
  one.files('paint the door');
  const before = one.tip();
  assert.match(one.refused('share'), HIS_WORDS);
  assert.equal(one.tip(), before);
  assert.deepEqual(boards(origin), []);

  assert.match(one.ok('share', '--words', 'share it'), /it is on the branch minions-board\/\w+ of origin now, and every act goes there when it is made/);
  const there = () => {
    const found = boards(origin);
    assert.equal(found.length, 1);
    return found[0].split(' ')[1];
  };
  assert.equal(there(), one.tip());
  git(one.top, 'add', '--', 'Topics');
  git(one.top, 'commit', '-qm', 'the board');
  git(one.top, 'push', '-q');
  git(two.top, 'pull', '-q', '--no-rebase');
  assert.match(two.refused('next'), /this clone has not synced the record yet: it is on minions-board\//);
  two.ok('sync');
  assert.deepEqual(two.titles(), ['1 paint the door']);

  const acts = [
    ['add', 'oil the lock', '--plain', 'The lock is oiled.', '--result', 'record', '--c', '[see] ok', ...WORDS],
    ['edit', '1', '--title', 'paint the door red', ...WORDS],
    ['edit', '1', '--tag', 'outside', ...WORDS],
    ['tag', 'outside', '--title', 'Outside', ...WORDS],
    ['decide', 'doors are red', '--scope', 'all', ...WORDS],
    ['ask', 'Which red?', '--to', 'lead', '--blocks', '1'],
    ['answer', 'Q1', 'the dark one'],
    ['set', 'wip', '4', ...WORDS],
    ['drop', '2', '--why', 'the lock is new', ...WORDS],
    ['goal', 'sell red shoes', ...WORDS],
  ];
  acts.forEach((args, i) => {
    const [mine, other] = i % 2 ? [two, one] : [one, two];
    const was = there();
    mine.ok(...args);
    assert.notEqual(there(), was, `${args.join(' ')} is on the remote`);
    assert.equal(there(), mine.tip(), args.join(' '));
    other.ok('sync');
    assert.equal(other.tip(), mine.tip(), args.join(' '));
  });
  assert.deepEqual([one.card(1).title, one.card(2).column], ['paint the door red', 'dropped']);

  const tip = there();
  for (const key of ['sync.push', 'sync.keep']) assert.match(one.refused('set', key, '5', ...WORDS), new RegExp(`there is no ${key.replace('.', '\\.')} on this board`));
  assert.doesNotMatch(one.ok('config'), /sync\.(push|keep)/);
  assert.match(one.refused('drop', '1'), /why/);
  assert.equal(there(), tip);
}));

test('init --shared with the owner\'s words has the board on the remote before the first act, and without a remote it goes there with the first act after one is named', withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two] } = workspaces(e);
  one.ok('init', 'sell shoes', '--shared', '--words', 'go');
  assert.equal(boards(origin)[0].split(' ')[1], one.tip());

  git(two.top, 'remote', 'remove', 'origin');
  two.ok('init', 'sell hats', '--shared', '--words', 'go');
  const no = two.files('paint the door');
  assert.match(two.ok('dispatch', String(no), '--here'), /B1 open/, 'nobody else can have a board that never left');
  assert.equal(boards(origin).length, 1);
  git(two.top, 'remote', 'add', 'origin', origin);
  two.files('oil the lock');
  assert.equal(boards(origin).length, 2);
  assert.ok(boards(origin).some((line) => line.endsWith(two.tip())));
  git(two.top, 'remote', 'remove', 'origin');
  assert.match(two.refused('dispatch', '2', '--here'), /has no remote to carry the record through, so this act cannot be made/);
}));

// what a machine without the remote did, on a board that another machine changed meanwhile: set up on both, then each its own, and what holds after the sync
const MEANWHILE = {
  'a thing that is filed takes the next number': {
    away: (m) => m.files('sweep the yard'),
    there: (m) => m.files('oil the lock'),
    holds(one, two, said) {
      assert.match(said, /renumbered: 2 → 3/);
      assert.deepEqual(one.titles(), ['1 paint the door', '2 oil the lock', '3 sweep the yard']);
    },
  },
  'a list takes what both add to it': {
    away: (m) => m.ok('edit', '1', '--tag', 'outside', ...WORDS),
    there: (m) => m.ok('edit', '1', '--tag', 'spring', ...WORDS),
    holds: (one) => assert.deepEqual([...one.card(1).tags].sort(), ['outside', 'spring']),
  },
  'a field that reads as it did is changed, whatever else changed in the thing': {
    away: (m) => m.ok('edit', '1', '--title', 'paint the red door', ...WORDS),
    there: (m) => m.ok('edit', '1', '--plain', 'The door is red.', ...WORDS),
    holds: (one) => assert.deepEqual([one.card(1).title, one.card(1).plain], ['paint the red door', 'The door is red.']),
  },
  'a field that reads otherwise keeps its text, and the act is set aside with both': {
    away: (m) => m.ok('edit', '1', '--title', 'paint the blue door', ...WORDS),
    there: (m) => m.ok('edit', '1', '--title', 'paint the green door', ...WORDS),
    aside: /the title of card 1 \(paint the green door\) reads otherwise since you read it, by two on \S+ at \S+: it was "paint the door" and is "paint the green door"; this act writes "paint the blue door"/,
    holds: (one) => assert.equal(one.card(1).title, 'paint the green door'),
  },
  'a thing that ended keeps its end, and the act is set aside with who ended it and when': {
    away: (m) => m.ok('edit', '1', '--title', 'paint the blue door', ...WORDS),
    there: (m) => m.ok('drop', '1', '--why', 'the door is new', ...WORDS),
    aside: /card 1 \(paint the door\) is dropped since you read it, by two on \S+ at \d{4}-\S+/,
    holds: (one) => assert.deepEqual([one.card(1).title, one.card(1).column], ['paint the door', 'dropped']),
  },
  'a setting that reads otherwise keeps its value': {
    away: (m) => m.ok('set', 'rounds', '5', ...WORDS),
    there: (m) => m.ok('set', 'rounds', '6', ...WORDS),
    aside: /the setting rounds reads otherwise since you read it/,
    holds: (one) => assert.match(one.ok('config'), /^rounds = 6$/m),
  },
};

test('what is written while the remote is away stays on that machine alone and goes with its next sync, on the state that others left: it fits, or it is set aside and next names it there', async (t) => {
  for (const [name, { away, there, aside, holds }] of Object.entries(MEANWHILE)) {
    await t.test(name, withEnv(ON_TRIAL, (e) => {
      const { machines: [one, two], there: tip } = sharedBoard(e);
      one.files('paint the door');
      const start = tip();
      one.goesAway();
      away(one);
      assert.equal(tip(), start);
      assert.match(one.ok('next'), /^record: shared, with 1 act that waits on this machine for origin/m);
      there(two);
      one.comesBack();
      const said = one.ok('sync');
      assert.equal(one.tip(), tip());
      two.ok('sync');
      assert.equal(two.tip(), tip());
      assert.match(said, aside ? /nothing waited here|^set aside/m : /sent 1 act/);
      for (const text of [said, one.ok('next')]) aside ? assert.match(text, aside) : assert.doesNotMatch(text, /set aside/);
      assert.doesNotMatch(two.ok('next'), /set aside/, 'only the machine that made the act names it');
      assert.doesNotMatch(one.ok('next'), /unsynced|waits? on this machine/);
      holds(one, two, said);
    }));
  }
});

test('with the remote away an act that must happen once is refused and leaves nothing, and a matter, a question and an edit are written', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two], there } = sharedBoard(e);
  one.files('paint the door');
  one.files('sweep the yard');
  one.ok('repo', 'add', 'shop', makeRepo(path.join(e.base, 'code')));
  one.ok('set', 'product', 'shop', ...WORDS);
  const leaf = String(e.leaf('The door shuts', '[see] it shuts', [], { cwd: one.dir }));
  one.ok('ask', 'Which red?', '--to', 'lead', '--blocks', '1');
  const [tip, mine] = [there(), one.tip()];
  one.goesAway();
  for (const args of [
    ['dispatch', '2', '--here'],
    ['answer', 'Q1', 'the dark one'],
    ['add', '--under', `${leaf}.1`, ...WORDS],
  ]) {
    assert.match(one.refused(...args), /the remote of the shared record was not reached .* this act has to happen once for all machines of the board, so it is made only there; nothing is written/);
    assert.equal(one.tip(), mine, `${args.join(' ')} left ${git(path.join(one.dir, '.minions', 'record'), 'log', '--format=%s', `${mine}..board`)}`);
  }
  const no = one.files('oil the lock');
  assert.match(one.ok('ask', 'Which oil?', '--to', 'lead', '--blocks', String(no)), /^this waits on this machine and is sent with the next act or .*sync: /m);
  one.ok('edit', String(no), '--title', 'oil both locks', ...WORDS);
  assert.equal(there(), tip);
  one.comesBack();
  assert.match(one.ok('sync'), /sent 3 acts/);
  two.ok('sync');
  assert.equal(two.card(no).title, 'oil both locks');
  one.ok('answer', 'Q1', 'the dark one');
  assert.equal(there(), one.tip());
}));

test('a sync that git cannot carry out says what git said, and the board stands unsynced until one goes through', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  const arrived = path.join(one.dir, '.minions', 'record', 'refs', 'arrived');
  fs.rmSync(arrived, { recursive: true, force: true });
  fs.writeFileSync(arrived, '');
  const said = one.refused('sync');
  assert.match(said, /sync stopped: /);
  assert.doesNotMatch(said, /internal error/);
  const since = one.ok('next').match(/^record unsynced since (\S+): /m)?.[1];
  assert.match(String(since), /^\d{4}-\d\d-\d\dT/);
  one.refused('sync');
  assert.match(one.ok('owner'), new RegExp(`^the record stands unsynced since ${since}: `, 'm'));
  assert.equal(e.owner({ cwd: one.dir }).unsynced.since, since, 'the first of the stopped looks');
  assert.equal(e.state({ cwd: one.dir }).board.unsynced.since, since, 'the page reads it');
  fs.rmSync(arrived);
  two.files('paint the door');
  one.ok('sync');
  assert.doesNotMatch(one.ok('next'), /unsynced/);
  assert.deepEqual(one.titles(), ['1 paint the door']);
}));
