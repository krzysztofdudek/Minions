import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from '../board.mjs';
import { HEAD, WORKER, runner, tick, settle, coming } from '../engine-kit.mjs';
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
//
// A batch is asked about the cards it holds now, so for texts and rules alike:
//
//   what came                                    a card held       a card that left    a card never held
//   an agreed text it names changes              yes               no                  no
//   a rule starts to reach it                    yes               no                  no
//   a rule stops reaching it                     yes               no                  no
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

// the first turn on B1 reports only the card named in the file: the other one leaves the batch
const ONE_LEFT = `${HEAD}const root = process.env.MINIONS_ROOT;
const once = path.join(root, '..', 'reported');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync('work-B1.txt', 'x\\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'work');
  const held = fs.readFileSync(path.join(root, '..', 'held'), 'utf8');
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [held]: 'done' } }));
  fs.writeFileSync(path.join(root, '..', 'said'), m('report', 'B1').stdout);
} else {
${WORKER.slice(HEAD.length)}}
`;

test('a returned batch is asked about the agreed texts and the rules of the cards it holds now: not of one that left it, nor of one it never held', withEnv({}, async (e) => {
  e.board('the goal', ['--local', '--check', `fast=${script(e, 'red.mjs', RED)}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', ONE_LEFT), '--words', 'use the script']);
  e.ok(['set', 'attempts', '20', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  for (const t of ['work', 'held', 'left', 'never']) e.ok(['tag', `feature:${t}`, '--title', t, '--words', `${t} it is`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const cards = {};
  for (const [name, tags] of [['held', ['feature:work']], ['left', ['feature:work']], ['never', []]]) {
    const leaf = e.leaf(`${name} page`, '[see] it loads');
    const out = e.ok(['add', '--under', `${leaf}.1`, ...[...tags, `feature:${name}`].flatMap((t) => ['--tag', t]), '--area', 'pages', '--words', 'do it']);
    cards[name] = { leaf, no: out.match(/^(\d+) /m)[1] };
  }
  const decide = (text, name) => ruleNo(e.ok(['decide', text, '--scope', `tag:feature:${name}`, '--words', text]));
  const stopping = Object.fromEntries(Object.keys(cards).map((name) => [name, decide(`Keep ${name} short.`, name)]));
  fs.writeFileSync(path.join(e.base, 'held'), cards.held.no);
  await comesBack(e);
  assert.match(fs.readFileSync(path.join(e.base, 'said'), 'utf8'), new RegExp(`card ${cards.left.no} missing from the report: back in Ready`));
  e.ok(['drop', cards.left.no, '--why', 'not now', '--words', 'not now']);

  const pairs = {
    'an agreed text changes': (name) => e.ok(['edit', String(cards[name].leaf), '--replace-c', `[see] ${name} loads fast`, '--words', 'fast']),
    'a rule starts': (name) => decide(`Keep ${name} plain.`, name),
    'a rule stops': (name) => e.ok(['overturn', `D${stopping[name]}`, '--words', 'drop it']),
  };
  for (const name of ['left', 'never']) {
    for (const [what, happen] of Object.entries(pairs)) {
      happen(name);
      stays(e, `${what} on a card ${name === 'left' ? 'that left' : 'never held'}`);
    }
  }
  for (const [what, happen] of Object.entries(pairs)) {
    happen('held');
    await startsAgain(e, `${what} on a card held`);
  }
}));
