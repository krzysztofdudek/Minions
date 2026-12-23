import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { CARD_TELLS } from '../../lib/record/domain/cards.mjs';
import { CHANGE_TELLS, PRUNING } from '../../lib/record/domain/changes.mjs';
import { commitFile, git, readSpec, withEnv } from '../board.mjs';
import { actsIn } from '../Board on files kit.mjs';
import { PASSES, board, report, sentBack, state, verdict } from '../Mended findings kit.mjs';

const onTrial = { env: { MINIONS_TEST_PRESENT: '1' } };
// what every machine of the board gets, by the file, as the newest write has it
const shared = (e) => {
  const from = (...args) => git(path.join(e.dir, '.minions', 'record'), ...args);
  return new Map(from('ls-tree', '-r', '--name-only', 'board').split('\n').map((name) => [name, from('show', `board:${name}`)]));
};
const linesOf = (files) => [...files].filter(([name]) => name.startsWith('finished/')).flatMap(([, text]) => text.trimEnd().split('\n').map((line) => JSON.parse(line)));

// a card that was reported twice, sent back by a review, mended, looked at again and landed
function landedAfterReview(e) {
  board(e);
  const x = sentBack(e, 'result');
  commitFile(x.wt, 'page.txt', `${PASSES}\n`, 'the page is safe');
  report(x);
  if (state(x) !== 'landed') verdict(x);
  if (state(x) !== 'landed') e.ok(['land', x.label]);
  assert.equal(state(x), 'landed');
  return x;
}

test('a card with two reports, a review that sent it back, several runs and a landing leaves one finished line and the criterion it met, and no file of the board names a run, a report, a verdict or an agent', withEnv(onTrial, (e) => {
  const { card } = landedAfterReview(e);
  const said = e.json(['show', String(card)]);
  assert.equal(said.column, 'done');
  const files = shared(e);
  assert.deepEqual([...files.keys()].filter((name) => name.startsWith('cards/')), [], 'the file of the card went');
  const lines = linesOf(files);
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.deepEqual([line.no, line.title, line.ended.how], [Number(card), said.title, 'landed']);
  assert.deepEqual(line.serves.map((x) => x.criteria.map((c) => c.text)), [["nobody sees another one's page"]]);
  const met = [...files].filter(([name]) => name.startsWith('requirements/')).flatMap(([, text]) => JSON.parse(text).standing?.now ?? []).filter((x) => x.met);
  assert.equal(met.length, 1);

  const ids = [...new Set(actsIn(e).filter((x) => ['run', 'review.open', 'batch.open', 'batch.report'].includes(x.do)).map((x) => x.id))];
  assert.ok(ids.length >= 7, `two reports, two runs, two reviews and a batch at least: ${ids.length}`);
  for (const [name, text] of files) {
    assert.doesNotMatch(text, /"(?:[RVBA]\d+|[wr]\d+)"/, `${name} names a run, a review, a batch or an agent by its number`);
    assert.doesNotMatch(text, /"(?:proof|verdicts|reports|tail|exit)":/, `${name} holds what a report, a verdict or a run said`);
    for (const id of ids) assert.ok(!text.includes(`"${id}"`), `${name} names ${id}`);
  }
}));

test('a card that ended is shown whole from the history, and one that is brought back goes on with all it had', withEnv(onTrial, (e) => {
  const { card } = landedAfterReview(e);
  const shown = e.ok(['show', String(card)]);
  assert.match(shown, /nobody sees another one's page/);
  assert.match(shown, /critical/);
  const matter = String(e.matter('paint the door', ['--plain', 'The door is painted blue.', '--why', 'it is grey']));
  e.ok(['drop', matter, '--why', 'the door is gone', '--words', 'drop it']);
  assert.equal(linesOf(shared(e)).length, 2);
  assert.match(e.ok(['show', matter]), /it is grey/, 'the line does not hold why it was filed');
  e.ok(['reopen', matter, '--why', 'the door is back', '--words', 'bring it back']);
  const files = shared(e);
  assert.equal(linesOf(files).length, 1);
  const back = JSON.parse(files.get(`cards/0/${matter}.json`));
  assert.equal(back.why, 'it is grey');
  assert.match(e.ok(['show', matter]), /The door is painted blue/);
}));

// the names a table of the section of the specification on these kinds has, by the words in bold before it
function namedInSpec(kind) {
  const text = readSpec();
  const section = text.slice(text.indexOf('### 3.7 ')).split(/^#{2,3} /m)[1];
  const part = section.split(`**${kind}**`)[1]?.split(/^\*\*/m)[0] ?? '';
  return [...part.matchAll(/^\| `(\w+)` \|/gm)].map(([, name]) => name).sort();
}

for (const [kind, names] of [['A card and a requirement', CARD_TELLS.file], ['The line of a card that ended', CARD_TELLS.line], ['A change', CHANGE_TELLS.file], ['The line of a change that ended', CHANGE_TELLS.line], ['A pruning', PRUNING.names]]) {
  test(`the specification names every field the record may hold under "${kind}", and no other`, () => {
    assert.deepEqual(namedInSpec(kind), [...names].sort());
  });
}
