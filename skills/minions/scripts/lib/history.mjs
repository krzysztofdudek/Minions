import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';

// The one reader of git's history for the places and the lines of requirements. Each answer is what git said, or `why` it is unread: a call that failed, was
// stopped, ran out of time, or printed nothing where git always prints something. Nobody who asks can take such an answer for "none".

// `none`: the exit code by which git says there is nothing; `blank`: git may rightly print nothing
export function askGit(dir, args, { none = null, blank = false, input } = {}) {
  const r = git(dir, args, { allowFail: true, input, raw: true });
  const lines = r.err.split('\n').map((l) => l.trim()).filter(Boolean);
  if (none !== null && r.code === none && !lines.length) return { out: '' };
  if (r.ok && (blank || r.out.trim())) return { out: r.out };
  const call = `git ${args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-c')}`;
  if (r.ok) return { why: `${call} printed nothing` };
  const said = lines.find((l) => /^(fatal|error):/.test(l)) ?? lines[0];
  return { why: said ?? (r.code === null ? `${call} gave no answer: it was stopped or could not start` : `${call} ended with ${r.code} and gave no reason`) };
}

const noCheckout = (repo) => (repo ? `there is no checkout of ${repo} on this machine` : 'git finds no checkout of the repository on this machine');
const shallowText = (sha) => `the clone is shallow and does not hold the parent of ${sha}`;

// a reason the record gives, not git, starts with these words
const RECORD = 'the record ';
export const notKept = (batch, more = '') => `${RECORD}kept no commits of the landing of B${batch.no}${more}`;
export const notTold = (batch, sha) => `${RECORD}does not say which card the commit ${sha.slice(0, 7)} of the landing of B${batch.no} serves`;

export const notNamed = (batch, shas) => `${RECORD}names no card for ${shas.length === 1 ? 'the commit' : 'the commits'} ${shas.map((s) => s.slice(0, 7)).join(' ')} on the branch of B${batch.no}`;

// why something is unread, as it is printed
export function unreadText(why, of = '') {
  return why.startsWith(RECORD) ? `unread, ${why}` : `unread, git could not read the commits${of}: ${why}`;
}

export class History {
  constructor(dir, repo, rev) {
    this.dir = dir;
    this.repo = repo ?? null;
    this.rev = rev;
    this.read = new Map();
  }

  ask(args, opts) {
    return this.dir ? askGit(this.dir, args, opts) : { why: noCheckout(this.repo) };
  }

  // the commit the revision names
  tip() {
    if (this.top) return this.top;
    const r = this.ask(['rev-parse', '--verify', `${this.rev}^{commit}`]);
    return (this.top = r.why ? r : { sha: r.out.trim() });
  }

  // the parents of every commit behind the revision
  parents() {
    if (this.behind) return this.behind;
    const r = this.ask(['rev-list', '--parents', this.rev, '--']);
    if (r.why) return (this.behind = r);
    const map = new Map();
    for (const l of r.out.split('\n')) {
      if (!l) continue;
      const [sha, ...parents] = l.split(' ');
      map.set(sha, parents);
    }
    return (this.behind = { map });
  }

  // the commits a shallow clone was cut at: git shows each as one that adds the whole tree
  edge() {
    if (this.cut) return this.cut;
    const r = this.ask(['rev-parse', '--is-shallow-repository', '--git-path', 'shallow']);
    if (r.why) return (this.cut = r);
    const [shallow, file] = r.out.split('\n');
    if (shallow === 'false') return (this.cut = { set: new Set() });
    try {
      return (this.cut = { set: new Set(fs.readFileSync(path.resolve(this.dir, file), 'utf8').split('\n').filter(Boolean)) });
    } catch (e) {
      return (this.cut = { why: `the list of commits this shallow clone was cut at could not be read: ${e.code ?? e.message}` });
    }
  }

  // whether the revision holds a commit: true, false, or why that cannot be told
  holds(sha) {
    const { map, why } = this.parents();
    if (why) return why;
    if (map.has(sha)) return true;
    const edge = this.edge();
    if (edge.why) return edge.why;
    return edge.set.size ? shallowText([...edge.set][0]) : false;
  }

  // why the commits a batch brought cannot all be seen: a shallow clone was cut above where the batch started
  below(batch) {
    const edge = this.edge();
    if (edge.why) return edge.why;
    if (!edge.set.size) return null;
    const { map, why } = this.parents();
    if (why) return why;
    return [batch.base, batch.landed?.from ?? batch.base, batch.landed?.commit].every((c) => c && map.has(c)) ? null : shallowText([...edge.set][0]);
  }

  // the files each commit changes: for each one its `files`, or `why` they are unread
  files(shas) {
    const fresh = [...new Set(shas)].filter((s) => !this.read.has(s));
    if (fresh.length) this.readFiles(fresh);
    return this.read;
  }

  readFiles(shas) {
    const edge = this.edge();
    if (edge.why) {
      for (const s of shas) this.read.set(s, { why: edge.why });
      return;
    }
    const log = (flags) => this.ask(['log', '--no-walk=unsorted', ...flags, '--stdin', '--format=%x1e%H', '--name-only'], { input: `${shas.join('\n')}\n` });
    let r = log([]);
    const why = r.why;
    // one commit git does not hold fails the whole call: asked again, git leaves such commits out
    if (why) r = log(['--ignore-missing']);
    for (const rec of (r.out ?? '').split('\x1e').slice(1)) {
      const [sha, ...names] = rec.split('\n');
      this.read.set(sha, edge.set.has(sha) ? { why: shallowText(sha) } : { files: names.filter(Boolean) });
    }
    for (const s of shas) if (!this.read.has(s)) this.read.set(s, { why: why ?? `git log said nothing of the commit ${s}` });
  }

  // the files of the commits whose subject starts with a card's number, or has it after a "; ", by that number
  numbered() {
    if (this.numbers) return this.numbers;
    const edge = this.edge();
    if (edge.why) return (this.numbers = edge);
    const r = this.ask(['log', '--no-merges', '-E', '--grep=(^|; )[0-9]+:', '--format=%x1e%H%x00%s', '--name-only', this.rev, '--'], { blank: true });
    if (r.why) return (this.numbers = r);
    const map = new Map();
    for (const rec of r.out.split('\x1e').slice(1)) {
      const [head, ...names] = rec.split('\n');
      const [sha, subject] = head.split('\0');
      if (edge.set.has(sha)) continue;
      for (const [, digits] of subject.matchAll(/(?:^|; )(\d+):/g)) {
        const no = Number(digits);
        if (!map.has(no)) map.set(no, new Set());
        for (const f of names) if (f) map.get(no).add(f);
      }
    }
    return (this.numbers = { map });
  }

  // the files the revision holds
  tree() {
    if (this.held) return this.held;
    const r = this.ask(['ls-tree', '-r', '-z', '--name-only', this.rev]);
    return (this.held = r.why ? r : { files: r.out.split('\0').filter(Boolean) });
  }
}

// every commit behind the one given, itself too
export function behindOf(map, top) {
  const out = new Set();
  const next = [top];
  while (next.length) {
    const sha = next.pop();
    if (!map.has(sha) || out.has(sha)) continue;
    out.add(sha);
    next.push(...map.get(sha));
  }
  return out;
}

// answers whether a commit is behind another, asked of many pairs over the same parents
export function ancestryOf(map) {
  const at = new Map([...map.keys()].map((sha, i) => [sha, i]));
  const parents = [...map.values()].map((ps) => ps.map((p) => at.get(p)).filter((i) => i !== undefined));
  const seen = new Int32Array(parents.length);
  let step = 0;
  return (sha, top) => {
    const goal = at.get(sha);
    if (goal === undefined || !at.has(top)) return false;
    const next = [at.get(top)];
    for (step++; next.length;) {
      const i = next.pop();
      if (i === goal) return true;
      if (seen[i] === step) continue;
      seen[i] = step;
      next.push(...parents[i]);
    }
    return false;
  };
}
