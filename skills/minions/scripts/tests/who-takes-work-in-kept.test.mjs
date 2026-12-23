import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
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

test('every card not filed by the owner\'s words or by the session that leads the board is a finding, a raised agent\'s too; no agent accepts a card, and no call is raised on ideas', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--area', 'a', '--done', '--note', 'in 0.9', '--words', 'w']);
  e.ok(['add', 'the list is slow', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would find things sooner.']);
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'the list loads in pages', '--c', '[see] pages', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '3']);
  const env = raisedOn(e, e.events().find((x) => x.do === 'batch.open').id);

  const byCall = numberOf(e.ok(['add', 'restore the totals check', '--c', '[see] the check is back', '--caused-by', '1', '--plain', PLAIN, '--by', 'lead'], { env }));
  const byOther = numberOf(e.ok(['add', 'a task an agent proposes', '--c', '[see] done', '--plain', PLAIN, '--by', 'helper']));
  const bySession = numberOf(e.ok(['add', 'a task the session files', '--c', '[see] done', '--caused-by', '1', '--plain', PLAIN]));
  const byOwner = numberOf(e.ok(['add', 'a task the owner asks for', '--c', '[see] done', '--words', 'make it']));
  assert.deepEqual(findings(e), [byCall, byOther], 'what a raised agent or any other agent files waits on the list of findings, whatever it is about');
  assert.equal(e.json(['show', String(bySession)]).column, 'ideas', 'what the session files is no finding: it waits for its own word');
  assert.equal(e.json(['show', String(byOwner)]).column, 'ready', 'the owner\'s words take his card in');

  for (const no of [2, byCall, bySession]) {
    const r = e.run(['accept', String(no), '--note', 'it finishes work he commissioned', '--by', 'lead'], { env });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /^minions: (card \d+ is a finding an agent filed|accepting cards is the console's: this call comes from A\d+, an agent of this board)/m);
  }
  assert.deepEqual([2, byCall, bySession].map((no) => e.json(['show', String(no)]).column), ['ideas', 'ideas', 'ideas'], 'the agent took nothing in');
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.match(e.ok(['accept', String(bySession), '--note', 'it finishes work he commissioned']), new RegExp(`^accepted ${bySession}: ready`, 'm'), 'the session takes in what it filed');

  e.ok(['add', 'the list is slower still', '--kind', 'defect', '--caused-by', '1', '--plain', 'You would wait less.']);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual(of(e, 'lead.open').map((l) => l.situation).filter((s) => s === 'ideas'), [], 'no call is raised on ideas');
  assert.match(e.ok(['next']), /2 cards in Ideas wait for the word of the session that leads the board or the owner's: 2 8 /);
}));
