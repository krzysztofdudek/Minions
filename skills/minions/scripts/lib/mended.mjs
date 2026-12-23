import { git } from './git.mjs';
import { checkGroup } from './named.mjs';
import { coversNames, namedOutcomes } from './outcomes.mjs';
import { runCommand, notRunOf, notRunReason, CUT_OFF } from './runs.mjs';
import { runProbe, cannotLook, unrunText, PROBE_TIMEOUT } from './probes.mjs';
import { shownText } from './faultshown.mjs';
import { cut } from './util.mjs';

// The confirmed findings of a batch belong to the work on its branch. One ends when what shows it passes on the new tip, when the commits it speaks about are
// off the branch, or when a review says so; a card that leaves the batch ends none, and takes its own along to the batch that carries it next.

// what shows a finding should pass, but nothing looked: its time limit stopped it twice, its container or its command did not start, or it could not look
export const heldProbe = (r) => notRunOf(r) || cannotLook(r);
export const notRunWhy = (r) => (r.exit === CUT_OFF ? 'stopped at its time limit twice' : notRunOf(r) ? notRunReason(r) : unrunText(r));

const keyOf = (f) => JSON.stringify([f.check ?? null, f.test ?? f.cmd]);

// What shows the findings that stand on a batch, one entry for each command and each named result, with the findings it shows. One a review has judged since is still
// looked at when a result shows it, but a result that is no longer listed then holds nothing.
export function findingLooks(b, batch) {
  const out = new Map();
  const put = (key, look, x) => {
    const had = out.get(key);
    if (had) Object.assign(had, { judged: had.judged && x.judged, of: [...had.of, x] });
    else out.set(key, { ...look, judged: x.judged, of: [x] });
  };
  for (const { no, finding: f, judged, gone } of batch.tally.mends) {
    if (gone) continue;
    const about = f.about && !batch.active.includes(f.about) ? b.cards.get(f.about)?.no ?? null : null;
    const x = { title: f.title, review: no, left: about, judged };
    const p = judged ? null : b.standingProbe(f.probe);
    if (p) put(p.id, { probe: p }, x);
    if (f.shown?.test != null) put(keyOf(f.shown), { check: f.shown.check, test: f.shown.test }, x);
    if (f.shown?.cmd != null && !judged) put(keyOf({ cmd: f.shown.cmd }), { cmd: f.shown.cmd }, x);
  }
  return [...out.values()];
}

function commandState(run) {
  if (heldProbe(run)) return { run, state: 'unrun', why: notRunWhy(run) };
  return { run, state: run.exit === 0 && !run.tampered ? 'passed' : 'failed' };
}

// How each of them goes in this checkout: passed, failed, unrun (stopped, could not start, could not look, or its check is gone) or unlisted (the run says nothing of that result).
// Every one is looked at, so the answer names each that keeps the batch out. Only the named tests run when their check can run chosen ones, unless a whole run made
// here lists them; else the whole check runs, since nothing lands on a result nobody looked at.
export function looksNow(ctx, looks, { whole = () => [], ...at }) {
  const out = [];
  for (const x of looks.filter((y) => !y.check)) {
    const how = { expect: 'pass', where: at.where, batch: at.batch, group: at.group };
    out.push({ ...x, ...commandState(x.probe ? runProbe(ctx, x.probe, at.cwd, how) : runCommand(ctx, { ...how, check: 'probe', cmd: x.cmd, repo: at.repo, cwd: at.cwd, timeout: PROBE_TIMEOUT })) });
  }
  for (const check of new Set(looks.map((x) => x.check).filter(Boolean))) {
    const mine = looks.filter((x) => x.check === check);
    const { there, only } = checkOf(ctx.board(), check);
    if (!there) {
      out.push(...mine.filter((x) => !x.judged).map((x) => ({ ...x, run: null, state: 'unrun', why: 'the board has no such check any more' })));
      continue;
    }
    const names = [...new Set(mine.map((x) => x.test))];
    const listed = (r) => coversNames(r, names) && (!only || namedOutcomes(r, names).every((y) => y.outcome !== 'missing'));
    const { run } = checkGroup(ctx, { check, names }, { ...at, whole: whole(check).filter(listed), always: true });
    const went = new Map(namedOutcomes(run, names).map((y) => [y.name, y.outcome]));
    for (const x of mine) {
      const outcome = went.get(x.test);
      const state = notRunOf(run) ? 'unrun' : outcome === 'passed' || outcome === 'failed' ? outcome : 'unlisted';
      if (state === 'unlisted' && x.judged) continue;
      out.push({ ...x, run, state, ...(state === 'unrun' ? { why: notRunWhy(run) } : {}), ...(state === 'unlisted' ? { why: outcome === 'skipped' ? `R${run.no} skipped it` : `R${run.no} does not list it` } : {}) });
    }
  }
  return out;
}

// read in a call of its own: no frame holds the board while the check runs
function checkOf(b, name) {
  const chk = b.config.check(name);
  return { there: !!chk, only: !!chk?.only };
}

const nameOf = (x) => (x.probe ? `P${x.probe.no}` : shownText(x));
const ofText = (x) => x.of.map((y) => `"${cut(y.title, 60)}" (V${y.review}${y.left ? `, about card ${y.left}, which is not handed in` : ''})`).join(' and ');
const runText = (x) => (x.run ? ` (R${x.run.no})` : '');

// what is said of one that does not pass: that it still fails is one thing, that nothing looked at it is another
export function unmendedText(x, after = '') {
  const way = x.of.some((y) => y.left) ? ': mend it, or take its commits off the branch' : '';
  if (x.state === 'failed') return `${nameOf(x)} still fails${after}${runText(x)}, which shows ${ofText(x)}${way}`;
  if (x.state === 'unlisted') return `${nameOf(x)} did not run${after}: ${x.why}, so nothing shows that ${ofText(x)} is mended${way}`;
  return `${x.check ?? nameOf(x)} not run, ${x.why}${runText(x)}, so nothing shows that ${ofText(x)} is mended`;
}

export const mendedText = (x) => `${ofText(x)} is mended: ${nameOf(x)} passes${runText(x)}`;

// what a report or a landing does with them: what fails or is not listed is the worker's to mend, so it comes before what only waits
export function sortLooks(went) {
  const bad = went.filter((x) => x.state === 'failed' || x.state === 'unlisted');
  return { bad, blind: bad.length ? [] : went.filter((x) => x.state === 'unrun') };
}

// a landing that only commands keep out is told as a probe is, anything else as a named test
export function backKind(bad, after = '') {
  const probes = bad.every((x) => x.probe);
  return { kind: probes ? 'probe' : 'tests', detail: probes ? bad.map((x) => `P${x.probe.no}`).join(', ') : bad.map((x) => unmendedText(x, after)).join('; '), run: bad[0].run };
}

const REVERTS = /This reverts commit ([0-9a-f]{7,40})/g;

const patchOf = (dir, sha) => {
  const diff = git(dir, ['show', '--format=', sha], { allowFail: true, raw: true });
  return diff.ok ? git(dir, ['patch-id', '--stable'], { allowFail: true, input: diff.out }).out.split(' ')[0] || null : null;
};
const filesOf = (dir, sha) => git(dir, ['show', '--no-renames', '--name-only', '--format=', sha], { allowFail: true }).out.split('\n').filter(Boolean);

// The commits of a branch beyond the target, newest first, without merges: which of them a later one of them took back, and which only take back. A commit is taken back
// by one that says so and changes every file of it; one that says so and changes more than that is work of its own too.
function branchCommits(dir, from, tip) {
  const r = git(dir, ['log', '--topo-order', '--no-merges', '--format=%H%x1f%b%x1e', `${from}..${tip}`], { allowFail: true });
  if (!r.ok) return null;
  const reverted = new Set();
  const list = r.out.split('\x1e').map((x) => x.replace(/^\n+/, '')).filter(Boolean).map((x) => x.split('\x1f'));
  return list.map(([sha, body = '']) => {
    const off = reverted.has(sha);
    const files = new Set(/This reverts commit/.test(body) ? filesOf(dir, sha) : []);
    const taken = [...body.matchAll(REVERTS)].map((m) => list.find(([x]) => x.startsWith(m[1]))?.[0]).filter((x) => x && filesOf(dir, x).every((f) => files.has(f)));
    if (!off) taken.forEach((x) => reverted.add(x));
    const theirs = new Set(taken.flatMap((x) => filesOf(dir, x)));
    return { sha, off, takesBack: taken.length > 0 && [...files].every((f) => theirs.has(f)) };
  });
}

// each commit with every card a report ever named for it: a later report that names another card for it does not take the first one's work off the branch
function servedEver(reports) {
  const out = new Map();
  for (const r of reports) for (const [id, list] of Object.entries(r ?? {})) for (const sha of list ?? []) (out.get(sha) ?? out.set(sha, new Set()).get(sha)).add(id);
  return out;
}

// The findings whose commits are off the branch at this report, by their keys. A finding speaks about the commits that serve its card, or, with no card, about all of the
// batch's. While its card is handed in, its work is on the branch by that word. A commit taken back by a later one is off, unless the same change stands in another; one that
// is simply not there any more is off when no new commit changes a file of it, since an amended or squashed commit is the same work under another name.
export function findingsOff(batch, dir, { from, tip, handed, said }) {
  const open = batch.tally.mends.filter((x) => !x.judged && !(x.finding.about && handed.includes(x.finding.about)));
  if (!open.length || !from || !tip) return [];
  const commits = branchCommits(dir, from, tip);
  if (!commits) return [];
  const here = new Map(commits.map((c) => [c.sha, c]));
  const standing = commits.filter((c) => !c.off && !c.takesBack);
  const serves = servedEver([...batch.reports.map((r) => r.commits), said]);
  const patches = new Map();
  const patch = (sha) => patches.get(sha) ?? patches.set(sha, patchOf(dir, sha)).get(sha);
  const off = (sha, known) => {
    const c = here.get(sha);
    if (c?.takesBack) return true;
    if (c && !c.off) return false;
    const merge = git(dir, ['rev-list', '--no-walk', '--parents', sha], { allowFail: true });
    if (!merge.ok) return false;
    if (merge.out.trim().split(' ').length > 2) return true;
    const mine = patch(sha);
    if (standing.some((x) => patch(x.sha) === mine)) return false;
    if (c) return true;
    if (git(dir, ['merge-base', '--is-ancestor', sha, tip], { allowFail: true }).ok) return false;
    const files = new Set(filesOf(dir, sha));
    return !standing.some((x) => !known.has(patch(x.sha)) && filesOf(dir, x.sha).some((f) => files.has(f)));
  };
  const all = [...serves.keys()];
  return open.filter(({ n, finding: f }) => {
    // the work the reviewer saw: a commit made after it can hold what the finding speaks about under another name
    const known = new Set([...servedEver(batch.reports.filter((r) => r.n < n).map((r) => r.commits)).keys()].map(patch));
    if (!f.about) return !standing.length && all.every((sha) => off(sha, known));
    const mine = all.filter((sha) => serves.get(sha).has(f.about));
    // with no commit ever named for the card, nothing tells its work from the rest of what the reviewer saw
    return (mine.length ? mine : all).every((sha) => off(sha, known));
  }).map((x) => x.key);
}
