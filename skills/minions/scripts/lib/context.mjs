import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvents, forgetEvents, append, appendWith, landingIds, localDir, recDir, writerId } from './store.mjs';
import { fold } from './state.mjs';
import { requireRoot } from './root.mjs';
import { topLevel, isAncestor, checkoutOf, forgetPlaces, readAgentMark } from './git.mjs';
import { quote, readJson, realpath, samePath, insidePath, Refusal, hasWords, processCache, cut } from './util.mjs';
import { clockMs } from './clock.mjs';
import { parseLabel, KINDS, splitId } from './ids.mjs';
import { machineName } from './machine.mjs';
import { resourceNames } from './resources.mjs';
import { OWNER_ACTS } from './owneracts.mjs';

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

// A board of 80,000 events takes a second to fold, and the engine asks for its board several times a round, every round, while
// the record mostly stands still: a context that keeps its board folds again only once the record has an event it lacks.
const keptBoards = processCache();

// while a lane folds a board of its own the record moves under it anyway, and two boards held at once cost more than the folds saved
export function dropKeptBoard(root) {
  keptBoards.delete(root);
}

function sameEvents(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const WORDS_HOLD_MS = 3600000;
const SAID_AHEAD_MS = 300000;
const wordsKey = (words) => String(words).trim().replace(/\s+/g, ' ');

const BOOL_FLAGS = new Set(['json', 'help', 'version', 'shared', 'local', 'close', 'reopen', 'park', 'unpark', 'top', 'done', 'bottom', 'boundary', 'here', 'bring', 'force', 'detach', 'debt', 'drive', 'stop', 'status', 'once', 'again', 'all', 'tree', 'back', 'off', 'results', 'nothing-waits', 'raised', 'narrow', 'revert']);

export class Ctx {
  constructor({ args, cwd, env, stdin, command, wordsFilter = false }) {
    forgetPlaces();
    this.args = args;
    this.wordsFilter = wordsFilter;
    this.cwd = cwd;
    this.env = env;
    this.stdin = stdin;
    this.command = command;
    this.json = args.bool('json');
    this.lines = [];
    this.closing = null;
    this.m = ownName(env);
    this.endsAgents = false;
    this._board = null;
    this._root = null;
    this._who = null;
  }

  get root() {
    if (!this._root) this._root = requireRoot({ cwd: this.cwd, flagRoot: this.args.get('root'), flagRecord: this.args.get('record'), env: this.env }, (extra) => this.retry(extra), this.m);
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
      const events = readEvents(this.root);
      const kept = this.keepsBoard ? keptBoards.get(this.root) : null;
      if (kept && sameEvents(kept.events, events)) return this.take(kept.board.reused());
      keptBoards.delete(this.root);
      this.beforeFold?.();
      const b = fold(events);
      if (this.keepsBoard) keptBoards.set(this.root, { events, board: b });
      this.take(b);
    }
    return this._board;
  }

  // a board folded by its caller, in steps between the requests it answers
  take(b) {
    b.oracle = (repo, a, c) => {
      const dir = this.repoDir(repo, { quiet: true });
      return dir ? isAncestor(dir, a, c) : false;
    };
    b.ender = this.endsAgents ? writerId(this.root) : null;
    b.landing = landingIds(this.root);
    if (this.since != null) b.lookFrom(this.since);
    this._board = b;
    return b;
  }

  invalidate() {
    this._board = null;
  }

  // a thread that waits minutes on a process between the moments it needs the board, as a sweep on its probes, holds neither the board nor its read of the record while it waits
  beforeWait() {
    if (!this.freeWhileWaiting) return;
    this.invalidate();
    forgetEvents(this.root);
    // a collection that ends a marking V8 began while the board was still held keeps the board; the second one frees it
    for (let i = 0; i < 2; i++) globalThis.gc?.({ type: 'major', execution: 'sync', flavor: 'last-resort' });
  }

  get who() {
    if (!this._who) {
      const words = this.wordsFilter ? undefined : this.args.get('words');
      if (words != null && !hasWords(words)) this.blankWords();
      let by = this.args.get('by') ?? this.env.MINIONS_BY;
      if (words != null) {
        this.refuseAgent();
        const at = this.saidAt();
        this.refuseSpentWords(words, at);
        const via = by && by !== 'owner' ? by : 'lead';
        this._who = { by: 'owner', via, words, caller: via, ...(at ? { wordsAt: at } : {}) };
      } else {
        if (by === 'owner') {
          const how = this.args.get('by') === 'owner' ? '--by owner' : 'MINIONS_BY=owner';
          throw new Refusal(`${how} does not make an act the owner's: it needs his exact words`, this.retry(`--words "<the owner's exact words>"`, { drop: ['words', 'by'] }));
        }
        if (!by) {
          const w = this.batchHere();
          by = w ? w.worker : 'lead';
        }
        const agent = by === 'lead' && this.command !== 'init' ? this.agentHere() : null;
        this._who = { by, caller: by, ...(agent && /^[AL]\d+$/.test(agent) ? { agent } : {}) };
      }
    }
    return this._who;
  }

  get isOwner() {
    return this.who.by === 'owner';
  }

  // the session that leads the board with the owner: it records as the lead, and no agent of the board makes the call
  get isSession() {
    return ['lead', 'console'].includes(this.who.by) && !this.agentHere();
  }

  saidAt() {
    const raw = this.args.get('said');
    if (raw == null || this.command === 'ended') return null;
    const ms = Date.parse(String(raw));
    const how = this.retry('--said "<when he said them, as 2026-12-15T09:30Z>"', { drop: ['said'] });
    if (!Number.isFinite(ms)) throw new Refusal(`--said "${cut(String(raw), 40)}" is no moment: it gives when the owner said the words of --words; nothing is recorded`, how);
    if (ms > clockMs() + SAID_AHEAD_MS) throw new Refusal(`--said ${raw} lies ahead of now: it gives when the owner said the words of --words; nothing is recorded`, how);
    return new Date(ms).toISOString().slice(0, 19) + 'Z';
  }

  // his words sign acts for one hour after their first use: a sentence he said about one thing does not sign others for days after.
  // Words with the moment he said them are one saying: the same short answer said again later is a new one.
  refuseSpentWords(words, at = null) {
    if (this.command === 'init') return;
    const said = wordsKey(words);
    const first = this.board().events.find((e) => e.by === 'owner' && typeof e.words === 'string' && wordsKey(e.words) === said && (at == null || e.words_at === at));
    if (!first || clockMs() - Date.parse(first.at) <= WORDS_HOLD_MS) return;
    const when = at ? `, said at ${at.slice(0, 16).replace('T', ' ')} UTC,` : '';
    throw new Refusal(`the owner's words "${cut(said, 60)}"${when} first signed an act at ${first.at.slice(0, 16).replace('T', ' ')} UTC, and his words sign acts for one hour after their first use: they do not sign this one; when he gave the same words again for this act, --said gives the moment he gave them; nothing is recorded`,
      this.retry(`--words "<what the owner says about this act now>" --said "<the moment he said it>"`, { drop: ['words', 'said'] }));
  }

  blankWords() {
    throw new Refusal('--words holds no letter or digit: those are not the owner\'s words', this.retry(`--words "<the owner's exact words>"`, { drop: ['words'] }));
  }

  batchHere() {
    const top = topLevel(this.cwd);
    if (!top) return null;
    const b = this.board();
    return b.openBatches().find((x) => !x.here && x.worktree && samePath(x.worktree, top)) ?? null;
  }

  // The agent of this board that makes the call, or null: known by what the engine set in its environment, by its name, or by its checkout.
  // A board of its own that an agent makes for a proof knows none of these, so there it may play the owner.
  agentHere() {
    const b = this.board();
    const mark = String(this.env.MINIONS_AGENT ?? '');
    const writer = mark.slice(0, mark.lastIndexOf('-'));
    if (writer && (writer === writerId(this.root) || b.events.some((e) => splitId(e.id)[0] === writer))) return mark.slice(writer.length + 1);
    const batches = [...b.batches.values()].filter((x) => !x.here);
    const reviews = [...b.reviews.values()];
    const names = this.env.MINIONS_ROOT && !samePath(this.env.MINIONS_ROOT, this.root) ? [] : [this.args.get('by'), this.env.MINIONS_BY].filter((n) => n && !['lead', 'console', 'owner'].includes(n));
    const name = names.find((n) => batches.some((x) => x.workers.includes(n)) || reviews.some((r) => r.reviewer === n));
    if (name) return name;
    const checkouts = [
      ...batches.map((x) => [x.worktree, x.worker]),
      ...reviews.filter((r) => !r.borrowed && !b.batches.get(r.batch)?.here).map((r) => [r.worktree, r.reviewer]),
      ...[...b.agents.values()].map((a) => [a.checkout?.path, b.label(a)]),
    ].filter(([dir]) => dir && !insidePath(this.root, dir));
    for (const place of [this.cwd, HERE]) {
      const noted = readAgentMark(place);
      if (noted && samePath(noted.root, this.root)) return noted.label;
      const at = checkouts.find(([dir]) => insidePath(place, dir));
      if (at) return at[1];
    }
    return null;
  }

  refuseAgent(what = `${this.command} --words`, whose = 'owner') {
    if (this.command === 'init') return;
    const agent = this.agentHere();
    if (!agent) return;
    const [name, it, on] = whose === 'owner' ? ['the owner\'s', 'in his name', 'this act of his as waiting on him'] : ['the console\'s', 'in the name of the session that leads the board', 'this act as waiting on the lead'];
    throw new Refusal(`${what} is ${name}: this call comes from ${agent}, an agent of this board, and an agent records nothing ${it}; nothing is recorded`,
      `do: go on with everything else; name what needs ${on} in what you hand in, and it stops nothing else. A proof or a test that needs a board makes its own: ${this.m} init "<goal>" --words "…" --root <a new temporary folder>, and the same --root on every command`);
  }

  // check sees the record as it stands under its lock, so that what another process wrote since this board was read can still refuse the write
  append(items, who, { check } = {}) {
    const list = Array.isArray(items) ? items : [items];
    const evs = check ? appendWith(this.root, who ?? this.who, (events) => (check(events), list), this.env) : append(this.root, who ?? this.who, list, this.env);
    this.invalidate();
    if (evs.length) this.wrote = true;
    return evs;
  }

  appendBuilt(build, who) {
    const evs = appendWith(this.root, who ?? this.who, build, this.env);
    if (evs.length) this.invalidate();
    return evs;
  }

  out(line = '') {
    if (!this.json) this.lines.push(line);
  }

  // printed last, after the other lines and the sweeps that follow the command
  endWith(line) {
    this.closing = line;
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
    const flag = ['root', 'record'].find((k) => this.args.get(k) != null);
    return `${this.m} ${rest}${flag ? ` --${flag} ${quote(this.args.get(flag))}` : ''}`;
  }

  retry(extra = '', { drop = [], map = {}, rename = {}, unmeant = [] } = {}) {
    const parts = [];
    const raw = this.args.raw;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const name = a.startsWith('--') ? a.slice(2).split('=')[0] : null;
      // an option that means nothing here keeps the value it was given, under a placeholder; a flag after it is never taken as that value
      if (name && unmeant.includes(name)) {
        if (a.includes('=')) parts.push(quote(`--<option>${a.slice(name.length + 2)}`));
        else if (!BOOL_FLAGS.has(name) && raw[i + 1] !== undefined && !raw[i + 1].startsWith('--')) parts.push('--<option>');
        continue;
      }
      if (name && drop.includes(name)) {
        if (!a.includes('=') && !BOOL_FLAGS.has(name)) i++;
        continue;
      }
      if (name && rename[name]) {
        parts.push(a.includes('=') ? quote(`--${rename[name]}${a.slice(name.length + 2)}`) : `--${rename[name]}`);
        continue;
      }
      if (name && map[name]) {
        const inline = a.includes('=');
        const value = inline ? a.slice(a.indexOf('=') + 1) : (raw[i + 1] ?? '');
        if (!inline) i++;
        parts.push(`--${name}`, quote(map[name](value)));
        continue;
      }
      parts.push(quote(a));
    }
    return `${this.m} ${[this.command, ...parts].filter(Boolean).join(' ')}${extra ? ' ' + extra : ''}`.replace(/\s+$/, '');
  }

  // an act of the table of the owner's acts: only his words sign it
  requireOwner(act, what = OWNER_ACTS[act]) {
    if (!(act in OWNER_ACTS)) throw new Error(`${act} is no act of the table of the owner's acts`);
    const words = this.args.get('words');
    if (words != null && !hasWords(words)) this.blankWords();
    this.refuseAgent(what);
    if (words == null) throw new Refusal(`${what} is the owner's: it needs his exact words`, this.retry(`--words "<the owner's exact words>"`, { drop: ['words', ...(this.args.get('by') === 'owner' ? ['by'] : [])] }));
    void this.who;
  }

  // any other act that once took his words: the session that leads the board does it, recorded as the lead's; his words, when given, still sign it as his
  requireConsole(what) {
    const words = this.args.get('words');
    if (words != null && !hasWords(words)) this.blankWords();
    this.refuseAgent(what, 'console');
    const { by } = this.who;
    if (words == null && !['lead', 'console'].includes(by)) {
      throw new Refusal(`${what} is the console's: this call comes from ${by}, not the session that leads the board; nothing is recorded`,
        'do: go on with everything else; name what needs this act as waiting on the lead in what you hand in, and it stops nothing else');
    }
  }

  repoDir(name, { quiet = false } = {}) {
    if (!name) {
      const top = topLevel(this.root);
      if (!top && !quiet) throw new Refusal('the record is not in a git repository', this.cmd(`${this.command} … --here`));
      return top;
    }
    const repos = readJson(this.local('repos.json'), {});
    if (repos[name] && fs.existsSync(repos[name])) return realpath(repos[name]);
    if (quiet) return null;
    if (repos[name]) throw new Refusal(`no checkout of ${name} here: its folder ${repos[name]} is gone`, `do: tell the record where ${name} is checked out now: ${this.cmd(`repo add ${name} <its folder>`)}`);
    throw new Refusal(`no repository named ${name} on this machine`, `do: tell the record where ${name} is checked out: ${this.cmd(`repo add ${name} <its folder>`)}`);
  }

  awayBatch(batch) {
    if (this.board().mode !== 'shared' || !batch?.worktree) return null;
    if (batch.machine && batch.machine !== machineName(this.env)) return batch.machine;
    if (fs.existsSync(batch.worktree) || splitId(batch.id)[0] === writerId(this.root)) return null;
    return batch.machine ?? 'another clone';
  }

  noCheckout(repo) {
    return !!repo && !this.repoDir(repo, { quiet: true });
  }

  // a resource the machine names is added in reach(), never written to this file: a board that drops it must not take it from the others
  boardReach() {
    const r = readJson(this.local('reach.json'), {});
    return Array.isArray(r.reach) ? r.reach.filter((x) => typeof x === 'string') : [];
  }

  reach() {
    return [...new Set([...this.boardReach(), ...resourceNames(this.env)])].sort();
  }

  lacks(cards) {
    const have = new Set(this.reach());
    return [...new Set([cards].flat().flatMap((c) => c?.needs ?? []))].filter((n) => !have.has(n));
  }

  targetCheckout(repo) {
    const dir = this.repoDir(repo);
    const target = this.board().branchOf(repo ?? null);
    const co = checkoutOf(dir, target);
    if (!co) throw new Refusal(`the target branch ${target} is not checked out anywhere in ${dir}`, `do: check out ${target} in a checkout of ${dir} (git worktree add <a new folder> ${target}), or name the branch ${repo ?? 'this repository'} lands on: ${this.cmd(`set ${repo ? `target.${repo}` : 'target'} <branch> --words "…"`)}`);
    return co;
  }

  resolve(text, kinds) {
    const p = parseLabel(text);
    const b = this.board();
    if (!p || (kinds && !kinds.includes(p.kind))) {
      const want = kinds ? kinds.map((k) => KINDS[k].name).join(' or ') : 'label';
      throw new Refusal(`${text} is not a ${want}`, this.cmd(`list ${listName(kinds?.[0] ?? 'card')}`));
    }
    const ent = b.findLabel(p);
    if (!ent) throw new Refusal(`there is no ${KINDS[p.kind].name} ${b.label({ kind_: p.kind, no: p.no })}`, this.cmd(`list ${listName(p.kind)}`));
    return ent;
  }

  inside(dir) {
    return insidePath(this.cwd, dir);
  }
}

export function listName(kind) {
  return { card: 'cards', batch: 'batches', run: 'runs', probe: 'probes', review: 'reviews', decision: 'decisions', question: 'questions', agent: 'agents', lead: 'agents', pruning: 'prunings', change: 'changes' }[kind] ?? 'cards';
}
