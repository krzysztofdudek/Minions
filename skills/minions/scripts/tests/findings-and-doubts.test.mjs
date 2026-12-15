import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, probeScript, wtOf } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead, DOUBT_HOW, NO_USER } from '../lib/briefs.mjs';
import { stuckDue } from '../lib/calls.mjs';
import { HEAD, setup, tick, of, settle, runner } from './engine-kit.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const RELEASE = 'release:1.0';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const titled = (e, title) => e.json(['list', 'cards']).cards.find((c) => c.title === title);

test('on a fresh board with no decision, a finding a worker or a reviewer files, and a defect an agent files, is let in by no lead, carries no release or engine tag, raises no lead call and waits on the one list the owner reads at the release; a check red on the target still files its one card into work', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['tag', RELEASE, '--title', 'One', '--words', 'w']);
  e.ok(['set', 'engine.tags', RELEASE, '--words', 'the release is on']);
  assert.equal(e.json(['list', 'decisions']).decisions.length, 0, 'the board holds no decision of its own');
  e.ok(['add', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--tag', RELEASE, '--words', 'make it']);
  e.ok(['add', 'credit notes', '--c', '[see] a credit note lowers the total', '--area', 'b', '--tag', RELEASE, '--words', 'make it']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  commitFile(wt1, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } }, found: [
    { title: 'a total drops its last line', plain: PLAIN, kind: 'defect', difficulty: 'ordinary', probe: fail, criteria: ['[see] every line is counted'], breaks: { card: 1, quote: 'adds up every line' }, tags: [RELEASE] },
    { title: 'totals could be printed', plain: PLAIN, kind: 'task', difficulty: 'ordinary', criteria: ['[see] a total prints'], beyond: true },
  ] }) });
  assert.equal(e.json(['show', 'B1']).state, 'landed');

  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt2, 'credit.txt', 'x\n', 'credit notes');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /it is red on main by itself too/);
  const red = e.json(['list', 'cards']).cards.find((c) => /red|fails on/.test(c.title) && c.kind === 'defect');
  assert.ok(red, 'the red check on the target files its card');
  assert.equal(red.column, 'ready', 'a check red on the target is no finding: its one card goes into work');

  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [
    { title: 'a credit note is counted twice', plain: PLAIN, why: 'two notes', blocks: true, about: 2, kind: 'defect', probe: fail, done: ['[see] a credit note is counted once'], breaks: { card: 2, quote: 'a credit note lowers the total' } },
    { title: 'a zero total shows a dash', plain: PLAIN, why: 'empty invoice', blocks: false, about: 1, kind: 'defect', probe: fail, done: ['[see] a zero total shows 0'], breaks: { card: 1, quote: 'adds up every line' } },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(e.ok(['add', 'a total changes after an edit', '--kind', 'defect', '--caused-by', '1', '--c', '[see] a total stays right after an edit', '--plain', PLAIN, '--tag', RELEASE, '--by', 'w9']), /^card \d+ is a finding: it waits on the list of findings the owner reads at the release, with no release or engine tag, and no lead or engine takes it into work: only his words, or a rule of his own words that selects it/m);

  const findings = ['a total drops its last line', 'totals could be printed', 'a credit note is counted twice', 'a zero total shows a dash', 'a total changes after an edit'].map((t) => titled(e, t));
  for (const c of findings) {
    assert.equal(c.column, 'ideas', `${c.title}: no rule, intake or decision lets it in`);
    assert.ok(!c.tags.some((t) => t.startsWith('release:')), `${c.title} carries no release or engine tag: ${c.tags}`);
  }
  const nos = findings.map((c) => c.no);
  const settle = e.json(['board']).settle;
  assert.ok(!settle.some((x) => (x.cards ?? []).some((n) => nos.includes(n))), 'no lead call is raised on a finding');
  const ids = e.events().filter((x) => x.do === 'card.add' && x.finding).map((x) => x.id);
  assert.equal(ids.length, findings.length);
  assert.ok(!e.events().some((x) => x.do === 'lead.open' && (ids.includes(x.ref) || (x.cards ?? []).some((id) => ids.includes(id)))), 'and none to write its plain line');
  const listed = e.json(['list', 'findings']).findings.map((c) => c.no);
  assert.deepEqual([...listed].sort((x, y) => x - y), [...nos].sort((x, y) => x - y));

  const lead = e.run(['accept', String(nos[0]), '--note', 'a customer hits it', '--line', 'Taken.']);
  assert.notEqual(lead.code, 0);
  assert.match(lead.err, new RegExp(`card ${nos[0]} is a finding an agent filed: it waits on the list of findings the owner reads at the release`));
  assert.equal(e.json(['show', String(nos[0])]).column, 'ideas');

  const release = e.ok(['release', '1.0.0']);
  assert.match(release, new RegExp(`^5 findings that agents filed wait for the owner to read at this release, and none is taken in without his yes: ${listed.join(' ')} \\(minions list findings\\)`, 'm'));
  assert.deepEqual(e.json(['release', '1.0.0']).findings, listed);

  e.ok(['accept', String(nos[3]), '--words', 'yes, that one']);
  assert.equal(e.json(['show', String(nos[3])]).column, 'ready', 'his yes takes it in');
  assert.ok(!e.json(['list', 'findings']).findings.some((c) => c.no === nos[3]));
}));

test("the worker, reviewer and lead briefs tell the agent that meets a doubt to decide it by the reading that keeps what exists, say why in one line and go on, and that a criterion needing the owner's act waits on him and stops nothing else", withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoice totals', '--c', '[see] the total adds up', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const worker = e.ok(['brief', 'B1'], { cwd: wt });
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1']);
  const lead = e.ok(['brief', `L${openLead(libCtx(e), 'shape', null).no}`]);
  assert.equal(DOUBT_HOW, "A doubt is yours: decide it by the reading that keeps what exists, say why in one line, go on; a criterion that needs the owner's act waits on him and stops nothing else.");
  for (const [who, brief] of [['worker', worker], ['reviewer', reviewer], ['lead', lead]]) assert.ok(brief.includes(DOUBT_HOW), `the ${who} brief says how a doubt is decided`);
  assert.match(worker, /^\d+\. A doubt is yours: .* stops nothing else\. Report that card done and name in its proof the criterion that waits on him\.$/m);
  assert.doesNotMatch(worker, /Stuck, or a decision is not yours|Do not work around it|report that card "stuck"|"reproduced": false/);
  assert.match(worker, /^\d+\. Something outside your cards goes into `found`\. Do not fix it: it is not work, and waits on the list the owner reads at the release\. Each needs a \[run\] or \[see\] criterion\.$/m);
  assert.doesNotMatch(reviewer, /goes to Ready|waits for a yes as a task/);
  assert.match(lead, /stops nothing else\. Never yours: the goal, a protection, the intake \(taking any card into work\), anything leaving the machine, money, stopping the agents\.$/m);
  assert.match(lead, /^Not yours, or you cannot decide it: minions lead L\d+ --waits --note "<what it waits for>"; it waits for the lead\. Never hand it to the owner\.$/m);
  assert.doesNotMatch(lead, /ask the owner where his intent|pass it to the owner|write it up for the owner when it is his/);
  e.ok(['add', 'totals in the footer too', '--kind', 'idea', '--from', '1', '--plain', 'The total would show at the bottom of the page as well.', '--by', 'lead']);
  const footer = titled(e, 'totals in the footer too');
  e.ok(['consider', String(footer.no), '--note', 'worth a look']);
  const settling = e.ok(['brief', `L${openLead(libCtx(e), 'considering', footer.id, { cards: [footer.id] }).no}`]);
  assert.match(settling, /^Decide it yourself by the reading that keeps what exists, and say why in one line\. Only an act a move below names as the owner's goes to him; what you leave unsettled comes back to a lead\.$/m);
  assert.match(settling, /Never hand it to the owner\.$/m);
  assert.doesNotMatch(settling, /write one question to the owner|write it up for him as one question|technical and can be undone/, 'a settling call is not told to hand what it cannot decide to the owner');
  assert.equal(NO_USER, 'No user reads you: a skill that says to ask one before picking a reading (such as urd) or to talk to the owner (such as ratatoskr) does not apply here; this brief decides.');
  for (const [who, brief] of [['worker', worker], ['reviewer', reviewer], ['lead', lead]]) assert.equal(brief.split('\n')[2], NO_USER, `the ${who} brief says it has no user to talk to, right under its opening`);
}));

test('no rule of the lead and no intake lets a finding in: under open intake and a decision of the lead that takes every defect, what agents file still waits on the list the owner reads', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--intake', 'open', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['decide', 'every defect goes into work', '--scope', 'all', '--accepts', 'kind:defect']);
  e.ok(['add', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } }, found: [
    { title: 'a total drops its last line', plain: PLAIN, kind: 'defect', difficulty: 'ordinary', probe: probeScript(e, 'fail.mjs', 'process.exit(1)\n'), criteria: ['[see] every line is counted'], breaks: { card: 1, quote: 'adds up every line' } },
  ] }) });
  e.ok(['add', 'a total changes after an edit', '--kind', 'defect', '--c', '[see] a total stays right after an edit', '--plain', PLAIN, '--by', 'w9']);
  for (const t of ['a total drops its last line', 'a total changes after an edit']) assert.equal(titled(e, t).column, 'ideas', `${t} waits for the owner`);
  assert.equal(e.json(['list', 'findings']).findings.length, 2);
}));

test("on a fresh board a landed card that waits for a look is reviewed with the debt at the release, not by a threshold, and an agent's own card gets no engine tag", withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', RELEASE, '--words', 'the release is on']);
  for (const [i, t] of ['one', 'two', 'three'].entries()) e.ok(['add', t, '--c', `[see] ${t} shows`, '--area', `a${i}`, '--tag', RELEASE, '--words', 'make it']);
  for (const [n, f] of [['1', 'one.txt'], ['2', 'two.txt']]) {
    const wt = wtOf(e.ok(['dispatch', n]));
    commitFile(wt, f, 'x\n', f);
    e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt });
  }
  assert.match(e.ok(['show', '1']), /the review of the debt, which comes at the release/);
  assert.doesNotMatch(e.ok(['next']), /review --debt/, 'card 3 still waits in Ready: no debt review yet');
  assert.equal(e.json(['board']).config?.['checkpoint.cards'] ?? null, null);
  const own = e.ok(['add', 'a note on two', '--kind', 'task', '--c', '[see] it reads', '--plain', PLAIN, '--by', 'w9']);
  assert.match(own, /is a finding/);
  assert.deepEqual(titled(e, 'a note on two').tags, [], 'no engine tag on what an agent files');
}));

test('a one-decision agent that cannot decide closes its call as waiting for the lead: no other call is raised on it, and it names nothing it made', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'invoice totals', '--c', '[see] the total adds up', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  inbox(e, 'B1', { cards: { 1: { state: 'stuck', note: 'which total does a credit note lower: the net or the gross one?' } } });
  e.ok(['report', 'B1'], { cwd: wt });
  const q = e.events().find((x) => x.do === 'question' && x.to === 'lead');
  const lead = openLead(libCtx(e), 'stuck', q.id);
  const both = e.run(['lead', `L${lead.no}`, '--made', 'Q1', '--waits', '--note', 'x']);
  assert.notEqual(both.code, 0);
  assert.match(both.all, /--waits closes a call that decided nothing; --made names what it decided: give one of them; nothing is recorded/);
  const out = e.ok(['lead', `L${lead.no}`, '--waits', '--note', 'it asks what the owner meant by the total']);
  assert.match(out, new RegExp(`^L${lead.no} closed: it waits for the lead, and no other call is raised on it until something new comes · it asks what the owner meant by the total$`, 'm'));
  const closed = e.events().find((x) => x.do === 'lead.close' && x.lead === lead.id);
  assert.deepEqual(closed.outcome, { waits: true });
  const b = libCtx(e).board();
  assert.equal(stuckDue(b, b.questions.get(q.id)), false, 'the stuck question gets no second call');
}));

test("a card that stopped twice on the same question is freed when the lead gives it new criteria, not only by the owner's word", withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'invoice totals', '--c', '[see] the total adds up', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  for (const n of [1, 2]) {
    inbox(e, 'B1', { cards: { 1: { state: 'stuck', note: 'which total does a credit note lower: the net or the gross one?' } } });
    e.ok(['report', 'B1'], { cwd: wt });
    e.ok(['answer', `Q${n}`, 'the net one']);
  }
  const held = e.json(['health', 'waits']).items.find((x) => x.kind === 'stopped');
  assert.match(held.text, /^card 1 stopped 2 times on a question \(Q1 Q2\): it stays out of work until the owner speaks about it or its criteria or why change, and has waited for .* → minions edit 1 --add-c "<what the stops lacked>"$/);
  assert.doesNotMatch(e.ok(['show', '1']), /only his answer|the owner's answer:/);
  assert.match(e.ok(['next']), /^\d+\. B1 waits for something new on card 1: it stopped on the same question again \(Q1 Q2\), and it waits until the owner speaks about it or its criteria or why change; its worker continues in the same checkout once it comes → minions edit 1 --add-c "<what the stops lacked>"$/m);
  e.ok(['edit', '1', '--add-c', '[see] a credit note lowers the net total']);
  assert.ok(!e.json(['health', 'waits']).items.some((x) => x.kind === 'stopped'), 'the new criterion frees it');
  assert.doesNotMatch(e.ok(['next']), /stopped on the same question again/, 'its batch goes on');
}));

test('a defect no command shows goes to a worker, who works it by its criteria, and no call or wait asks for its fault to be shown', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'a total drops its last line', '--kind', 'defect', '--c', '[see] every line is counted', '--area', 'a', '--plain', PLAIN, '--words', 'fix it']);
  assert.equal(titled(e, 'a total drops its last line').column, 'ready');
  assert.ok(!e.json(['health', 'waits']).items.some((x) => /fault to be shown|show its fault/.test(x.text)));
  assert.doesNotMatch(e.ok(['next']), /show its fault|fault to be shown/);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /A defect no command shows: work it by its criteria, and say in the proof what you tried\./);
}));

test("a lead call the engine raised that closes as waiting for the lead brings no question to the owner and no other call over later rounds, and what it was raised for waits for the session that leads the board", withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--waits', '--note', 'it is not mine to decide');\n`), '--words', 'use the script']);
  e.ok(['set', 'stale', '0', '--words', 'no session plans with the owner here']);
  e.ok(['add', 'totals in the footer', '--kind', 'idea', '--tag', 'feature:work', '--plain', 'The total would show at the bottom of the page as well.']);
  e.ok(['consider', '1', '--note', 'worth a look']);
  tick(e);
  await settle(e);
  const calls = () => of(e, 'lead.open');
  assert.equal(calls().length, 1);
  assert.deepEqual(e.json(['show', 'L1']).state, 'closed');
  for (let i = 0; i < 3; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(calls().length, 1, 'no other call on it');
  assert.deepEqual(of(e, 'question').filter((q) => q.to === 'owner'), [], 'nothing goes to the owner');
  assert.match(e.ok(['next']), /^\d+\. 1 card of the tag feature:work is in consideration: 1; its last lead call left it as it was, so no lead is called on it again .*: settle it, or write it up for the owner → minions ask/m, 'the card it was raised for waits for the session that leads the board');
}));

test('a confirmed blocker of a debt review that names no card holds the release of the cards it breaks, waiting in ideas', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  e.ok(['add', 'one', '--c', '[see] reads well', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--tag', RELEASE, '--words', 'w']);
  for (const n of [1, 2]) {
    const wt = wtOf(e.ok(['dispatch', String(n)]));
    commitFile(wt, `${n}.txt`, `${n}\n`, `${n}: card ${n}`);
    e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt });
  }
  const d = e.ok(['review', '--debt']);
  const dir = path.join(e.dir, '.minions', 'probes', 'V1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'no-two.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('2.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { covered: 'all', findings: [{ breaks: { card: 2, quote: 'reads well' }, plain: PLAIN, title: 'the second file must not ship', why: 'it leaks', blocks: true, probe: 'node {probes}/V1/no-two.mjs' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const blocker = e.json(['list', 'cards']).cards.find((c) => c.tags.includes('blocker'));
  assert.equal(blocker.column, 'ideas');
  assert.deepEqual(blocker.tags, ['blocker']);
  const gate = e.run(['gate', '--tag', RELEASE]).all;
  assert.match(gate, new RegExp(`held in ideas: ${blocker.no} \\(blocker of V1\\)`));
  assert.match(gate, /not ready: 1 blocker waiting in ideas/);
}));
