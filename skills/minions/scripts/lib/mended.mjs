import { git, scopeFrom } from './git.mjs';
import { checkGroup } from './named.mjs';
import { coversNames, namedOutcomes } from './outcomes.mjs';
import { runCommand, notRunOf, notRunReason, CUT_OFF } from './runs.mjs';
import { runProbe, cannotLook, unrunText, PROBE_TIMEOUT } from './probes.mjs';
import { shownText } from './faultshown.mjs';
import { cut } from './util.mjs';

// The confirmed findings of a batch belong to the work on its branch, and what shows one has the last word: it is run on the new tip always. A finding ends when that no
// longer fails there, or fails on the target without the branch too; one nothing can show ends when the branch leaves the files of its work alone. A review or the lead can
// end any. A card that leaves the batch ends none, and takes its own along to the batch that carries it next.

// what shows a finding should pass, but nothing looked: its time limit stopped it twice, its container or its command did not start, or it could not look
export const heldProbe = (r) => notRunOf(r) || cannotLook(r);
export const notRunWhy = (r) => (r.exit === CUT_OFF ? 'stopped at its time limit twice' : notRunOf(r) ? notRunReason(r) : unrunText(r));

const keyOf = (f) => JSON.stringify([f.check ?? null, f.test ?? f.cmd]);

// a batch owes the criteria of the cards it hands in: what breaks one of those is its own to mend, also when the target lacks it too
function owed(b, batch, f, probe) {
  if (probe && b.cardsOf(batch.active).some((c) => c.id !== f.about && c.probes.includes(probe.id))) return true;
  return f.breaks?.test == null && (!f.about || batch.active.includes(f.about));
}

// What shows the findings of a batch, one entry for each command and each named result, with the findings it shows. One a review has judged mended is still looked at
// when a result shows it, but a result that is no longer listed then holds nothing; one that was ended as wrong is looked at no more.
export function findingLooks(b, batch) {
  const out = new Map();
  const put = (id, look, x) => {
    const had = out.get(id);
    if (had) Object.assign(had, { judged: had.judged && x.judged, of: [...had.of, x] });
    else out.set(id, { id, ...look, judged: x.judged, of: [x] });
  };
  for (const { key, no, finding: f, judged, ended, off } of batch.tally.mends) {
    if (ended) continue;
    const p = judged ? null : b.standingProbe(f.probe);
    const x = { key, batch: batch.id, title: f.title, review: no, left: f.about && !batch.active.includes(f.about) ? b.cards.get(f.about)?.no ?? null : null, judged, owed: owed(b, batch, f, p), untouched: off?.how === 'files' };
    if (p) put(p.id, { probe: p }, x);
    if (f.shown?.test != null) put(keyOf(f.shown), { check: f.shown.check, test: f.shown.test }, x);
    if (f.shown?.cmd != null && !judged) put(keyOf({ cmd: f.shown.cmd }), { cmd: f.shown.cmd }, x);
  }
  return [...out.values()];
}

function commandState(run) {
  if (heldProbe(run)) return { run, state: 'unrun', why: notRunWhy(run), blank: !notRunOf(run) };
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

// What the looks come to for each finding. One that fails is this batch's unless the target fails it without the branch; where nothing could look, or what looked is gone,
// a finding whose files the branch leaves alone is off the branch, and so is one that passes only because its work is not there.
export function settleLooks(went, { untouched = new Set(), target = new Map() } = {}) {
  const off = [];
  const left = went.flatMap((x) => {
    const t = target.get(x.id);
    const mine = x.of.filter((y) => {
      if (x.state === 'failed') {
        if (y.owed || t?.state !== 'failed') return true;
        off.push({ ...y, how: 'target', run: t.run });
        return false;
      }
      if (!(untouched.has(y.key) || y.untouched) || (x.state === 'unrun' && !x.blank)) return true;
      if (untouched.has(y.key)) off.push({ ...y, how: 'files' });
      return false;
    });
    return mine.length ? [{ ...x, of: mine }] : [];
  });
  // a finding with two looks is off only when neither keeps it
  const kept = new Set(left.filter((x) => x.state !== 'passed').flatMap((x) => x.of.map((y) => y.key)));
  return { left, off: off.filter((x, i) => !kept.has(x.key) && off.findIndex((y) => y.key === x.key) === i) };
}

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

export const keysOf = (looks) => [...new Set(looks.flatMap((x) => x.of.map((y) => y.key)))];

// a landing that only commands keep out is told as a probe is, anything else as a named test
export function backKind(bad, after = '') {
  const probes = bad.every((x) => x.probe);
  return { kind: probes ? 'probe' : 'tests', detail: probes ? bad.map((x) => `P${x.probe.no}`).join(', ') : bad.map((x) => unmendedText(x, after)).join('; '), run: bad[0].run };
}

const filesOf = (dir, sha) => {
  const r = git(dir, ['show', '--no-renames', '--name-only', '--format=', sha], { allowFail: true });
  return r.ok ? r.out.split('\n').filter(Boolean) : null;
};

// each commit with every card a report ever named for it: a later report that names another card for it does not take the first one's work away
function servedEver(reports) {
  const out = new Map();
  for (const r of reports) for (const [id, list] of Object.entries(r ?? {})) for (const sha of list ?? []) (out.get(sha) ?? out.set(sha, new Set()).get(sha)).add(id);
  return out;
}

// The findings whose work the branch does not hold any more, by their keys: it changes no file that the commits of the finding changed, and nothing on it is new to who judged the
// finding, since what is new can be the same fault in another place. New is every file that does not stand as the judged tip had it, with what the target brought since put aside.
// While its card is handed in, its work is on the branch by that word.
export function untouchedFindings(batch, dir, { range, tip, target, handed, said, judgedAt }) {
  const open = batch.tally.mends.filter((x) => !x.judged && !x.ended && !(x.finding.about && handed.includes(x.finding.about)));
  const names = (args) => {
    const r = git(dir, ['diff', '--no-renames', '--name-only', ...args], { allowFail: true });
    return r.ok ? r.out.split('\n').filter(Boolean) : null;
  };
  const touched = open.length && range ? names([range]) : null;
  if (!touched) return new Set();
  const changed = (shas) => {
    const lists = [...shas].map((sha) => filesOf(dir, sha));
    return lists.every(Boolean) ? new Set(lists.flat()) : null;
  };
  const serves = servedEver([...batch.reports.map((r) => r.commits), said]);
  return new Set(open.filter(({ key, taken, finding: f }) => {
    const mine = [...serves.keys()].filter((sha) => f.about && serves.get(sha).has(f.about));
    // it came with its card, and no commit here ever served that card
    if (taken && !mine.length) return true;
    const its = changed(mine.length ? mine : serves.keys());
    const judged = judgedAt(key);
    const fresh = its && judged ? names([scopeFrom(dir, judged, tip, target).from, tip]) : null;
    return !!fresh && touched.every((x) => !its.has(x) && !fresh.includes(x));
  }).map((x) => x.key));
}
