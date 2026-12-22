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

// the same text with what stands inside strings, templates, comments and regular expressions blanked: a sample of a test kept as data declares none
function codeOf(text) {
  const out = text.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  const open = [];
  let depth = 0;
  let before = '';
  let i = 0;
  const template = () => {
    const from = i;
    while (i < text.length && text[i] !== '`' && !text.startsWith('${', i)) i += text[i] === '\\' ? 2 : 1;
    blank(from, i);
    if (text[i] === '`') {
      i++;
      before = 'a';
    } else {
      i += 2;
      open.push(depth++);
      before = '{';
    }
  };
  while (i < text.length) {
    const c = text[i];
    const comment = /^(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(text.startsWith('/', i) ? text.slice(i) : '');
    if (comment) {
      blank(i, i + comment[0].length);
      i += comment[0].length;
    } else if (c === '\'' || c === '"' || (c === '/' && /(^|[(,=:[!&|?{};+\-*%<>~^]|\b(return|typeof|case|of|in|await|yield))$/.test(before))) {
      const from = ++i;
      let set = false;
      while (i < text.length && text[i] !== '\n' && (set || text[i] !== c)) {
        if (c === '/' && text[i] === '[') set = true;
        if (text[i] === ']') set = false;
        i += text[i] === '\\' ? 2 : 1;
      }
      blank(from, i);
      i++;
      before = 'a';
    } else if (c === '`') {
      i++;
      template();
    } else if (c === '}' && open.at(-1) === depth - 1) {
      open.pop();
      depth--;
      i++;
      template();
    } else {
      if (c === '{') depth++;
      if (c === '}') depth--;
      if (!/\s/.test(c)) before = /[\w$]/.test(c) && /[\w$]/.test(text[i - 1] ?? '') ? before + c : c;
      i++;
    }
  }
  return out.join('');
}

// a test of behaviour/ or programs/ moves the clock through its board, which skips it; an older one says so in its own options
function movesTheClockUnskipped(dir) {
  return fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.test.mjs')).sort().flatMap((f) => {
    const file = f.split(path.sep).join('/');
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = codeOf(text);
    if (/^(behaviour|programs)\//.test(file)) return /\btestClock\b/.test(code) ? [`${file}: takes testClock from lib/clock.mjs`] : [];
    const starts = [...code.matchAll(/^test\(/gm)].map((m) => m.index);
    return starts.flatMap((from, n) => {
      const body = code.slice(from, starts[n + 1]);
      const first = text.slice(from).split('\n')[0];
      const moves = /testClock\.(shift|reset)\(/.test(body) && /\be\.(ok|json|fail)\(/.test(body);
      return moves && !/^test\(.*\{ skip: (PROCESSES && '[^']+'|\(PROCESSES && '[^']+'\) \|\| [^}]+) \}/.test(first) ? [`${file}: ${first}`] : [];
    });
  });
}

test('clock: every test that moves the clock and runs commands is skipped under PROCESSES, with the reason', withEnv({ git: false }, (e) => {
  const moving = (name, options) => `test('${name}', ${options}() => {\n  testClock.shift(1);\n  e.ok(['next']);\n});\n`;
  const planted = {
    'behaviour/a.test.mjs': `const about = /['"\`]/.test('it');\n// it's a comment\n${moving('in a folder', '')}`,
    'programs/b.test.mjs': `const half = (1) / 2;\nconst text = \`one \${\`two \${half}\`}\`;\n${moving('after a template', '')}`,
    'behaviour/c.test.mjs': `const sample = \`\n${moving('a sample in a template', '')}\`;\n/*\n${moving('in a comment', '')}*/\n`,
    'd.test.mjs': moving('skipped', `{ skip: PROCESSES && 'the clock' }, `),
    'e.test.mjs': moving('not skipped', ''),
    'f.test.mjs': moving('skipped for two reasons', `{ skip: (PROCESSES && 'the clock') || process.platform === 'win32' }, `),
  };
  for (const [file, text] of Object.entries(planted)) {
    fs.mkdirSync(path.dirname(path.join(e.base, file)), { recursive: true });
    fs.writeFileSync(path.join(e.base, file), text);
  }
  assert.deepEqual(movesTheClockUnskipped(e.base), ['behaviour/a.test.mjs: takes testClock from lib/clock.mjs', "e.test.mjs: test('not skipped', () => {", 'programs/b.test.mjs: takes testClock from lib/clock.mjs']);
  assert.deepEqual(movesTheClockUnskipped(path.dirname(fileURLToPath(import.meta.url))), []);
}));
