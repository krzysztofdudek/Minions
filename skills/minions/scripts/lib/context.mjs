import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvents, append, localDir, recDir } from './store.mjs';
import { fold } from './state.mjs';
import { requireRoot } from './root.mjs';
import { topLevel, isAncestor, checkoutOf } from './git.mjs';
import { quote, readJson, realpath, samePath, insidePath, Refusal } from './util.mjs';
import { parseLabel, KINDS } from './ids.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.resolve(HERE, '..', 'minions.mjs');
export const BIN = path.resolve(HERE, '..', '..', '..', '..', 'bin');

export function ownName(env = process.env) {
  const names = process.platform === 'win32' ? ['minions.cmd', 'minions.exe', 'minions'] : ['minions'];
  const mine = [path.join(BIN, 'minions'), path.join(BIN, 'minions.cmd')].filter((f) => fs.existsSync(f));
  for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const n of names) {
      const f = path.join(dir, n);
      if (!fs.existsSync(f)) continue;
      if (mine.some((m) => samePath(m, f)) || samePath(f, SCRIPT)) return 'minions';
      return `node "${SCRIPT}"`;
    }
  }
  return `node "${SCRIPT}"`;
}

export class Ctx {
  constructor({ args, cwd, env, stdin, command }) {
    this.args = args;
    this.cwd = cwd;
    this.env = env;
    this.stdin = stdin;
    this.command = command;
    this.json = args.bool('json');
    this.lines = [];
    this.m = ownName(env);
    this._board = null;
    this._root = null;
    this._who = null;
  }

  get root() {
    if (!this._root) this._root = requireRoot({ cwd: this.cwd, flagRoot: this.args.get('root'), env: this.env }, (extra) => this.retry(extra));
    return this._root;
  }

  set root(v) {
    this._root = v;
  }

  get rec() {
    return recDir(this.root);
  }

  local(...p) {
    return localDir(this.root, ...p);
  }

  board() {
    if (!this._board) {
      const b = fold(readEvents(this.root));
      b.oracle = (repo, a, c) => {
        const dir = this.repoDir(repo, { quiet: true });
        return dir ? isAncestor(dir, a, c) : false;
      };
      this._board = b;
    }
    return this._board;
  }

  invalidate() {
    this._board = null;
  }

  get who() {
    if (!this._who) {
      const words = this.args.get('words');
      let by = this.args.get('by') ?? this.env.MINIONS_BY;
      if (!by) {
        const w = this.batchHere();
        by = w ? w.worker : 'lead';
      }
      this._who = words != null ? { by: 'owner', via: by, words, caller: by } : { by, caller: by };
    }
    return this._who;
  }

  get isOwner() {
    return this.who.by === 'owner';
  }

  batchHere() {
    const top = topLevel(this.cwd);
    if (!top) return null;
    const b = this.board();
    return b.openBatches().find((x) => !x.here && x.worktree && samePath(x.worktree, top)) ?? null;
  }

  append(items, who) {
    const evs = append(this.root, who ?? this.who, Array.isArray(items) ? items : [items]);
    this.invalidate();
    return evs;
  }

  out(line = '') {
    if (!this.json) this.lines.push(line);
  }

  shortName() {
    if (this.json || this.m === 'minions') return;
    this.out(`minions below is: ${this.m}`);
    this.m = 'minions';
  }

  next(cmd) {
    this.out(`next: ${cmd}`);
  }

  readAs(text) {
    this.out(`read as: ${text}`);
  }

  cmd(rest) {
    return `${this.m} ${rest}`;
  }

  retry(extra = '', { drop = [] } = {}) {
    const parts = [];
    const raw = this.args.raw;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const name = a.startsWith('--') ? a.slice(2).split('=')[0] : null;
      if (name && (drop.includes(name) || name === 'root')) {
        if (!a.includes('=')) i++;
        continue;
      }
      parts.push(quote(a));
    }
    return `${this.m} ${[this.command, ...parts].filter(Boolean).join(' ')}${extra ? ' ' + extra : ''}`.replace(/\s+$/, '');
  }

  requireOwner(what) {
    if (!this.isOwner) throw new Refusal(`${what} is the owner's: it needs his exact words`, this.retry(`--words "<the owner's exact words>"`, { drop: ['words'] }));
  }

  repoDir(name, { quiet = false } = {}) {
    if (!name) {
      const top = topLevel(this.root);
      if (!top && !quiet) throw new Refusal('the record is not in a git repository', this.cmd(`${this.command} … --here`));
      return top;
    }
    const repos = readJson(this.local('repos.json'), {});
    if (repos[name]) return realpath(repos[name]);
    if (quiet) return null;
    throw new Refusal(`no repository named ${name} on this machine`, this.cmd(`repo add ${name} <path>`));
  }

  targetCheckout(repo) {
    const dir = this.repoDir(repo);
    const target = this.board().target;
    const co = checkoutOf(dir, target);
    if (!co) throw new Refusal(`the target branch ${target} is not checked out anywhere in ${dir}`, `git -C "${dir}" worktree add <path> ${target}`);
    return co;
  }

  resolve(text, kinds) {
    const p = parseLabel(text);
    const b = this.board();
    if (!p || (kinds && !kinds.includes(p.kind))) {
      const want = kinds ? kinds.map((k) => KINDS[k].name).join(' or ') : 'label';
      throw new Refusal(`${text} is not a ${want}`, this.cmd(`list ${listName(kinds?.[0] ?? 'card')}`));
    }
    const ent = b.find(p.kind, p.no);
    if (!ent) throw new Refusal(`there is no ${KINDS[p.kind].name} ${b.label({ kind_: p.kind, no: p.no })}`, this.cmd(`list ${listName(p.kind)}`));
    return ent;
  }

  inside(dir) {
    return insidePath(this.cwd, dir);
  }
}

export function listName(kind) {
  return { card: 'cards', batch: 'batches', run: 'runs', probe: 'probes', review: 'reviews', decision: 'decisions', question: 'questions', agent: 'agents', lead: 'agents' }[kind] ?? 'cards';
}
