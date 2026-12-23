import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, PATIENCE, parts, inlineScript, heldByHub } from './helpers.mjs';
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
  heldByHub(e.dir);
  const st = e.state();
  assert.equal(st.next.find((x) => x.kind === 'review').waits, 'a reviewer runner');
}));


test('acts written in one go are one line with a count', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['runner', 'preset', 't3-workflow', '--words', 'use t3']);
  const written = e.events().filter((x) => x.do === 'config' && x.words === 'use t3').length;
  assert.ok(written > 1);
  const words = e.json(['owner']).words.filter((w) => w.words === 'use t3');
  assert.deepEqual(words.map((w) => w.what), [`${written} settings`]);
  assert.ok(e.json(['owner']).words.some((w) => w.what === `${written} settings`));
  assert.equal(actsText(['card.add', 'card.add', 'card.add', 'card.add', 'card.add']), '5 cards');
  assert.equal(actsText(['init', 'config', 'config', 'engine']), 'board set up, 2 settings, engine switch');
  for (const kind of ['init', 'batch.cancel', 'batch.fail', 'change.apply', 'run', 'prune', 'release', 'card.add', 'card.accept', 'card.consider', 'card.mark', 'card.rank', 'card.edit', 'card.return', 'card.done', 'card.see', 'decision', 'answer', 'later', 'later.back', 'answer.act', 'tick', 'tag', 'engine', 'fine', 'owed.line', 'probe.add', 'probe.retire', 'probe.repair', 'probe.unretire', 'exhibit', 'card.said', 'card.origin', 'card.sent', 'card.handed', 'card.source']) {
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
