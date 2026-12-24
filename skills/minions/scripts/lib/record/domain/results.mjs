// What the checks showed on the target, a file for each check of a repository, checks/<repository>/<check>.json:
//
//   last    the last run of the whole check: its commit and day, and the names that were red
//   green   the last run that passed, and since which one it passes; a run that is the last one is not told again: "run" is missing
//   named   of each list of tests that a criterion names: what the last run said of them, the last that passed them all, since when they pass, the first that
//           ever did, and what broke them. The names stand here because the results are theirs, whoever names them; a criterion only says what it names
//   gate    the last result of the gate of this name, and the earlier ones that filed what mends them
//
// The results of tests that nobody names now stay on the machine that has them, for a criterion that names them later.
import { mentionOf } from './runs.mjs';
import { nameOf, nameIn } from './filenames.mjs';
import { plain } from './shapes.mjs';

const fileOf = ({ file }, repo, check) => `${file}/${nameOf(repo)}/${nameOf(check)}.json`;
const ofFile = (name) => ({ repo: nameIn(name.split('/').at(-2)), check: nameIn(name.split('/').at(-1).replace(/\.json$/, '')) });
const keyOf = ({ repo, check }) => `${repo}\0${check}`;
const partsOf = (key) => { const at = key.indexOf('\0'); return { repo: key.slice(0, at), check: key.slice(at + 1) }; };

// the pieces of one name out of the files that hold it, each with what its file is of
const under = (files, field, { value }) => [...files].filter(([, held]) => Object.hasOwn(held, field)).map(([name, held]) => ({ of: ofFile(name), held: value(held[field]) }));

const redIn = (run) => (run.tests ?? []).filter(({ outcome }) => outcome === 'failed').map(({ name }) => name);

export const LAST_RUNS = {
  holds: { last: 'o' },
  write: (kind, map, { spell }, { board }) => [...map].map(([key, run]) => {
    const of = partsOf(key);
    return [fileOf(kind, of.repo, of.check), 'last', spell(plain({ ...mentionOf(board, run, of), red: redIn(run) }), [...kind.place, key])];
  }),
  read(kind, files, reader) {
    const map = new Map();
    const all = under(files, 'last', reader);
    reader.after((board, find) => {
      for (const { of, held } of all) {
        const run = find(held, of);
        if (run.no === null) run.tests ??= held.red.map((name) => ({ name, outcome: 'failed' }));
        map.set(keyOf(of), run);
      }
    });
    return map;
  },
  folder: true,
};

export const GREEN_RUNS = {
  holds: { green: 'o' },
  write: (kind, map, { spell }, { board }) => [...map].map(([key, { green, first }]) => {
    const of = partsOf(key);
    const run = green === board.proofs.last.get(key) ? {} : { run: mentionOf(board, green, of) };
    return [fileOf(kind, of.repo, of.check), 'green', spell(plain({ ...run, ...(first === green ? {} : { since: mentionOf(board, first, of) }) }), [...kind.place, key])];
  }),
  read(kind, files, reader) {
    const map = new Map();
    const all = under(files, 'green', reader);
    reader.after((board, find) => {
      for (const { of, held } of all) {
        const green = held.run ? find(held.run, of) : board.proofs.last.get(keyOf(of));
        map.set(keyOf(of), { green, first: held.since ? find(held.since, of) : green });
      }
    });
    return map;
  },
  folder: true,
};

const hasResult = ({ last, green, once, kept, broken }) => !!(last ?? green ?? once ?? kept ?? broken);

function saidOf(x, said, { board, of, last }) {
  const not = said.outcomes.filter(({ outcome }) => outcome !== 'passed').map(({ name, outcome }) => [name, outcome]);
  return { ...(said.run === last ? {} : { run: mentionOf(board, said.run, of) }), ...(x.every ? { items: said.outcomes.length } : {}), ...(not.length ? { not } : {}) };
}

function readSaid(x, { run: mention, items = 0, not = [] }, { board, of, last, find }) {
  const run = mention ? find(mention, of) : last;
  if (run.no !== null) return { run, outcomes: board.outcomesIn(run, x) };
  const failed = new Map(not);
  const passed = Array.from({ length: items - not.length }, () => ({ name: null, outcome: 'passed' }));
  return { run, outcomes: x.every ? [...not.map(([name, outcome]) => ({ name, outcome })), ...passed] : x.tests.map((name) => ({ name, outcome: failed.get(name) ?? 'passed' })) };
}

const LAST = 'last';

// last: the run that the file tells beside it and that is not named again
function resultFields(x, board, of, last = board.proofs.last.get(keyOf(of))) {
  const at = { board, of, last };
  const or = (said) => (said === x.last ? LAST : saidOf(x, said, at));
  const run = (one) => mentionOf(board, one, of);
  return {
    ...(x.every ? { every: true } : { tests: x.tests }),
    ...(x.last ? { last: saidOf(x, x.last, at) } : {}),
    ...(x.green ? { green: or(x.green) } : {}),
    ...(x.first ? { since: run(x.first) } : {}),
    ...(x.once && x.once !== x.first ? { once: run(x.once) } : {}),
    ...(x.kept ? { kept: { run: run(x.kept.run), since: run(x.kept.first) } } : {}),
    ...(x.broken ? { broken: or(x.broken) } : {}),
  };
}

// command: that of the check as it is set now, unless another gave the results
function resultFrom(held, board, find, of, { cmd = null, only = null } = board.config.check(of.check) ?? {}, last = board.proofs.last.get(keyOf(of))) {
  const tests = Object.freeze(held.tests ?? []);
  const list = held.every ? 'every' : JSON.stringify(tests);
  const x = { key: `${of.check}\0${cmd}\0${only}\0${list}`, check: of.check, cmd, only, own: tests.includes(of.check), tests, every: !!held.every, last: null, green: null, first: null, once: null, kept: null, broken: null };
  const at = { board, of, find, last };
  const said = (what) => (what === undefined ? null : what === LAST ? x.last : readSaid(x, what, at));
  const run = (one) => (one ? find(one, of) : null);
  x.last = said(held.last);
  x.green = said(held.green);
  x.first = run(held.since);
  x.once = run(held.once) ?? x.first;
  x.kept = held.kept ? { run: run(held.kept.run), first: run(held.kept.since) } : null;
  x.broken = said(held.broken);
  return x;
}

const behindIn = (told, x) => (x.last?.run.n ?? 0) >= told.last.run.n;
const within = (map, key) => map.get(key) ?? map.set(key, new Map()).get(key);
const listOf = (x) => (x.every ? 'every' : JSON.stringify(x.tests));
const put = (tests, { repo, check }, x) => within(within(within(tests, check), repo), `${x.cmd}\0${x.only}`).set(listOf(x), x);

const resultsIn = (tests) => [...tests].flatMap(([check, repos]) => [...repos].flatMap(([repo, commands]) => [...commands.values()].flatMap((lists) => [...lists.values()].map((x) => ({ of: { repo, check }, x })))));

// the results of the tests that criteria name now
export const NAMED_RESULTS = {
  holds: { named: 'ao' },
  write(kind, tests, { spell }, { board }) {
    const named = board.resultsNamed();
    const files = new Map();
    for (const { of, x } of resultsIn(tests)) {
      if (named.has(x) && hasResult(x)) files.set(fileOf(kind, of.repo, of.check), [...files.get(fileOf(kind, of.repo, of.check)) ?? [], [listOf(x), spell(plain(resultFields(x, board, of)), [...kind.place, of.check, of.repo, listOf(x)])]]);
    }
    return [...files].map(([name, list]) => [name, 'named', `[\n${list.sort(([a], [b]) => (a < b ? -1 : 1)).map(([, text]) => `  ${text}`).join(',\n')}\n]`]);
  },
  read(kind, files, reader) {
    const tests = new Map();
    const all = under(files, 'named', reader);
    reader.after((board, find) => {
      for (const { of, held } of all) for (const one of held) put(tests, of, resultFrom(one, board, find, of));
    });
    return tests;
  },
  folder: true,
};

// And what stays here: those of the others, and the lists that nothing was heard of yet. Each names its runs: this file goes on beside the files of a later
// state, whose last run is another machine's.
export const OTHER_RESULTS = {
  // in an order of their own, since a board that was read holds them in another one
  write({ part, file }, tests, speller, { board }) {
    const named = board.resultsNamed();
    const others = resultsIn(tests).filter(({ x }) => !named.has(x) || !hasResult(x));
    const line = ({ of, x }) => `  ${JSON.stringify({ ...of, cmd: x.cmd, only: x.only, ...resultFields(x, board, of, null) })}`;
    return others.length ? [[file, part, `[\n${others.map(line).sort().join(',\n')}\n]`]] : [];
  },
  read({ part, file }, files, { after }) {
    after((board, find) => {
      for (const held of files.get(file)?.[part] ?? []) {
        const of = { repo: held.repo, check: held.check };
        const x = resultFrom(held, board, find, of, held, null);
        // another machine may have named this list since, and then its results are told to all: the later ones speak
        const told = board.proofs.tests.get(of.check)?.get(of.repo)?.get(`${x.cmd}\0${x.only}`)?.get(listOf(x));
        if (!told?.last || behindIn(told, x)) put(board.proofs.tests, of, x);
      }
    });
  },
  folder: false,
};

// The results of the gates. Which batches broke one is known to the machine that landed them, so it stands in a file of its own there.
export const GATES = {
  holds: { gate: 'ao' },
  write(kind, list, { spell }, { board }) {
    const files = new Map();
    for (const g of list) {
      const repo = board.repoKey(g.repo);
      const name = fileOf(kind, repo, g.gate);
      const text = spell(plain({ ...(g.repo === repo ? {} : { repo: g.repo }), n: g.n, at: g.at, commit: g.commit, state: g.state, ...(g.since === g.n ? {} : { since: g.since }), red: g.red, filed: g.filed.map(({ part, card }) => ({ part, card })) }), [...kind.place, g.n]);
      files.set(name, [...files.get(name) ?? [], text]);
    }
    return [...files].map(([name, texts]) => [name, 'gate', `[${texts.join()}]`]);
  },
  read(kind, files, reader) {
    const all = under(files, 'gate', reader).flatMap(({ of, held }) => held.map(({ repo = of.repo, n, at, commit, state, since = n, red, filed }) => ({ gate: of.check, repo, commit, state, red, broke: [], filed, since, n, at })));
    return all.sort((a, b) => a.n - b.n);
  },
  folder: true,
};

export const GATES_BROKEN_BY = {
  write({ part, file }, list) {
    const broken = list.filter((g) => g.broke.length || g.filed.some((f) => f.broke)).map((g) => ({ n: g.n, gate: g.gate, broke: g.broke, filed: g.filed.map((f) => f.broke ?? null) }));
    return broken.length ? [[file, part, JSON.stringify(broken)]] : [];
  },
  read({ part, file }, files, { after }) {
    after((board) => {
      for (const { n, gate, broke, filed } of files.get(file)?.[part] ?? []) {
        const g = board.gateRuns.find((one) => one.n === n && one.gate === gate);
        g?.broke.push(...broke);
        g?.filed.forEach((f, i) => { if (filed[i]) f.broke = filed[i]; });
      }
    });
  },
  folder: false,
};
