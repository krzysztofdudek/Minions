// One command on a real record, in a process of its own: node "Record process.mjs" <job as JSON>
//
//   { do: 'write', dir, old, step, from, changes, lines }   that write made and moved to
//   { do: 'act', dir, old, step, changes, lines, after }    the same as an act, with its reading, and after for its second write
//   { do: 'begin', dir, old, go, held, answer, from, changes, lines }   that write made, and moved to by a git that holds the lock on the
//                                                           tip, makes the file held, and goes on once go is there; answer gets what the move said
//   { do: 'file', dir, by, cards, go }                      so many cards filed one after another, once the file go is there
//   { do: 'share', dir, place, branch, limit, by, deeds, meet, other }   the acts of one machine of a shared board, one after another. Before
//                                                           it hands over its first write of each, it waits in the folder meet until
//                                                           the machine called other is there too. It says what each act answered,
//                                                           and how many answers were lost before and after the writes went in.
//                                                           With trouble, before each act another one of the machine files a card that
//                                                           waits, two of three first answers are lost, half of them after the writes
//                                                           went in, and another command of the machine looks in the first pause
//
// A job with a step kills itself there and says "cut", or says "ended" when it came to its end first. The steps are: before each start
// of git, inside it where it writes, and after it. Inside, a real git is started and killed: one that got half of the write, one that
// has written the whole of it into a part file, and one that holds the lock on the tip.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { gitStore } from '../lib/record/adapters/store/git.mjs';
import { gitRemote } from '../lib/record/adapters/remote/git.mjs';
import { act } from '../lib/record/use-cases/act.mjs';
import { sharedAct } from '../lib/record/use-cases/shared-act.mjs';
import { realMs } from '../lib/clock.mjs';
import { git as toolGit } from '../lib/git.mjs';
import { sleepSync } from '../lib/util.mjs';
import { deedOf, fileCard, redo } from './Record acts.mjs';

const job = JSON.parse(process.argv[2]);
const say = (text) => fs.writeSync(1, text);

class CutInside {
  constructor(work) {
    this.work = work;
  }
}

function endHere() {
  say('cut');
  process.kill(process.pid, 'SIGKILL');
  // on Windows the process may run on for a moment
  sleepSync(60_000);
}

// the git found first on the PATH may be a small program that starts the real one, and killing it leaves the real one alive
function realGit() {
  const folder = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();
  return path.join(folder, process.platform === 'win32' ? 'git.exe' : 'git');
}

// Git before 2.33 keeps what it says until it ends, so whether it holds the lock is read from the lock itself.
const holdsLock = (argv, branch, to) => {
  const dir = argv.find((one) => one.startsWith('--git-dir=')).slice('--git-dir='.length);
  try {
    return fs.readFileSync(path.join(dir, `${branch}.lock`), 'utf8').trim() === to;
  } catch {
    return false;
  }
};

// a git that is given input and no end of it, and ready as soon as isReady says so of what it wrote
function heldGit(argv, options, input, isReady, whenReady) {
  const child = spawn(realGit(), argv, { ...options, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  let ready = false;
  const look = () => {
    if (ready || !isReady(out)) return;
    ready = true;
    whenReady(child);
  };
  const looking = setInterval(look, 5);
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stdin.on('error', () => {});
  child.stdin.write(input);
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      clearInterval(looking);
      resolve({ code, ready, out });
    });
  });
}

async function killedOnce(argv, { env }, input, isReady) {
  const { ready, out } = await heldGit(argv, { env }, input, isReady, (child) => child.kill('SIGKILL'));
  if (!ready) throw new Error(`git ended before it was killed: ${out}`);
}

function insideOf(argv, options) {
  if (argv.includes('fast-import')) {
    const { input } = options;
    return [
      () => { spawnSync('git', argv, { ...options, input: input.slice(0, input.lastIndexOf('M 100644') + 20) }); },
      () => killedOnce(argv, options, input.slice(0, input.lastIndexOf('reset ')), (out) => /^[0-9a-f]{40}\n/.test(out)),
    ];
  }
  const at = argv.indexOf('update-ref');
  if (at < 0) return [];
  const [branch, to, from] = argv.slice(-3);
  return [() => killedOnce([...argv.slice(0, at), 'update-ref', '--stdin'], options, `start\nupdate ${branch} ${to} ${from}\nprepare\n`, () => holdsLock(argv, branch, to))];
}

let passed = 0;
const cutsHere = () => ++passed === job.step;

function cuttingStart(argv, options) {
  if (cutsHere()) endHere();
  for (const work of insideOf(argv, options)) if (cutsHere()) throw new CutInside(work);
  const result = spawnSync('git', argv, options);
  if (cutsHere()) endHere();
  return result;
}

// git moves the branch as it was asked to, and waits while it holds the lock; its answer is waited for here, so it runs in a process of its own
function slowStart(argv, options) {
  if (!argv.includes('update-ref')) return spawnSync('git', argv, options);
  return spawnSync(process.execPath, [process.argv[1], JSON.stringify({ do: 'hold', argv, go: job.go, held: job.held })], options);
}

async function holdTheLock() {
  const at = job.argv.indexOf('update-ref');
  const [branch, to, from] = job.argv.slice(-3);
  const goOn = (child) => {
    if (fs.existsSync(job.go)) child.stdin.end('commit\n');
    else setTimeout(goOn, 5, child);
  };
  const { code } = await heldGit([...job.argv.slice(0, at), 'update-ref', '-m', 'move', '--stdin'], {}, `start\nupdate ${branch} ${to} ${from}\nprepare\n`, () => holdsLock(job.argv, branch, to), (child) => {
    fs.writeFileSync(job.held, '');
    goOn(child);
  });
  process.exitCode = code ?? 1;
}

const START = { begin: slowStart };
const start = job.step ? cuttingStart : START[job.do];
const store = job.dir && gitStore(job.dir, { ...(job.old && { old: job.old }), ...(start && { start }) });
const given = { store, now: realMs, pause: sleepSync, chance: Math.random };

const JOBS = {
  write() {
    const tip = store.make({ from: job.from, changes: new Map(job.changes), lines: job.lines });
    return store.move(job.from, tip) === 'moved';
  },
  act() {
    return act(given, () => ({ changes: new Map(job.changes), lines: job.lines, ...(job.after && { after: new Map(job.after) }) })).tip !== undefined;
  },
  begin() {
    const tip = store.make({ from: job.from, changes: new Map(job.changes), lines: job.lines });
    const said = store.move(job.from, tip);
    fs.writeFileSync(`${job.answer} part`, said);
    fs.renameSync(`${job.answer} part`, job.answer);
    return true;
  },
  file() {
    while (!fs.existsSync(job.go)) sleepSync(2);
    for (let i = 1; i <= job.cards; i++) if (act(given, fileCard(`card ${i} of ${job.by}`, job.by)).tip === undefined) return false;
    return true;
  },
  share() {
    let lost = null;
    const losses = { before: 0, after: 0 };
    const start = (cwd, argv, options) => {
      if (!argv.includes('push') || lost === null) return toolGit(cwd, argv, options);
      const when = lost;
      lost = null;
      if (when === 'after') {
        const r = toolGit(cwd, argv, options);
        // somebody was first, and git sent nothing whose answer could be lost
        if (!r.ok) return r;
        losses.after += 1;
      // what git leaves there once it has begun to send
      } else {
        fs.writeFileSync(options.env.GIT_TRACE2_EVENT, '{"event":"child_start","argv":["git","pack-objects"]}\n');
        losses.before += 1;
      }
      return { ok: false, code: null, out: '', err: 'no answer', timedOut: true };
    };
    const remote = gitRemote(job.dir, { ...job, start: job.trouble ? start : undefined });
    const calm = gitRemote(job.dir, job);
    const nowhere = gitRemote(job.dir, { ...job, place: `${job.place} is not here` });
    const shared = { ...given, redo, putAside() {} };
    const answers = job.deeds.map((does, i) => {
      let met = false;
      let looked = !job.trouble;
      if (job.trouble) {
        const waits = sharedAct({ ...shared, remote: nowhere }, deedOf({ do: 'file', title: `card ${i} of ${job.by}` }, job.by));
        if (!waits.waits) throw new Error(`the card does not wait: ${JSON.stringify(waits)}`);
      }
      const pause = (ms) => {
        if (!looked) {
          looked = true;
          sharedAct({ ...shared, remote: calm }, null);
        }
        sleepSync(ms);
      };
      const handOver = (from, to) => {
        if (!met) {
          met = true;
          fs.writeFileSync(path.join(job.meet, `${i} ${job.by}`), '');
          while (!fs.existsSync(path.join(job.meet, `${i} ${job.other}`))) sleepSync(2);
          if (job.trouble) lost = [null, 'before', 'after'][(i + (job.by < job.other ? 0 : Math.floor(i / 3))) % 3];
        }
        return remote.handOver(from, to);
      };
      return sharedAct({ ...shared, pause, remote: { ...remote, handOver } }, deedOf(does, job.by));
    });
    fs.writeFileSync(path.join(job.meet, `answers ${job.by}`), JSON.stringify({ answers, losses }));
    return true;
  },
};

if (job.do === 'hold') await holdTheLock();
else try {
  if (!JOBS[job.do]()) throw new Error(`the job did not go through: ${process.argv[2]}`);
  say('ended');
} catch (e) {
  if (!(e instanceof CutInside)) throw e;
  await e.work();
  endHere();
}
