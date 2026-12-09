import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, wtOf, until } from './helpers.mjs';
import { landLock } from '../lib/batches.mjs';

// the check writes into the worker's checkout, as the worker does while a check runs, and leaves its own file where it runs
function checkThatWrites(e, code) {
  const worker = path.join(e.base, 'worker-path.txt');
  const seen = path.join(e.base, 'seen-folders.txt');
  const file = script(e, 'check.mjs', `import fs from 'node:fs';
const wt = fs.readFileSync(${JSON.stringify(worker)}, 'utf8');
fs.appendFileSync(${JSON.stringify(seen)}, process.cwd() + '\\n');
fs.writeFileSync('check-output.txt', 'ran\\n');
fs.writeFileSync(wt + '/worker-note.txt', 'written while the check ran\\n');
${code}
`);
  return { worker, seen, file };
}

test('a check of a batch runs in a folder of its own: a file the worker writes while it runs stays, and nothing the check writes reaches the worker\'s checkout', withEnv({}, (e) => {
  const { worker, seen, file } = checkThatWrites(e, 'process.exit(0);');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${file}`]);
  e.ok(['add', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(worker, wt);
  const run = e.run(['run', 'fast'], { cwd: wt });
  assert.equal(run.code, 0, run.all);
  assert.equal(fs.readFileSync(path.join(wt, 'worker-note.txt'), 'utf8'), 'written while the check ran\n');
  assert.equal(fs.existsSync(path.join(wt, 'check-output.txt')), false, 'the check wrote into the worker\'s checkout');
  const [folder] = fs.readFileSync(seen, 'utf8').trim().split('\n');
  assert.notEqual(folder, wt, 'the check ran in the worker\'s checkout');
  assert.equal(fs.existsSync(folder), false, `${folder} stays after its check`);
}));

test('a detached check of a batch runs in a folder of its own too, and that folder is gone when the run ends', withEnv({}, async (e) => {
  const { worker, seen, file } = checkThatWrites(e, 'process.exit(0);');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${file}`]);
  e.ok(['add', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(worker, wt);
  e.ok(['run', 'fast', '--detach'], { cwd: wt });
  const ended = () => e.events().filter((x) => x.do === 'run.end');
  await until('the detached run ended', () => {
    // a command that reads the board records the end of a run that has finished
    e.ok(['show', '1']);
    return ended().length;
  });
  assert.equal(ended()[0].exit, 0);
  assert.equal(fs.readFileSync(path.join(wt, 'worker-note.txt'), 'utf8'), 'written while the check ran\n');
  assert.equal(fs.existsSync(path.join(wt, 'check-output.txt')), false, 'the check wrote into the worker\'s checkout');
  const [folder] = fs.readFileSync(seen, 'utf8').trim().split('\n');
  assert.notEqual(folder, wt);
  assert.equal(fs.existsSync(folder), false, `${folder} stays after its run`);
}));

test('a check that fails ends its folder too, and the worker\'s checkout keeps what the worker wrote', withEnv({}, (e) => {
  const { worker, seen, file } = checkThatWrites(e, 'process.exit(1);');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${file}`]);
  e.ok(['add', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(worker, wt);
  const run = e.run(['run', 'fast'], { cwd: wt });
  assert.notEqual(run.code, 0, run.all);
  assert.match(run.out, /fast RED/);
  assert.equal(fs.readFileSync(path.join(wt, 'worker-note.txt'), 'utf8'), 'written while the check ran\n');
  assert.equal(fs.existsSync(path.join(wt, 'check-output.txt')), false);
  const [folder] = fs.readFileSync(seen, 'utf8').trim().split('\n');
  assert.equal(fs.existsSync(folder), false, `${folder} stays after its check`);
}));

test('a check copy is made while the landing lock is held by the process that waits for the check', withEnv({}, (e) => {
  const copy = path.join(e.base, 'check-copy');
  const batches = new URL('../lib/batches.mjs', import.meta.url).href;
  const code = `import { makeCheckCopy, endCheckCopy } from ${JSON.stringify(batches)};
endCheckCopy(makeCheckCopy({ repoDir: ${JSON.stringify(e.dir)}, from: ${JSON.stringify(e.dir)}, wt: ${JSON.stringify(copy)} }));`;
  const release = landLock(null, e.dir);
  let made;
  try {
    made = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60000 });
  } finally {
    release();
  }
  assert.equal(made.status, 0, `the copy waited for the landing lock its caller holds: ${made.signal ?? ''} ${made.stderr}`);
  assert.equal(fs.existsSync(copy), false, `${copy} stays after its check`);
}));
