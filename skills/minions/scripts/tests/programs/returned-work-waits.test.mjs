import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';
import { WORKER, runner, tick, settle, coming } from '../engine-kit.mjs';
import { NEWS_WAIT } from '../../lib/news.mjs';

// What came, by whom, since the last agent of a returned batch started; whether it is something new:
//
//   what came                                    by whom           before the start   after, on this card   after, on another card
//   an answer that decides                       owner or lead     no                 yes                   no
//   a new commit on the target it waits on or    a landing         no                 yes                   no
//   that touches its files
//   an edit of the criteria or why of the card   owner or lead     no                 yes                   no
//   an edit of the area or a tag of the card     anyone            no                 no                    no
//   an agreed text of a criterion it names       owner             no                 yes                   no
//   another criterion of that requirement        owner             no                 no                    no
//   a change of a requirement still on its way   lead              no                 no                    no
//   a rule that starts to reach it               owner             no                 yes                   no
//   a rule that stops reaching it                owner             no                 yes                   no
//   an edit by the engine, a sift or a run       the tool          no                 no                    no
// the round that starts an agent, its end, and the round that takes in what it left
async function round(e) {
  const out = tick(e);
  await settle(e);
  return out;
}

const RED = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work-B1.txt') ? 1 : 0);\n";

const waits = (e) => coming(e).filter(([, l]) => l === 'B1').map(([, , w]) => w);
const ruleNo = (out) => out.match(/\bD(\d+)\b/)[1];

async function comesBack(e) {
  await round(e);
  await round(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(waits(e), [NEWS_WAIT]);
}

async function startsAgain(e, what) {
  assert.deepEqual(waits(e), [null], `${what} is something new`);
  assert.match(await round(e), /started on B1/, what);
  await round(e);
}

function stays(e, what) {
  assert.deepEqual(waits(e), [NEWS_WAIT], `${what} is nothing new`);
  assert.doesNotMatch(tick(e), /started on B1/, what);
}

test('The engine starts no worker on a batch that came back or stopped, and opens no lead call on a thing, unless an answer, a new commit on the target or an edit of one of its cards came since its last agent started; the board shows such a batch or thing as waiting for something new.', withEnv({}, async (e) => {
  e.board('the goal', ['--local', '--check', `fast=${script(e, 'red.mjs', RED)}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['set', 'attempts', '20', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['tag', 'feature:other', '--title', 'Other work', '--words', 'it is another']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const leaf = e.leaf('pages', ['[see] it loads', '[see] it prints']);
  e.ok(['add', '--under', `${leaf}.1`, '--tag', 'feature:work', '--words', 'do it']);
  await comesBack(e);

  e.ok(['decide', 'Write short names.', '--scope', 'tag:feature:other', '--words', 'short names there']);
  stays(e, 'a rule on another tag');
  e.ok(['edit', String(leaf), '--replace-c', '[see] it loads', '--replace-c', '[see] it prints on two pages', '--words', 'on two pages']);
  stays(e, 'a change of a criterion the card does not name');

  const rule = ruleNo(e.ok(['decide', 'Use plain words.', '--scope', 'tag:feature:work', '--words', 'plain words']));
  await startsAgain(e, 'a rule that reaches the card');
  stays(e, 'the same rule after the next start');
  e.ok(['overturn', `D${rule}`, '--words', 'drop it']);
  await startsAgain(e, 'the end of a rule that reached the card');

  e.ok(['edit', String(leaf), '--replace-c', '[see] it loads fast', '--replace-c', '[see] it prints on two pages', '--words', 'it must be fast']);
  await startsAgain(e, 'a change of the agreed text of a criterion the card names');
  stays(e, 'the same text after the next start');
}));
