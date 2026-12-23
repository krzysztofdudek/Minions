// How the shared files name a run. A run is a thing of the machine that made it and lies in its log, so a file that other machines get holds what the run showed
// and where: the check or the command, the act it was written with, the day, the commit and how deep that commit lies. Its own number and name never stand there.
//
// This is not the fact that stands for a run in a text (names.mjs): here somebody asks what the run showed, and a file holds a hundred of them.
//
// On the machine that has the run, the reader finds it by what is written and gives that very run. Anywhere else it gives one made of what is written, the same
// one for every place that names it; written again, it says the same. Of a run of chosen tests it says only that they were chosen: there can be thousands.
import { elsewhere } from './names.mjs';

const TOLD = ['depth', 'lacks'];
const signOf = ({ n, at, commit }) => JSON.stringify([n, at, commit]);

// of: what the place already says of the run ({ check, probe, repo }), which is not said again; a run whose repository nobody says is of the product
const filled = (board, of) => ({ check: null, probe: null, ...of, repo: of.repo ?? board.repoKey(null) });

export function mentionOf(board, run, of = {}) {
  const known = filled(board, of);
  const what = { ...(run.probe ? { probe: run.probe } : { check: run.check }), repo: board.repoKey(run.repo) };
  const told = Object.entries(what).filter(([key, value]) => value !== known[key]);
  return { ...Object.fromEntries(told), n: run.n, at: run.at, commit: run.commit, ...Object.fromEntries(TOLD.filter((key) => run[key] != null).map((key) => [key, run[key]])), ...(run.asked ? { chosen: true } : {}), ...(run.exit === 0 ? {} : { exit: run.exit }) };
}

export function finderOf(board) {
  const here = new Map();
  for (const run of board.runs.values()) here.set(signOf(run), [...here.get(signOf(run)) ?? [], run]);
  const made = new Map();
  return (mention, of = {}) => {
    const { n, at, commit, exit = 0, depth = null, lacks = null, chosen = false } = mention;
    const { check, probe, repo } = { ...filled(board, of), ...mention };
    const same = here.get(signOf(mention))?.find((run) => (probe ? run.probe === probe : !run.probe && run.check === check) && board.repoKey(run.repo) === repo);
    if (same) return same;
    const sign = JSON.stringify([probe ?? check, !!probe, repo, n, at, commit]);
    if (!made.has(sign)) made.set(sign, elsewhere(`run of ${at}, act ${n}`, 'run', { check: probe ? 'probe' : check, probe, repo: repo || null, where: 'target', commit, depth, lacks, exit, asked: chosen ? [] : null, configured: !probe && !chosen }));
    return made.get(sign);
  };
}
