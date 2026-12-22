import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from './helpers.mjs';

function board(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoices go out', '--c', 'works', '--area', 'a', '--words', 'from the meeting']);
  e.ok(['add', 'a second invoice', '--c', 'works', '--area', 'b', '--words', 'from the meeting']);
}

// A record written before the ending held nothing: its ruling carries the rule's text after a colon.
function rewriteRuling(e, no, text) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const file = path.join(dir, f);
    const was = fs.readFileSync(file, 'utf8');
    const next = was.split('\n').map((l) => {
      if (!l.trim()) return l;
      const x = JSON.parse(l);
      return x.do === 'decision' && x.no === no ? JSON.stringify({ ...x, text }) : l;
    }).join('\n');
    if (next === was) continue;
    fs.writeFileSync(file, next);
    const at = new Date(Math.max(Date.now(), fs.statSync(file).mtimeMs + 1000));
    fs.utimesSync(file, at, at);
  }
}

test("a rule ended with nothing in its place leaves no rule in force: no brief, the page or a list of rules prints its text, and its own history shows the owner's words that ended it", withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'one invoice per mail', '--scope', 'card:1', '--words', 'one invoice per mail']);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['brief', 'B1']), /^- D1 \(owner: "one invoice per mail"\) \[card 1\]: one invoice per mail$/m);
  assert.match(e.ok(['overturn', 'D1', '--words', 'no rule, drop it']), /^D1 overturned: nothing takes its place; D2 records it and holds no rule$/m);
  e.ok(['dispatch', '2']);
  assert.doesNotMatch(e.ok(['brief', 'B2']), /one invoice per mail|no longer holds/);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /one invoice per mail|no longer holds/);
  const state = e.json(['board']);
  assert.deepEqual(state.rules, []);
  assert.deepEqual(state.rulesEnded.map((r) => [r.label, r.ended]), [['D1', 'ended by D2']]);
  assert.deepEqual(e.json(['list', 'decisions']).decisions, []);
  assert.match(e.ok(['show', 'D1']), /^ended with the owner's words "no rule, drop it"$/m);
  assert.match(e.ok(['show', 'D2']), /^ended · /m);
}));

test('a record written before this, whose ruling only says that an earlier rule no longer holds, ends that rule and is no rule itself', withEnv({}, (e) => {
  board(e);
  e.ok(['decide', 'one invoice per mail', '--scope', 'card:1', '--words', 'one invoice per mail']);
  e.ok(['overturn', 'D1', '--words', 'no rule, drop it']);
  rewriteRuling(e, 2, 'D1 no longer holds: one invoice per mail');
  assert.equal(e.events().find((x) => x.do === 'decision' && x.no === 2).text, 'D1 no longer holds: one invoice per mail');
  assert.doesNotMatch(e.ok(['list', 'decisions']), /one invoice per mail|no longer holds/);
  assert.deepEqual(e.json(['board']).rules, []);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['brief', 'B1']), /one invoice per mail|no longer holds/);
  assert.match(e.ok(['show', 'D1']), /^ended with the owner's words "no rule, drop it"$/m);
  assert.match(e.ok(['show', 'D2']), /^ended · /m);
}));

test("a reviewer's brief does not hold the text of the ended rule on how rare a case is not worth filing", withEnv({}, (e) => {
  e.ok(['init', 'the goal of the board', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoices go out', '--c', '[see] an invoice goes out', '--area', 'a', '--words', 'make it']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'card-1.txt', 'x\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-1.txt'], { cwd: wt });
  e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /File only what a person using the product would plausibly hit\./);
  assert.doesNotMatch(brief, /once a year|one in a thousand/);
}));
