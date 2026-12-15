import { UsageError } from './util.mjs';

const GLOBAL_VALUED = new Set(['root', 'record', 'by', 'words', 'said', 'file']);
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
    if (a.startsWith('--') && a.length > 2) {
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
  return new Args(pos, flags, argv);
}

export class Args {
  constructor(pos, flags, raw) {
    this.pos = pos;
    this.flags = flags;
    this.raw = raw;
  }
  has(name) {
    return name in this.flags;
  }
  get(name) {
    const v = this.flags[name];
    return v ? v[v.length - 1] : undefined;
  }
  all(name) {
    return this.flags[name] ?? [];
  }
  bool(name) {
    return this.has(name) && this.get(name) !== 'false';
  }
}
