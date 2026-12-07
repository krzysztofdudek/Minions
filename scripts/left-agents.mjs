// Lists the agents of one run of the suite that are still alive, one "pid command" a line: scripts/test.sh runs it in the dev container.
// An agent is the wrapper the engine starts (_exec A<number>) or a process with MINIONS_AGENT set, whose environment holds the run's SUITE_RUN.
import fs from 'node:fs';

const run = process.argv[2];
if (!run) {
  console.error('usage: left-agents.mjs <run>');
  process.exit(2);
}
const parts = (pid, name) => fs.readFileSync(`/proc/${pid}/${name}`, 'utf8').split('\0').filter(Boolean);

for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
  let args;
  let env;
  try {
    args = parts(pid, 'cmdline');
    env = parts(pid, 'environ');
  } catch (e) {
    if (['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(e.code)) continue;
    throw e;
  }
  if (!env.includes(`SUITE_RUN=${run}`)) continue;
  const at = args.indexOf('_exec');
  const wrapper = at > 0 && /^A[a-z0-9-]+$/i.test(args[at + 1] ?? '');
  if (wrapper || env.some((v) => v.startsWith('MINIONS_AGENT='))) console.log(`${pid} ${args.join(' ')}`);
}
