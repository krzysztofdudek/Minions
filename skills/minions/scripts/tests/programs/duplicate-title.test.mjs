import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv } from '../board.mjs';

const added = (e) => e.json(['list', 'cards', '--all']).cards.length;
const RECORD = ['--result', 'record'];
const add = (e, args) => e.ok(['add', ...RECORD, ...args]);
const refused = (e, args) => e.run(['add', ...RECORD, ...args]);
const tryLine = (r) => r.err.trimEnd().split('\n').at(-1);

function runTry(e, r) {
  const line = tryLine(r);
  assert.match(line, /^try: minions edit /);
  const done = spawnSync('sh', ['-c', line.slice('try: '.length)], { cwd: e.dir, encoding: 'utf8', env: e.env() });
  assert.equal(done.status, 0, done.stdout + done.stderr);
}

test('add refuses a title that is on the board, whatever its case, spaces and punctuation', withEnv({}, (e) => {
  e.board('g');
  add(e, ['--plain', 'The owner would lose time.', 'Back loses the pin', '--why', 'users lose their place', '--c', '[see] the pin stays']);
  const r = refused(e, ['--plain', 'The owner would lose time.', ' back  LOSES the-pin! ', '--why', 'seen again', '--c', '[see] after a reload too']);
  assert.equal(r.code, 1);
  assert.match(r.err, /card 1 \(ideas\) has this title already: "Back loses the pin"\. .*--again/);
  assert.equal(added(e), 1);

  runTry(e, r);
  const card = e.json(['show', '1']);
  assert.equal(card.why, 'users lose their place · seen again');
  assert.deepEqual(card.evidence.map((x) => x.text.replace(/.*?(the pin stays|after a reload too).*/, '$1')), ['the pin stays', 'after a reload too']);

  add(e, ['--plain', 'The owner would lose time.', 'Back loses the pin', '--again']);
  assert.equal(added(e), 2);
}));

test('the printed edit works for a call that carried only a title, and on an accepted card', withEnv({}, (e) => {
  e.board('g');
  add(e, ['a "quoted" card, $5', '--c', '[owner] I like it', '--tag', 'one', '--words', 'w']);
  e.ok(['tag', 'two', '--title', 'Second', '--words', 'w']);
  const bare = refused(e, ['--plain', 'The owner would lose time.', 'A quoted card $5']);
  assert.equal(bare.code, 1);
  assert.match(bare.err, /card 1 \(ready\)/);
  assert.match(tryLine(bare), /--plain "The owner would lose time\."/);
  runTry(e, bare);
  const tagged = refused(e, ['--plain', 'The owner would lose time.', 'A quoted card $5', '--tag', 'two', '--why', 'because']);
  assert.doesNotMatch(tryLine(tagged), /--tag/);
  runTry(e, tagged);
}));

test('a done or dropped card does not hold its title; a parked one does', withEnv({}, (e) => {
  e.board('g');
  add(e, ['shipped', '--done', '--words', 'w']);
  add(e, ['--plain', 'The owner would lose time.', 'gone']);
  e.ok(['drop', '2', '--why', 'no']);
  add(e, ['--plain', 'The owner would lose time.', 'later']);
  e.ok(['defer', '3', '--why', 'not now']);
  add(e, ['--plain', 'The owner would lose time.', 'Shipped.']);
  add(e, ['--plain', 'The owner would lose time.', 'gone']);
  assert.match(refused(e, ['--plain', 'The owner would lose time.', 'later']).err, /card 3 \(parked\)/);
  add(e, ['--plain', 'The owner would lose time.', 'C++ build']);
  add(e, ['--plain', 'The owner would lose time.', 'C build']);
}));

test('a list with a title that is on the board, or with one title twice, files nothing', withEnv({}, (e) => {
  e.board('g');
  add(e, ['--plain', 'The owner would lose time.', 'one']);
  const write = (list) => fs.writeFileSync(path.join(e.dir, 'cards.json'), JSON.stringify({ defaults: { plain: 'The owner would lose time.', result: 'record' }, cards: list }));
  write(['two', 'One!']);
  assert.match(e.run(['add', '--file', 'cards.json']).err, /card 1 \(ideas\) has this title already/);
  write(['two', 'Two']);
  assert.match(e.run(['add', '--file', 'cards.json']).err, /the list holds the title "Two" twice/);
  assert.equal(added(e), 1);
  e.ok(['add', '--file', 'cards.json', '--again']);
  assert.equal(added(e), 3);
}));
