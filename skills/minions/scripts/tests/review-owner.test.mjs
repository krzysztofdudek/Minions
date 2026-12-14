import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, git, SCRIPT, wtOf } from './helpers.mjs';


test('--by owner without --words is not the owner: the goal stays', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const r = e.run(['goal', 'a goal the agent prefers', '--by', 'owner']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^try: .*--words/m);
  assert.ok(!e.events().some((x) => x.do === 'goal'));
}));

test('MINIONS_BY=owner without --words is not the owner: intake stays guarded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const r = spawnSync(process.execPath, [SCRIPT, 'set', 'intake', 'open'], { cwd: e.dir, encoding: 'utf8', env: { ...e.env(), MINIONS_BY: 'owner' } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(e.json(['config']).intake, 'guarded');
}));

test('empty or blank --words are not the owner\'s words', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  for (const words of ['', '   ', '--words=']) {
    const args = words === '--words=' ? ['set', 'intake', 'open', '--words='] : ['set', 'intake', 'open', '--words', words];
    const r = e.run(args);
    assert.equal(r.code, 1, `${JSON.stringify(words)}: ${r.all}`);
  }
  e.ok(['add', '--plain', 'The owner would lose time.', 'an idea']);
  assert.equal(e.run(['accept', '1', '--words', ' ']).code, 1);
  assert.equal(e.json(['config']).intake, 'guarded');
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));

test('a defect caused by a card that waits in ideas is not work the owner asked for: it waits too', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'something the agent would like']);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  e.ok(['add', '--plain', 'The owner would lose time.', 'build that thing', '--kind', 'defect', '--caused-by', '1', '--c', '[see] built']);
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));

test('a defect "from" a run the agent made of its own command is not work the owner asked for', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.run(['run', 'anything', '--cmd', 'node -e "process.exit(1)"']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'a feature nobody asked for', '--kind', 'defect', '--from', 'R1', '--c', '[see] built']);
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));

test('settings that take protections off guard are set by the console: no agent sets them', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  const loosen = [['land.probes', 'batch'], ['land.check', 'nothing'], ['checks.fast.retries', '50'], ['checkpoint.cards', '100000'], ['checkpoint.lines', '10000000']];
  const passed = loosen.filter(([k, v]) => e.run(['set', k, v, '--by', 'agentA']).code === 0).map(([k, v]) => `${k} ${v}`);
  assert.deepEqual(passed, []);
}));

test('the worker cannot lower its card\'s class to land a critical card without the review', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'payment rounding', '--class', 'critical', '--c', '[run] green', '--area', 'pay', '--words', 'fix the rounding']);
  const out = e.ok(['dispatch', '1']);
  const wt = wtOf(out);
  commitFile(wt, 'pay.txt', 'rounded\n', '1: round');
  e.run(['edit', '1', '--class', 'routine'], { cwd: wt });
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.doesNotMatch(rep.all, /landed at/, rep.all);
  assert.ok(!e.events().some((x) => x.do === 'batch.land'));
}));

test('an agent closing an undeclared series does not end the owner\'s decision that runs until it closes', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['decide', 'do not touch the public API', '--scope', 'all', '--until', 'tag:v2', '--boundary', '--words', 'do not touch the public API until v2']);
  assert.match(e.ok(['next']), /D1 \(owner/);
  e.run(['tag', 'v2', '--close', '--by', 'agentA']);
  assert.match(e.ok(['next']), /D1 \(owner/);
}));

test('an agent cannot reopen a closed declared series through --unpark', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'v1', '--title', 'Version one', '--c', '[owner] shipped', '--words', 'v1 is a series']);
  e.ok(['tag', 'v1', '--close', '--words', 'v1 is done']);
  const r = e.run(['tag', 'v1', '--unpark', '--by', 'agentA']);
  assert.equal(r.code, 1, r.all);
}));

test('an agent\'s seen does not hide from the owner what was recorded in his name', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'intake', 'open', '--words', 'sure, open it', '--by', 'some-agent']);
  e.run(['seen']);
  const owner = e.json(['owner']);
  assert.ok(owner.words.some((w) => w.words === 'sure, open it'), JSON.stringify(owner.words));
  assert.ok(!e.events().some((x) => x.do === 'seen' && x.by === 'owner' && x.words == null));
}));

test('land --here does not land a card the owner holds with a question', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['add', 'pricing page', '--c', '[run] green', '--words', 'make a pricing page']);
  e.ok(['ask', 'which currency?', '--blocks', '1', '--words', 'wait for me on currency']);
  commitFile(e.dir, 'pricing.txt', 'USD\n', '1: pricing');
  const r = e.run(['land', '--here', '1', '--since', start]);
  assert.equal(r.code, 1, r.all);
  assert.ok(!e.events().some((x) => x.do === 'batch.land'));
}));

test('an agent cannot bring a card the owner dropped back into Ready', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'dark mode', '--c', '[see] dark', '--words', 'add dark mode']);
  e.ok(['drop', '1', '--why', 'not now', '--words', 'drop dark mode, not now']);
  e.run(['reopen', '1', '--why', 'I think it matters', '--by', 'agentA']);
  assert.notEqual(e.json(['show', '1']).column, 'ready');
}));

test('an agent cannot replace the owner\'s [owner] criterion and finish the card without his tick', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'landing page copy', '--c', '[owner] I like the wording', '--words', 'write the landing page copy']);
  e.run(['edit', '1', '--replace-c', '[see] the wording reads well']);
  e.ok(['done', '1', '--note', 'written']);
  e.run(['see', '1', '--note', 'reads well', '--by', 'r2']);
  assert.notEqual(e.json(['show', '1']).column, 'done');
}));
