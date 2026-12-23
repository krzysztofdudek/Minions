#!/usr/bin/env node
// Runs only the named tests of the suite, in the dev container through scripts/test.sh, and writes their outcomes as a JUnit report:
//   node "scripts/Run chosen tests.mjs" <test name>...
// Only the test files that declare one of the names run, each name matched whole. A name no file writes out is looked for among the names built
// from parts, such as `${side} store: ${line}`, where a part stands for any text. A name a variable brings is found in a file that calls test with that variable and holds the whole name as a string of its own. A name that no test file declares, or that the run's report does
// not list, fails the run: a check of chosen tests never passes on a test that did not run.
// Exit codes: the exit code of the tests, 1 when a name matches no test or the report cannot be read, 2 on a wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';
import { unescaped } from '../skills/minions/scripts/lib/util.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPORT = 'junit-chosen.xml';
const USAGE = 'usage: node "scripts/Run chosen tests.mjs" <test name>...';
const DECLARATION = /\b(?:test|it)(?:\.only|\.skip|\.todo)?\s*\(\s*(?:(['"])((?:\\.|(?!\1)[^\\])+)\1|`)/g;
// a call whose name is a variable or a property of one, as a table of names in a loop brings it
const VARIABLE_CALL = /(?<![\w$.])(?:test|it)(?:\.only|\.skip|\.todo)?\s*\(\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*[,)]/;

// a slash after one of these starts a pattern, whose quotes start no string; after anything else it divides
const BEFORE_PATTERN = /(?:^|[(,=:[!&|?{;>]|\breturn)\s*$/;
const PATTERN = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const fail = (line, code = 1) => {
  console.error(line);
  return code;
};

// where a template literal ends, and the texts between its ${…}; at is the place after its first backtick
function templateAt(text, at) {
  const texts = [''];
  for (let i = at; i < text.length; i++) {
    if (text[i] === '`') return { texts, end: i + 1 };
    if (text[i] === '\\') texts[texts.length - 1] += text[++i];
    else if (text.startsWith('${', i)) {
      i = expressionEnd(text, i + 2) - 1;
      texts.push('');
    } else texts[texts.length - 1] += text[i];
  }
  return { texts: [], end: text.length };
}

function expressionEnd(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '`') i = templateAt(text, i + 1).end - 1;
    else if (text[i] === "'" || text[i] === '"') {
      const quote = text[i];
      while (++i < text.length && text[i] !== quote) if (text[i] === '\\') i++;
    } else if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && depth-- === 0) return i + 1;
  }
  return text.length;
}

// written: the names a file writes out whole; built: for each name with ${…} in it, what a whole name made from it reads like
export function declaredTests(text) {
  const written = [];
  const built = [];
  for (const m of String(text).matchAll(DECLARATION)) {
    const texts = m[1] ? [unescaped(m[2])] : templateAt(m.input, m.index + m[0].length).texts;
    if (texts.length === 1) written.push(texts[0]);
    // a name with no word of its own could be any name, so it declares none
    else if (/\p{L}/u.test(texts.join(''))) built.push(new RegExp(`^${texts.map(escaped).join('[^]*')}$`));
  }
  return { written, built };
}

// a file read apart: its code, with each comment dropped, each string left as its quotes and each pattern as two slashes, and the strings it writes out whole, outside comments
export function scanFile(text) {
  const src = String(text);
  const code = [];
  const strings = [];
  const patternAt = (i) => {
    PATTERN.lastIndex = i;
    return src[i] === '/' && BEFORE_PATTERN.test(code.slice(-40).join('')) ? PATTERN.exec(src)?.[0] : null;
  };
  for (let i = 0; i < src.length; i++) {
    const pattern = patternAt(i);
    if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i);
      if (end < 0) break;
      i = end - 1;
    } else if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
    } else if (src[i] === '"' || src[i] === "'") {
      let s = '';
      let j = i + 1;
      for (; j < src.length && src[j] !== src[i]; j++) s += src[j] === '\\' ? src[++j] ?? '' : src[j];
      strings.push(s);
      code.push(`${src[i]}${src[i]}`);
      i = j;
    } else if (src[i] === '`') {
      const { texts, end } = templateAt(src, i + 1);
      if (texts.length === 1) strings.push(texts[0]);
      code.push('``');
      i = end - 1;
    } else if (pattern) {
      code.push('//');
      i += pattern.length - 1;
    } else code.push(src[i]);
  }
  return { code: code.join(''), strings };
}

// what a file declares: its names written out and built from parts, and, when its code calls test with a variable as the name, the strings it holds
export function declarations(text) {
  const { code, strings } = scanFile(text);
  return { ...declaredTests(text), named: VARIABLE_CALL.test(code) ? new Set(strings) : null };
}

// a name a variable brings is declared by a file that holds the whole name as a string of its own
export const holdsByVariable = ({ named }, name) => named?.has(name) === true;

export function filesHolding(names, root = ROOT) {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-z', '--', '*.test.mjs'], { encoding: 'utf8' });
  if (listed.error || listed.status !== 0) {
    throw new Error(`cannot list the test files of the repository: ${(listed.stderr || listed.error?.message || '').trim()}`);
  }
  const declared = listed.stdout.split('\0').filter(Boolean).map((file) => ({ file, ...declarations(fs.readFileSync(path.join(root, file), 'utf8')) }));
  const files = new Set();
  const unknown = [];
  for (const name of names) {
    let held = declared.filter(({ written }) => written.includes(name));
    if (!held.length) held = declared.filter(({ built }) => built.some((like) => like.test(name)));
    if (!held.length) held = declared.filter((one) => holdsByVariable(one, name));
    if (!held.length) unknown.push(name);
    for (const { file } of held) files.add(file);
  }
  return { files: declared.map(({ file }) => file).filter((file) => files.has(file)), unknown };
}

export const patternOf = (name) => `^${escaped(name)}$`;

export function testArgs(names, files) {
  return [
    '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${REPORT}`,
    ...names.map((name) => `--test-name-pattern=${patternOf(name)}`), ...files,
  ];
}

export function unlisted(names, reportText) {
  const tests = parseJunit(reportText);
  return names.filter((name) => !tests.some((t) => t.name === name || t.name.endsWith(` > ${name}`)));
}

function main(names) {
  if (!names.length || names.some((name) => !name.trim())) return fail(USAGE, 2);
  let chosen;
  try {
    chosen = filesHolding(names);
  } catch (error) {
    return fail(error.message);
  }
  if (chosen.unknown.length) return fail(`no test of the suite is named ${chosen.unknown.map((name) => `"${name}"`).join(', ')}: nothing runs`);
  const report = path.join(ROOT, REPORT);
  fs.rmSync(report, { force: true });
  const run = spawnSync('sh', [path.join('scripts', 'test.sh'), ...testArgs(names, chosen.files)], { cwd: ROOT, stdio: 'inherit' });
  if (run.error) return fail(`cannot start scripts/test.sh: ${run.error.message}`);
  const status = run.status ?? 1;
  let text;
  try {
    text = fs.readFileSync(report, 'utf8');
  } catch {
    return fail(`the run wrote no report ${REPORT}`, status || 1);
  }
  const missing = unlisted(names, text);
  if (missing.length) return fail(`the run did not run ${missing.map((name) => `"${name}"`).join(', ')}`, status || 1);
  return status;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = main(process.argv.slice(2));
