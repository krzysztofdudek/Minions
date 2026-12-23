import { UsageError } from './util.mjs';

const GLOBAL_VALUED = new Set(['root', 'record', 'by', 'words', 'file']);
const GLOBAL_BOOL = new Set(['json', 'help', 'version']);

export function findCommand(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2).split('=')[0];
      if (!a.includes('=') && GLOBAL_VALUED.has(name)) i++;
      continue;
    }
    return { name: a, index: i };
  }
  return { name: null, index: -1 };
}

export function parseArgs(argv, booleans = new Set()) {
  const pos = [];
  const flags = {};
  const add = (k, v) => (flags[k] ??= []).push(v);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // the id of a key can begin with two dashes
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) { add(name, a.slice(eq + 1)); continue; }
      if (booleans.has(name) || GLOBAL_BOOL.has(name)) { add(name, true); continue; }
      if (i + 1 >= argv.length) throw new UsageError(`--${name} needs a value`, `${name === 'words' ? '--words "<the owner\'s exact words>"' : `--${name} "<value>"`}`);
      add(name, argv[++i]);
      continue;
    }
    pos.push(a);
  }
  return new Args(pos, flags, argv, new Set([...GLOBAL_BOOL, ...booleans]));
}

class Args {
  constructor(pos, flags, raw, booleans = GLOBAL_BOOL) {
    this.booleans = booleans;
    // every option the call was asked about: a test tells by it that a command reads what it takes
    this.asked = new Set();
    this.pos = pos;
    this.flags = flags;
    this.raw = raw;
  }
  has(name) {
    this.asked.add(name);
    return name in this.flags;
  }
  get(name) {
    this.asked.add(name);
    const v = this.flags[name];
    return v ? v[v.length - 1] : undefined;
  }
  all(name) {
    this.asked.add(name);
    return this.flags[name] ?? [];
  }
  bool(name) {
    return this.has(name) && this.get(name) !== 'false';
  }
}
