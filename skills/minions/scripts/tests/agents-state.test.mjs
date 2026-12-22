import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';
import { append, NEXT } from '../lib/store.mjs';
import { logPath } from '../lib/logs.mjs';

const id = (e, kind, no) => e.events().find((x) => x.do === `${kind}.open` && x.no === no)?.id;
const agentNo = (e) => e.events().filter((x) => x.do === 'agent.start').length;

// An agent the engine started, alive as long as the test runs; its last line goes to its log.
function start(e, role, ref, said) {
  append(e.dir, { by: 'engine' }, [{ do: 'agent.start', no: NEXT, role, ref, runner: 'test', pid: process.pid, attempt: 1 }]);
  const label = `A${agentNo(e)}`;
  if (said) {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'agents'), { recursive: true });
    fs.writeFileSync(logPath(e.dir, `${label}.log`), `${said}\n`);
  }
  return label;
}
const end = (e, label, state = 'done') => append(e.dir, { by: 'engine' }, [{ do: 'agent.end', agent: e.events().find((x) => x.do === 'agent.start' && `A${x.no}` === label).id, state }]);

function batch(e, no) {
  const out = e.ok(['dispatch', String(no), '--force']);
  return { label: out.match(/^(B\d+) open/m)[1], wt: out.match(/^B\d+ open: .* · (.+)$/m)[1] };
}

test('every agent at work is in the board\'s state, also past the last twenty agents; an ended one stays only among the last twenty', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'An invoicing shop', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (let i = 1; i <= 23; i++) e.ok(['add', `step ${i}`, '--c', '[run] green', '--words', 'w']);
  const first = start(e, 'worker', id(e, 'batch', Number(batch(e, 1).label.slice(1))));
  end(e, first);
  for (let i = 2; i <= 23; i++) start(e, 'worker', id(e, 'batch', Number(batch(e, i).label.slice(1))));
  const agents = e.json(['board']).agents;
  assert.equal(agents.filter((a) => a.alive).length, 22);
  assert.ok(!agents.some((a) => a.label === first), 'an agent that ended before the last twenty is not listed');
}));
