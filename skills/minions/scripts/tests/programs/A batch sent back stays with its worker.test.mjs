import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, until } from '../board.mjs';
import { setup } from '../engine-tree-kit.mjs';
import { fakeT3, drive, presetTests, sent, recorded, workersRaised, addWork } from '../t3-workflow-kit.mjs';

async function toldOnce(e, t, kind) {
  const turns = () => recorded(e, 'agent.end').filter((x) => x.agent === workersRaised(e)[0]?.id).length;
  await drive(e, () => recorded(e, 'agent.resume').length === 1 && turns() === 2, 'the told turn');
  for (let i = 0; i < 2; i++) e.ok(['_engine', '--once']);
  assert.deepEqual(recorded(e, 'agent.resume').map((x) => [x.agent, x.back]), [[workersRaised(e)[0].id, kind]]);
  assert.equal(workersRaised(e).length, 1, 'no new worker');
  return sent(t)[0].message;
}

test('t3-workflow: a batch that comes back on a landing conflict goes on in the own thread of its worker with the reason', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('work linger');
  e.ok(['set', 'review.standard', 'before', '--words', 'a review before each landing']);
  addWork(e);
  const reviewing = () => e.state().record.some((x) => x.do === 'agent.start' && x.role === 'reviewer');
  await until('the reviewer is at work', () => {
    if (!reviewing()) e.ok(['_engine', '--once']);
    return reviewing() && t.starts().length === 2;
  });
  commitFile(e.dir, 'work-B1.txt', 'from the target\n', 'the target moves');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  assert.match(await toldOnce(e, t, 'conflict'), /^Minions here\. B1 came back to you: .*work-B1\.txt/);
}));

test('t3-workflow: a batch that a review sends back goes on in the own thread of its worker with the reason', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['set', 'checks.fast.cmd', script(e, 'ok.mjs', 'process.exit(0)\n'), '--words', 'w']);
  e.ok(['set', 'review.critical', 'before', '--words', 'a review before each landing']);
  const leaf = e.leaf('login', '[see] it is safe');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--tag', 'feature:work', '--area', 'a', '--class', 'critical', '--words', 'make login']).match(/^(\d+) /m)[1]);
  fs.writeFileSync(path.join(t.state, 'verdict.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { requirement: leaf, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: card }], covered: 'everything' }));
  assert.match(await toldOnce(e, t, 'changes'), /^Minions here\. B1 came back to you: the review V1 asks for changes/);
}));
