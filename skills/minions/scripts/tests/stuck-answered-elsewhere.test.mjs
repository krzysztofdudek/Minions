import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from './helpers.mjs';
import { HEAD, GO, STUCK, go, setup, runner, tick, of, settle } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

// card 2 stops on a question that waits for the lead; returns that question
function stopped(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'first', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'db', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'two.txt', 'two\n', 'two');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'Which database should card 2 use, postgres or sqlite?' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  return e.events().filter((x) => x.do === 'question').at(-1);
}

// the lead of a call writes its brief once the test has answered the question, and ends without closing the call
const LEAD_READS_THEN_ENDS = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
`;

// the lead of a call rules on card 2 once the question is answered, and then closes the call
const LEAD_RULES_THEN_CLOSES = `${HEAD}${GO}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'decide-' + label + '.txt'), m('decide', 'keep the database choice open', '--scope', 'card:2').stdout);
m('lead', label, '--note', 'it no longer waits');
`;

test('a stuck call whose question someone else answered says so in its brief, and closes as no longer waiting, not as a failed call', withEnv({}, (e) => {
  const q = stopped(e);
  const lead = openLead(libCtx(e), 'stuck', q.id);
  e.ok(['answer', `Q${q.no}`, 'use postgres', '--by', 'lead']);
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /What this call was raised for no longer waits on the board: Q1 was answered as D\d+: "use postgres"\./);
  assert.match(brief, /It closes as done, not as a failed call: what it was raised for no longer waits\./);
  assert.doesNotMatch(brief, /Without --made the call counts as failed/);
  assert.match(e.ok(['lead', `L${lead.no}`, '--note', 'it no longer waits']), /^L1 closed: what this call was raised for no longer waits on the board: Q1 was answered as D\d+: "use postgres" · it no longer waits$/m);
  const l = e.json(['show', `L${lead.no}`]);
  assert.deepEqual([l.state, l.failed], ['closed', false]);
}));

test('a lead call whose question is answered while its lead runs: the lead reads in its brief that the call no longer waits, and once the lead has ended the call closes as no longer waiting, not as failed', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(of(e, 'question')[0].to, 'lead');
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_READS_THEN_ENDS), '--words', 'use the script']);
  tick(e);
  e.ok(['answer', 'Q1', 'use sqlite', '--by', 'lead']);
  go(e, 'L1');
  await settle(e);
  const brief = fs.readFileSync(path.join(e.base, 'brief-L1.txt'), 'utf8');
  assert.match(brief, /What this call was raised for no longer waits on the board: Q1 was answered as D\d+: "use sqlite"\./);
  assert.match(brief, /It closes as done, not as a failed call: what it was raised for no longer waits\./);
  assert.match(tick(e), / L1 closed: what it was raised for no longer waits$/m);
  const l1 = e.json(['show', 'L1']);
  assert.deepEqual([l1.state, l1.failed], ['closed', false]);
}));

test('a ruling on a card whose question a lead call holds names the answer and its decision before the ruling is recorded, and names nothing on another card', withEnv({}, (e) => {
  const q = stopped(e);
  const lead = openLead(libCtx(e), 'stuck', q.id);
  e.ok(['answer', `Q${q.no}`, 'use postgres', '--by', 'lead']);
  const answer = of(e, 'decision').at(-1);
  const out = e.ok(['decide', 'keep the database choice open', '--scope', 'card:2', '--by', 'lead']);
  const named = out.search(new RegExp(`^Q${q.no}, on card 2, was answered as D${answer.no} after L${lead.no} opened: "use postgres"\\. L${lead.no} no longer waits on it\\.$`, 'm'));
  const recorded = out.search(/^D\d+ recorded/m);
  assert.ok(named >= 0 && recorded > named, out);
  assert.doesNotMatch(e.ok(['decide', 'leave the first card alone', '--scope', 'card:1', '--by', 'lead']), /was answered/);
}));

test('a lead that rules on a card after the question its call holds was answered meanwhile sees that answer and its decision before its ruling is recorded', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_RULES_THEN_CLOSES), '--words', 'use the script']);
  tick(e);
  e.ok(['answer', 'Q1', 'use sqlite', '--by', 'lead']);
  const answer = of(e, 'decision').at(-1);
  go(e, 'L1');
  await settle(e);
  const out = fs.readFileSync(path.join(e.base, 'decide-L1.txt'), 'utf8');
  const named = out.search(new RegExp(`^Q1, on card 2, was answered as D${answer.no} after L1 opened: "use sqlite"\\. L1 no longer waits on it\\.$`, 'm'));
  const recorded = out.search(/^D\d+ recorded/m);
  assert.ok(named >= 0 && recorded > named, out);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));
