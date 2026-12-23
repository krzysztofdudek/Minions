import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';
import { NEXT } from '../lib/store.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

// card 1 in a batch, and the environment the engine gives the worker it starts on it
function workerOn(e) {
  e.ok(['dispatch', '1']);
  const batch = e.events().find((x) => x.do === 'batch.open').id;
  const [agent] = libCtx(e).append([{ do: 'agent.start', no: NEXT, role: 'worker', ref: batch, runner: 'test', pid: null, attempt: 1 }]);
  return { env: { MINIONS_AGENT: `${agent.id.slice(0, agent.id.lastIndexOf('.'))}-A${agent.no}`, MINIONS_ROOT: e.dir } };
}

const questions = (e) => e.events().filter((x) => x.do === 'question');

test('a question from an agent goes to the lead, its question to the owner records nothing, and the console still asks him', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--words', 'w']);
  const call = workerOn(e);

  assert.match(e.ok(['ask', 'Which colour does the menu take?', '--to', 'lead', '--default', 'the colour it has'], call), /^Q1 asked to the lead: /m);
  const [asked] = questions(e);
  assert.deepEqual([asked.to, asked.agent], ['lead', 'A1']);
  assert.deepEqual(leadMatters(libCtx(e)).map((m) => [m.kind, m.cmd]), [['stuck', 'minions answer Q1 "<your answer>" --pick <n>|none']], 'it goes to the lead\'s thread, and no agent is raised on it');

  const before = e.events().length;
  const refused = e.run(['ask', 'Which colour does the menu take?', '--to', 'owner', ...parts()], call);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /a question to the owner is the lead's to ask: this call comes from A1, an agent of this board, so its question goes to the lead, who asks him when it is his; nothing is recorded/);
  assert.doesNotMatch(refused.err, /^try: .*--to owner/m);
  assert.equal(e.events().length, before);

  assert.match(e.ok(['ask', 'Which colour does the menu take?', ...parts({ blocks: 1 })]), /^Q2 asked to the owner: holds card 1/m);
  assert.deepEqual(questions(e).map((q) => [q.to, q.agent ?? null]), [['lead', 'A1'], ['owner', null]]);
}));
