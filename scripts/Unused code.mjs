import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// node "scripts/Unused code.mjs" [<repository>]: what nothing in the repository uses, one line each, then passed or failed for each kind. Exit 1 when it lists something.
// It reads names, not types: where a name could be a use it counts as one, so it misses some unused code rather than call used code unused.

const SCRIPTS = 'skills/minions/scripts';
const LIB = `${SCRIPTS}/lib/`;
const TESTS = `${SCRIPTS}/tests/`;
const CODE = /\.(mjs|cjs)$/;
const TEXT = /\.(mjs|cjs|js|sh|cmd|yml|yaml|json|html|md|csv)$|(^|\/)(Dockerfile|minions)$/;
const SKIPPED = new Set(['.git', 'node_modules', '.minions', 'test-results']);

// until the board of this repository turns to the new record, nothing it holds stops being read, though nothing writes these kinds any more
const HELD_KINDS = new Set(['card.consider', 'card.demote', 'series', 'probe.attach', 'lead.open', 'lead.close', 'outside.taken', 'trace']);

const RESULTS = {
  declaration: 'every top-level declaration is used',
  export: 'every export is taken by another file',
  import: 'every import is used',
  option: 'every option a command accepts is read',
  setting: 'every setting is read',
  route: 'every route is called',
  entry: 'every kind of entry that is read is written',
  file: 'every file is imported or named',
};

const UNJUDGED = 'not judged: unused local variables, parameters, methods and object fields; branches that can no longer be taken; the query parameters of a route; the styles and scripts of the pages; a use that only shares its name with a local variable; and whether a test is about a thing that is gone';

const REGEX_AFTER = new Set(['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'void', 'delete', 'throw', 'new', 'await', 'yield', 'instanceof']);
const HEADS = new Set(['if', 'while', 'for', 'with']);
const OPENS = { '(': ')', '[': ']', '{': '}', '${': '}' };
const SIGNS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];

// a token has a type (id, str, text for a piece of a template, num, regex, sign), its value and its line; a bracket has the place of its partner
function tokensOf(src) {
  const out = [];
  const open = [];
  let i = src.startsWith('#!') ? src.indexOf('\n') : 0;
  let line = 1;
  const push = (type, value, end) => {
    out.push({ type, value, line });
    for (let k = i; k < end; k++) if (src[k] === '\n') line++;
    i = end;
  };
  const template = (from) => {
    let k = from;
    while (k < src.length && src[k] !== '`' && !(src[k] === '$' && src[k + 1] === '{')) k += src[k] === '\\' ? 2 : 1;
    push('text', src.slice(from, k), k);
    if (src[k] === '`') {
      i = k + 1;
      return;
    }
    open.push(out.length);
    push('sign', '${', k + 2);
  };
  const regexHere = () => {
    const last = out[out.length - 1];
    if (!last) return true;
    if (last.type === 'id') return REGEX_AFTER.has(last.value) && out[out.length - 2]?.value !== '.';
    if (last.type !== 'sign') return false;
    if (last.value === ')') return HEADS.has(out[last.pair - 1]?.value);
    return last.value !== ']';
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      if (c === '\n') line++;
      i++;
    } else if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end;
    } else if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (; i < stop; i++) if (src[i] === '\n') line++;
    } else if (c === "'" || c === '"') {
      let k = i + 1;
      while (k < src.length && src[k] !== c) k += src[k] === '\\' ? 2 : 1;
      push('str', src.slice(i + 1, k), k + 1);
    } else if (c === '`') {
      i++;
      template(i);
    } else if (/[A-Za-z_$#\u0080-\uffff]/.test(c)) {
      let k = i + 1;
      while (k < src.length && /[\w$\u0080-\uffff]/.test(src[k])) k++;
      push('id', src.slice(i, k), k);
    } else if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const n = src.slice(i, i + 80).match(/^(0[xob][\da-f_]+n?|[\d_]*\.?[\d_]*(e[+-]?\d+)?n?)/i)[0];
      push('num', n, i + n.length);
    } else if (c === '/' && regexHere()) {
      let k = i + 1;
      for (let set = false; k < src.length && (set || src[k] !== '/'); k++) {
        if (src[k] === '\\') k++;
        else if (src[k] === '[') set = true;
        else if (src[k] === ']') set = false;
      }
      push('regex', src.slice(i, k + 1), k + 1);
      if (/[a-z]/.test(src[i] ?? '')) i += src.slice(i).match(/^[a-z]+/)[0].length;
    } else {
      const sign = SIGNS.find((s) => src.startsWith(s, i)) ?? c;
      if (OPENS[sign]) open.push(out.length);
      const from = '}])'.includes(sign) ? open.pop() : undefined;
      push('sign', sign, i + sign.length);
      if (from !== undefined) {
        out[from].pair = out.length - 1;
        out[out.length - 1].pair = from;
        if (out[from].value === '${') template(i);
      }
    }
  }
  return out;
}

const is = (t, value) => t?.type === 'sign' && t.value === value;
const word = (t, value) => t?.type === 'id' && t.value === value;
const past = (T, i) => (OPENS[T[i].value] && T[i].type === 'sign' ? (T[i].pair ?? T.length) + 1 : i + 1);
const textual = (t) => t.type === 'str' || t.type === 'text';

// the names a list in braces binds: a, a as b, a: b
function pairsIn(T, from, to) {
  const out = [];
  for (let i = from; i < to; i = past(T, i)) {
    if (T[i].type !== 'id' || !(i === from || is(T[i - 1], ','))) continue;
    const renamed = word(T[i + 1], 'as') || is(T[i + 1], ':');
    out.push({ name: T[i].value, as: renamed && T[i + 2]?.type === 'id' ? T[i + 2].value : T[i].value, line: T[i].line });
  }
  return out;
}

const STARTS = new Set(['const', 'let', 'var', 'function', 'class', 'import', 'export', 'async', 'if', 'for', 'while', 'switch', 'try', 'return', 'throw']);

function boundNames(T, i) {
  if (T[i].type === 'id') return [{ name: T[i].value, line: T[i].line }];
  const out = [];
  for (let k = i + 1; k < T[i].pair; k++) {
    if (is(T[k], '=')) {
      while (k < T[i].pair && !is(T[k], ',')) k = past(T, k);
      continue;
    }
    if (T[k].type === 'id' && !is(T[k + 1], ':')) out.push({ name: T[k].value, line: T[k].line });
  }
  return out;
}

function readModule(file, src) {
  const T = tokensOf(src);
  const m = { file, T, decls: [], imports: [], exports: [], loads: [] };
  const declare = (names, from, to, exported) => {
    for (const n of names) {
      m.decls.push({ id: `${file}#${n.name}`, file, name: n.name, line: n.line, from, to });
      if (exported) m.exports.push({ name: n.name, local: n.name, line: n.line });
    }
  };
  for (let i = 0; i < T.length;) {
    const fresh = i === 0 || is(T[i - 1], ';') || is(T[i - 1], '}') || T[i - 1].line < T[i].line;
    if (!fresh || T[i].type !== 'id') {
      i = past(T, i);
      continue;
    }
    const begin = i;
    if (word(T[i], 'import') && !is(T[i + 1], '(') && !is(T[i + 1], '.')) {
      let from = i + 1;
      while (T[from].type !== 'str') from = past(T, from);
      const source = T[from].value;
      for (let k = i + 1; k < from; k = past(T, k)) {
        if (is(T[k], '{')) for (const p of pairsIn(T, k + 1, T[k].pair)) m.imports.push({ ...p, source });
        else if (is(T[k], '*')) m.imports.push({ name: '*', as: T[k + 2].value, line: T[k].line, source });
        else if (T[k].type === 'id' && k === i + 1) m.imports.push({ name: 'default', as: T[k].value, line: T[k].line, source });
      }
      if (from === i + 1) m.imports.push({ name: null, as: null, line: T[i].line, source });
      m.statics = [...(m.statics ?? []), [begin, from]];
      i = from + 1;
      continue;
    }
    const exported = word(T[i], 'export');
    if (exported) i++;
    if (exported && (is(T[i], '{') || is(T[i], '*'))) {
      const end = is(T[i], '{') ? T[i].pair : i;
      const source = word(T[end + 1], 'from') ? T[end + 2].value : null;
      if (is(T[i], '{')) for (const p of pairsIn(T, i + 1, end)) m.exports.push({ name: p.as, local: p.name, line: p.line, source });
      else m.imports.push({ name: '*', as: null, line: T[i].line, source });
      m.statics = [...(m.statics ?? []), [begin, end]];
      i = source === null ? end + 1 : end + 3;
      continue;
    }
    if (exported && word(T[i], 'default')) i++;
    let head = i;
    if (word(T[head], 'async') && word(T[head + 1], 'function')) head++;
    if (word(T[head], 'function') || word(T[head], 'class')) {
      let name = head + 1;
      if (is(T[name], '*')) name++;
      let body = name;
      while (body < T.length && !is(T[body], '{')) body = past(T, body);
      const end = past(T, body);
      if (T[name]?.type === 'id') declare([{ name: T[name].value, line: T[name].line }], begin, end, exported);
      i = end;
      continue;
    }
    if (['const', 'let', 'var'].includes(T[i].value)) {
      let k = i + 1;
      for (;;) {
        const start = k;
        const names = boundNames(T, start);
        k = past(T, k);
        while (k < T.length && !is(T[k], ';') && !is(T[k], ',') && !(T[k].line > T[k - 1].line && T[k].type === 'id' && STARTS.has(T[k].value))) k = past(T, k);
        declare(names, start, k, exported);
        if (!is(T[k], ',')) break;
        k++;
      }
      i = k;
      continue;
    }
    i = Math.max(past(T, i), begin + 1);
  }
  for (let i = 0; i < T.length; i++) {
    if (T[i].type !== 'id' || !is(T[i + 1], '(') || !['import', 'loadModule', 'loadedModule'].includes(T[i].value)) continue;
    if (word(T[i - 1], 'function')) continue;
    m.loads.push(T[i + 2]?.type === 'str' && T[i + 1].pair === i + 3 ? T[i + 2].value : null);
  }
  return m;
}

// the places of a file where one of these names stands for the thing itself: not a field, a key, a method or the name of a local declaration
function usesIn(m, names) {
  const { T } = m;
  const inside = [];
  const out = [];
  const statics = m.statics ?? [];
  let s = 0;
  for (let i = 0; i < T.length; i++) {
    while (s < statics.length && i > statics[s][1]) s++;
    if (s < statics.length && i >= statics[s][0]) {
      i = statics[s][1];
      continue;
    }
    const t = T[i];
    if (t.type === 'sign') {
      if (OPENS[t.value]) inside.push(t.value);
      else if ('}])'.includes(t.value)) inside.pop();
      continue;
    }
    if (t.type !== 'id' || !names.has(t.value)) continue;
    const before = T[i - 1];
    const after = T[i + 1];
    if (is(before, '.') || is(before, '?.')) continue;
    if (is(after, ':') && inside[inside.length - 1] === '{' && (is(before, '{') || is(before, ','))) continue;
    if (is(after, '(') && is(T[after.pair + 1], '{')) continue;
    if (before?.type === 'id' && ['const', 'let', 'var', 'function', 'class'].includes(before.value)) continue;
    out.push({ i, name: t.value });
  }
  return out;
}

function listFiles(root, folder = '') {
  const at = path.join(root, folder);
  if (!fs.existsSync(at)) return [];
  return fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => {
    const rel = folder ? `${folder}/${e.name}` : e.name;
    if (e.isDirectory()) return SKIPPED.has(e.name) ? [] : listFiles(root, rel);
    return e.isFile() ? [rel] : [];
  });
}

const isTest = (file) => file.startsWith(TESTS) || file.endsWith('.test.mjs');

// an import written in a text: a small program of a test, an inline script of a shell file or of the workflow
const writtenImports = (text) => [...text.matchAll(/\bimport\s*\{([^}]*)\}\s*from\b/g)].flatMap((x) => x[1].split(',').map((n) => n.trim().split(/\s/)[0]).filter(Boolean));

async function unusedCode(root) {
  const texts = new Map(listFiles(root).filter((f) => TEXT.test(f)).map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
  const modules = new Map([...texts].filter(([f]) => CODE.test(f) && (f.startsWith(`${SCRIPTS}/`) || f.startsWith('scripts/') || f.startsWith('hooks/'))).map(([f, src]) => [f, readModule(f, src)]));
  const found = [];
  const add = (kind, file, line, what) => found.push({ kind, file, line, what });
  const targetOf = (file, source) => (source?.startsWith('.') ? path.posix.join(path.posix.dirname(file), source) : null);
  const all = [...modules.values()];
  const declared = new Map(all.flatMap((m) => m.decls.map((d) => [d.id, d])));

  // the declaration an exported name of a file stands for, through the files that only hand it on; each export passed on the way is taken
  const taken = new Set();
  const take = (file, name) => {
    const m = modules.get(file);
    const e = m?.exports.find((x) => x.name === name);
    if (!e) return null;
    taken.add(`${file}#${name}`);
    return handed(m, e);
  };
  const handed = (m, e) => {
    if (e.source) return take(targetOf(m.file, e.source), e.local);
    if (declared.has(`${m.file}#${e.local}`)) return `${m.file}#${e.local}`;
    const via = m.imports.find((x) => x.as === e.local);
    return via ? take(targetOf(m.file, via.source), via.name) : null;
  };
  const takeAll = (file) => (modules.get(file)?.exports ?? []).map((e) => take(file, e.name));
  const takeNamed = (names, files) => files.flatMap((f) => (modules.get(f)?.exports ?? []).filter((e) => names.has(e.name)).map((e) => take(f, e.name)));

  const uses = new Map([...declared.keys()].map((id) => [id, new Set()]));
  const roots = { tool: new Set(), test: new Set() };
  const libs = [...modules.keys()].filter((f) => !isTest(f));
  for (const m of all) {
    const side = roots[isTest(m.file) ? 'test' : 'tool'];
    const use = (ids) => ids.forEach((id) => id && side.add(id));
    const local = new Map(m.decls.map((d) => [d.name, d.id]));
    const spaces = new Map();
    const bound = new Map();
    for (const x of m.imports) {
      const target = targetOf(m.file, x.source);
      if (x.name === '*' && x.as === null) use(takeAll(target));
      else if (x.name === '*') spaces.set(x.as, target);
      else if (x.as) bound.set(x.as, take(target, x.name));
    }
    const names = new Set([...local.keys(), ...m.imports.map((x) => x.as).filter(Boolean)]);
    const seen = new Set(m.exports.filter((e) => !e.source).map((e) => e.local));
    for (const { i, name } of usesIn(m, names)) {
      seen.add(name);
      const owners = m.decls.filter((d) => i >= d.from && i < d.to);
      const space = spaces.get(name);
      const ids = local.has(name) ? [local.get(name)]
        : space === undefined ? [bound.get(name)]
          : is(m.T[i + 1], '.') ? [take(space, m.T[i + 2].value)] : takeAll(space);
      for (const id of ids) {
        if (!id) continue;
        if (!owners.length) side.add(id);
        else for (const o of owners) if (o.id !== id) uses.get(o.id).add(id);
      }
    }
    for (const x of m.imports) if (x.as && !seen.has(x.as)) add('import', m.file, x.line, `${x.as} from ${x.source}`);

    // a module loaded by a call gives what the file names after a dot or in braces; when its name is computed, any module may be the one, and a string may name the function
    if (m.loads.length) {
      const named = new Set(m.T.filter((t, i) => t.type === 'id' && (is(m.T[i - 1], '.') || is(m.T[i - 1], '?.') || is(m.T[i - 1], '{') || is(m.T[i - 1], ','))).map((t) => t.value));
      const known = m.loads.filter(Boolean).map((s) => targetOf(m.file, s));
      use(takeNamed(named, known));
      if (known.length < m.loads.length) {
        for (const t of m.T) if (t.type === 'str') named.add(t.value);
        use(takeNamed(named, libs));
      }
    }
    // the programs a test or a script holds as text
    const program = m.T.filter(textual).map((t) => t.value).filter((v) => /\bimport\b/.test(v));
    const words = new Set(program.flatMap((v) => (/\bimport\s*\(/.test(v) ? v.match(/[\w$]+/g) : writtenImports(v))));
    if (words.size) use(takeNamed(words, libs));
  }
  for (const [f, text] of texts) if (/\.(sh|yml|yaml|json|cmd)$/.test(f)) takeNamed(new Set(writtenImports(text)), libs).forEach((id) => id && roots.tool.add(id));

  const reach = (from) => {
    const seen = new Set();
    const left = [...from];
    while (left.length) {
      const id = left.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      left.push(...uses.get(id));
    }
    return seen;
  };
  const byTool = reach(roots.tool);
  const byTests = reach(roots.test);
  for (const d of declared.values()) if (!byTool.has(d.id) && !byTests.has(d.id)) add('declaration', d.file, d.line, d.name);
  const onlyTests = [...declared.values()].filter((d) => !isTest(d.file) && !byTool.has(d.id) && byTests.has(d.id));
  for (const m of all) {
    for (const e of m.exports) {
      const own = `${m.file}#${e.local}`;
      if (!taken.has(`${m.file}#${e.name}`) && !(declared.has(own) && !byTool.has(own) && !byTests.has(own))) add('export', m.file, e.line, e.name);
    }
  }

  // an option is read where the code asks the arguments for it by name: in the call, through a helper that takes the name, or in a list of names the code goes through
  const table = `${LIB}commands.mjs#COMMANDS`;
  const spans = new Map([...declared.values()].map((d) => [d.id, modules.get(d.file).T.slice(d.from, d.to)]));
  const spanOf = (id) => spans.get(id);
  const asks = (T, i) => (word(T[i], 'args') || word(T[i], 'a')) && is(T[i + 1], '.') && ['get', 'has', 'bool', 'all'].includes(T[i + 2]?.value);
  const askers = new Set([...spans.keys()].filter((id) => spanOf(id).some((t, i, T) => asks(T, i) && T[i + 4]?.type === 'id')));
  const readers = new Set([...spans.keys()].filter((id) => id !== table && (spanOf(id).some((t, i, T) => word(t, 'args') || asks(T, i)) || [...uses.get(id)].some((u) => askers.has(u)))));
  const isList = (id) => id !== table && ['[', '{', 'new'].includes(spanOf(id)[2]?.value) && !readers.has(id);
  const optionNames = (id) => spanOf(id).filter((t, i, T) => {
    if (t.type === 'id') return isList(id) && is(T[i + 1], ':');
    return t.type === 'str' && !['===', '!=='].includes(T[i - 1]?.value) && !['===', '!=='].includes(T[i + 1]?.value) && !word(T[i - 1], 'case');
  }).map((t) => t.value);
  await options();
  await settings();
  routes();
  entries();
  files();
  return { found, onlyTests };

  async function load(name) {
    const file = path.join(root, LIB, name);
    return fs.existsSync(file) ? import(pathToFileURL(file)) : {};
  }

  async function options() {
    const { COMMANDS = {}, ALWAYS_FLAGS = new Set(), flagsOf } = await load('commands.mjs');
    const m = modules.get(`${LIB}commands.mjs`);
    for (const command of Object.keys(COMMANDS)) {
      const at = m.T.findIndex((t, i) => t.value === command && (t.type === 'id' || t.type === 'str') && is(m.T[i + 1], ':') && is(m.T[i + 2], '{'));
      const fn = m.T.slice(at + 2, m.T[at + 2].pair).filter((t) => t.type === 'str').map((t) => t.value);
      const starts = [...declared.values()].filter((d) => d.file.startsWith(LIB) && fn.includes(d.name)).map((d) => d.id);
      if (!starts.length) continue;
      const reached = reach(starts);
      const read = new Set([...reached].filter((id) => readers.has(id)).flatMap((id) => [id, ...[...uses.get(id)].filter((u) => isList(u))]).flatMap((id) => optionNames(id)));
      for (const flag of flagsOf(command)) {
        if (ALWAYS_FLAGS.has(flag)) continue;
        if (!read.has(flag)) add('option', m.file, m.T[at].line, `${command} --${flag}`);
      }
    }
  }

  async function settings() {
    const { FIXED = {} } = await load('config.mjs');
    const config = modules.get(`${LIB}config.mjs`);
    const spec = config?.decls.find((d) => d.name === 'FIXED');
    const said = all.filter((m) => !isTest(m.file)).flatMap((m) => m.T.filter((t, i) => textual(t) && !(m === config && i >= spec.from && i < spec.to)));
    for (const key of Object.keys(FIXED)) {
      if (said.some((t) => t.value === key || (t.type === 'text' && t.value.endsWith('.') && key.startsWith(t.value)))) continue;
      if (/^\w+$/.test(key) && all.some((m) => !isTest(m.file) && m.T.some((t, i) => word(t, key) && is(m.T[i - 1], '.')))) continue;
      add('setting', config.file, config.T.slice(spec.from, spec.to).find((t) => t.value === key).line, key);
    }
  }

  // a route is a path a server compares p with; its caller names it in a page or in another string of the tool
  function routes() {
    for (const m of all.filter((x) => x.file.startsWith(LIB))) {
      m.T.forEach((t, i) => {
        if (!word(t, 'p')) return;
        const asked = is(m.T[i + 1], '===') && m.T[i + 2].type === 'str' ? m.T[i + 2]
          : is(m.T[i + 1], '.') && word(m.T[i + 2], 'startsWith') && m.T[i + 4]?.type === 'str' ? m.T[i + 4]
            : is(m.T[i + 1], '.') && word(m.T[i + 2], 'match') && m.T[i + 4]?.type === 'regex' ? m.T[i + 4] : null;
        const name = asked?.value.replace(/^\/\^/, '').replace(/\\\//g, '/').match(/^\/([\w.-]+)/)?.[1];
        if (!name || name === 'index.html') return;
        const called = new RegExp(`(^|[^\\w.-])${name.replace(/[.]/g, '\\.')}(?![\\w-])`);
        const page = [...texts].some(([f, text]) => f.endsWith('.html') && called.test(text));
        const tool = all.some((x) => !isTest(x.file) && x.T.some((s, k) => textual(s) && s.value.includes(`/${name}`) && !word(x.T[k - 2], 'p') && !word(x.T[k - 4], 'p')));
        if (!page && !tool) add('route', m.file, t.line, `/${name}`);
      });
    }
  }

  // a kind is read where the record is folded (HANDLERS) or where the do of an entry is compared; it is written where a do gets it as its value
  function entries() {
    const read = new Map();
    // the acts a page sends to a server have a do as well
    const written = new Set([...texts].filter(([f]) => f.endsWith('.html')).flatMap(([, text]) => [...text.matchAll(/\bdo:\s*'([\w.-]+)'/g)].map((x) => x[1])));
    for (const m of all.filter((x) => !isTest(x.file) && x.file.startsWith(`${SCRIPTS}/`))) {
      const { T } = m;
      const readHere = new Set();
      const reads = (t) => { readHere.add(t); if (!read.has(t.value)) read.set(t.value, { file: m.file, line: t.line }); };
      const kinds = m.decls.find((d) => d.name === 'KINDS');
      const table = m.decls.find((d) => d.name === 'HANDLERS');
      if (table) {
        const open = T.findIndex((t, i) => i >= table.from && is(t, '{'));
        for (let i = open + 1; i < T[open].pair; i = past(T, i)) if ((T[i].type === 'id' || T[i].type === 'str') && (is(T[i - 1], '{') || is(T[i - 1], ',')) && (is(T[i + 1], '(') || is(T[i + 1], ':'))) reads(T[i]);
      }
      const giving = [];
      for (let i = 0; i < T.length; i++) {
        if (is(T[i], '.') && word(T[i + 1], 'do') && (is(T[i + 2], '===') || is(T[i + 2], '!==')) && T[i + 3].type === 'str') reads(T[i + 3]);
        if (word(T[i], 'HANDLERS') && is(T[i + 1], '.') && is(T[i + 3], '=')) reads(T[i + 2]);
        if (word(T[i], 'switch') && is(T[i + 1], '(') && word(T[T[i + 1].pair - 1], 'do')) {
          const body = T[i + 1].pair + 1;
          for (let k = body + 1; k < T[body].pair; k = past(T, k)) if (word(T[k], 'case') && T[k + 1].type === 'str') reads(T[k + 1]);
        }
        if (word(T[i], 'do') && is(T[i + 1], ':') && !(kinds && i >= kinds.from && i < kinds.to)) giving.push(i);
      }
      for (const i of giving) {
        if (is(T[i + 3], '.') && word(T[i + 4], 'do')) continue;
        let given = false;
        for (let k = i + 2; k < T.length && !is(T[k], ',') && !is(T[k], '}'); k = past(T, k)) {
          for (const t of T.slice(k, past(T, k))) if (t.type === 'str') { written.add(t.value); given = true; }
        }
        if (!given) for (const t of T) if (t.type === 'str' && !readHere.has(t)) written.add(t.value);
      }
    }
    for (const [kind, at] of read) if (!written.has(kind) && !HELD_KINDS.has(kind)) add('entry', at.file, at.line, kind);
  }

  function files() {
    const sides = [...texts.keys()].filter((f) => (f.startsWith(`${SCRIPTS}/`) || f.startsWith('scripts/') || f.startsWith('hooks/')) && f !== `${SCRIPTS}/minions.mjs` && !f.endsWith('.test.mjs') && !f.endsWith('.html'));
    for (const file of sides) {
      const name = path.posix.basename(file);
      const re = new RegExp(`(^|[^\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
      if (![...texts].some(([f, text]) => f !== file && f !== 'CHANGELOG.md' && text.includes(name) && re.test(text))) add('file', file, 1, name);
    }
  }
}

async function main() {
  const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  if (!fs.existsSync(path.join(root, LIB))) {
    console.error(`${root} holds no ${LIB}: name the root of a checkout of the repository`);
    process.exitCode = 2;
    return;
  }
  const { found, onlyTests } = await unusedCode(root);
  for (const kind of Object.keys(RESULTS)) for (const x of found.filter((f) => f.kind === kind)) console.log(`${x.file}:${x.line} ${kind} ${x.what}`);
  for (const [kind, name] of Object.entries(RESULTS)) {
    const n = found.filter((f) => f.kind === kind).length;
    console.log(`${n ? 'failed' : 'passed'} ${name}`);
  }
  if (onlyTests.length) console.log(`used by tests alone, for a person to judge: ${onlyTests.map((d) => `${d.file.replace(LIB, '')} ${d.name}`).join(', ')}`);
  console.log(UNJUDGED);
  process.exitCode = found.length ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
