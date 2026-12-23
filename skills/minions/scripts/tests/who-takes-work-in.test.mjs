import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf, script } from './helpers.mjs';
import { setup, tick, of, settle, runner } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { NEXT } from '../lib/store.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const findings = (e) => e.json(['list', 'findings']).findings.map((c) => c.no);
const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);

// the environment the engine gives the worker it starts on a batch
function raisedOn(e, batch) {
  const [agent] = libCtx(e).append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch, runner: 'test', pid: null, attempt: 1 }]);
  return { MINIONS_AGENT: `${agent.id.slice(0, agent.id.lastIndexOf('.'))}-A${agent.no}` };
}

test('an entry of a worker\'s report adds only to a finding or a proposal: one naming an accepted card is refused with its reason', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the totals are off by a cent', '--kind', 'defect', '--plain', PLAIN, '--c', '[see] ok', '--by', 'w9']);
  e.ok(['add', 'an accepted task', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'try the invoice screens', '--c', '[see] tried', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'tried.txt', 'tried\n', '3: tried');
  const entry = (adds) => JSON.stringify({ cards: { 3: { state: 'done', proof: 'tried.txt' } }, found: [{ beyond: true, plain: PLAIN, title: 'off by a cent on long invoices', why: 'twelve lines or more', adds_to: adds }] });
  const refused = e.run(['report', 'B1', '-'], { cwd: wt, input: entry(2) });
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /found entry 1: card 2 is accepted work: what is added to it would join that work with nobody taking it in, so adds_to names only a finding or a proposal; file the entry as a card of its own/);
  assert.equal((e.json(['show', '2']).findings ?? []).length, 0);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: entry(1) }), /^added to 1: off by a cent on long invoices$/m);
}));

test('a rule\'s by: selector matches only an agent the tool raised: a card filed with --by r9 by a caller the tool did not raise as r9 is not matched, one filed by a raised reviewer is', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['decide', 'what reviewers find goes into work', '--scope', 'all', '--accepts', 'by:r* kind:defect', '--words', 'let them in']);
  e.ok(['add', 'invoice totals', '--c', '[see] the total adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];

  const named = numberOf(e.ok(['add', 'a total drops its last line', '--kind', 'defect', '--c', '[see] every line counts', '--plain', PLAIN, '--by', 'r9']));
  assert.equal(e.json(['show', String(named)]).column, 'ideas', 'r9 is a name the caller gave itself: no rule matches it');
  assert.ok(findings(e).includes(named));
  const posing = numberOf(e.ok(['add', 'a total rounds the wrong way', '--kind', 'defect', '--c', '[see] it rounds half up', '--plain', PLAIN, '--by', 'r1']));
  assert.equal(e.json(['show', String(posing)]).column, 'ideas', 'a caller outside the reviewer\'s checkout that names itself r1 is not r1');

  const v = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ covered: 'all', findings: [{ title: 'a total skips a discount', plain: PLAIN, kind: 'defect', difficulty: 'ordinary', blocks: false, breaks: { card: 1, quote: 'adds up every line' }, done: ['[see] the discount is taken off'] }] }) });
  assert.equal(v.code, 0, v.all);
  const raised = e.json(['list', 'cards']).cards.find((c) => c.title === 'a total skips a discount');
  assert.equal(raised.column, 'ready', 'the reviewer the tool raised as r1 is matched by the rule');
}));
