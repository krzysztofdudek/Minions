import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, PATIENCE, parts, probeScript } from './helpers.mjs';
import { actsText } from '../lib/views.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { NEXT } from '../lib/store.mjs';
import { partsEvent } from '../lib/asked.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function card(e, no) {
  const c = e.json(['show', String(no)]);
  return { column: c.column, criteria: c.evidence.map((x) => x.text), unshaped: c.unshaped };
}

function land(e, no, batch) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `card-${no}.txt`, 'x\n', `${no}: work`);
  return e.ok(['report', batch, '--done', 'all', '--note', `card-${no}.txt`], { cwd: wt });
}

const SAFE = { card: 1, quote: 'it is safe' };
const OK = { card: 1, quote: 'ok' };

const fakeServer = (e) => {
  fs.mkdirSync(path.join(e.dir, '.minions', 'local'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
};

test('a finding that does not block arrives shaped and waits in ideas; one that names what it breaks with a failing probe carries it and waits there too', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'a', '--words', 'w']);
  assert.match(land(e, 1, 'B1'), /waits for a review/);
  const rv = e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V1']), /^5\. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false\. File only what a person using the product would plausibly hit, never a case that happens once a year to one in a thousand\.$/m);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const pass = probeScript(e, 'pass.mjs', 'process.exit(0)\n');
  inbox(e, 'V1', { findings: [{ breaks: SAFE, plain: 'The owner would lose time.', title: 'a vague worry', why: 'maybe', blocks: false }] });
  assert.match(e.run(['verdict', 'V1', '--code', codeOf(rv)]).all, /finding 1 \("a vague worry"\) has no \[run\] or \[see\] criterion; give it "done": .*, or a "probe" that fails now; nothing is recorded/);
  inbox(e, 'V1', { findings: [
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'a vague worry', why: 'maybe', blocks: false, done: ['[see] the worry is answered'] },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'with its own lines', blocks: false, done: ['[see] the wording is plain', '[owner] it reads right'] },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'shown by a command', blocks: false, probe: fail },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'shown by nothing', blocks: false, probe: pass },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'a probe whose file is missing', blocks: false, probe: 'node {probes}/V1/none.mjs' },
  ] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)]);
  assert.match(v, /"shown by nothing": its probe passes \(R\d+\): it becomes a card without it/);
  assert.deepEqual(card(e, 2), { column: 'ideas', criteria: ['[see] the worry is answered'], unshaped: false });
  assert.deepEqual(card(e, 3), { column: 'ideas', criteria: ['[see] the wording is plain', '[owner] it reads right'], unshaped: false });
  assert.equal(card(e, 4).column, 'ideas');
  assert.equal(card(e, 4).criteria.length, 1);
  assert.match(card(e, 4).criteria[0], /^probe P1/);
  assert.deepEqual(card(e, 5), { column: 'ideas', criteria: ['[see] resolved: shown by nothing'], unshaped: false });
  assert.deepEqual(card(e, 6), { column: 'ideas', criteria: ['[see] resolved: a probe whose file is missing'], unshaped: false });
}));

test('a found entry of a report arrives shaped and waits in ideas, a failing probe or not', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'page', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /Something outside your cards goes into `found`\. Do not fix it: it is not work, and waits on the list the owner reads at the release\. Each needs a \[run\] or \[see\] criterion\.$/m);
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const pass = probeScript(e, 'pass.mjs', 'process.exit(0)\n');
  for (const [entry, said] of [
    [{ breaks: OK, plain: 'The owner would lose time.', title: 'seen by eye' }, /found entry 1 \("seen by eye"\) has no \[run\] or \[see\] criterion; give it "criteria": .*, or a "probe" that fails now; nothing is recorded/],
    [{ breaks: OK, plain: 'The owner would lose time.', title: 'has criteria', criteria: ['[owner] tick it'] }, /found entry 1 \("has criteria"\) has no \[run\] or \[see\] criterion: an \[owner\] criterion is ticked by the owner alone;/],
  ]) assert.match(e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [entry] }) }).all, said);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [
    { breaks: OK, plain: 'The owner would lose time.', title: 'seen by eye', criteria: ['[see] the page reads right'] },
    { breaks: OK, plain: 'The owner would lose time.', title: 'has a line', c: '[see] fixed on a phone' },
    { breaks: OK, plain: 'The owner would lose time.', title: 'has criteria', criteria: ['[owner] tick it', '[see] it is ticked'] },
    { breaks: OK, plain: 'The owner would lose time.', title: 'red command', probe: fail },
    { breaks: OK, plain: 'The owner would lose time.', title: 'green command', probe: pass },
  ] }) });
  assert.deepEqual(card(e, 2), { column: 'ideas', criteria: ['[see] the page reads right'], unshaped: false });
  assert.deepEqual(card(e, 3).criteria, ['[see] fixed on a phone']);
  assert.deepEqual(card(e, 4).criteria, ['[owner] tick it', '[see] it is ticked']);
  assert.equal(card(e, 5).column, 'ideas');
  assert.match(card(e, 5).criteria.join(), /^probe P1/);
  assert.deepEqual(card(e, 6), { column: 'ideas', criteria: ['[see] resolved: green command'], unshaped: false });
  e.ok(['probe', '2', fail]);
  assert.equal(card(e, 2).column, 'ideas');
}));

test('the debt review does not wait on a card that cannot be dispatched', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'landed', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'asked about', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'no criterion', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'builds on the landed one', '--c', '[see] ok', '--area', 'c', '--after', '1', '--words', 'w']);
  land(e, 1, 'B1');
  assert.doesNotMatch(e.ok(['next']), /review --debt/);
  e.ok(['ask', 'which colour?', ...parts({ blocks: '2' })]);
  assert.match(e.ok(['next']), /nothing else moves and the debt holds 1 card/);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'idle2.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.ok(['_engine', '--once']), /V1 opened on the debt/);
}));

test('an idle engine says what waits on the owner: questions that hold cards; ticks and ideas wait on the owner too', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'asked about', '--c', '[see] ok', '--words', 'w']);
  e.ok(['ask', 'which colour?', ...parts({ blocks: '1' })]);
  e.ok(['ask', 'keep the old name?', ...parts({ meanwhile: 'keep it' })]);
  fakeServer(e);
  const engine = () => e.json(['board']).board.engine;
  assert.deepEqual(engine(), { on: false, idle: false, why: 'the engine is off', waitsOnOwner: 1 });
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.deepEqual(engine(), { on: true, idle: true, why: 'waits on the owner: 1 question', waitsOnOwner: 1 });
  e.ok(['add', '--plain', 'The owner would lose time.', 'an idea', '--kind', 'idea']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'another idea', '--kind', 'idea']);
  assert.equal(engine().why, 'waits on the owner: 1 question');
  e.ok(['add', '--tag', 'feature:work', 'to be ticked', '--c', '[owner] looks right', '--done', '--words', 'w']);
  assert.deepEqual(engine(), { on: true, idle: true, why: 'waits on the owner: 1 question', waitsOnOwner: 1 });
  e.ok(['answer', 'Q2', 'keep it', '--words', 'keep it']);
  e.ok(['drop', '1', '--why', 'not needed', '--words', 'not needed']);
  const refused = e.run(['answer', 'Q1', 'blue', '--words', 'blue']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /Q1 is withdrawn/);
  assert.deepEqual(engine(), { on: true, idle: true, why: 'nothing to start: 2 things wait on the owner', waitsOnOwner: 0 });
  e.ok(['add', '--tag', 'feature:work', 'work to do', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(engine(), { on: true, idle: false, why: 'starting work', waitsOnOwner: 0 });
}));

test('an engine with no reviewer runner and only a debt left does not claim to be starting work', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'landed', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'asked about', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'builds on the landed one', '--c', '[see] ok', '--area', 'c', '--after', '1', '--words', 'w']);
  land(e, 1, 'B1');
  e.ok(['ask', 'which colour?', ...parts({ blocks: '2' })]);
  e.ok(['engine', 'on', '--words', 'drive']);
  fakeServer(e);
  const st = e.json(['board']);
  assert.equal(st.board.engine.why, 'waits on the owner: 1 question');
  assert.equal(st.next.find((x) => x.kind === 'review').waits, 'a reviewer runner');
}));

test("the question an older record's lead call put to the owner counts as waiting on him", withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'an idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['engine', 'on', '--words', 'drive']);
  engineCtx(e.dir, e.env()).append([{ do: 'lead.open', no: NEXT, situation: 'considering', ref: e.events().find((x) => x.do === 'card.add').id }]);
  assert.doesNotMatch(e.ok(['_engine', '--once']), /to the owner/, 'the engine asks the owner nothing');
  const lead = e.events().find((x) => x.do === 'lead.open');
  const asked = partsEvent({ text: 'Which work should get its checks first?', context: 'One piece of work has none yet.', options: [{ choice: 'this one', leads: 'it gets its checks now' }, { choice: 'later', leads: 'it waits for them' }], recommend: 1, because: 'it is the only one', nothing: true });
  engineCtx(e.dir, e.env()).append([{ do: 'question', no: NEXT, ...asked, waits: 'nothing', blocks: [], to: 'owner', lead: lead.id }]);
  fakeServer(e);
  assert.equal(e.json(['board']).board.engine.why, 'waits on the owner: 1 question');
}));

test('acts written in one go are one line with a count', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['runner', 'preset', 't3', '--words', 'use t3']);
  const written = e.events().filter((x) => x.do === 'config' && x.words === 'use t3').length;
  assert.ok(written > 1);
  const words = e.json(['owner']).words.filter((w) => w.words === 'use t3');
  assert.deepEqual(words.map((w) => w.what), [`${written} settings`]);
  assert.ok(e.json(['board']).words.some((w) => w.what === `${written} settings`));
  assert.equal(actsText(['card.add', 'card.add', 'card.add', 'card.add', 'card.add']), '5 cards');
  assert.equal(actsText(['init', 'config', 'config', 'engine']), 'board set up, 2 settings, engine switch');
  for (const kind of ['init', 'batch.cancel', 'batch.fail', 'change.apply', 'run', 'prune', 'release', 'card.add', 'card.accept', 'card.consider', 'card.mark', 'card.rank', 'card.edit', 'card.return', 'card.done', 'card.see', 'decision', 'decision.narrow', 'answer', 'later', 'later.back', 'answer.act', 'tick', 'tag', 'engine', 'fine', 'owed.line', 'probe.add', 'probe.retire', 'probe.repair', 'probe.move', 'probe.unretire', 'probe.exclusive', 'exhibit', 'card.said', 'card.origin', 'card.sent', 'card.handed', 'card.source']) {
    assert.doesNotMatch(actsText([kind]), /[.]/, `one act of ${kind} shows plain words`);
  }
  assert.equal(actsText(['card.add']), 'card');
  assert.equal(actsText(['later.back']), 'item brought back');
}));

test('stats shows a dash, not zero, for the tokens and cost of a T3 agent, since the T3 runners report no usage', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const worker = script(e, 'work.mjs', "console.log('done');\n");
  e.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[see] ok', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  const result = path.join(e.dir, '.minions', 'local', 'agents', 'A1.result.json');
  const end = Date.now() + PATIENCE;
  while (!fs.existsSync(result) && !e.events().some((x) => x.do === 'agent.end')) {
    assert.ok(Date.now() < end, 'the agent did not end');
    await new Promise((r) => setTimeout(r, 100));
  }
  e.ok(['engine', 'off']);
  e.ok(['_engine', '--once']);
  const line = e.ok(['stats']).split('\n').find((l) => l.startsWith('agents worker'));
  assert.match(line, /^agents worker \?: 1 · .+ · tokens - · cost -$/);
  const agents = Object.values(e.json(['stats']).agents)[0];
  assert.equal(agents.tokens, null);
  assert.equal(agents.cost, null);
}));
