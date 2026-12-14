import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { stuckDue } from '../lib/calls.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

// a lead call on card 1, and the environment the engine gives the agent it raises for it
function callOn(e) {
  const ctx = libCtx(e);
  const card = [...ctx.board().cards.values()].find((c) => c.no === 1);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unheld:${card.id}`, cards: [card.id] }]);
  const writer = e.events()[0].id.split('.')[0];
  return { env: { MINIONS_AGENT: `${writer}-L1`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } };
}

const questions = (e) => e.events().filter((x) => x.do === 'question');

test('a question from an agent goes to the lead, its question to the owner records nothing, and the console still asks him', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--words', 'w']);
  const call = callOn(e);

  assert.match(e.ok(['ask', 'Which colour does the menu take?', '--default', 'the colour it has'], call), /^Q1 asked to the lead: /m);
  const [asked] = questions(e);
  assert.deepEqual([asked.to, asked.by, asked.agent], ['lead', 'lead', 'L1']);
  const b = libCtx(e).board();
  assert.equal(stuckDue(b, b.questions.get(asked.id)), false, 'no other call is raised on a question a call put to the lead');

  const before = e.events().length;
  const refused = e.run(['ask', 'Which colour does the menu take?', '--to', 'owner', ...parts()], call);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /a question to the owner is the lead's to ask: this call comes from L1, an agent of this board, so its question goes to the lead, who asks him when it is his; nothing is recorded/);
  assert.doesNotMatch(refused.err, /^try: .*--to owner/m);
  assert.equal(e.events().length, before);

  assert.match(e.ok(['ask', 'Which colour does the menu take?', ...parts({ blocks: 1 })]), /^Q2 asked to the owner: holds card 1/m);
  assert.deepEqual(questions(e).map((q) => [q.to, q.by]), [['lead', 'lead'], ['owner', 'lead']]);
}));
