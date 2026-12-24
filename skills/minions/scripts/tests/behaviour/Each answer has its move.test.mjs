import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cloneRepo, commitFile, git, makeRepo, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { dice } from '../Random orders kit.mjs';
import { play } from '../Random orders of the board kit.mjs';
import { heardByLead, keptBy, standingAfterEach } from '../Board on files kit.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { computeMoves } from '../../lib/moves.mjs';
import { ruleless } from '../../lib/news.mjs';

const TWO_WAYS = ['--context', 'There are two ways.', '--option', 'left => they go left', '--option', 'right => they go right', '--recommend', '1', '--because', 'it is shorter'];
const lead = (dir) => {
  fs.mkdirSync(path.join(dir, '.minions', 'local'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title: 'Shop • Lead' }));
};
const questions = (e) => Object.keys(keptBy(e).files).filter((file) => file.startsWith('questions/'));

// What is wrong on a board with the answered questions and the moves about them. An answer that made no rule is told by the brief of the open cards it is about.
function untold(board, moves) {
  const named = new Set(moves.flatMap(({ text, cmd }) => [...`${text} ${cmd}`.matchAll(/\bQ(\d+)\b/g)].map((m) => Number(m[1]))));
  const there = new Set([...board.questions.values()].map((q) => q.no));
  const briefs = new Set(ruleless(board, [...board.cards.values()].filter((c) => !['done', 'delivered', 'dropped'].includes(board.column(c)))));
  const waits = (q) => !!q.answer?.points && !board.questions.get(q.answer.points)?.answer;
  return [
    ...[...board.questions.values()].filter((q) => (q.answer || board.spoken.has(q.id)) && !named.has(q.no) && !briefs.has(q) && !waits(q)).map((q) => `Q${q.no} stays and has no move`),
    ...[...named].filter((no) => !there.has(no)).map((no) => `a move names Q${no}, which has gone`),
  ];
}

// orders that leave each thing to do that a question without a remark can have
for (const seed of [23, 29]) {
  test(`after any act of a random order each question that was answered and is on the board has a move in next, and each move that names a question names one that is there (seed ${seed})`, withEnv({}, (e) => {
    const { order, events } = play(e, dice(seed), 40, { spoken: true, owed: true });
    lead(e.dir);
    const ctx = engineCtx(e.dir, e.env());
    const reasons = new Set();
    const acts = heardByLead(events, dice(seed));
    const boards = standingAfterEach(acts);
    for (const [i, read] of boards.entries()) {
      // an answer and the rules it makes are one act
      if (acts[i + 1]?.answers) continue;
      const board = read();
      ctx.board = () => board;
      assert.deepEqual(untold(board, computeMoves(ctx)), [], `after ${i + 1} acts of ${order.join(', ')}`);
      for (const q of board.questions.values()) for (const one of board.leftToDo(q)) reasons.add(one);
    }
    assert.deepEqual([...reasons].sort(), ['act', 'hear', 'read', 'tick', 'undo']);
  }));
}

test('a machine that does not have the batch leaves the question of a remark as it stands, and the remark is not asked about again', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  const code = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), code);
  for (const m of [one, two]) m.ok('repo', 'add', 'shop', cloneRepo(code, path.join(e.base, `shop of ${m.name}`)));
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'deliver', 'pr', ...WORDS);
  lead(one.dir);
  const no = String(e.card('The window opens', '[see] it opens', [], { cwd: one.dir }));
  const wt = wtOf(one.ok('dispatch', no));
  commitFile(wt, 'window.txt', 'open', 'window');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  one.ok('pr', 'B1', 'https://forge.example/pull/1');
  const url = 'https://forge.example/pull/1#r1';
  one.ok('pr', 'B1', '--seen', '--gates', 'green', '--remark', url, '--mergeable', 'no');
  const ask = ['ask', 'May I make it darker?', ...TWO_WAYS, '--nothing-waits', '--scope', 'area:web', '--from', 'B1', '--remark', url];
  one.ok(...ask);
  e.ok(['answer', 'Q1', '--pick', '1', ...WORDS], { cwd: one.dir, env: { T3CODE_THREAD_ID: 't1', MINIONS_WORKTREES: undefined } });
  two.ok('sync');
  two.files('something else');
  one.ok('sync');
  assert.match(one.run(...ask).all, /is filed already, as Q1/);
  one.ok('cancel', 'B1', '--why', 'not now', ...WORDS);
  two.ok('sync');
  assert.deepEqual(questions(two), []);
}));

test('when the thread that asked leads the board on no machine any more, next tells the answer to whoever leads the board, and it counts as heard there', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  one.files('the window');
  lead(one.dir);
  for (const what of ['Which way?', 'How wide?']) one.ok('ask', what, ...TWO_WAYS, '--blocks', '1');
  two.ok('sync');
  two.ok('answer', 'Q1', '--pick', '2', ...WORDS);
  assert.doesNotMatch(two.ok('next'), /answered by/, 'the thread on the other machine is the one to hear it');
  assert.deepEqual(questions(two), ['questions/0/1.json', 'questions/0/2.json']);
  one.ok('watch', 'thread', '--off');
  one.ok('sync');
  assert.match(one.ok('next'), /^Q1 "Which way\?" answered by the owner at \S+: option 2 "right"/m);
  assert.deepEqual(questions(one), ['questions/0/2.json']);
  one.ok('sync');
  two.ok('sync');
  two.ok('answer', 'Q2', '--pick', '1', ...WORDS);
  assert.match(two.ok('next'), /^Q2 "How wide\?" answered by the owner/m);
  assert.deepEqual(questions(two), []);
}));
