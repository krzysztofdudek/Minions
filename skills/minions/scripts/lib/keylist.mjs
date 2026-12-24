// The list of the people of a board and their keys, .minions/people.json: an ordinary file of the repository the board lies in and no part of the record. It is read
// from the branch that repository takes changes on, not from the folder, so what nobody has committed counts for nothing. A change is a commit on that branch: made
// here when the board works on the repository, handed to the remote when the repository carries a shared board, or on a branch of its own for a pull request.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gist, pickRemote } from './carrier.mjs';
import { checkoutOf, commonDir, currentBranch, forgetAnswers, git, isAncestor, revParse, topLevel } from './git.mjs';
import { LOCAL_IGNORES, PEOPLE } from './ownfolder.mjs';
import { REC } from './root.mjs';
import { LIST_FORM, endedBefore, peopleIn } from './signature/door.mjs';
import { Stop, bringLine, handOver, underSyncLock } from './sync.mjs';
import { isPresent } from './trial.mjs';
import { clockMs, realMs } from './clock.mjs';
import { LockHeld, Refusal, dirLock, readJson, samePath, sleepSync, writeJson } from './util.mjs';

const TRIES = 5;
const REFUSALS = 2;
const PROBE_MS = 20_000;
const NO_COMMIT = '0'.repeat(40);
// a program shows the list again and again, so showing it waits far less than a change does, and what somebody just brought is not brought again
const SHOW_MS = 5000;
const FRESH_MS = 10_000;
const FETCHED = 'keys-fetch.json';

// a call that changed nothing, with the one word a program goes by
export class KeyRefusal extends Refusal {
  constructor(word, why, move) {
    super(`${word}: ${why}`, move);
    this.word = word;
    this.why = why;
  }
}

const stopped = (why, move) => new KeyRefusal('stopped', `${why}; nothing is written`, move);

// undefined when the board does not work on the repository it lies in; null when it names none and lies at its top
function workedOn(ctx, top) {
  const own = commonDir(top);
  for (const [name, dir] of Object.entries(readJson(ctx.local('repos.json'), {}))) {
    const there = typeof dir === 'string' && fs.existsSync(dir) ? commonDir(dir) : null;
    if (there && samePath(there, own)) return name;
  }
  return samePath(ctx.root, top) ? ctx.board().product ?? null : undefined;
}

function upstreamBranch(top, branch, remote) {
  const of = (key) => git(top, ['config', '--get', `branch.${branch}.${key}`], { allowFail: true }).out;
  const merge = of('merge');
  return merge.startsWith('refs/heads/') && of('remote') === remote ? merge.slice('refs/heads/'.length) : branch;
}

// Where the list of this board lies and which way a change of it goes: here, on the branch of this clone; direct, to the remote; pull-request, for the host to take in.
export function placeOf(ctx) {
  const top = topLevel(ctx.root);
  if (!top) throw stopped('the folder of the board is in no git repository, and the list of keys is a file of one', 'do: put the folder of the board into a private repository, then run the command again');
  const b = ctx.board();
  const place = { top, file: path.relative(top, path.join(ctx.rec, PEOPLE)).split(path.sep).join('/') };
  const repo = workedOn(ctx, top);
  const own = currentBranch(top);
  if (repo !== undefined) {
    const branch = b.branchOf(repo) ?? own;
    if (b.deliversPr(repo)) return withRemote(place, 'pull-request', b.config.get('deliver.remote'), branch);
    // his words that send the work of the repository straight onto that branch are the leave for the list too
    if (b.deliversPush(repo)) return { ...withRemote(place, 'direct', b.config.get('deliver.remote'), branch), leave: true };
    return onBranch(place, branch, [pickRemote(top), b.config.get('deliver.remote')]);
  }
  if (b.mode !== 'shared') return onBranch(place, own, [pickRemote(top)]);
  const remote = pickRemote(top);
  if (!remote) throw stopped(`${top} has no remote, so no other computer of this board could read the list`, 'do: give that repository its remote, then run the command again');
  return withRemote(place, 'direct', remote, own && upstreamBranch(top, own, remote));
}

function onBranch(place, branch, remotes) {
  if (!branch) throw stopped(`${place.top} is on no branch`, 'do: check a branch out there, then run the command again');
  return { ...place, way: 'here', branch, remote: null, ref: `refs/heads/${branch}`, remotes: [...new Set(remotes.filter(Boolean))] };
}

function withRemote(place, way, remote, branch) {
  return { ...onBranch(place, branch, [remote]), way, remote, ref: `refs/remotes/${remote}/${branch}` };
}

// a clone that never fetched the branch has it only as its own
export const tipOf = ({ top, ref, branch }) => revParse(top, ref) ?? revParse(top, `refs/heads/${branch}`);

function peopleOf(text, place, tip) {
  const people = peopleIn(text);
  if (people) return people;
  throw new KeyRefusal('unreadable', `${place.file} at ${tip.slice(0, 12)} is not a list of people, each with a list of keys, in the form ${LIST_FORM}; nothing is written`, 'do: mend the file in a commit of its own; an entry that has ended stays in it as it is');
}

// what the file held in each of these commits at each of these paths: at(commit, file) -> null where there is none, else its text
function textsOf({ top }, commits, files) {
  const asked = commits.flatMap((commit) => files.map((file) => `${commit}:${file}`));
  const bytes = Buffer.from(git(top, ['cat-file', '--batch'], { input: asked.map((name) => `${name}\n`).join(''), raw: true }).out);
  const texts = new Map();
  let at = 0;
  for (const name of asked) {
    const end = bytes.indexOf('\n', at);
    const size = /^[0-9a-f]+ blob (\d+)$/.exec(bytes.toString('utf8', at, end))?.[1];
    texts.set(name, size === undefined ? null : bytes.toString('utf8', end + 1, end + 1 + Number(size)));
    at = end + 1 + (size === undefined ? 0 : Number(size) + 1);
  }
  return (commit, file) => texts.get(`${commit}:${file}`);
}

// The commits that changed a list of keys anywhere in the repository, the oldest first, each with the ones it was made on and the lists it gave another path:
// { commit, parents, moved: [[from, to]] }. The folder of a board can get another name, so its own path alone does not tell its past.
function writesOf({ top }, tip) {
  const said = git(top, ['log', '--simplify-merges', '--parents', '-m', '--raw', '-M', '--no-abbrev', '-z', '--format=%x01%H %P', tip, '--', `:(top,glob)**/${REC}/${PEOPLE}`], { raw: true }).out;
  const writes = new Map();
  let write = null;
  const parts = said.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    if (part.startsWith('\x01')) {
      const [commit, ...parents] = part.slice(1).trim().split(' ');
      write = writes.get(commit) ?? { commit, parents, moved: [] };
      writes.set(commit, write);
    } else if (part.startsWith(':')) {
      if (/ R\d+$/.test(part)) write.moved.push([parts[i + 1], parts[i += 2]]);
      else i += 1;
    }
  }
  return [...writes.values()].reverse();
}

function pathsOf(file, writes) {
  const files = new Set([file]);
  for (const to of files) for (const { moved } of writes) for (const [from, now] of moved) if (now === to) files.add(from);
  return [...files];
}

// The keys that have ended in the past of this list, id -> { name, entry, before }: before holds, for each commit that ended the key first, the people as they
// stood in the commits it was made on. One that ended it again after it was put back ends nothing.
function endsOf(place, tip) {
  const writes = tip ? writesOf(place, tip) : [];
  const files = pathsOf(place.file, writes);
  const textAt = textsOf(place, writes.map(({ commit }) => commit), files);
  const known = new Map();
  const none = { people: [], ends: new Map() };
  for (const { commit, parents, moved } of writes) {
    for (const file of files) {
      const from = (parent) => (textAt(parent, file) !== null ? file : moved.find(([was, now]) => now === file && textAt(parent, was) !== null)?.[0] ?? file);
      const before = parents.map((parent) => known.get(`${parent}:${from(parent)}`) ?? none);
      const ends = new Map();
      for (const one of before) for (const [id, end] of one.ends) ends.set(id, ends.has(id) ? { ...end, before: [...new Set([...ends.get(id).before, ...end.before])] } : end);
      const people = peopleIn(textAt(commit, file) ?? '') ?? [];
      for (const { name, keys } of people) {
        for (const entry of keys) {
          if (typeof entry?.id !== 'string' || (entry.until ?? null) === null || ends.has(entry.id)) continue;
          ends.set(entry.id, { name, entry, before: before.length ? before.map((one) => one.people) : [[]] });
        }
      }
      known.set(`${commit}:${file}`, { people: endedBefore(people, ends).people, ends });
    }
  }
  return writes.length ? known.get(`${writes.at(-1).commit}:${place.file}`).ends : new Map();
}

// The list at this commit: people, with every key that ever ended in it ended; undone, those of them the file says otherwise of; endings(id), as standing() asks for
// it; and the commit that wrote it last. A file that is not there is an empty list, and nothing else is: a list that could not be read would be written anew without
// its ended keys.
export function listAt(place, tip) {
  const isThere = !!tip && !!git(place.top, ['ls-tree', '-z', tip, '--', place.file]).out;
  const people = isThere ? peopleOf(git(place.top, ['cat-file', 'blob', `${tip}:${place.file}`], { raw: true }).out, place, tip) : [];
  const ends = endsOf(place, tip);
  return { ...endedBefore(people, ends), endings: (id) => ends.get(id)?.before ?? [], commit: isThere ? git(place.top, ['log', '-1', '--format=%H', tip, '--', place.file]).out : null };
}

// the address a stranger would read the repository at, or null for one that no host serves to strangers
function strangersAddress(url) {
  const web = /^(https?|git):\/\/(?:[^@/]*@)?(.+)$/i.exec(url);
  if (web) return `${web[1].toLowerCase()}://${web[2]}`;
  const ssh = /^(?:git\+)?ssh:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(url) ?? /^(?:[^@/\\]+@)?([^/\\:]{2,}):(?!\/\/)(.+)$/.exec(url);
  return ssh ? `https://${ssh[1]}/${ssh[2].replace(/^\/+/, '')}` : null;
}

// git with nothing of this user: no settings, which could turn the address into one with a key, no kept password and no question
const STRANGER = {
  HOME: os.devNull, USERPROFILE: os.devNull, XDG_CONFIG_HOME: os.devNull, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull, GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_COUNT: undefined, GIT_CONFIG_PARAMETERS: undefined, GIT_DIR: undefined, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '',
};

// A repository whose branches a stranger can list is public. One that gives a stranger no answer is not known to be.
export function refusePublic({ top, remotes }) {
  const addressOf = (args) => git(top, ['remote', 'get-url', ...args], { allowFail: true }).out;
  const addresses = new Set(remotes.flatMap((remote) => [addressOf([remote]), addressOf(['--push', remote])]).map(strangersAddress).filter(Boolean));
  for (const address of addresses) {
    if (!git(os.tmpdir(), ['ls-remote', address, 'HEAD'], { allowFail: true, env: STRANGER, timeout: PROBE_MS, silent: true }).ok) continue;
    throw stopped(`anybody can read ${address}, and the list of keys holds addresses, words and the names of computers`, 'do: keep the board in a private repository; without a list its answers stand as not signed');
  }
}

export function showList(ctx) {
  const file = path.join(ctx.rec, '.gitignore');
  if (fs.readFileSync(file, 'utf8').trim() === '*') fs.writeFileSync(file, LOCAL_IGNORES);
}

const textOf = (people) => `${JSON.stringify({ form: LIST_FORM, people }, null, 2)}\n`;

// the commit on this tip in which only the list is another
function commitOn({ top, file }, tip, text, subject) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-people-'));
  const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
  try {
    if (tip) git(top, ['read-tree', tip], { env });
    const blob = git(top, ['hash-object', '-w', '--stdin'], { input: text }).out;
    git(top, ['update-index', '--add', '--cacheinfo', `100644,${blob},${file}`], { env });
    const tree = git(top, ['write-tree'], { env }).out;
    return git(top, ['commit-tree', tree, ...(tip ? ['-p', tip] : []), '-F', '-'], { input: `${subject}\n` }).out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// true when the branch stands on the commit now, false when another write moved it first
function moveHere({ top, branch, ref, file }, from, commit) {
  const checkout = checkoutOf(top, branch);
  const r = checkout ? git(checkout, ['merge', '--ff-only', '-q', commit], { allowFail: true }) : git(top, ['update-ref', ref, commit, from ?? NO_COMMIT], { allowFail: true });
  forgetAnswers();
  if (r.ok) return true;
  if (revParse(top, ref) !== from) return false;
  throw stopped(`git could not move ${branch} in ${checkout ?? top}: ${gist(r.err || r.out)}`, `do: look at ${file} there and settle what git says, then run the command again`);
}

function writeHere(place, decide) {
  for (let i = 0; i < TRIES; i++) {
    forgetAnswers();
    const tip = revParse(place.top, place.ref);
    const list = listAt(place, tip);
    const change = decide(list);
    if (!change) return { tip, commit: list.commit };
    const commit = commitOn(place, tip, textOf(change.people), change.subject);
    if (moveHere(place, tip, commit)) return { tip: commit, commit };
  }
  throw new KeyRefusal('no-network', `${place.branch} moved ${TRIES} times in a row; nothing is written`, 'do: run the command again');
}

const cut = (came, why) => new KeyRefusal(came === 'unsure' ? 'unsure' : 'no-network', came === 'unsure' ? `${why}; the change was sent and no answer came, so nobody knows yet whether it is there` : `${why}; nothing is written`, 'do: run the command again when the remote answers');

function bring(ctx, place, deadline, sent = null) {
  const { top, remote, branch } = place;
  try {
    try {
      bringLine(ctx, top, remote, branch, deadline);
    } catch (e) {
      // somebody who only shows the list moved the same branch at this moment
      if (!(e instanceof Stop) || !e.message.includes('cannot lock ref')) throw e;
      bringLine(ctx, top, remote, branch, deadline);
    }
  } catch (e) {
    throw e instanceof Stop ? cut(sent ? 'unsure' : 'away', e.message) : e;
  }
  noteFetch(ctx, place, null);
}

// a branch of its own for this very change: the same change sent twice is one branch
function propose(ctx, place, tip, change, deadline) {
  const text = textOf(change.people);
  const commit = commitOn(place, tip, text, change.subject);
  const branch = `people/${crypto.createHash('sha256').update(`${tip}\n${text}`).digest('hex').slice(0, 12)}`;
  const { came, why, there } = handOver(ctx, place.top, place.remote, branch, null, commit, deadline);
  if (came === 'refused') throw stopped(why, 'do: settle what the host says, then run the command again');
  if (came === 'away' || came === 'unsure') throw cut(came, why);
  return { way: 'pull-request', tip, commit: there ?? commit, proposed: branch };
}

function writeThere(ctx, place, decide) {
  const { top, remote, branch, ref } = place;
  return underSyncLock(ctx, (deadline) => {
    let sent = null;
    let late = 0;
    let refused = 0;
    for (;;) {
      bring(ctx, place, deadline, sent);
      const tip = revParse(top, ref);
      if (!tip) throw stopped(`${remote} holds no branch ${branch}`, `do: push ${branch} there once, then run the command again`);
      if (sent && isAncestor(top, sent, tip)) return { tip, commit: sent };
      sent = null;
      const list = listAt(place, tip);
      const change = decide(list);
      if (!change) return { tip, commit: list.commit };
      if (place.way === 'pull-request') return propose(ctx, place, tip, change, deadline);
      if (!place.leave && !isPresent(ctx.root) && !ctx.board().config.get('sync.push')) throw stopped('pushing for this board is not allowed', `do: ${ctx.cmd('set sync.push true --words "…"')}, then run the command again`);
      if (late >= TRIES) throw cut('away', `another computer pushed ${branch} first ${TRIES} times in a row`);
      const commit = commitOn(place, tip, textOf(change.people), change.subject);
      const { came, why } = handOver(ctx, top, remote, branch, tip, commit, deadline);
      if (came === 'taken') {
        git(top, ['update-ref', ref, commit]);
        return { tip: commit, commit };
      }
      if (came === 'away' || came === 'unsure') throw cut(came, why);
      if (came === 'late') {
        late += 1;
        sent = commit;
        continue;
      }
      // a remote says no also while another push holds the branch; one that keeps saying so takes changes only as pull requests
      refused += 1;
      if (refused >= REFUSALS) return propose(ctx, place, tip, change, deadline);
      sleepSync(1000);
    }
  });
}

// decide(list) looks at the newest list and gives { people, subject }, or null when nothing is to be changed; it throws a refusal. It is asked again each
// time another write came first. The answer: way, commit, tip, where the list that is in force stands, and proposed, the branch a pull request is to be opened from.
export function writeList(ctx, place, decide) {
  try {
    const way = place.way === 'pull-request' ? 'pull-request' : 'direct';
    return { way, proposed: null, ...(place.remote ? writeThere(ctx, place, decide) : writeHere(place, decide)) };
  } catch (e) {
    if (e instanceof LockHeld) throw new KeyRefusal('no-network', `${e.message}; nothing is written`, 'do: run the command again');
    if (e.git) throw stopped(`git failed: ${gist(e.git.err || e.git.out)}`, 'do: settle what git says, then run the command again');
    throw e;
  }
}

// brings the newest list, as far as the remote answers now: digits are compared also without it
export function freshen(ctx, place) {
  if (!place.remote) return;
  try {
    underSyncLock(ctx, (deadline) => bring(ctx, place, deadline));
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
  }
}

// a clone made with a depth: what was written before its oldest commits, the end of a key too, cannot be seen in it
export const isCutShort = ({ top }) => git(top, ['rev-parse', '--is-shallow-repository']).out === 'true';

const placeKey = ({ top, ref }) => `${top}\n${ref}`;
const fetchOf = (ctx, place) => readJson(ctx.local(FETCHED), {})[placeKey(place)];

// failed: null, or why the last fetch of this place brought nothing. brought: when the list was last brought to this computer
function noteFetch(ctx, place, failed) {
  const all = readJson(ctx.local(FETCHED), {});
  const at = clockMs();
  all[placeKey(place)] = { at, failed, brought: failed ? all[placeKey(place)]?.brought ?? null : at };
  writeJson(ctx.local(FETCHED), all);
  return all[placeKey(place)];
}

// nothing of this may ask anybody: not git, not ssh, not a helper that opens a window
function withoutQuestions(env, top) {
  const own = env.GIT_SSH_COMMAND || git(top, ['config', '--get', 'core.sshCommand'], { allowFail: true }).out;
  const ssh = own || (env.GIT_SSH ? null : 'ssh');
  return { LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never', GCM_INTERACTIVE: 'never', ...(ssh ? { GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes` } : {}) };
}

const ASKS = /terminal prompts disabled|could not read (Username|Password)|Authentication failed|Permission denied \(|Host key verification failed/i;

// one fetch of the branch of the list, within SHOW_MS for all of it; null when it is here, else what to say
function fetchQuietly(ctx, { top, remote, branch }) {
  const env = withoutQuestions(ctx.env, top);
  const end = realMs() + SHOW_MS;
  const ask = (args) => git(top, args, { allowFail: true, alone: true, silent: true, env, timeout: Math.max(1, end - realMs()) });
  const theirs = `refs/remotes/${remote}/${branch}`;
  let r = ask(['ls-remote', '--exit-code', remote, `refs/heads/${branch}`]);
  if (r.code === 2) {
    git(top, ['update-ref', '-d', theirs], { allowFail: true });
    return null;
  }
  if (r.ok) r = ask(['fetch', '-q', '--no-write-fetch-head', remote, `+refs/heads/${branch}:${theirs}`]);
  forgetAnswers();
  if (r.ok) return null;
  if (ASKS.test(r.err)) return `${remote} asks for a password or another sign-in, and showing the list never asks: sign in once with git -C "${top}" fetch ${remote}`;
  return r.timedOut ? `${remote} gave no answer within ${SHOW_MS / 1000} s` : `fetching ${branch} from ${remote} failed: ${gist(r.err)}`;
}

// Brings the newest list for somebody who only looks at it. Calls of this computer share one fetch, under a lock that no change and no sync takes.
// The answer: failed, null or a sentence; brought, the moment the list was last brought here, or null.
export function bringToShow(ctx, place) {
  if (!place.remote) return { failed: null, brought: null };
  const giveUp = realMs() + 2 * SHOW_MS;
  for (;;) {
    const last = fetchOf(ctx, place);
    if (last && clockMs() - last.at < FRESH_MS) return last;
    let release;
    try {
      release = dirLock(ctx.local('keys-fetch.lock'), { waitMs: 0, staleMs: null, pidCheck: true });
    } catch (e) {
      if (!(e instanceof LockHeld)) throw e;
      if (realMs() > giveUp) return { failed: 'another call on this computer is still fetching', brought: last?.brought ?? null };
      sleepSync(100);
      continue;
    }
    try {
      const now = fetchOf(ctx, place);
      return now && clockMs() - now.at < FRESH_MS ? now : noteFetch(ctx, place, fetchQuietly(ctx, place));
    } finally {
      release();
    }
  }
}
