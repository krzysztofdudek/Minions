// The place where the machines of a shared board meet, on a remote of git: one branch there is the line of the board. It is reached
// with the sign-in and the settings of the person, and nothing asks for a password. What git says is passed on and never read.
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../../../git.mjs';
import { realMs } from '../../../clock.mjs';
import { ID, LINE, NO_TIP, OLD, SEEN, SETTINGS, isTaken, takeOldLock, withoutWarnings } from '../store/git.mjs';

// a call that was killed leaves its folder; one that is alive ends long before this
const LEFT = 600_000;

const ENVIRONMENT = {
  LC_ALL: 'C',
  GIT_TERMINAL_PROMPT: '0',
  // an empty one keeps git from the windows that core.askPass and SSH_ASKPASS name
  GIT_ASKPASS: '',
  SSH_ASKPASS_REQUIRE: 'never',
  GCM_INTERACTIVE: 'never',
  // a hook of git that calls the tool hands these down, and they name another repository
  ...Object.fromEntries(['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_QUARANTINE_PATH', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_SHALLOW_FILE', 'GIT_GRAFT_FILE', 'GIT_CONFIG'].map((name) => [name, undefined])),
};

const OWN = ['core.logAllRefUpdates=false', 'push.followTags=false', 'push.gpgSign=false', 'push.recurseSubmodules=no'].flatMap((one) => ['-c', one]);

function textOf(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

// a new folder of one call in home, and those that killed calls left there taken away
function folderIn(home) {
  fs.mkdirSync(home, { recursive: true });
  for (const name of fs.readdirSync(home)) {
    const one = path.join(home, name);
    const at = fs.statSync(one, { throwIfNoEntry: false })?.mtimeMs;
    if (at !== undefined && Math.abs(realMs() - at) > LEFT) fs.rmSync(one, { recursive: true, force: true });
  }
  return fs.mkdtempSync(home + path.sep);
}

// the remote of the record in folder. place is a remote or an address as git takes it, branch the name of the board's branch there, and
// limit how long one call may take, in milliseconds
export function gitRemote(folder, { place, branch, limit, old = OLD, start = git }) {
  const dir = path.resolve(folder);
  const there = `refs/heads/${branch}`;
  function call(args, { env, input } = {}) {
    const r = start(dir, [...SETTINGS, ...OWN, `--git-dir=${dir}`, ...args], { allowFail: true, silent: true, timeout: limit, input, env: { ...ENVIRONMENT, ...env } });
    return { ...r, err: withoutWarnings(r.err) };
  }
  const failed = (what, { err }) => new Error(`the record in ${dir} cannot ${what}: ${err || 'git was stopped'}`);
  // beside what git prints for a person, a push names its reason in the last field of a line for programs
  const wordsOf = ({ err, out }) => [err, out.match(/^!\t[^\t]*\t(.*)$/m)?.[1]].filter(Boolean).join('\n') || 'git gave no reason';

  function seen() {
    // git keeps it in a file of its own until a sweep packs it
    const named = textOf(path.join(dir, ...SEEN.split('/')));
    if (named !== null && ID.test(named)) return named;
    const r = call(['rev-parse', '--quiet', '--verify', SEEN]);
    if (r.ok) return r.out;
    if (r.err) throw failed('tell what it has seen on its remote', r);
    return null;
  }
  // False when another command holds the note or has noted something else: a tip that is not noted must not count as seen, or a line
  // moved back to an older one would pass for the newest.
  function note(tip, before) {
    for (;;) {
      const r = call(['update-ref', SEEN, tip, before ?? NO_TIP]);
      if (r.ok || seen() === tip) return true;
      if (takeOldLock(dir, `${SEEN}.lock`, old.lock)) continue;
      if (r.timedOut || isTaken(r.err)) return false;
      throw failed('note what it has seen on its remote', r);
    }
  }

  // the oldest write after known up to tip that no act made
  function foreignIn(known, tip) {
    const r = call(['log', '-z', '--reverse', '--encoding=UTF-8', '--basic-regexp', '--invert-grep', `--grep=${LINE}`, '--format=%H%n%an', known === null ? tip : `${known}..${tip}`, '--']);
    if (!r.ok) throw failed('read what is new', r);
    if (r.out === '') return null;
    const [write, by] = r.out.split('\0')[0].split('\n');
    return { write, by };
  }

  function isUnder(a, b) {
    const r = call(['merge-base', '--is-ancestor', a, b]);
    if (r.ok) return true;
    if (r.code !== 1) throw failed('compare two writes', r);
    return false;
  }
  function holds(tips) {
    const r = call(['cat-file', '--batch-check=%(objecttype)'], { input: `${tips.join('\n')}\n` });
    if (!r.ok) throw failed('be read', r);
    return r.out.split('\n').every((type) => type === 'commit');
  }

  return {
    bring() {
      // read before the look: a tip that another command of this machine hands over meanwhile may come after what this look sees
      const known = seen();
      const arrived = folderIn(path.join(dir, 'refs', 'arrived'));
      try {
        // git fails for a branch that is not there as it does for a host that is not there, and with a pattern it does not
        const r = call(['fetch', '--quiet', '--no-write-fetch-head', '--no-tags', '--no-recurse-submodules', '--refmap=', place, `+${there}*:refs/arrived/${path.basename(arrived)}/tip*`]);
        if (!r.ok) return { answer: 'away', words: wordsOf(r) };
        const tip = textOf(path.join(arrived, 'tip'));
        if (tip === known) return { answer: 'brought', tip };
        if (known !== null && (tip === null || !isUnder(known, tip))) return { answer: 'moved', tip, known };
        const foreign = foreignIn(known, tip);
        if (foreign) return { answer: 'foreign', ...foreign };
        return note(tip, known) ? { answer: 'brought', tip } : { answer: 'locked' };
      } finally {
        fs.rmSync(arrived, { recursive: true, force: true });
      }
    },
    handOver(from, to) {
      const tips = from === null ? [to] : [from, to];
      if (from === to || !tips.every((tip) => ID.test(tip)) || !holds(tips) || (from !== null && !isUnder(from, to))) return null;
      const known = seen();
      const sending = folderIn(path.join(dir, 'sending'));
      try {
        const trace = path.join(sending, 'trace');
        const r = call(['push', '--porcelain', `--force-with-lease=${there}:${from ?? ''}`, place, `${to}:${there}`], { env: { GIT_TRACE2_EVENT: trace } });
        if (r.ok) {
          // = is git's sign that the branch stood there already
          if (/^=\t/m.test(r.out)) return { answer: 'late' };
          return { answer: note(to, known) ? 'taken' : 'unanswered' };
        }
        // git starts this program to send the writes, once the host has let it in: before that nothing can have gone in
        const sent = textOf(trace)?.includes('pack-objects') ?? false;
        // a line that starts with ! holds the host's answer; without one, or when git says there that no answer came, the host broke off
        const heard = /^!\t(?!.*\t\[remote failure\])/m.test(r.out);
        const look = heard && !r.timedOut ? call(['ls-remote', place, there]) : null;
        if (!look?.ok) return sent ? { answer: 'unanswered' } : { answer: 'away', words: wordsOf(r) };
        const tip = look.out.split('\n').map((line) => line.split('\t')).find(([, name]) => name === there)?.[0] ?? null;
        return tip === from ? { answer: 'refused', words: wordsOf(r) } : { answer: 'late' };
      } finally {
        fs.rmSync(sending, { recursive: true, force: true });
      }
    },
  };
}
