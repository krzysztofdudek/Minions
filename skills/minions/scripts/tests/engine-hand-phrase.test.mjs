import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, midday } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { Refusal } from '../lib/util.mjs';
import { openLead } from '../lib/briefs.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { HEAD, GO, go, runner, setup, tick, of, settle, started, LEAD_SEES } from './engine-kit.mjs';

test('engine: review refuses to take over a review whose engine reviewer is still at work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'slow.mjs', `${HEAD}${GO}`), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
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
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('brief', label);\n`), '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  for (let i = 0; i < 2; i++) {
    tick(e);
    await settle(e);
  }
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation).filter((x) => ['plain', 'word', 'phrase', 'keeps'].includes(x)), []);
  assert.equal(of(e, 'question').length, 1, 'the engine asks nothing of its own');
  const idea = e.json(['owner']).waiting.find((w) => w.kind === 'idea');
  assert.deepEqual(idea.told.slice(0, 2), ['A new idea, not agreed yet: Die Rechnungsseite lädt schneller.', 'Nobody works on it until you take it.'], 'what waits on him is told in English at once, not held back for a phrase');
  assert.match(e.ok(['next']), /Q1 was answered in words the tool does not read against its default/, 'whoever leads the board reads the answer');
  assert.doesNotMatch(e.ok(['help']), /\bphrase\b/);
  assert.notEqual(e.run(['phrase']).code, 0);
}));

test('engine: a call of a kind the engine no longer makes, still open from before, is closed at its next round', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'leave it', '--words', 'ask me']);
  const ctx = engineCtx(e.dir, e.env());
  openLead(ctx, 'word', ctx.board().find('question', 1).id);
  assert.match(e.ok(['brief', 'L1']), /The engine no longer makes this kind of call/);
  assert.match(tick(e), /L1 closed: the engine no longer makes this kind of call/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(started(e), []);
}));

test('engine: an answer in words the tool does not read keeps the default in force and sends nothing back until a lead reads it', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  const waits = e.ok(['next']);
  assert.doesNotMatch(waits, /answered against its default/);
  assert.match(waits, /Q1 was answered in words the tool does not read against its default/);
  tick(e);
  assert.deepEqual(of(e, 'lead.open'), [], 'no call is opened to read it');
  assert.equal(e.json(['show', 'Q1']).answer.ruled, undefined, 'nothing is read meanwhile');
  e.ok(['answer', 'Q1', '--read', 'keeps', '--note', 'niech tak zostanie means leave it as it is']);
  assert.equal(e.json(['show', 'Q1']).answer.ruled.keeps, true);
  assert.doesNotMatch(e.ok(['next']), /answered against its default|does not read against its default/);
}));

const wtOf =(out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('engine: a defect the tool files into work carries its title as its line for the owner, and no call is opened to write one', withEnv({ env: midday() }, async (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const defect = e.json(['show', '2']);
  assert.deepEqual([defect.kind, defect.column, defect.plain], ['defect', 'ready', defect.title]);
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation), []);
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: a runner that cannot start asks the owner nothing: next and the watch name the wait with its cause, recorded once, until a runner setting changes', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', 'it is safe', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  for (let i = 0; i < 2; i++) new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  assert.equal(of(e, 'question').length, 0);
  assert.deepEqual(of(e, 'runner.fail').map((x) => [x.role, x.said]), [['reviewer', "the record's path /a b holds a character that a runner prompt cannot carry"]], 'recorded once');
  assert.match(e.ok(['next']), /^the reviewer runner could not start on B1 at .+ \("the record's path \/a b holds a character that a runner prompt cannot carry"\): the engine tries it again each round, and the wait ends once an agent of it starts or runner\.reviewer is changed$/m);
  assert.deepEqual(watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck').map((x) => x.line.split(' at ')[0]), ['the engine waits: the reviewer runner could not start on B1']);
  e.ok(['set', 'runner.reviewer.cmd', '', '--words', 'no reviewer']);
  assert.doesNotMatch(e.ok(['next']), /could not start/);
}));
