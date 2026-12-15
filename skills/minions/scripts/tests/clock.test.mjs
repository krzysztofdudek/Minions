import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withEnv, script, PROCESSES, until } from './helpers.mjs';
import { writeJson } from '../lib/util.mjs';
import { clockMs, testClock } from '../lib/clock.mjs';

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const READS = [/\bDate\.now\s*\(/, /\bnew Date\s*\(\s*\)/, /(?<![\w.])Date\s*\(\s*\)/, /\bperformance\.now\s*\(/, /\bprocess\.hrtime\b/];

test('clock: the tool reads the time only through its clock', () => {
  const files = [path.join(TOOL, 'minions.mjs'), ...fs.readdirSync(path.join(TOOL, 'lib')).filter((f) => f.endsWith('.mjs') && f !== 'clock.mjs').map((f) => path.join(TOOL, 'lib', f))];
  const found = files.flatMap((file) => fs.readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (READS.some((r) => r.test(line)) ? [`${path.relative(TOOL, file)}:${i + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(found, []);
});

test('clock: a test moves the time of the commands it runs in its own process, and no environment variable reaches it', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'left alone', '--c', 'works', '--area', 's', '--words', 'w']);
  e.ok(['dispatch', '1', '--by', 'w1']);
  assert.doesNotMatch(e.ok(['next']), /B1 \(cards 1\) gets no worker until you decide: it was handed out by hand/);
  const before = clockMs();
  testClock.shift(31 * 60 * 1000);
  assert.ok(clockMs() - before >= 31 * 60 * 1000);
  assert.match(e.ok(['next']), /B1 \(cards 1\) gets no worker until you decide: it was handed out by hand/);
  testClock.reset();
  assert.doesNotMatch(e.ok(['next'], { env: { TZ: 'UTC', MINIONS_NOW: '2030-01-01T00:00:00Z', MINIONS_CLOCK: '+1d' } }), /B1 \(cards 1\) gets no worker until you decide: it was handed out by hand/);
}));

test('clock: a JSON file another process reads while it is written again and again is always whole, and no part file is left', withEnv({ git: false }, async (e) => {
  const file = path.join(e.base, 'state.json');
  const ready = path.join(e.base, 'ready');
  const stop = path.join(e.base, 'stop');
  const result = path.join(e.base, 'result.json');
  const big = (n) => ({ n, rows: Array.from({ length: 20000 }, (_, i) => ({ i, text: `row ${i} of write ${n}` })) });
  writeJson(file, big(0));
  const reader = script(e, 'reader.mjs', `import fs from 'node:fs';
let reads = 0;
let broken = 0;
fs.writeFileSync(${JSON.stringify(ready)}, '');
while (!fs.existsSync(${JSON.stringify(stop)})) {
  try {
    JSON.parse(fs.readFileSync(${JSON.stringify(file)}, 'utf8'));
  } catch {
    broken++;
  }
  reads++;
}
fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ reads, broken }));
`);
  const child = spawn(reader, { shell: true, stdio: 'ignore' });
  const ended = new Promise((r) => child.once('close', r));
  try {
    await until('the reader runs', () => fs.existsSync(ready));
    for (let n = 1; n <= 60; n++) {
      writeJson(file, big(n));
      await new Promise((r) => setImmediate(r));
    }
  } finally {
    fs.writeFileSync(stop, '');
    await ended;
  }
  const { reads, broken } = JSON.parse(fs.readFileSync(result, 'utf8'));
  assert.ok(reads > 0);
  assert.equal(broken, 0, `${broken} of ${reads} reads found the file half written`);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 60);
  assert.deepEqual(fs.readdirSync(e.base).filter((f) => f.startsWith('state.json.')), []);
}));

test('clock: rewriting a JSON file keeps a link the user made to it and the permissions he gave it', withEnv({ git: false }, (e) => {
  const kept = path.join(e.base, 'dotfiles', 'settings.json');
  fs.mkdirSync(path.dirname(kept));
  fs.writeFileSync(kept, '{"patterns":[]}\n');
  if (process.platform !== 'win32') fs.chmodSync(kept, 0o600);
  const linked = path.join(e.base, 'settings.json');
  let link = true;
  try {
    fs.symlinkSync(kept, linked);
  } catch {
    link = false;
  }
  writeJson(link ? linked : kept, { patterns: ['~/repos/*'] });
  if (link) assert.ok(fs.lstatSync(linked).isSymbolicLink());
  assert.deepEqual(JSON.parse(fs.readFileSync(kept, 'utf8')), { patterns: ['~/repos/*'] });
  if (process.platform !== 'win32') assert.equal(fs.statSync(kept).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.dirname(kept)).filter((f) => f.endsWith('.part')), []);
}));

test('clock: every test that moves the clock and runs commands is skipped under PROCESSES, with the reason', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const found = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).flatMap((f) =>
    fs.readFileSync(path.join(dir, f), 'utf8').split(/^(?=test\()/m)
      .filter((c) => c.startsWith('test(') && /testClock\.(shift|reset)\(/.test(c) && /\be\.(ok|json|fail)\(/.test(c))
      .filter((c) => !/^test\(.*\{ skip: PROCESSES && '[^']+' \}/.test(c.split('\n')[0]))
      .map((c) => `${f}: ${c.split('\n')[0]}`));
  assert.deepEqual(found, []);
});
