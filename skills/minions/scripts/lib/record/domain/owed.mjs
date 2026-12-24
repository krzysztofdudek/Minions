// What somebody still has to judge about work that landed:
//
//   flags/<commit>.json      what a landing brought that a person or a reviewer has to look at, and the doubt a reviewer has of it
//   debt/<repository>.json   the landings no review has looked at yet, and since when a machine reviews one
//
// Each machine works both out from the batches it landed itself, and writes what the other machines wrote as it found it. So a flag goes with the act of the
// machine that landed the work. What another machine wrote stands on the board under elsewhere.
import { nameOf, nameIn } from './filenames.mjs';
import { plain } from './shapes.mjs';

const landedHere = (board) => new Set([...board.batches.values()].map((batch) => batch.landed?.commit).filter(Boolean));
const stem = (name) => nameIn(name.split('/').at(-1).replace(/\.json$/, ''));

export const FLAGS = {
  holds: { repo: 's', doubt: 's o', items: 'a', cards: 'as', at: 's' },
  write({ file, place }, elsewhere, { spell }, { board }) {
    const all = new Map([...elsewhere].map(([commit, flag]) => [commit, [flag]]));
    for (const { commit, ...flag } of board.landedToJudge().flags) all.set(commit, [...all.get(commit) ?? [], flag]);
    return [...all].flatMap(([commit, [first, ...more]]) => {
      const flag = more.reduce((a, b) => ({ ...a, cards: [...a.cards, ...b.cards], items: [...a.items, ...b.items], doubt: a.doubt ?? b.doubt }), first);
      return Object.entries(plain(flag)).map(([key, value]) => [`${file}/${commit}.json`, key, spell(value, [...place, commit, key])]);
    });
  },
  read(kind, files, { value, after }) {
    const elsewhere = new Map([...files].map(([name, flag]) => [stem(name), value(flag)]));
    after((board) => { for (const commit of landedHere(board)) elsewhere.delete(commit); });
    return elsewhere;
  },
  folder: true,
};

export const DEBT = {
  holds: { owed: 'ao' },
  write({ file, place }, elsewhere, { spell }, { board }) {
    const all = new Map([...elsewhere].map(([repo, owed]) => [repo, [...owed]]));
    for (const { repo, ...owed } of board.landedToJudge().debt) all.set(repo, [...all.get(repo) ?? [], owed]);
    const order = (a, b) => (a.at + a.commit < b.at + b.commit ? -1 : 1);
    return [...all].filter(([, owed]) => owed.length).map(([repo, owed]) => [`${file}/${nameOf(repo)}.json`, 'owed', `[\n${owed.sort(order).map((one) => `  ${spell(plain(one), [...place, repo])}`).join(',\n')}\n]`]);
  },
  read(kind, files, { value, after }) {
    const elsewhere = new Map();
    const all = [...files].map(([name, held]) => [name, value(held)]);
    after((board) => {
      const mine = landedHere(board);
      for (const [name, { owed }] of all) {
        const others = owed.filter(({ commit }) => !mine.has(commit));
        if (others.length) elsewhere.set(stem(name), others);
      }
    });
    return elsewhere;
  },
  folder: true,
};

// His words over what holds a release, by the change or the requirement the gaps are of. A gap that is work in the product names the landing that brought it: here
// by the act that landed it, on the board by its batch, which only the machine that landed it has.
const LANDED = 'landedAt';
const shared = (board, gap) => {
  const landing = gap.batch?.[LANDED] ?? board.batches.get(gap.batch)?.landed?.n;
  return landing === undefined ? gap : { ...gap, batch: { [LANDED]: landing } };
};

export const LET_OUT = {
  holds: { letOut: 'a' },
  write: ({ part, file, place }, lists, { spell }, { board }) => [[file, part, spell(plain([...lists].map(([key, list]) => [key, [...list.values()].map(({ gap, words }) => ({ gap: shared(board, gap), words }))])), place)]],
  read({ part, file }, files, { value, after }) {
    const lists = new Map();
    const all = value(files.get(file)[part]);
    after((board) => {
      const batches = new Map([...board.batches.values()].filter((batch) => batch.landed).map((batch) => [batch.landed.n, batch.id]));
      const here = (gap) => (gap.batch?.[LANDED] === undefined ? gap : { ...gap, batch: batches.get(gap.batch[LANDED]) ?? gap.batch });
      const still = (gap) => { for (const list of [gap.tests, gap.probes]) if (Array.isArray(list)) Object.freeze(list); return Object.freeze(gap); };
      for (const [key, list] of all) lists.set(key, new Map(list.map(({ gap, words }) => [JSON.stringify(here(gap)), { gap: still(here(gap)), words: Object.freeze(words) }])));
    });
    return lists;
  },
  folder: false,
};
