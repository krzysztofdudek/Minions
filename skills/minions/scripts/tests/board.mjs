// The boards of the tests as a person gets them: a board is what init made, and everything on it came through the commands of the tool. Nothing is
// taken out of a record and nothing is written into one here.
//
//   e.board(goal, flags)            init, with the owner's words; what it printed
//   e.leaf(title, criteria, flags)  a requirement he agreed, under the board's one top, which the first call files; its number
//   e.card(title, criteria, flags)  such a requirement and the card that brings the code to its criteria; the card's number
//   e.matter(title, flags)          work that does not change the product, with words of its own; its number
//                                   a requirement and its card need a product, so their board lies at the top of a repository, not in a plain folder
//   e.passing(check)                flags for e.board: a landing check fast that reports the test of each [run] criterion of a leaf as passed
//   e.wrote(() => …)                whether the call changed the files of the record of any board under e.base; it throws for a command run outside
//   e.thing(id)                     what show says of one entry, as data
//   e.round()                       one pass of the engine, inside the test's process as any command that ends; what it printed
//   askTheRealDocker()              for a file about containers, after its imports; other files are told there are none
//   e.clock.shift(ms)               moves the clock, which a test does only here: when every command is a process the call ends it as skipped
//
// criteria is one text or a list, each with its [run] or [see]; [see] ok when none is given. A card and a matter get the owner's words, so they are
// Ready; --words among the flags puts others in their place. For a card in another state give its criteria to e.leaf and file it with add --under.
//
// To move a test file here:
// A test stays in tests/ only when its question is about the old way: a card of the product with words of its own, or a board without a tree. When
// only its setup is old, it moves: a finding becomes add --kind defect --under <leaf>.<n> --test <name>, a found entry {"under", "test"}. When some
// tests of a file stay, a first commit puts them into tests/<name>-kept.test.mjs with the helper they had, then git mv takes the rest, and --base
// names that first commit. A [run] criterion stays [run]: name for it a test of its own that the suite reports as passed; [see] only when no
// assertion reads that card, and the report says so. What a rule let in: show D<n>. What an interval check did: the output of land and list runs.
// That a defect holds no words of its own: edit the title of its requirement and read the defect again. Never assert one thing twice to keep the
// count. A test that files its own top keeps it; e.leaf and e.card add a second one. Take out imports and helpers the file no longer uses.
//   1. git mv it into behaviour/, or into programs/ when it starts a second process: a server, the hub, a hook, the engine's loop, a kit that starts one.
//   2. Take withEnv and the rest from '../board.mjs', and lib from '../../lib/…'; the law refuses withEnv or Env from anywhere else. A helper this file
//      does not hand on takes something out of a record or writes into one: do without it. Env is not handed on either, since its boards lose entries
//      after init: a file that cannot do with withEnv stays in tests/.
//   3. init becomes e.board. Each add of a card with words of its own becomes e.card, or e.matter when it changes no product. Keep the flags.
//   4. Keep the number each call returns and use it wherever the test named a literal one: the requirements take numbers too. A card reads as the
//      criteria it names, so its title is "<title> (criterion 1)". Change every doesNotMatch and notEqual that names a number or a title first: one
//      that still names the old one passes for ever.
//   5. A [run] criterion is met only by a named test: start the board with e.passing(), and give it the test's own check when that has a say.
//   6. e.events() goes. e.wrote says only whether anything at all was written, so it stands only for "no event was written". One entry becomes
//      e.thing, a list becomes list --json, and a count of one kind of event (exactly one, or none while others are written) is asked of those two.
//      What none of them can say stays as it is, the file stays in tests/ with the helper it had, and the report lists the line.
//   7. No test name changes and no assertion is dropped. Run the file with lease cpu -- scripts/test.sh <file> (--short only when it ends within a minute),
//      then lawcheck check.
//   8. Compare the moved file with its old version and put what it says into the report:
//        node "scripts/Long run.mjs" <name> <tip> faults <new path> --was <old path> --base <commit before the move> [<next file> …]
//      It runs on GitHub, on a commit; only the short test files of a change run in the queue while somebody builds. The same command runs many files
//      whole ("tests"), the same files over and over ("rounds") and counts what a file costs ("costs"): spec 13.
//      0: nothing lost; 1: a fault the old file caught passes the new one, or it runs fewer assertions; 2: a wrong call, or the two cannot be compared.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { prepareAll } from '../lib/cli.mjs';
import { testClock } from '../lib/clock.mjs';
import { PROCESSES, runInside, script, withEnv as withFolder } from './helpers.mjs';

export {
  BIN, OTHERS_ENV, PATIENCE, POSIX_SHELL, PROCESSES, SCRIPT, TOOL,
  askTheRealDocker, boardOf, handedIn, cloneRepo, codeOf, commitFile, explainFailure, firstPid, git, imageOf, inlineScript, jsonWhenWhole, linkTool, listsResults, makeRepo, markRunnable, midday, node,
  oneLocalDay, parts, pidsWhenWhole, probeScript, readSpec, readingOf, script, shellPath, skillPart, stopByCommand, stopServer, stubDocker,
  tmpDir, track, until, waitForGo, withoutWindowStarts, wtOf,
} from './helpers.mjs';

// the calls that set a board up run inside the test's process also when the suite starts a process for each command
await prepareAll();

const TOP = ['the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'this is what I build'];
const CHECK = 'fast';
const NO_CLOCK = Symbol('the clock cannot be moved');
const clock = {
  shift(ms) {
    if (PROCESSES) throw NO_CLOCK;
    testClock.shift(ms);
  },
};

const listOf = (criteria) => [criteria].flat();
const spoken = (flags) => (flags.includes('--words') ? flags : [...flags, '--words', 'do it']);

// the records of all boards under this folder: all of each .minions but what is this machine's own, and the lines a shared board keeps on this machine until it sends them
function recordFiles(base) {
  const files = new Map();
  const entries = (at) => {
    try {
      return fs.readdirSync(at, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  };
  const read = (at, skip) => {
    for (const entry of entries(at)) {
      const file = path.join(at, entry.name);
      if (file === skip) continue;
      if (entry.isDirectory()) read(file, skip);
      else files.set(file, crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex'));
    }
  };
  const find = (at) => {
    for (const entry of entries(at)) {
      if (!entry.isDirectory() || entry.name === '.git' || entry.name === 'node_modules') continue;
      const dir = path.join(at, entry.name);
      if (entry.name !== '.minions') find(dir);
      else {
        // of the new form the record is what its branch stands on: a write that was made and not taken is no part of it
        const store = path.join(dir, 'record');
        if (fs.existsSync(store)) {
          read(path.join(store, 'refs', 'heads'));
          for (const entry of entries(dir).filter(({ name }) => !['local', 'record'].includes(name))) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) read(file);
            else files.set(file, fs.readFileSync(file, 'utf8'));
          }
          continue;
        }
        read(dir, path.join(dir, 'local'));
        read(path.join(dir, 'local', 'shared', 'events'));
      }
    }
  };
  find(base);
  return files;
}

// a command run in a folder, or on a board, that is not under the test's own folder writes where recordFiles does not look
function watched(e, args, cwd = e.dir) {
  const at = args.indexOf('--root');
  for (const folder of [cwd, ...(at >= 0 ? [path.resolve(cwd, args[at + 1])] : [])]) {
    const rel = path.relative(e.base, path.resolve(e.dir, folder));
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`e.wrote cannot tell what minions ${args.join(' ')} wrote: ${folder} is not under ${e.base}`);
  }
}

const differ = (a, b) => a.size !== b.size || [...a].some(([file, digest]) => b.get(file) !== digest);

function withBoard(e) {
  const tops = new Map();
  let report = null;

  const inside = (args, { cwd = e.dir, env = {} } = {}) => {
    const r = runInside(args, { cwd, env: e.env(env) });
    if (r?.code !== 0) throw new Error(`minions ${args.join(' ')} exited ${r?.code}\n${r?.all ?? `no folder ${cwd}`}`);
    return r.out;
  };
  const filed = (args, opts) => {
    const out = inside(['add', ...args], opts);
    const no = out.match(/^(\d+) /m);
    if (!no) throw new Error(`minions add ${args.join(' ')} named no card\n${out}`);
    return Number(no[1]);
  };

  return Object.assign(e, {
    older: undefined,
    clock,
    board(goal = 'the goal', flags = [], opts = {}) {
      const out = e.ok(['init', goal, ...(flags.includes('--words') ? flags : [...flags, '--words', 'go'])], opts);
      if (report) inside(['set', `checks.${CHECK}.outcomes`, `command ${report.cmd}`, '--words', 'go'], opts);
      return out;
    },
    leaf(title, criteria = '[see] ok', flags = [], opts = {}) {
      const at = opts.cwd ?? e.dir;
      if (!tops.has(at)) tops.set(at, filed(TOP, opts));
      const texts = listOf(criteria);
      const no = filed([title, '--kind', 'requirement', '--from', String(tops.get(at)), '--plain', `${title}.`, ...texts.flatMap((c) => ['--c', c]), ...spoken(flags)], opts);
      texts.forEach((text, i) => {
        if (!report || !text.startsWith('[run]')) return;
        const name = `${title}: ${text.replace(/^\[run\]\s*/, '')}`;
        fs.appendFileSync(report.names, `passed ${name}\n`);
        inside(['probe', String(no), '--test', name, '--criterion', String(i + 1)], opts);
      });
      return no;
    },
    card(title, criteria = '[see] ok', flags = [], opts = {}) {
      const leaf = e.leaf(title, criteria, [], opts);
      return filed([...listOf(criteria).flatMap((_, i) => ['--under', `${leaf}.${i + 1}`]), ...spoken(flags)], opts);
    },
    matter(title, flags = [], opts = {}) {
      const marked = flags.includes('--result') || flags.includes('--for');
      return filed([title, ...(marked ? [] : ['--result', 'record']), ...spoken(flags)], opts);
    },
    passing(check = script(e, 'passes.mjs', '')) {
      const names = path.join(e.base, 'scripts', 'passed tests.txt');
      report = { names, cmd: script(e, 'passed tests.mjs', `import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(names)}, 'utf8'));\n`) };
      fs.writeFileSync(names, '');
      return ['--check', `${CHECK}=${check}`];
    },
    wrote(act) {
      const before = recordFiles(e.base);
      const changed = () => differ(before, recordFiles(e.base));
      const run = e.runCommand;
      const back = () => { e.runCommand = run; };
      e.runCommand = (args, opts) => {
        watched(e, args, opts?.cwd);
        return run.call(e, args, opts);
      };
      let r;
      try {
        r = act();
      } catch (err) {
        back();
        throw err;
      }
      if (typeof r?.then === 'function') return Promise.resolve(r).finally(back).then(changed);
      back();
      return changed();
    },
    thing: (id, opts) => e.json(['show', String(id)], opts),
    round: (opts) => e.ok(['_engine', '--once'], opts),
  });
}

export function withEnv(opts, fn) {
  return withFolder({ ...opts, traces: true }, async (e, t) => {
    try {
      await fn(withBoard(e), t);
    } catch (err) {
      if (err !== NO_CLOCK) throw err;
      t.skip('the clock lives in the memory of the test process');
    } finally {
      testClock.reset();
    }
  });
}
