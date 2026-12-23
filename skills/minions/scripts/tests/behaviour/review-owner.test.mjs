import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';

const filed = (e, args) => Number(e.ok(['add', ...args]).match(/^(\d+) /m)[1]);

test('--by owner without --words is not the owner: the goal stays', withEnv({ git: false }, (e) => {
  e.board();
  let r;
  assert.equal(e.wrote(() => { r = e.run(['goal', 'a goal the agent prefers', '--by', 'owner']); }), false);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /^try: .*--words/m);
}));

test('MINIONS_BY=owner without --words is not the owner: intake stays guarded', withEnv({ git: false }, (e) => {
  e.board();
  const r = e.run(['set', 'intake', 'open'], { env: { MINIONS_BY: 'owner' } });
  assert.equal(r.code, 1, r.all);
  assert.equal(e.json(['config']).intake, 'guarded');
}));

test('empty or blank --words are not the owner\'s words', withEnv({ git: false }, (e) => {
  e.board();
  for (const words of ['', '   ', '--words=']) {
    const args = words === '--words=' ? ['set', 'intake', 'open', '--words='] : ['set', 'intake', 'open', '--words', words];
    const r = e.run(args);
    assert.equal(r.code, 1, `${JSON.stringify(words)}: ${r.all}`);
  }
  const idea = filed(e, ['--result', 'record', '--plain', 'The owner would lose time.', 'an idea']);
  assert.equal(e.run(['accept', String(idea), '--words', ' ']).code, 1);
  assert.equal(e.json(['config']).intake, 'guarded');
  assert.equal(e.thing(idea).column, 'ideas');
}));

test('a defect caused by a card that waits in ideas is not work the owner asked for: it waits too', withEnv({ git: false }, (e) => {
  e.board();
  const liked = filed(e, ['--result', 'record', '--plain', 'The owner would lose time.', 'something the agent would like']);
  assert.equal(e.thing(liked).column, 'ideas');
  const leaf = e.leaf('the thing', '[see] built');
  const defect = filed(e, ['--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the thing is built', '--caused-by', String(liked), '--by', 'agentA']);
  assert.equal(e.thing(defect).column, 'ideas');
}));

test('a defect "from" a run the agent made of its own command is not work the owner asked for', withEnv({ git: false }, (e) => {
  e.board();
  e.run(['run', 'anything', '--cmd', 'node -e "process.exit(1)"']);
  const leaf = e.leaf('the feature', '[see] built');
  const defect = filed(e, ['--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the feature is built', '--from', 'R1', '--by', 'agentA']);
  assert.equal(e.thing(defect).column, 'ideas');
}));

test('settings that take protections off guard are set by the console: no agent sets them', withEnv({ git: false }, (e) => {
  e.board('the goal', ['--check', 'fast=node -e 0']);
  const loosen = [['land.check', 'nothing'], ['checks.fast.retries', '50'], ['checkpoint.cards', '100000'], ['checkpoint.lines', '10000000']];
  const passed = loosen.filter(([k, v]) => e.run(['set', k, v, '--by', 'agentA']).code === 0).map(([k, v]) => `${k} ${v}`);
  assert.deepEqual(passed, []);
}));

test('the worker cannot lower its card\'s class to land a critical card without the review', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', e.passing(check));
  const card = e.card('payment rounding', '[run] green', ['--class', 'critical', '--area', 'pay', '--words', 'fix the rounding']);
  const out = e.ok(['dispatch', String(card)]);
  const wt = wtOf(out);
  commitFile(wt, 'pay.txt', 'rounded\n', '1: round');
  e.run(['edit', String(card), '--class', 'routine'], { cwd: wt });
  const rep = e.run(['report', 'B1', '--done', 'all', '--note', 'done'], { cwd: wt });
  assert.doesNotMatch(rep.all, /landed at/, rep.all);
  assert.notEqual(e.thing('B1').state, 'landed');
}));

test('an agent closing an undeclared series does not end the owner\'s decision that runs until it closes', withEnv({ git: false }, (e) => {
  e.board();
  e.ok(['decide', 'do not touch the public API', '--scope', 'all', '--until', 'tag:v2', '--boundary', '--words', 'do not touch the public API until v2']);
  assert.match(e.ok(['next']), /D1 \(owner/);
  e.run(['tag', 'v2', '--close', '--by', 'agentA']);
  assert.match(e.ok(['next']), /D1 \(owner/);
}));

test('an agent cannot reopen a closed declared series through --unpark', withEnv({ git: false }, (e) => {
  e.board();
  e.ok(['tag', 'v1', '--title', 'Version one', '--c', '[owner] shipped', '--words', 'v1 is a series']);
  e.ok(['tag', 'v1', '--close', '--words', 'v1 is done']);
  const r = e.run(['tag', 'v1', '--unpark', '--by', 'agentA']);
  assert.equal(r.code, 1, r.all);
}));

test('an agent\'s seen does not hide from the owner what was recorded in his name', withEnv({ git: false }, (e) => {
  e.board();
  e.ok(['set', 'intake', 'open', '--words', 'sure, open it', '--by', 'some-agent']);
  assert.equal(e.wrote(() => e.run(['seen'])), false);
  const owner = e.json(['owner']);
  assert.ok(owner.words.some((w) => w.words === 'sure, open it'), JSON.stringify(owner.words));
}));

test('land --here does not land a card the owner holds with a question', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', e.passing(check));
  const start = git(e.dir, 'rev-parse', 'HEAD');
  const card = e.card('pricing page', '[run] green', ['--words', 'make a pricing page']);
  e.ok(['ask', 'which currency?', '--blocks', String(card), '--words', 'wait for me on currency']);
  commitFile(e.dir, 'pricing.txt', 'USD\n', '1: pricing');
  const r = e.run(['land', '--here', String(card), '--since', start]);
  assert.equal(r.code, 1, r.all);
  assert.deepEqual(e.json(['list', 'batches']).batches.filter((x) => x.state === 'landed'), []);
}));

test('an agent cannot bring a card the owner dropped back into Ready', withEnv({ git: false }, (e) => {
  e.board();
  const card = e.card('dark mode', '[see] dark', ['--words', 'add dark mode']);
  e.ok(['drop', String(card), '--why', 'not now', '--words', 'drop dark mode, not now']);
  e.run(['reopen', String(card), '--why', 'I think it matters', '--by', 'agentA']);
  assert.notEqual(e.thing(card).column, 'ready');
}));

test('an agent cannot replace the owner\'s [owner] criterion and finish the card without his tick', withEnv({ git: false }, (e) => {
  e.board();
  const card = e.matter('landing page copy', ['--c', '[owner] I like the wording', '--words', 'write the landing page copy']);
  e.run(['edit', String(card), '--replace-c', '[see] the wording reads well']);
  e.ok(['done', String(card), '--note', 'written']);
  e.run(['see', String(card), '--note', 'reads well', '--by', 'r2']);
  assert.notEqual(e.thing(card).column, 'done');
}));
