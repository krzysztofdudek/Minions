import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { codeAtRemote } from '../Two shops kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { snapshot, write } from '../sync-kit.mjs';

const ENV = { MINIONS_WORKTREES: undefined };
// the repository as it stands around the board, without what the board keeps for itself
function around(dir) {
  const { files, ...rest } = snapshot(dir);
  return { ...rest, files: Object.fromEntries(Object.entries(files).filter(([file]) => !file.includes('/.minions/record/'))) };
}
const columns = (m) => m.json('list', 'cards').cards.map((c) => [c.no, c.column]);

test('no act and no look of a shared board touches the files, the index or the branch of the repository around it, and what was written stands when another session stashes its work there', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  write(one.top, 'plan.md', 'plan\nstaged line\n');
  git(one.top, 'add', '--', 'plan.md');
  write(one.top, 'plan.md', 'plan\nstaged line\nunstaged line\n');
  write(one.top, 'draft.md', 'not tracked\n');
  const before = around(one.top);
  two.files('oil the lock');
  one.files('paint the door');
  one.goesAway();
  one.files('sweep the yard');
  one.comesBack();
  one.ok('sync');
  assert.deepEqual(around(one.top), before);

  git(one.top, 'stash', 'push', '-q', '--include-untracked', '-m', 'another session puts its work aside');
  const all = ['1 oil the lock', '2 paint the door', '3 sweep the yard', '4 wash the window'];
  assert.deepEqual(one.titles(), all.slice(0, 3));
  one.files('wash the window');
  git(one.top, 'stash', 'pop', '-q', '--index');
  assert.deepEqual(around(one.top), before);
  two.ok('sync');
  for (const m of [one, two]) assert.deepEqual(m.titles(), all);
}));

test('a shared board sends nothing more through a repository from the moment it works on that repository, and next says why', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two], there } = sharedBoard(e);
  const before = there();
  one.ok('repo', 'add', 'workspace', one.top);
  one.files('paint the door');
  assert.equal(there(), before);
  assert.match(one.run('sync').all, /the repository workspace the board works on, and a repository the board works on never carries its record/);
  assert.match(one.refused('answer', 'Q1', 'yes'), /Q1/);
  two.ok('sync');
  assert.deepEqual(two.titles(), []);
}));

test('a number names one thing on every machine: a matter, a question, a rule and a duty that two machines write have numbers of their own, also when one of them waited, what names them follows, and either machine closes a duty', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e, ['one', 'two'], (m) => m.ok('owed', 'jira', 'enter:dropped', 'Close {key}', ...WORDS));
  const writes = (m, away) => {
    if (away) m.goesAway();
    const first = m.files(`${m.name} paints`, '--ref', `jira:${m.name}`);
    const then = m.files(`${m.name} dries`, '--after', String(first));
    m.ok('ask', `Which red for ${m.name}?`, '--to', 'lead', '--blocks', String(then));
    m.ok('decide', `${m.name} paints it red`, '--scope', 'all', ...WORDS);
    if (away) m.comesBack();
  };
  writes(two, true);
  writes(one, false);
  assert.match(two.ok('sync'), /^sync: took in 5 acts from origin · sent 5 acts\nrenumbered: 1 → 3, 2 → 4, Q1 → Q2, D1 → D2$/m);
  one.ok('sync');
  for (const m of [one, two]) {
    assert.deepEqual(m.titles().sort(), ['1 one paints', '2 one dries', '3 two paints', '4 two dries']);
    assert.match(m.ok('show', '4'), /^blocked by: (?=.*\bcard 3\b).*\bQ2\b/m);
    assert.deepEqual(['Q1', 'Q2'].map((q) => m.json('show', q).text), ['Which red for one?', 'Which red for two?']);
    assert.deepEqual(m.json('list', 'decisions').decisions.map((d) => d.text).filter((text) => /red$/.test(text)), ['one paints it red', 'two paints it red']);
  }
  one.ok('drop', '1', '--why', 'the door stays', ...WORDS);
  two.ok('drop', '3', '--why', 'the door stays', ...WORDS);
  one.ok('sync');
  const owed = (m) => m.json('duties').duties.map((d) => [d.label, d.ref]);
  for (const m of [one, two]) assert.deepEqual(owed(m), [['O1', 'jira:one'], ['O2', 'jira:two']]);
  two.ok('duty', 'done', 'O1', '--note', 'moved');
  one.ok('duty', 'done', 'O2', '--note', 'moved');
  two.ok('sync');
  for (const m of [one, two]) assert.deepEqual(owed(m), []);
}));

test('while one machine works a card of a board in a topic folder to its landing and another finishes a matter by its report, each sees what the other did', withEnv(ON_TRIAL, (e) => {
  const code = codeAtRemote(e);
  const { machines: [one, two] } = sharedBoard(e);
  for (const m of [one, two]) m.ok('repo', 'add', 'shop', cloneRepo(code, path.join(e.base, `shop of ${m.name}`)));
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'deliver.shop', 'push', ...WORDS);
  one.ok('set', 'worktrees', `${one.top}.trees/{name}`, ...WORDS);
  const work = e.card('The door shuts', '[see] it shuts', [], { cwd: one.dir });
  const checkout = one.ok('dispatch', String(work)).match(/^B\d+ open: .* · (.+)$/m)[1];
  const matter = two.files('oil the lock');
  const batch = two.ok('dispatch', String(matter), '--here').match(/^(B\d+) open/m)[1];
  write(two.dir, 'lock.md', 'The lock is oiled.\n');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [matter]: { state: 'done', proof: 'lock.md' } }, not_covered: 'nothing' }));
  two.ok('report', batch, '--file', file);
  commitFile(checkout, 'door.txt', 'shut\n', `${work}: door`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: checkout, env: ENV }), /^B1 landed at [0-9a-f]{7}/m);
  for (const m of [two, one]) m.ok('sync');
  assert.deepEqual(columns(two), columns(one));
  const now = Object.fromEntries(columns(two));
  assert.deepEqual([now[work], now[matter]], ['checking', 'checking']);
}));
