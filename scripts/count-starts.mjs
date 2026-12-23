// Loaded into every Node of a test run through NODE_OPTIONS, by scripts/test.sh when MINIONS_CALLS names a folder. It writes a line for each start of
// Node, and for each test file the processor seconds it took with everything it started and waited for. scripts/Test costs.mjs reads both.
import fs from 'node:fs';
import path from 'node:path';

const folder = process.env.SUITE_CALLS;
if (folder) {
  const main = process.argv[1] ?? '';
  // NODE_TEST_CONTEXT marks a file the test runner started; a Node started inside one finds SUITE_FILE set and is counted under that file
  const isFile = !!process.env.NODE_TEST_CONTEXT && !process.env.SUITE_FILE && main.endsWith('.test.mjs');
  if (isFile) process.env.SUITE_FILE = path.relative(path.resolve(import.meta.dirname, '..'), main).split(path.sep).join('/');
  const file = process.env.SUITE_FILE ?? '';
  const add = (log, line) => {
    try {
      fs.appendFileSync(path.join(folder, log), `${line}\n`);
    } catch {
      // the run's folder is gone: this is a process a test left behind
    }
  };
  add('node', file);
  if (isFile) process.on('exit', () => {
    // utime, stime, cutime and cstime of proc(5), in ticks of a hundredth of a second, counted from the field after the program's name
    const stat = fs.readFileSync('/proc/self/stat', 'utf8');
    const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ').slice(11, 15);
    add('processor', `${ticks.reduce((sum, n) => sum + Number(n), 0) / 100} ${file}`);
  });
}
