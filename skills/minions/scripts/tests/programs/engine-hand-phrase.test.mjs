import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, midday, wtOf } from '../board.mjs';
import { engineCtx, Tick } from '../../lib/engine.mjs';
import { Refusal } from '../../lib/util.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { HEAD, GO, go, runner, tick, settle } from '../engine-kit.mjs';
import { setup, card, questions } from '../engine-tree-kit.mjs';

const leadCalls = (e) => e.json(['list', 'agents']).agents.filter((x) => x.label.startsWith('L'));

test('engine: review refuses to take over a review whose engine reviewer is still at work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'slow.mjs', `${HEAD}${GO}`), '--words', 'use the script']);
  card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  const r = e.run(['review', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /V1 is open on B1 and its reviewer A2 is at work/);
  go(e, 'V1');
  await settle(e);
}));

test('engine: no call is opened only to write the line of a card for the owner, rewrite a question in his language, write the phrases of the tool or read an answer, and phrase is no command', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.', '--result', 'record']);
  e.ok(['ask', '--scope', 'once', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--pick', '1', '--words', 'niech tak zostanie']);
  for (let i = 0; i < 2; i++) {
    tick(e);
    await settle(e);
  }
  assert.deepEqual(leadCalls(e), [], 'no lead call is opened');
  assert.equal(questions(e).length, 1, 'the engine asks nothing of its own');
  const idea = e.owner().waiting.find((w) => w.kind === 'idea');
  assert.deepEqual(idea.told.slice(0, 2), ['A new idea, not agreed yet: Die Rechnungsseite lädt schneller.', 'Nobody works on it until you take it.'], 'what waits on him is told in English at once, not held back for a phrase');
  assert.doesNotMatch(e.ok(['next']), /answer Q1/, 'whoever heard the answer named the option, so nothing of it waits to be read');
  assert.doesNotMatch(e.ok(['help']), /\bphrase\b/);
  assert.notEqual(e.run(['phrase']).code, 0);
}));

test('engine: a defect the tool files into work carries its title as its line for the owner, and no call is opened to write one', withEnv({ env: midday() }, async (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.board('the goal', e.passing(check));
  e.ok(['probe', String(e.leaf('the suite stays green', '[run] the suite is green')), '--test', 'fast']);
  const menu = e.card('menu', '[run] green', ['--tag', 'feature:work', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', String(menu)]));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const filed = e.json(['list', 'cards']).cards.find((c) => c.kind === 'defect');
  const defect = e.thing(filed.no);
  assert.match(defect.title, /^the suite stays green \(criterion 1\)/);
  // it reads as the requirement it stands under does, title and line alike
  assert.deepEqual([defect.kind, defect.column, defect.plain], ['defect', 'ready', 'the suite stays green.']);
  assert.deepEqual(leadCalls(e), [], 'no lead call is opened');
  assert.equal(questions(e).length, 0);
}));

test('engine: a runner that cannot start asks the owner nothing: next and the watch name the wait with its cause, recorded once, until a runner setting changes', withEnv({}, (e) => {
  setup(e);
  const secured = card(e, 'secure it', '[see] it is safe', ['--area', 'a']);
  e.ok(['dispatch', String(secured)]);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  const start = () => new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  assert.equal(e.wrote(start), true);
  assert.equal(e.wrote(start), false, 'recorded once');
  assert.equal(questions(e).length, 0);
  assert.match(e.ok(['next']), /^the reviewer runner could not start on B1 at .+ \("the record's path \/a b holds a character that a runner prompt cannot carry"\): the engine tries it again each round, and the wait ends once an agent of it starts or runner\.reviewer is changed$/m);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck').map((x) => x.line.split(' at ')[0]), ['the engine waits: the reviewer runner could not start on B1']);
  e.ok(['set', 'runner.reviewer.cmd', '', '--words', 'no reviewer']);
  assert.doesNotMatch(e.ok(['next']), /could not start/);
}));
