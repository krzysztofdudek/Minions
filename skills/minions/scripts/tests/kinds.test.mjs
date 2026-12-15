import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const HEAD = "Kinds and states (the commands follow the tool's name; <card> is a card's number):";

function sessionStart(e, env = {}) {
  const r = e.run(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }), cwd: e.base, env });
  assert.equal(r.code, 0);
  return JSON.parse(r.out).hookSpecificOutput.additionalContext;
}

test('help kinds prints one table: each kind and state, whether the engine works it, and the move between work and analysis', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const out = e.ok(['help', 'kinds']);
  assert.equal(out.split('\n')[0], HEAD);
  assert.equal(out.split('\n').filter((l) => /^(task|idea|requirement)\s/.test(l)).length, 6);
  assert.match(out, /^task\s+ready\s+yes\s+consider <card>: into analysis$/m);
  assert.match(out, /^task\s+ideas\s+no\s+accept <card> --words "…": into Ready · consider <card>: into analysis$/m);
  assert.match(out, /^task\s+considering\s+no\s+accept <card> --words "…": into Ready · consider <card> --back: back where it was$/m);
  assert.match(out, /^idea\s+ideas\s+no\s+accept <card> --words "…": into Ready as a task · consider <card>: into analysis$/m);
  assert.match(out, /^idea\s+considering\s+no\s+accept <card> --words "…": into Ready as a task · consider <card> --back: back to ideas$/m);
  assert.match(out, /^an idea is never in Ready: one yes agrees it with the requirement or change it brings, and it enters Ready as a task under it \(From an idea to work, in Keeping the requirements\)$/m);
  assert.match(out, /^requirement\s+ideas, considering\s+no\s+accept <card> --words "…": agreed · consider <card>: into analysis$/m);
  assert.match(out, /^a defect works and moves as a task does\. Doing, checking, done, his own task, put away and dropped are not moved by consider\.$/m);
  assert.match(out, /^a card an agent files is a finding, whoever raised it: only his words, or the session that leads the board, take a card into work$/m);
}));

test('the session start of a console prints the same table; the session start of a worker does not', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const lead = sessionStart(e);
  assert.match(lead, /\nKinds and states \(the commands follow the tool's name; <card> is a card's number\):\n/);
  assert.match(lead, /\ntask\s+ready\s+yes\s+consider <card>: into analysis\n/);
  assert.ok(lead.length <= 6000);
  const worker = sessionStart(e, { MINIONS_BY: 'worker-x' });
  assert.doesNotMatch(worker, /Kinds and states/);
}));
