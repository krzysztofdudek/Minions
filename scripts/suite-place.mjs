// Runs one command as one of the machine's full test suites: it takes a place among them first, as a run of a configured check does
// (runs.mjs), and gives the command MINIONS_SUITE, so that nothing the command starts waits for a place again. scripts/test.sh runs
// through it when it is started by hand.
// A stop reaches the command through the process group that the tool and a terminal send it to, so it is not passed on again: that
// would deliver it twice. While the command runs, this process only waits for it to end.
import os from 'node:os';
import { spawn } from 'node:child_process';
import { takeSuite, IN_SUITE } from '../skills/minions/scripts/lib/suites.mjs';

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  process.stderr.write('usage: suite-place.mjs <command> [arguments]\n');
  process.exit(2);
}

let stopped = null;
for (const sig of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(sig, () => { stopped ??= sig; });
const exitAfter = (sig) => 128 + os.constants.signals[sig];

const release = await takeSuite(process.env, { what: 'the test suite (scripts/test.sh)', first: false }, {
  say: (text) => process.stderr.write(`${text}\n`),
  gone: () => stopped !== null,
});
if (!release) process.exit(exitAfter(stopped));

const child = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, [IN_SUITE]: '1' } });
child.on('error', (err) => {
  release();
  process.stderr.write(`${cmd}: ${err.message}\n`);
  process.exit(127);
});
child.on('exit', (code, signal) => {
  release();
  process.exit(code ?? exitAfter(signal));
});
