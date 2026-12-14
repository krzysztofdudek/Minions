import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, wtOf, until, track, SCRIPT, PATIENCE } from './helpers.mjs';
import { HEAD, WORKER, SLOW, setup, tick, of, settle, runner, go } from './engine-kit.mjs';
import { world, onMachine } from './sync-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { NEXT } from '../lib/store.mjs';
import { consoleThings } from '../lib/settle.mjs';
import { unheldWaits, waitState } from '../lib/waits.mjs';
import { conflictFiles, probeCost } from '../lib/health.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const LEAD_NOTHING = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('lead', label, '--note', 'looked at it');
`;
const lead = (e, code = LEAD_NOTHING) => e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', code), '--words', 'use the script']);
const brief = (e, label) => fs.readFileSync(path.join(e.dir, '..', `brief-${label}.txt`), 'utf8');
const waitCalls = (e) => of(e, 'lead.open').filter((l) => l.situation === 'wait');
const waits = (e) => e.json(['health', 'waits']).items;
const LEAD_SHOWS = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('probe', '1', 'node -e "process.exit(1)"');
m('lead', label, '--made', '1', '--note', 'the fault shows red on the target');
`;
const LEAD_ASKS = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
const asked = m('ask', 'Does the search box jump on a phone?', '--context', 'No command shows the jump.', '--option', 'yes => the card is worked', '--option', 'no => the card is dropped', '--recommend', '1', '--because', 'phone users report it', '--blocks', '1');
m('lead', label, '--made', 'Q' + asked.stdout.match(/^Q(\\d+) asked/m)[1], '--note', 'no command shows the fault: asked the owner');
`;

const LEAD_TAKES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('accept', '1', '--note', 'the CI run of next fails in the search box test');
m('lead', label, '--made', '1', '--note', 'no command shows the fault: taken into work on the CI run');
`;
const LEAD_DROPS = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('drop', '1', '--why', 'no command shows it and no user meets it');
m('lead', label, '--made', '1', '--note', 'no command shows the fault: dropped');
`;

test('a lead call that moved nothing does not close, and the refusal gives the moves; once its thing has moved, a hand-in closes it and health does not count it as failed', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  assert.match(tick(e), /L1 considering on 1/);
  await settle(e);
  assert.match(brief(e, 'L1'), /^minions lead L1 --made <D\|Q\|card\|B\|V> --note "<what you decided and why, one line>"\nWithout --made the call counts as failed\.$/m);
  assert.match(brief(e, 'L1'), /^It closes once its thing moved, or --made names an open Q, B or other card that holds it\.$/m);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  const made = e.ok(['decide', 'leave it for now', '--scope', 'card:1', '--by', 'lead']).match(/\bD\d+/)[0];
  const refused = e.run(['lead', 'L1', '--made', made, '--note', 'ruled']);
  assert.equal(refused.code, 1, 'a decision moves nothing');
  assert.match(refused.all, /L1 cannot close yet: card 1 is in consideration.*consider 1 --back/);
  e.ok(['consider', '1', '--back']);
  e.ok(['lead', 'L1', '--note', 'looked at it']);
  const l1 = e.json(['show', 'L1']);
  assert.deepEqual([l1.state, l1.failed], ['closed', false], 'what it was raised for moved: no failed call');
  assert.doesNotMatch(e.ok(['show', 'L1']), /a failed call/);
  const h = e.json(['health']).lead_calls;
  assert.deepEqual([h.value, h.text, h.detail], [0, '0 of 1', '']);
}));

test('A lead call whose thing moved before the lead acted closes with the move its brief offers and is not counted as failed in health', withEnv({}, async (e) => {
  setup(e);
  lead(e, 'process.exit(0)\n');
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  assert.match(tick(e), /L1 considering on 1/);
  await settle(e);
  e.ok(['consider', '1', '--back']);
  assert.match(e.ok(['brief', 'L1']), /^- close the call: minions lead L1 --note "it no longer waits"$/m);
  assert.match(e.ok(['lead', 'L1', '--note', 'it no longer waits']), /^L1 closed: what this call was raised for no longer waits on the board · it no longer waits$/m);
  const shown = e.json(['show', 'L1']);
  assert.deepEqual([shown.state, shown.failed, shown.made], ['closed', false, null]);
  assert.match(e.ok(['show', 'L1']), /^L1 considering on 1 · closed: it no longer waits$/m);
  assert.equal(e.json(['health']).lead_calls.value, 0);
}));

test('The brief of such a call and the tool\'s answer to its close move say the same thing', withEnv({}, async (e) => {
  setup(e);
  lead(e, 'process.exit(0)\n');
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  assert.match(tick(e), /L1 considering on 1/);
  await settle(e);
  e.ok(['consider', '1', '--back']);
  const brief = e.ok(['brief', 'L1']);
  const [, said] = brief.match(/^## Situation\n(.+)$/m);
  assert.equal(said, 'What this call was raised for no longer waits on the board.');
  assert.doesNotMatch(brief, /counts as failed/, 'the call closes as done, so its brief does not say it counts as failed');
  const answer = e.ok(['lead', 'L1', '--note', 'it no longer waits']).trim();
  assert.equal(answer, `L1 closed: ${said.replace(/^W/, 'w').replace(/\.$/, '')} · it no longer waits`);
}));

test('A lead call on ideas whose named cards have all left Ideas is seen as ended: its brief says so and it closes with its note, not counted as failed and with no record to write', withEnv({}, async (e) => {
  setup(e);
  lead(e, 'process.exit(0)\n');
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  e.ok(['add', 'another defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would wait less.']);
  e.ok(['accept', '2', '--words', 'take it']);
  const brief = e.ok(['brief', 'L1']);
  assert.match(brief, /^None of the ideas this call was raised for waits for a word any more \(2\), so what it was raised for no longer waits on the board\.$/m);
  assert.match(brief, /^minions lead L1 --note "<what you decided and why, one line>"$/m);
  assert.match(brief, /^It closes as done, not as a failed call: what it was raised for no longer waits\.$/m);
  assert.doesNotMatch(brief, /0 ideas/);
  assert.match(e.ok(['lead', 'L1', '--note', 'it no longer waits']), /^L1 closed: none of the ideas this call was raised for waits for a word any more \(2\), so what it was raised for no longer waits on the board · it no longer waits$/m);
  const shown = e.json(['show', 'L1']);
  assert.deepEqual([shown.state, shown.failed, shown.made], ['closed', false, null]);
  assert.equal(e.json(['health']).lead_calls.value, 0);
}));

test("The brief of an ideas call counts the ideas it names and says plainly when they are gone, never '0 ideas waits for a word: .'", withEnv({}, async (e) => {
  setup(e);
  lead(e, 'process.exit(0)\n');
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  tick(e);
  await settle(e);
  e.ok(['add', 'another defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would wait less.']);
  assert.match(e.ok(['brief', 'L1']), /^1 idea waits for a word: 2 a defect in it: You would find things sooner\.$/m, 'the idea the call names is counted; the other idea in Ideas is not');
  e.ok(['accept', '2', '--words', 'take it']);
  const gone = e.ok(['brief', 'L1']);
  assert.match(gone, /^None of the ideas this call was raised for waits for a word any more \(2\), so what it was raised for no longer waits on the board\.$/m);
  assert.doesNotMatch(gone, /0 ideas|for a word: \.$/m);
}));

test('the lead of a card in consideration that is about commissioned work is offered the move into Ready, and that move lets its call close', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '2', '--note', 'worth a look']);
  const l = openLead(libCtx(e), 'considering', e.events().filter((x) => x.do === 'card.add')[1].id);
  assert.match(e.run(['lead', `L${l.no}`, '--note', 'it goes to Ready']).all, /L1 cannot close yet: .*take it into Ready: minions accept 2 --note/);
  e.ok(['accept', '2', '--note', 'a defect in finished work', '--by', 'lead']);
  e.ok(['lead', 'L1', '--made', '2', '--note', 'taken into Ready']);
}));

test('a lead names the record it made with --made: something written or changed since its call opened, else the hand-in is refused and nothing is recorded', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  e.ok(['add', 'other', '--kind', 'idea', '--plain', 'You would wait less.']);
  const l = openLead(libCtx(e), 'considering', e.events().find((x) => x.do === 'card.add').id);
  const refused = e.run(['lead', `L${l.no}`, '--made', '2', '--note', 'it is fine']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /2 was not written or changed since L1 opened: --made names the record this call made/);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  e.ok(['consider', '1', '--back']);
  assert.match(e.ok(['lead', 'L1', '--made', '1', '--note', 'not yet']), /^L1 closed: card 1 holds the outcome · not yet$/m);
  const shown = e.json(['show', 'L1']);
  assert.deepEqual([shown.holds, shown.made, shown.failed], ['1', null, false]);
  assert.equal(e.json(['health']).lead_calls.value, 0);
}));

test('A lead call closed with --made naming a card it did not change records that card as the one that holds the outcome, not as a change it made', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  const defect = e.events().filter((x) => x.do === 'card.add')[1].id;
  const first = openLead(libCtx(e), 'ideas', null, { key: 'ideas', cards: [defect] });
  const second = openLead(libCtx(e), 'wait', defect, { key: `unheld:${defect}`, cards: [defect] });
  const [agent] = libCtx(e).append([{ do: 'agent.start', no: NEXT, role: 'lead', ref: second.id, runner: 'test', pid: null, attempt: 1 }]);
  const mark = `${agent.id.slice(0, agent.id.lastIndexOf('.'))}-A${agent.no}`;
  e.ok(['accept', '2', '--note', 'the other call takes it into Ready', '--by', 'lead'], { env: { MINIONS_AGENT: mark } });
  assert.match(e.ok(['lead', `L${first.no}`, '--made', '2', '--note', 'taken into Ready by the other call']), /^L1 closed: card 2 holds the outcome · taken into Ready by the other call$/m);
  const shown = e.json(['show', `L${first.no}`]);
  assert.deepEqual([shown.made, shown.holds, shown.failed], [null, '2', false]);
  assert.match(e.ok(['show', `L${first.no}`]), /^holds the outcome: card 2$/m);
  assert.doesNotMatch(e.ok(['show', `L${first.no}`]), /made a change to/);
}));

test('The engine does not raise a second lead call on an idea while an open call already covers it', withEnv({}, (e) => {
  setup(e);
  lead(e);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'a defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['add', 'another defect in it', '--kind', 'defect', '--c', 'it works', '--caused-by', '1', '--plain', 'You would wait less.']);
  const [one, two] = e.events().filter((x) => x.do === 'card.add').slice(1).map((x) => x.id);
  const later = Date.now() + 60 * 60000;
  openLead(libCtx(e), 'ideas', null, { key: 'ideas', cards: [one] });
  const idle = unheldWaits(libCtx(e), later).find((w) => w.key === `unheld:${one}`);
  assert.ok(idle, 'an idea that its open call leaves alone waits with nobody on it');
  assert.equal(waitState(libCtx(e).board(), idle, later).raise, false, 'the open call on the idea covers its wait: no second call is raised');
  openLead(libCtx(e), 'wait', two, { key: `unheld:${two}`, cards: [two] });
  const ideas = consoleThings(libCtx(e)).find((t) => t.kind === 'ideas');
  assert.ok(!ideas || !ideas.fresh.some((c) => c.id === two), 'the open wait on the other idea covers it: the ideas list raises no second call for it');
}));

test('a reported batch the engine has not landed shows in health with how long and the move; past wait.limit the engine raises one lead on it, whose brief names the move', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const h = e.json(['health']).waits;
  assert.equal(h.label, 'longest wait without a holder');
  assert.match(h.text, /^B1 reported and not landed since \d{4}-\d\d-\d\dT\S+ \(under a minute\) → minions land B1$/);
  assert.equal(h.level, 'warn', 'under wait.limit');
  assert.match(e.ok(['health']), /^longest wait without a holder: B1 reported and not landed since .* → minions land B1/m);
  assert.doesNotMatch(tick(e), /wait on/, 'not past wait.limit yet');
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  assert.equal(e.json(['health']).waits.level, 'bad');
  assert.match(tick(e), /L1 wait on B1/);
  await settle(e);
  assert.match(brief(e, 'L1'), /^Nobody holds this: B1 reported and not landed, since \S+ \(.+\)\. Cards: 1 one\.$/m);
  assert.match(brief(e, 'L1'), /^- land it: minions land B1; /m);
  assert.doesNotMatch(tick(e), /wait on/);
  assert.equal(waitCalls(e).length, 1, 'one lead for one wait');
  e.ok(['land', 'B1']);
  assert.equal(e.json(['health']).waits.value, 0);
  assert.equal(e.json(['health']).waits.text, '0');
}));

test('a card that stopped twice on a question shows in health with how long and a question to the owner as its move; the engine raises one lead on it, a rule of the lead does not end the wait, and the owner\'s question does', withEnv({}, async (e) => {
  setup(e, { check: true });
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'pick a db', '--c', '[run] it works', '--area', 'db', '--words', 'w']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  let wt = null;
  const stop = (note) => {
    wt ??= wtOf(e.ok(['dispatch', '1']));
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note } } }));
    e.ok(['report', 'B1'], { cwd: wt });
  };
  stop('postgres or sqlite?');
  e.ok(['answer', 'Q1', 'sqlite']);
  assert.deepEqual(waits(e), [], 'one stop is no wait');
  stop('postgres or sqlite, again?');
  assert.deepEqual(waits(e), [], 'its question still waits for the lead');
  e.ok(['answer', 'Q2', 'sqlite, as before']);
  const [w] = waits(e);
  assert.equal(w.kind, 'stopped');
  assert.match(w.text, /^card 1 stopped 2 times on a question \(Q1 Q2\) and stays out of work until the owner answers for under a minute, since \S+ → minions ask "<one question>\?" .* --blocks 1$/);
  lead(e);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(tick(e), /L\d+ wait on 1\b/);
  await settle(e);
  tick(e);
  await settle(e);
  tick(e);
  assert.equal(waitCalls(e).length, 1, 'one lead for one wait');
  e.ok(['decide', 'use sqlite everywhere', '--scope', 'worker', '--scope', 'area:db']);
  assert.equal(waits(e).length, 1, 'a rule of the lead does not free it');
  e.ok(['ask', 'Which database does the app use?', '--context', 'Its worker asked twice.', '--option', 'sqlite => one file', '--option', 'postgres => a server', '--recommend', '1', '--because', 'it is simpler', '--blocks', '1']);
  assert.deepEqual(waits(e), [], 'his question holds it');
}));

test('an agent silent past agent.silent shows in health with how long and its log as the move; the engine raises a lead on it, again after wait.limit while it stays silent, and then asks the owner once', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  lead(e);
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const [w] = waits(e);
  assert.equal(w.kind, 'silent');
  assert.match(w.text, /^A1 \(worker on B1\) silent for under a minute, since \S+, past wait\.limit → minions log A1$/);
  assert.match(tick(e), /L1 wait on A1/);
  const closed = async (n) => {
    const end = Date.now() + PATIENCE;
    while (of(e, 'lead.close').length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    assert.equal(of(e, 'lead.close').length, n, 'a lead that looked may leave a running agent as it is');
  };
  await closed(1);
  e.ok(['set', 'wait.limit', '30', '--words', 'later']);
  assert.doesNotMatch(tick(e), /wait on/, 'not past wait.limit again since the last call');
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  for (const n of [2, 3]) {
    assert.match(tick(e), new RegExp(`L${n} wait on A1`));
    await closed(n);
  }
  assert.match(tick(e), /Q1 to the owner/);
  tick(e);
  assert.deepEqual([waitCalls(e).length, of(e, 'question').length], [3, 1], 'attempts calls, one question, and none on the leads themselves');
  assert.equal(e.json(['health']).lead_calls.value, 3, 'a note alone on a call whose agent still runs is a failed call, and health counts it');
  go(e, 'B1');
  await settle(e);
}));

test('a card in two open batches shows in health with how long and the cancel as its move; the engine raises one lead on it', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', '--tag', 'feature:work', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']);
  for (let i = 0; i < 2; i++) {
    mac.ok(['sync']);
    gaia.ok(['sync']);
  }
  const [t] = mac.json(['health', 'waits']).items;
  assert.equal(t.kind, 'twin');
  assert.match(t.text, /^card 1 in B\S+ and B\S+ at once for under a minute, since \S+ → minions cancel B\S+ --why "…"$/);
  mac.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'w']);
  mac.ok(['set', 'runner.lead.cmd', `${runner(e, 'lead.mjs', LEAD_NOTHING)}`, '--words', 'w']);
  mac.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  mac.ok(['engine', 'on', '--words', 'drive']);
  assert.match(mac.ok(['_engine', '--once']), /L1 wait on 1\b/);
  await new Promise((r) => setTimeout(r, 1000));
  assert.doesNotMatch(mac.ok(['_engine', '--once']), /wait on/);
}));

test('health counts the files of landing conflicts over the last 7 days, the most often first, and the seconds the probes took per landing', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const day = 86400000;
  const iso = (ms) => new Date(ms).toISOString();
  const fail = (files, ago) => ({ kind: 'conflict', detail: files.join(', '), files: null, at: iso(now - ago) });
  const batches = new Map([
    ['b1', { id: 'b1', fails: [fail(['CHANGELOG.md', 'lib/a.mjs'], day), fail(['CHANGELOG.md'], 2 * day)], landed: { n: 10 } }],
    ['b2', { id: 'b2', fails: [fail(['CHANGELOG.md'], 3 * day), fail(['old.txt'], 9 * day), { kind: 'red', detail: 'x', at: iso(now) }], landed: { n: 20 } }],
    ['b3', { id: 'b3', fails: [], landed: null }],
  ]);
  assert.deepEqual(conflictFiles({ batches }, now), [{ file: 'CHANGELOG.md', n: 3 }, { file: 'lib/a.mjs', n: 1 }]);
  const runs = new Map([
    ['r1', { probe: 'p1', batch: 'b1', where: 'landing', secs: 4, n: 9 }],
    ['r2', { probe: 'p2', batch: 'b1', where: 'landing', secs: 6, n: 9 }],
    ['r3', { probe: 'p1', batch: 'b2', where: 'target', secs: 20, n: 19 }],
    ['r4', { probe: 'p1', batch: 'b2', where: 'batch', secs: 99, n: 19 }],
    ['r5', { check: 'fast', batch: 'b2', where: 'landing', secs: 99, n: 19 }],
  ]);
  assert.equal(probeCost({ batches, runs }), 15);
  assert.equal(probeCost({ batches: new Map(), runs: new Map() }), null);
});

test('a defect with no probe and no check of its own shows in health, and the engine raises one lead on it at once to show its fault; the probe that lead records puts it on the next dispatch', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SHOWS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(e.ok(['health', 'waits']), /card 1 has nothing a command can run to show its fault/);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.match(brief(e, 'L1'), /^- show the fault with a probe that exits 1 on the target \(any other failure, such as a setup that breaks or an option the target lacks, shows nothing\): minions probe 1 /m);
  assert.match(brief(e, 'L1'), /^- show the fault with a probe that exits 1 on the target \(any other failure, such as a setup that breaks or an option the target lacks, shows nothing\): minions probe 1 .*\. Run the code of the current directory, on a throwaway board, never the live record\. Write the command against \{dir\}: a command that names the main checkout's path is refused\.$/m);
  assert.match(brief(e, 'L1'), /^- a fault of a command that records \(ask, add, decide, answer and the rest\) is shown on a board made for the run: --root <a new temporary folder> on every command, removed when the run ends\. Never show it on the board you lead\.$/m);
  assert.match(brief(e, 'L1'), /^- when no command can show it, the lead decides it, and it counts in the owner's daily line: take it into work on the other evidence \(a red run, a failing CI run\): minions accept 1 --note ".*"; or put it away or drop it: minions defer 1 --why ".*", minions drop 1 --why ".*"$/m);
  assert.doesNotMatch(brief(e, 'L1'), /ask the owner/);
  const after = tick(e);
  assert.doesNotMatch(after, /L\d+ wait/);
  assert.match(after, /B1 dispatched: 1 card/);
  assert.equal(waitCalls(e).length, 1, 'one lead for the fault');
  await settle(e);
}));

test('a defect whose check is green on the target gets one lead to show its fault, and no second one while that call stands', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SHOWS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[run] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
  assert.equal(waitCalls(e).length, 1, 'one lead for one fault');
}));

// a call closed by a version of the tool that let a call close without moving its thing
const closeAsBefore = (e, l, outcome = { failed: true }) => libCtx(e).append([{ do: 'lead.close', lead: l.id, note: 'Nothing to decide', outcome }]);

test('a ready defect and an idea whose lead call closed without moving them are called again with nothing new written on them, at most attempts times, and then the owner gets one question about each', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the first card', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  e.ok(['add', 'the list is slow', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  const calls = (kind) => of(e, 'lead.open').filter((l) => l.situation === kind);
  for (let i = 1; i <= 3; i++) {
    tick(e);
    await settle(e);
    assert.deepEqual([calls('wait').length, calls('ideas').length], [i, i], `call ${i} on each`);
    assert.equal(of(e, 'question').length, 0);
    for (const kind of ['wait', 'ideas']) closeAsBefore(e, calls(kind)[i - 1]);
  }
  for (let i = 0; i < 3; i++) tick(e);
  await settle(e);
  assert.deepEqual([calls('wait').length, calls('ideas').length], [3, 3], 'no call past attempts');
  const asked = of(e, 'question');
  assert.deepEqual(asked.map((q) => [q.to, e.events().find((x) => x.id === q.card)?.title]).sort(), [['owner', 'the list is slow'], ['owner', 'the search box jumps']], 'one question about each, and no more on later rounds');
  assert.equal(e.json(['owner']).waiting.filter((w) => w.kind === 'question').length, 2);

  const [idea, fault] = ['the list is slow', 'the search box jumps'].map((t) => `Q${asked.find((q) => e.events().find((x) => x.id === q.card)?.title === t).no}`);
  e.ok(['answer', fault, 'it jumps on phones', '--words', 'it jumps on phones']);
  e.ok(['answer', idea, '--pick', '3', '--words', 'leave it']);
  tick(e);
  await settle(e);
  assert.deepEqual([calls('wait').length, calls('ideas').length], [4, 3], 'his words bring a new call; his choice to leave it brings none');
  assert.match(e.ok(['brief', `L${calls('wait')[3].no}`]), /his answer to Q\d+, "it jumps on phones", decides it/);
}));

test('a lead that writes something about the defect each time without moving it does not start the count again', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  for (let i = 0; i < 5; i++) {
    tick(e);
    await settle(e);
    const l = waitCalls(e)[i];
    if (!l) break;
    e.ok(['decide', `ruling ${i}`, '--scope', 'card:1', '--by', 'lead']);
    closeAsBefore(e, l, { made: of(e, 'decision').pop().id });
  }
  assert.equal(waitCalls(e).length, 3);
  assert.equal(of(e, 'question').length, 1);
}));

test('a wait call closes when it names another open card that holds its defect, and the defect is called again once that card is done', withEnv({}, async (e) => {
  setup(e);
  lead(e, `${HEAD}process.exit(0);\n`);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.match(e.run(['lead', 'L1', '--note', 'Nothing to decide']).all, /L1 cannot close yet: card 1 has nothing a command can run to show its fault.*minions accept 1 --note/);
  e.ok(['add', 'a new search box', '--kind', 'idea', '--plain', 'You would search faster.']);
  e.ok(['lead', 'L1', '--made', '2', '--note', 'the new box replaces it']);
  assert.doesNotMatch(tick(e), /L\d+ wait/);
  e.ok(['drop', '2', '--why', 'not now']);
  assert.match(tick(e), /L2 wait on 1\b/);
  await settle(e);
}));

test('a defect the lead cannot show is settled by the lead itself, with no question to the owner: the lead takes it into work on its note, and a worker is given it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_TAKES), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(of(e, 'question').length, 0, 'the lead asked the owner nothing');
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
}));

test('a defect the lead cannot show is dropped by the lead with its reason, with no question to the owner, and nothing waits for it afterwards', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_DROPS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(of(e, 'question').length, 0, 'the lead asked the owner nothing');
  assert.doesNotMatch(e.ok(['health', 'waits']), /card 1 has nothing a command can run/);
  assert.doesNotMatch(tick(e), /L\d+ wait|B1 dispatched/);
  await settle(e);
}));

test('the owner\'s answer about a defect the lead cannot show holds the card until his answer is read, and the next call is offered the move that takes it into work on his word', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_ASKS), '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  const refused = e.run(['dispatch', '1']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /card 1 is blocked by Q1/);
  assert.doesNotMatch(tick(e), /L\d+ wait/, 'the question holds the card: no second call');
  assert.equal(waitCalls(e).length, 1);
  e.ok(['answer', 'Q1', 'it jumps on phones too', '--words', 'it jumps on phones too']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_TAKES), '--words', 'use the script']);
  assert.match(tick(e), /L2 wait on 1\b/, 'his answer changed the card: one more call');
  await settle(e);
  assert.match(brief(e, 'L2'), /^- his answer to Q1, "it jumps on phones too", decides it: when it says to repair it, take it into work on that word: minions accept 1 --note "his answer to Q1: <his words>" --line "…"; when it says to leave it, put it away or drop it: minions defer 1 --why "…" --line "…", minions drop 1 --why "…" --line "…"$/m);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
}));

const WAIT_FOR_FILE = `import fs from 'node:fs';
const go = process.argv[2];
const end = Date.now() + ${PATIENCE};
while (!fs.existsSync(go) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
`;

const WAITS_FOR_GPU = (wait) => `${HEAD}const use = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'use', 'gpu', '--', process.execPath, ${JSON.stringify(wait)}, path.join(process.env.MINIONS_ROOT, '..', 'go-' + label)], { encoding: 'utf8' });
process.stdout.write(use.stdout + use.stderr);
${WORKER.slice(HEAD.length)}`;

const resourceTable = (e) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'resources.json'), 'utf8'));
  } catch {
    return {};
  }
};

test('an agent whose batch has a command that waits for a resource of this machine is not silent, though its files do not move', withEnv({}, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading or running a model']);
  const wait = path.join(e.base, 'wait-for-file.mjs');
  fs.writeFileSync(wait, WAIT_FOR_FILE);
  setup(e, { worker: WAITS_FOR_GPU(wait) });
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  const nowhere = path.join(e.base, 'nowhere');
  fs.mkdirSync(nowhere);
  track(spawn(process.execPath, [SCRIPT, 'use', 'gpu', '--', process.execPath, wait, path.join(e.base, 'go-holder')], { cwd: nowhere, env: e.env(), stdio: 'ignore' }));
  await until('the holder uses the resource', () => resourceTable(e).gpu?.using.length === 1);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('the worker\'s command waits for the resource', () => resourceTable(e).gpu?.waiting.length === 1);
  assert.deepEqual(waits(e).filter((w) => w.kind === 'silent'), [], 'the worker waits for gpu, so it is not silent');
  assert.match(e.ok(['show', 'B1']), /^waits for gpu, used by .+ since \d\d:\d\d$/m);
  go(e, 'holder');
  await until('the worker\'s command uses the resource', () => resourceTable(e).gpu?.using.some((x) => x.batch === 'B1'));
  assert.match(e.ok(['show', 'B1']), /^uses gpu since \d\d:\d\d \(".*wait-for-file\.mjs.*"\)$/m);
  go(e, 'B1');
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed', 'the worker reported once its command ended, and its work landed');
}));
