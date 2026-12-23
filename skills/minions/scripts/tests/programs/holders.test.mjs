import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf, commitFile, script } from '../board.mjs';
import { HEAD, SLOW, setup, tick, settle, go } from '../engine-kit.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { allWaits, cardWaits, holderLine } from '../../lib/waits.mjs';
import { HELD_COLUMNS, Holders } from '../../lib/holders.mjs';
import { clockMs } from '../../lib/clock.mjs';
import { leadMatters } from '../../lib/matters.mjs';
import { watchEvents } from '../../lib/watch.mjs';

const DAYS = 2 * 86400000;

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const QUIET = `${HEAD}process.exit(0);\n`;
const atOnce = (e) => e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
const numberOf = (out) => out.match(/^(\d+) /m)[1];

// a card that brings the code to the criteria given with --c, in feature:work
function add(e, title, ...more) {
  const criteria = more.filter((_, i) => more[i - 1] === '--c');
  const flags = more.filter((x, i) => x !== '--c' && more[i - 1] !== '--c');
  return String(e.card(title, criteria, ['--tag', 'feature:work', '--words', 'w', ...flags]));
}
function idea(e) {
  const leaf = e.leaf('an idea');
  return numberOf(e.ok(['add', '--tag', 'feature:work', '--under', `${leaf}.1`, '--kind', 'idea']));
}

// a card whose [run] criterion of this check has its test named, so it waits for the run alone
function addRun(e, title, check, ...flags) {
  const leaf = e.leaf(title, `[run:${check}] it works`);
  e.ok(['set', `checks.${check}.outcomes`, 'command node -e 0', '--words', 'what each test gave']);
  e.ok(['probe', String(leaf), '--test', `${title} works`, '--criterion', '1']);
  return numberOf(e.ok(['add', '--tag', 'feature:work', '--under', `${leaf}.1`, '--words', 'w', ...flags]));
}
const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));
const waitMatters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind === 'wait');

// the holder of a card now, and two days later with nothing new on the record
function holder(e, no, later = 0) {
  const ctx = libCtx(e);
  return holderLine(ctx, cardOf(ctx.board(), no), clockMs() + later);
}

// every open card has a holder, or is in a wait past its limit, which is what gets a lead call
function everyCardAnswered(e, where) {
  const ctx = libCtx(e);
  const now = clockMs() + DAYS;
  const b = ctx.board();
  const over = new Set(allWaits(ctx, now).filter((w) => w.over).flatMap((w) => w.cards));
  for (const c of b.cards.values()) {
    if (!HELD_COLUMNS.includes(b.column(c))) continue;
    const h = holderLine(ctx, c, now);
    assert.ok(h.held ? h.text : over.has(c.id), `${where}: card ${c.no} in ${b.column(c)} has neither a holder nor a wait: ${h.text}`);
  }
}

// each state: what makes it (it answers the card's number), who holds the card now, and who does two days later (null: nobody, so a lead is called)
const STATES = {
  ideas: {
    'an idea that names agreed criteria': [idea, /^the session that leads the board, whose word or the owner's lets it in$/, /^the session that leads the board/],
  },
  ready: {
    'next to start': [(e) => add(e, 'one', '--c', '[run] it works'), /^the engine: a worker to start on it$/, null],
    'no free slot': [(e) => {
      e.ok(['set', 'wip', '1', '--words', 'one']);
      e.ok(['dispatch', add(e, 'first', '--c', '[run] it works')]);
      return add(e, 'one', '--c', '[run] it works');
    }, /^its place in the queue/, /^its place in the queue/],
    'a question to the owner': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      e.ok(['ask', 'Blue or red?', '--context', 'The button needs a colour.', '--option', 'blue => it is blue', '--option', 'red => it is red', '--recommend', '1', '--because', 'it is calmer', '--blocks', no]);
      return no;
    }, /^the owner, asked in Q1$/, /^the owner, asked in Q1$/],
    'after a card that is held': [(e) => add(e, 'two', '--c', '[run] it works', '--after', idea(e)), /^card 3, held by the session that leads the board/, /^card 3, held by the session that leads the board/],
    'after a card nobody holds': [(e) => add(e, 'two', '--c', '[run] it works', '--after', add(e, 'one', '--c', '[run] it works', '--needs', 'vpn')), null, null],
    'after a card that is put away': [(e) => {
      const first = add(e, 'one', '--c', '[run] it works');
      const no = add(e, 'two', '--c', '[run] it works', '--after', first);
      e.ok(['defer', first, '--why', 'not now', '--words', 'not now']);
      return no;
    }, null, null],
    'a machine that reaches what it needs': [(e) => add(e, 'one', '--c', '[run] it works', '--needs', 'vpn'), null, null],
    'a defect no command shows, worked by its criteria': [(e) => add(e, 'it jumps', '--kind', 'defect', '--test', 'it jumps', '--c', '[see] it stays'), /^the engine: a worker to start on it$/, null],
  },
  doing: {
    'handed out by a session': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      e.ok(['dispatch', no]);
      return no;
    }, /^worker w1, handed it by the session/, null],
    'stopped on a question to the lead': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works');
      const wt = wtOf(e.ok(['dispatch', no]));
      const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
      fs.mkdirSync(inbox, { recursive: true });
      fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { [no]: { state: 'stuck', note: 'postgres or sqlite?' } } }));
      commitFile(wt, 'a.txt', 'x\n', 'work');
      e.ok(['report', 'B1'], { cwd: wt });
      return no;
    }, /^the session that leads the board: its answer to Q1$/, /^the session that leads the board: its answer to Q1$/],
    'reported, waits for a review': [(e) => {
      const no = add(e, 'one', '--c', '[run] it works', '--class', 'critical');
      const wt = wtOf(e.ok(['dispatch', no]));
      commitFile(wt, 'a.txt', 'x\n', 'work');
      e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
      return no;
    }, /^the engine: a review of B1$/, null],
    'in a review a session opened': [(e) => {
      const no = STATES.doing['reported, waits for a review'][0](e);
      e.ok(['review', 'B1']);
      return no;
    }, /^r1, who reviews it in V1$/, null],
  },
  checking: {
    'the owner\'s tick': [(e) => {
      const no = add(e, 'one', '--c', '[owner] it feels right');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, /^the owner, whose tick it waits for$/, /^the owner/],
    'no criterion': [(e) => {
      const no = String(e.matter('one', ['--tag', 'feature:work']));
      const place = wtOf(e.ok(['dispatch', no]));
      e.ok(['report', 'B1', '-'], { cwd: place, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'made', doc: '# One' } } }) });
      return no;
    }, /^the session that leads the board, which reads its report and closes it$/, /^the session that leads the board/],
    'a look a review brings': [(e) => {
      const no = add(e, 'one', '--c', '[see] reads well');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, /^the review of the debt, which comes at the release$/, /^the review of the debt, which comes at the release$/],
    'a run nobody makes': [(e) => {
      const no = addRun(e, 'one', 'slow');
      e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
      return no;
    }, null, null],
  },
};

for (const [column, states] of Object.entries(STATES)) {
  for (const [name, [make, now, later]] of Object.entries(states)) {
    test(`holder in ${column}: ${name}: ${later ? 'held for as long as it stands' : 'a wait with nobody holding it once whoever should bring it did not'}`, withEnv({}, (e) => {
      setup(e);
      e.ok(['set', 'checks.slow.cmd', 'node -e 0', '--words', 'a slow one']);
      const no = make(e);
      assert.equal(e.json(['show', no]).column, column);
      for (const [want, ms] of [[now, 0], [later, DAYS]]) {
        const h = holder(e, no, ms);
        assert.equal(h.held, !!want, h.text);
        assert.match(h.text, want ?? /^nobody since \S+: it waits for /);
      }
      everyCardAnswered(e, name);
      assert.match(e.ok(['show', no]), /^held by: ./m);
    }));
  }
}

test('holder: an agent at work holds its card, and when it is gone the engine\'s next step does', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  const no = add(e, 'one', '--c', '[run] it works');
  tick(e);
  assert.match(holder(e, no, DAYS).text, /^A1, a worker at work$/);
  go(e, 'B1');
  await settle(e);
  everyCardAnswered(e, 'after its worker ended');
}));

test('cards nobody holds in Ready and Checking each go to the lead once past wait.limit, next and health list them, and the cards behind one are in its matter', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'checks.slow.cmd', 'node -e 0', '--words', 'a slow one']);
  const vpn = add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  const after = add(e, 'after it', '--c', '[run] it works', '--after', vpn);
  const made = addRun(e, 'made by hand', 'slow');
  e.ok(['done', made, '--note', 'made by hand', '--by', 'w7']);
  assert.deepEqual(waitMatters(e), [], 'not past wait.limit yet');
  atOnce(e);
  assert.match(e.ok(['next']), new RegExp(`card ${vpn} \\(ready\\) waits for a machine that reaches vpn and nobody brings it for `, 'm'));
  assert.match(e.ok(['health', 'waits']), new RegExp(`^${made} · card ${made} \\(checking\\) waits for a green run of slow on main and nobody brings it .*past wait\\.limit → minions run slow`, 'm'));
  const matters = waitMatters(e);
  assert.deepEqual(matters.map((m) => m.cards.map((c) => c.no).sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]), [[Number(vpn), Number(after)], [Number(made)]], 'the card that waits for another has no matter of its own');
  const decide = watchEvents(libCtx(e)).filter((x) => x.event === 'decide');
  assert.ok(decide.some((x) => new RegExp(`^wait · card ${vpn} \\(ready\\) waits for a machine that reaches vpn`).test(x.line) && /minions reach vpn/.test(x.cmd)), JSON.stringify(decide));
  tick(e);
  await settle(e);
  assert.equal(e.run(['show', 'L1']).code, 1, 'no lead call');
  assert.ok(!e.json(['list', 'agents']).agents.some((a) => a.role === 'lead'), 'no lead agent');
  e.ok(['reach', 'vpn']);
  assert.deepEqual(waitMatters(e).map((m) => m.cards.map((c) => c.no)), [[Number(made)]]);
}));

test('once a card nobody holds went to the lead, the owner is not asked and no agent is raised however long it waits: the card stays a wait nobody holds, for whoever leads the board', withEnv({}, async (e) => {
  setup(e);
  atOnce(e);
  const no = add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  for (let i = 0; i < 4; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(e.json(['list', 'questions', '--all']).questions.length, 0);
  assert.equal(e.run(['show', 'L1']).code, 1);
  assert.equal(waitMatters(e).length, 1);
  assert.equal(holder(e, no).held, false);
  assert.equal(e.json(['health']).waits.value, 1);
}));

test('a checking card that waits for a green run of full is held by the open card it is blocked by, and goes to the lead as no wait; once that card is done it waits for nobody', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  atOnce(e);
  const first = idea(e);
  const no = addRun(e, 'waits for the whole suite', 'full', '--after', first);
  e.ok(['done', no, '--note', 'made by hand', '--by', 'w7']);
  assert.equal(e.json(['show', no]).column, 'checking');
  for (const ms of [0, DAYS]) assert.match(holder(e, no, ms).text, new RegExp(`^card ${first}, held by the session that leads the board`));
  assert.deepEqual(waitMatters(e), []);
  assert.match(e.ok(['show', no]), new RegExp(`^held by: card ${first}, held by the session that leads the board`, 'm'));
  e.ok(['drop', first, '--why', 'not needed', '--words', 'not needed']);
  assert.equal(holder(e, no, DAYS).held, false);
  assert.match(holder(e, no, DAYS).text, /a green run of full on main$/);
}));

test('a question that no lead asked about a defect it could not show is never taken back', withEnv({}, (e) => {
  setup(e);
  const no = STATES.ready['a question to the owner'][0](e);
  assert.equal(holder(e, no).text, 'the owner, asked in Q1');
  assert.deepEqual(cardWaits(libCtx(e)), []);
}));

test("the lead's matter on a requirement no card brings the code to names the proof its criteria wait for, and the card to file when it has none of its own", withEnv({}, async (e) => {
  setup(e);
  atOnce(e);
  const req = e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--area', 'billing', '--plain', 'Invoices show the tax.', '--c', '[run] the tax shows on every invoice', '--words', 'agreed']).match(/^(\d+)/m)[1];
  add(e, 'tax on each line', '--after', req, '--c', '[run] each line shows its tax');
  const cmdOf = () => waitMatters(e).find((m) => m.cards.some((c) => String(c.no) === req))?.cmd ?? '';
  assert.match(cmdOf(), new RegExp(`probe ${req} --test `));
  assert.doesNotMatch(cmdOf(), /\b(show|cut) /);
  const bare = e.ok(['add', 'receipts show the tax', '--kind', 'requirement', '--area', 'billing', '--plain', 'Receipts show the tax.', '--words', 'agreed']).match(/^(\d+)/m)[1];
  const r = [...libCtx(e).board().cards.values()].find((c) => String(c.no) === bare);
  const wait = new Holders(libCtx(e)).of(r);
  assert.match(wait.text, /a card that brings the code to it/);
  assert.match(wait.move, new RegExp(`add .*${bare}`));
}));

test('a card nobody holds shows in health, in next and on the card with how long and its move, and a card held by an agent or the engine\'s next step shows in none of them as a wait', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  atOnce(e);
  const vpn = add(e, 'behind the vpn', '--c', '[run] it works', '--needs', 'vpn');
  const worked = add(e, 'worked', '--c', '[run] it works', '--area', 'a');
  assert.equal(holder(e, worked).held, true, 'the engine\'s next step holds it');
  assert.match(e.ok(['show', worked]), /^held by: the engine: a worker to start on it$/m);
  assert.doesNotMatch(e.ok(['health', 'waits']), new RegExp(`card ${worked} `));
  tick(e);
  assert.match(e.ok(['show', worked]), /^held by: A1, a worker at work$/m);
  assert.doesNotMatch(e.ok(['show', worked]), /^waiting for /m);
  assert.deepEqual(e.json(['health', 'waits']).items.map((w) => w.label), [vpn]);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`card ${worked} .*nobody`));
  assert.match(e.ok(['health', 'waits']), new RegExp(`^${vpn} · card ${vpn} \\(ready\\) waits for a machine that reaches vpn and nobody brings it for .+, since \\S+, past wait\\.limit → minions reach vpn$`, 'm'));
  assert.match(e.ok(['next']), new RegExp(`card ${vpn} \\(ready\\) waits for a machine that reaches vpn and nobody brings it for `, 'm'));
  assert.match(e.ok(['next']), /minions reach vpn/);
  assert.match(e.ok(['show', vpn]), /^held by: nobody since \S+: it waits for a machine that reaches vpn\nwaiting for (under a minute|\d+ min) → minions reach vpn$/m);
  const { holder: json } = e.json(['show', vpn]);
  assert.deepEqual([json.held, json.move], [false, 'minions reach vpn']);
  go(e, 'B1');
  await settle(e);
}));

test('a reported batch whose landing is the engine\'s next step is no wait, and with land.auto off its card shows that nobody holds it', withEnv({}, async (e) => {
  setup(e);
  atOnce(e);
  const no = add(e, 'one', '--c', '[run] it works');
  const wt = wtOf(e.ok(['dispatch', no]));
  commitFile(wt, 'a.txt', 'x\n', 'work');
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['show', no]), /^held by: nobody since \S+: it waits for someone to land B1, as land\.auto is off\nwaiting for .+ → minions land B1$/m);
  e.ok(['set', 'land.auto', 'true', '--words', 'by itself again']);
  assert.match(e.ok(['show', no]), /^held by: the engine: the landing of B1$/m);
  assert.deepEqual(e.json(['health', 'waits']).items, []);
}));
