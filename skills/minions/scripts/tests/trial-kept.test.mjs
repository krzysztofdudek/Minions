import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, parts, inlineScript } from './helpers.mjs';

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

test('a finding that does not block arrives shaped and waits in ideas; one that names what it breaks with a failing probe carries it and waits there too', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'a', '--words', 'w']);
  assert.match(land(e, 1, 'B1'), /waits for a review/);
  const rv = e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V1']), /^5\. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false\. File only what a person using the product would plausibly hit, and name what you leave out for that in one line under "not_covered"\.$/m);
  const fail = inlineScript('process.exit(1)\n');
  const pass = inlineScript('process.exit(0)\n');
  inbox(e, 'V1', { findings: [{ breaks: SAFE, plain: 'The owner would lose time.', title: 'a vague worry', why: 'maybe', blocks: false }] });
  assert.match(e.run(['verdict', 'V1', '--code', codeOf(rv)]).all, /finding 1 \("a vague worry"\) has no \[run\] or \[see\] criterion; give it "done": .*, or a "probe" that fails now; nothing is recorded/);
  inbox(e, 'V1', { findings: [
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'a vague worry', why: 'maybe', blocks: false, done: ['[see] the worry is answered'] },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'with its own lines', blocks: false, done: ['[see] the wording is plain', '[owner] it reads right'] },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'shown by a command', blocks: false, probe: fail },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'shown by nothing', blocks: false, probe: pass },
    { breaks: SAFE, plain: 'The owner would lose time.', title: 'a probe whose file is missing', blocks: false, probe: 'node checks/none.mjs' },
  ] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)]);
  assert.match(v, /"shown by nothing": its command passes \(R\d+\): it becomes a card without it/);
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
  const fail = inlineScript('process.exit(1)\n');
  const pass = inlineScript('process.exit(0)\n');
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
