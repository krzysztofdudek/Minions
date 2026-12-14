import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, midday, PROCESSES } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { partsProblem } from '../lib/asked.mjs';
import { Refusal } from '../lib/util.mjs';
import { openLead } from '../lib/briefs.mjs';
import { testClock } from '../lib/clock.mjs';
import { HEAD, WORKER, GO, go, DIES, runner, setup, tick, of, settle, started } from './engine-kit.mjs';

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

const WORDS = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
const q = brief.match(/--rewrites (Q\\d+)/)[1];
const waits = brief.match(/ (--meanwhile \\d+|--blocks \\S+|--nothing-waits)/)[1].split(' ');
const r = m('ask', 'Soll die Arbeit so weitergehen?', '--context', 'Die Arbeit steht gerade still.', '--option', 'aufgeben => niemand arbeitet mehr daran', '--option', 'warten => die Arbeit geht später weiter', '--recommend', '2', '--because', 'so geht nichts verloren', ...waits, '--rewrites', q);
m('lead', label, '--made', r.stdout.match(/^(Q\\d+) asked/m)[1], '--note', 'written in his language');
`;

test('engine: the tool\'s own questions reach an owner who writes in another language in his language, written by the lead, also past the daily budget', withEnv({ env: midday() }, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'takeovers', '0', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'words.mjs', WORDS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--plain', 'Die Rechnungsseite wird funktionieren.', '--c', 'it works', '--area', 'a', '--words', 'Bitte macht die Rechnungsseite schneller']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /L1 word on Q1/);
  await settle(e);
  tick(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'another', '--c', 'it works', '--area', 'b', '--words', 'Bitte macht auch das zweite']);
  const t = tick(e);
  assert.match(t, /Q3 to the owner: Today's limit on helpers started is reached/);
  assert.match(t, /L2 word on Q3\n.*lead lead started on L2/);
  await settle(e);
  tick(e);
  const asked = of(e, 'question');
  assert.deepEqual(asked.map((q) => [q.no, q.by]), [[1, 'engine'], [2, 'lead'], [3, 'engine'], [4, 'lead']]);
  assert.deepEqual([asked[0].text, asked[2].text], [
    'Work came back, and handing it to a new worker is not allowed: drop it, or allow more tries and hand it over again?',
    'Today\'s limit on helpers started is reached: raise it, or wait for tomorrow?',
  ], 'the tool writes its own questions in one fixed English text');
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'brief-L2.txt'), 'utf8'), /his words on this board are in another language: "Bitte macht auch das zweite"/);
  const waiting = e.json(['owner']).waiting;
  assert.deepEqual(waiting.map((w) => w.label).sort(), ['Q2', 'Q4'], 'he sees only what the lead wrote');
  assert.deepEqual(waiting.map((w) => w.title ?? w.text ?? w.parts.question), waiting.map(() => 'Soll die Arbeit so weitergehen?'));
  assert.deepEqual([asked[1].waits, asked[3].waits, asked[3].meanwhile], ['held', 'option', 2], 'what happens meanwhile is kept');
  assert.deepEqual(['L1', 'L2'].map((l) => e.json(['show', l]).state), ['closed', 'closed']);
  e.ok(['set', 'budget.agents.day', '9', '--words', 'w']);
  assert.match(tick(e), /Q4 withdrawn: the daily budget of agents is no longer used up/);
  tick(e);
  await settle(e);
  assert.equal(of(e, 'lead.open').filter((l) => l.situation === 'keeps').length, 0, 'the engine\'s own line is nobody\'s answer to read');
  assert.doesNotMatch(e.ok(['next']), /Q4 (?:was answered in words|answered against)/);
  assert.match(e.run(['answer', 'Q4', '--read', 'keeps', '--note', 'x']).all, /Q4 was withdrawn by the engine: there are no words of the owner to read/);
}));

test('engine: the tool\'s own question for an owner who writes in English needs no lead, and one in another language waits for the console when there is no lead runner', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'please make it run all day for the team']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'b', '--words', 'Bitte macht das schneller fertig']);
  tick(e);
  assert.deepEqual(e.json(['owner']).waiting, []);
  assert.equal(of(e, 'lead.open').length, 0);
  const move = e.json(['next']).moves.find((m) => m.rewrite);
  assert.equal(move.text, 'Q1 is the tool\'s own question, in English, and the owner\'s words on this board are in another language: he does not see it until it is written in his');
  assert.match(move.cmd, /^minions ask "Today's limit on helpers started is reached: raise it, or wait for tomorrow\?" --context "While the limit holds, .*" --option "raise the limit => helpers start again today, and the day costs more" --option "wait for tomorrow => .*" --recommend 2 --because ".*" --meanwhile 2 --rewrites Q1$/);
  assert.match(e.ok(['list', 'questions']), /^Q1 to the owner: .* · to rewrite: the tool's own question, in English, while the owner writes in another language$/m);
}));

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('engine: a defect the tool files into work has no line of its own; a lead writes it in the owner\'s language, the owner is asked nothing, and the call closes once the line is there', withEnv({ env: midday() }, async (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const defect = e.json(['show', '2']);
  assert.deepEqual([defect.kind, defect.column, defect.plain], ['defect', 'ready', null]);
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation), ['plain']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'open', 'no lead runner: the call waits');
  assert.equal(of(e, 'question').length, 0);
  const LINE = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
m('edit', brief.match(/edit (\\d+) --plain/)[1], '--plain', 'Strona zapisuje się dopiero po odświeżeniu. Tracisz to, co wpisałeś.');
`;
  e.ok(['set', 'runner.lead.cmd', runner(e, 'plain.mjs', LINE), '--words', 'use the script']);
  assert.match(tick(e), /lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(e.json(['show', '2']).plain, 'Strona zapisuje się dopiero po odświeżeniu. Tracisz to, co wpisałeś.');
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /2 .+ is a defect the tool filed itself, and it has no line for the owner yet/);
  assert.match(brief, /edit 2 --plain/);
  assert.equal(of(e, 'question').length, 0);
}));

const GERMAN = ['add', '--tag', 'feature:work', 'make it', '--plain', 'Die Rechnungsseite wird funktionieren.', '--c', 'it works', '--area', 'a', '--words', 'Bitte macht die Rechnungsseite schneller'];
const onOwner = (e) => e.json(['owner']).waiting.filter((w) => w.kind === 'question').map((w) => w.label);

test('engine: the tool\'s own question is shown in English once the leads that should write it in the owner\'s language have all ended, and not before', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', DIES), '--words', 'w']);
  e.ok(GERMAN);
  assert.match(tick(e), /L1 word on Q1/);
  await settle(e);
  assert.deepEqual(onOwner(e), []);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual(started(e), ['lead', 'lead']);
  assert.deepEqual(onOwner(e), ['Q1']);
  assert.match(e.ok(['show', 'Q1']), /nobody wrote it in his, so he sees it in English until it is rewritten/);
  assert.match(e.json(['next']).moves.find((m) => m.rewrite).text, /nobody wrote it in his, so he sees it in English until it is$/, 'a session may still write it in his language');
}));

test('engine: the tool\'s own question is shown in English when the lead closes its call without a rewrite', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--note', 'nothing to do');\n`), '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(onOwner(e), ['Q1']);
}));

test('engine: with no lead runner the tool\'s own question is shown in English when no session wrote it in the owner\'s language within stale minutes', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  testClock.shift(29 * 60000);
  assert.deepEqual(onOwner(e), []);
  testClock.shift(2 * 60000);
  assert.deepEqual(onOwner(e), ['Q1']);
}));

test('engine: when the lead runner cannot start, the question that says so and the one it was to write are both shown in English at once', withEnv({ env: midday() }, (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'w']);
  e.ok(GERMAN);
  tick(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', DIES), '--words', 'w']);
  const ctx = engineCtx(e.dir, e.env());
  const l = openLead(ctx, 'word', ctx.board().find('question', 1).id);
  assert.deepEqual(onOwner(e), []);
  new Tick(ctx).start('lead', l.id, {
    cards: [], pastBudget: true,
    prompt: () => {
      throw new Refusal('the path cannot be carried', 'do: move it');
    },
  });
  assert.deepEqual(onOwner(e).sort(), ['Q1', 'Q2']);
}));

const READS = `${HEAD}const brief = m('brief', label).stdout;
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), brief);
const q = brief.match(/answer (Q\\d+) --read keeps/)[1];
m('answer', q, '--read', 'keeps', '--note', 'he says to leave it as it is');
`;

test('engine: an answer in words the tool does not read keeps the default in force and sends nothing back until a lead reads it', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'reads.mjs', READS), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  assert.doesNotMatch(e.ok(['next']), /answered against its default/);
  assert.match(tick(e), /L1 keeps on Q1\n.*lead lead started on L1/);
  await settle(e);
  tick(e);
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /The answer is "niech tak zostanie"\. The tool reads only English words/);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.deepEqual(e.json(['show', 'Q1']).answer.ruled.keeps, true);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /answered against its default|does not read against its default/);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 1);
}));

const CLOSES_UNREAD = `${HEAD}const out = m('lead', label, '--note', 'closed without reading the words');
fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'close-' + label + '.txt'), out.stdout + out.stderr);
`;

test('engine: a lead call on an answer the tool cannot read stays open until the answer is read, and no second call comes meanwhile', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'closes-unread.mjs', CLOSES_UNREAD), '--words', 'use the script']);
  e.ok(['ask', 'Should the footer change? It changed without a request.', '--default', 'zostawić jak jest', '--words', 'ask me']);
  e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  for (let i = 0; i < 3; i++) { tick(e); await settle(e); }
  assert.equal(of(e, 'lead.open').filter((l) => l.situation === 'keeps').length, 1, 'one call for the unread answer, and no second one while it is open');
  assert.equal(e.json(['show', 'L1']).state, 'open', 'a close without the reading is refused');
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'close-L1.txt'), 'utf8'), /waits for the reading of Q1: its answer is in words the tool cannot read against the default/);
  assert.equal(e.json(['show', 'Q1']).answer.ruled, undefined, 'nothing was recorded as read');
}));

test('engine: a runner that cannot start asks the owner in plain words once, and keeps the cause for the agents', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', 'it is safe', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  for (let i = 0; i < 2; i++) new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  const qs = of(e, 'question');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'A helper to check finished work could not be started, so that work waits: repair how helpers start on this machine, or leave it waiting?');
  assert.match(qs[0].context, / This is about: “secure it”$/);
  assert.equal(partsProblem({ ...qs[0], nothing: qs[0].waits === 'nothing' }), null);
  assert.equal(qs[0].detail, "the reviewer runner cannot start on B1: the record's path /a b holds a character that a runner prompt cannot carry");
}));

const PHRASER = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
for (const k of JSON.parse(m('phrase', '--json').stdout).wanted) m('phrase', k, 'Auf Deutsch: ' + k);
m('lead', label, '--note', 'written in his language');
`;

test('engine: what waits on an owner who writes in another language is held back until a lead writes the tool\'s sentences in his language, once for every thing told in them, also past the daily budget', withEnv({ env: midday() }, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'phraser.mjs', PHRASER), '--words', 'use the script']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  assert.equal(e.json(['owner']).waiting.find((w) => w.kind === 'idea'), undefined);
  assert.match(tick(e), /L1 phrase\n.*lead lead started on L1/);
  await settle(e);
  assert.match(fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8'), /\n {2}A new idea, not agreed yet: \{1\}\n {2}Nobody works on it until you take it\n/);
  assert.deepEqual([e.json(['show', 'L1']).state, of(e, 'lead.close')[0].outcome], ['closed', { phrased: true }]);
  assert.deepEqual(e.json(['owner']).waiting.find((w) => w.kind === 'idea').told.slice(0, 2), ['Auf Deutsch: A new idea, not agreed yet: Die Rechnungsseite lädt schneller.', 'Auf Deutsch: Nobody works on it until you take it.']);
  e.ok(['add', 'the list remembers', '--kind', 'idea', '--why', 'lost', '--plain', 'Die Liste merkt sich die Seite.']);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 1, 'a thing told in sentences with phrases needs no call');
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'idea').length, 2);
}));

const PHRASE_FIRST = `${HEAD}for (const k of JSON.parse(m('phrase', '--json').stdout).wanted.slice(0, 1)) m('phrase', k, 'Auf Deutsch: ' + k);
`;

// an idea whose owner sees two sentences: the lead phrases the first, then the owner turns the idea down
async function phraseLeftOut(e) {
  setup(e);
  e.ok(['set', 'budget.agents.day', '0', '--words', 'Bitte macht die Rechnungsseite schneller']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'phrase-first.mjs', PHRASE_FIRST), '--words', 'use the script']);
  e.ok(['add', 'faster invoices', '--kind', 'idea', '--why', 'slow', '--plain', 'Die Rechnungsseite lädt schneller.']);
  assert.match(tick(e), /L1 phrase\n.*lead lead started on L1/);
  await settle(e);
  const sentences = of(e, 'lead.open')[0].sentences;
  assert.ok(sentences.length > 1, 'the call records the sentences it listed');
  assert.deepEqual(e.json(['phrase']).wanted, sentences.slice(1), 'the lead wrote the first');
  e.ok(['drop', '1', '--why', 'nicht nötig', '--words', 'nicht nötig']);
  return sentences.slice(1);
}

test('engine: a phrase call a lead closes after what used its sentences stopped waiting says how many of its sentences stay without a phrase, and is not recorded as phrased', withEnv({ env: midday() }, async (e) => {
  const left = await phraseLeftOut(e);
  const closed = e.run(['lead', 'L1', '--note', 'wrote the first one']);
  assert.equal(closed.code, 0, closed.all);
  assert.match(closed.out, new RegExp(`^L1 closed: ${left.length} sentences it listed stay without a phrase, because what used them no longer waits on the owner · wrote the first one$`, 'm'));
  assert.doesNotMatch(closed.out, /every sentence has its phrase/);
  assert.deepEqual(of(e, 'lead.close').at(-1).outcome, { phrased: false });
}));

test('engine: a phrase call the engine closes once nothing waits says how many of its sentences stay without a phrase, and is not recorded as phrased', withEnv({ env: midday() }, async (e) => {
  const left = await phraseLeftOut(e);
  assert.match(tick(e), new RegExp(`L1 closed: ${left.length} sentences it listed stay without a phrase, because what used them no longer waits on the owner$`, 'm'));
  assert.deepEqual(of(e, 'lead.close').at(-1).outcome, { phrased: false });
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));

test('phrase refuses a sentence a phrase call listed once what used it no longer waits on the owner, and says so: nothing is recorded', withEnv({ env: midday() }, async (e) => {
  const [stale] = await phraseLeftOut(e);
  e.ok(['lead', 'L1', '--note', 'wrote the first one']);
  const before = e.events().length;
  assert.match(e.run(['phrase', stale, 'Auf Deutsch: ' + stale]).err, /was listed for a phrase, but what used it no longer waits on the owner, so it needs none now/);
  assert.equal(e.events().length, before);
}));
