import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf } from './helpers.mjs';
import { HEAD, SLOW, setup, tick, of, settle, runner, go } from './engine-kit.mjs';
import { world, onMachine } from './sync-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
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

test('a lead that hands in without naming a record is a failed call: health counts it, and the engine raises no lead on the same thing until something about it changes', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  assert.match(tick(e), /L1 considering on 1/);
  await settle(e);
  assert.match(brief(e, 'L1'), /^minions lead L1 --made <D\|Q\|card\|B\|V> --note "<what you decided and why, one line>"\nWithout --made the call counts as failed\.$/m);
  const l1 = e.json(['show', 'L1']);
  assert.equal(l1.state, 'closed');
  assert.equal(l1.failed, true);
  assert.match(e.ok(['show', 'L1']), /^made: nothing named, a failed call$/m);
  const h = e.json(['health']).lead_calls;
  assert.deepEqual([h.value, h.text, h.detail], [1, '1 of 1', 'L1 considering']);
  assert.match(e.ok(['health', 'lead-calls']), /^L1 · considering on 1: looked at it$/m);

  assert.doesNotMatch(tick(e), /L\d/);
  assert.doesNotMatch(tick(e), /L\d/);
  assert.equal(of(e, 'lead.open').length, 1, 'nothing about card 1 changed: no second call');

  e.ok(['edit', '1', '--plain', 'You would find things sooner and lose less time.']);
  assert.match(tick(e), /L2 considering on 1/, 'the card changed after the failed call: a new call');
  await settle(e);
  assert.doesNotMatch(tick(e), /L\d/);
  assert.equal(of(e, 'lead.open').length, 2);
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
  assert.match(e.ok(['lead', 'L1', '--made', '1', '--note', 'not yet']), /^L1 closed: made a change to card 1 · not yet/m);
  const shown = e.json(['show', 'L1']);
  assert.deepEqual([shown.made, shown.failed], ['1', false]);
  assert.equal(e.json(['health']).lead_calls.value, 0);
}));

test('a reported batch the engine has not landed shows in health with how long and the move; past wait.limit the engine raises one lead on it, whose brief names the move', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['add', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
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

test('a card that stopped twice on a question shows in health with how long and the rule as its move; the engine raises one lead on it, and a rule for its workers ends the wait', withEnv({}, async (e) => {
  setup(e, { check: true });
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', 'pick a db', '--c', '[run] it works', '--area', 'db', '--words', 'w']);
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
  const [w] = waits(e);
  assert.equal(w.kind, 'stopped');
  assert.match(w.text, /^card 1 stopped 2 times on a question \(Q1 Q2\) for under a minute, since \S+ → minions decide "<the rule that answers it>" --scope worker --scope area:db$/);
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
  assert.deepEqual(waits(e), []);
}));

test('an agent silent past agent.silent shows in health with how long and its log as the move; the engine raises one lead on it', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  lead(e);
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['add', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const [w] = waits(e);
  assert.equal(w.kind, 'silent');
  assert.match(w.text, /^A1 \(worker on B1\) silent for under a minute, since \S+, past wait\.limit → minions log A1$/);
  assert.match(tick(e), /L1 wait on A1/);
  await new Promise((r) => setTimeout(r, 300));
  assert.doesNotMatch(tick(e), /wait on/);
  assert.equal(waitCalls(e).length, 1, 'one lead for one wait, and none on the lead itself');
  go(e, 'B1');
  await settle(e);
}));

test('a card in two open batches shows in health with how long and the cancel as its move; the engine raises one lead on it', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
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
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(e.ok(['health', 'waits']), /card 1 has nothing a command can run to show its fault/);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.match(brief(e, 'L1'), /^- show the fault with a probe that is red on the target: minions probe 1 /m);
  assert.match(brief(e, 'L1'), /^- show the fault with a probe that is red on the target: minions probe 1 .*\. Run the code of the current directory, on a throwaway board, never the live record\. Write the command against \{dir\}: a command that names the main checkout's path is refused\.$/m);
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
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
  assert.equal(waitCalls(e).length, 1, 'one lead for one fault');
}));

test('a lead that ends without showing the fault leaves its defect alone until the card changes: no second call on later rounds', withEnv({}, async (e) => {
  setup(e);
  lead(e);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /L1 wait on 1\b/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).failed, true);
  assert.doesNotMatch(tick(e), /L\d+ wait/);
  assert.doesNotMatch(tick(e), /L\d+ wait/);
  assert.equal(waitCalls(e).length, 1, 'nothing about card 1 changed: no second call');
  e.ok(['edit', '1', '--replace-c', '[see] the search box stays on its row and on a phone', '--words', 'add the phone']);
  assert.match(tick(e), /L2 wait on 1\b/, 'the card changed after the failed call: a new call');
  await settle(e);
  assert.equal(waitCalls(e).length, 2);
}));

test('a defect the lead cannot show is settled by the lead itself, with no question to the owner: the lead takes it into work on its note, and a worker is given it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_TAKES), '--words', 'use the script']);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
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
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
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
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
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
  assert.match(brief(e, 'L2'), /^- his answer to Q1, "it jumps on phones too", decides it: when it says to repair it, take it into work on that word: minions accept 1 --note "his answer to Q1: <his words>"; when it says to leave it, put it away or drop it: minions defer 1 --why "…", minions drop 1 --why "…"$/m);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
}));
