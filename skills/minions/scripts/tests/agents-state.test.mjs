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
