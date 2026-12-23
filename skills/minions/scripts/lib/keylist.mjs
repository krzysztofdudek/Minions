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
import { LIST_FORM, peopleIn } from './signature/door.mjs';
import { Stop, bringLine, handOver, underSyncLock } from './sync.mjs';
import { isPresent } from './trial.mjs';
import { LockHeld, Refusal, readJson, samePath, sleepSync } from './util.mjs';

const TRIES = 5;
const REFUSALS = 2;
const PROBE_MS = 20_000;
const NO_COMMIT = '0'.repeat(40);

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

// A file that is not there is an empty list, and nothing else is: a list that could not be read would be written anew without its ended keys.
export function listAt(place, tip) {
  if (!tip || !git(place.top, ['ls-tree', '-z', tip, '--', place.file]).out) return { people: [], commit: null };
  const text = git(place.top, ['cat-file', 'blob', `${tip}:${place.file}`], { raw: true }).out;
  return { people: peopleOf(text, place, tip), commit: git(place.top, ['log', '-1', '--format=%H', tip, '--', place.file]).out };
}

// The lists of the commits that changed the file, and of the commits before them: { commit, parents, people }, people null for a list nobody can read.
function pastOf(place, tip) {
  if (!tip) return [];
  const writes = git(place.top, ['log', '--full-history', '--format=%H %P', tip, '--', place.file]).out.split('\n').filter(Boolean).map((line) => line.split(' '));
  const commits = [...new Set(writes.flat())];
  const bytes = Buffer.from(git(place.top, ['cat-file', '--batch'], { input: commits.map((commit) => `${commit}:${place.file}\n`).join(''), raw: true }).out);
  const lists = new Map();
  let at = 0;
  for (const commit of commits) {
    const end = bytes.indexOf('\n', at);
    const size = /^[0-9a-f]+ blob (\d+)$/.exec(bytes.toString('utf8', at, end))?.[1];
    lists.set(commit, size === undefined ? [] : peopleIn(bytes.toString('utf8', end + 1, end + 1 + Number(size))));
    at = end + 1 + (size === undefined ? 0 : Number(size) + 1);
  }
  return writes.map(([commit, ...parents]) => ({ commit, people: lists.get(commit), before: parents.map((parent) => lists.get(parent)) }));
}

// endings(id): for each commit that ended this key, the lists before it. A merge that only brings an ending in is none.
export function endingsAt(place, tip) {
  let past = null;
  const hasEnded = (people, id) => !!people?.some(({ keys }) => keys.some((one) => one?.id === id && one.until !== null));
  return (id) => {
    past ??= pastOf(place, tip);
    return past.filter(({ people, before }) => hasEnded(people, id) && !before.some((list) => hasEnded(list, id))).flatMap(({ before }) => (before.length ? before.map((list) => list ?? []) : [[]]));
  };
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
    const change = decide(list, tip);
    if (!change) return { tip, commit: list.commit };
    const commit = commitOn(place, tip, textOf(change.people), change.subject);
    if (moveHere(place, tip, commit)) return { tip: commit, commit };
  }
  throw new KeyRefusal('no-network', `${place.branch} moved ${TRIES} times in a row; nothing is written`, 'do: run the command again');
}

const cut = (came, why) => new KeyRefusal(came === 'unsure' ? 'unsure' : 'no-network', came === 'unsure' ? `${why}; the change was sent and no answer came, so nobody knows yet whether it is there` : `${why}; nothing is written`, 'do: run the command again when the remote answers');

function bring(ctx, { top, remote, branch }, deadline, sent = null) {
  try {
    bringLine(ctx, top, remote, branch, deadline);
  } catch (e) {
    throw e instanceof Stop ? cut(sent ? 'unsure' : 'away', e.message) : e;
  }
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
      const change = decide(list, tip);
      if (!change) return { tip, commit: list.commit };
      if (place.way === 'pull-request') return propose(ctx, place, tip, change, deadline);
      if (!isPresent(ctx.root) && !ctx.board().config.get('sync.push')) throw stopped('pushing for this board is not allowed', `do: ${ctx.cmd('set sync.push true --words "…"')}, then run the command again`);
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

// decide(list, tip) looks at the newest list and gives { people, subject }, or null when nothing is to be changed; it throws a refusal. It is asked again each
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
