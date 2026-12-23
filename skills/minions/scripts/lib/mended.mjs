import { checkGroup } from './named.mjs';
import { coversNames, namedOutcomes } from './outcomes.mjs';
import { runCommand, notRunOf, notRunReason, CUT_OFF } from './runs.mjs';
import { runProbe, cannotLook, unrunText, PROBE_TIMEOUT } from './probes.mjs';
import { shownText } from './faultshown.mjs';
import { cut } from './util.mjs';

// What shows a confirmed finding, a result or a command, has the last word on the tip that would land: it passes and the finding is mended, or it fails and the batch goes back.
// One that is only described ends by the word of a review or of whoever leads the board, and by nothing else.

// what shows a finding should pass, but nothing looked: its time limit stopped it twice, its container or its command did not start, or it could not look
export const heldProbe = (r) => notRunOf(r) || cannotLook(r);
export const notRunWhy = (r) => (r.exit === CUT_OFF ? 'stopped at its time limit twice' : notRunOf(r) ? notRunReason(r) : unrunText(r));

const keyOf = (f) => JSON.stringify([f.check ?? null, f.test ?? f.cmd]);

// what breaks a criterion of a card the batch hands in is proven as ever, also when the target lacks it too: nobody built it yet
const owed = (b, batch, f) => b.cards.has(f.breaks?.ref) && [f.about, f.breaks.ref].every((id) => !id || b.cards.get(id).kind === 'requirement' || batch.active.includes(id));

// what shows the findings that stand on a batch, one entry for each command and each named result, with the findings it shows
export function findingLooks(b, batch) {
  const out = new Map();
  const put = (id, look, x) => out.set(id, { id, ...look, of: [...(out.get(id)?.of ?? []), x] });
  for (const { key, no, finding: f } of b.standingFindings(batch)) {
    const x = { key, batch: batch.id, title: f.title, review: no, left: f.about && !batch.active.includes(f.about) ? b.cards.get(f.about)?.no ?? null : null, owed: owed(b, batch, f) };
    const p = b.standingProbe(f.probe);
    if (p) put(p.id, { probe: p }, x);
    if (f.shown?.test != null) put(keyOf(f.shown), { check: f.shown.check, test: f.shown.test }, x);
    if (f.shown?.cmd != null) put(keyOf({ cmd: f.shown.cmd }), { cmd: f.shown.cmd }, x);
  }
  return [...out.values()];
}

function commandState(run) {
  if (heldProbe(run)) return { run, state: 'unrun', why: notRunWhy(run) };
  return { run, state: run.exit === 0 ? 'passed' : 'failed' };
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
      out.push(...mine.map((x) => ({ ...x, run: null, state: 'unrun', why: 'the board has no such check any more' })));
      continue;
    }
    const names = [...new Set(mine.map((x) => x.test))];
    const listed = (r) => coversNames(r, names) && (!only || namedOutcomes(r, names).every((y) => y.outcome !== 'missing'));
    const { run } = checkGroup(ctx, { check, names }, { ...at, whole: whole(check).filter(listed), always: true });
    const went = new Map(namedOutcomes(run, names).map((y) => [y.name, y.outcome]));
    for (const x of mine) {
      const outcome = went.get(x.test);
      const state = notRunOf(run) ? 'unrun' : outcome === 'passed' || outcome === 'failed' ? outcome : 'unlisted';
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
  if (x.state === 'failed') return `${nameOf(x)} still fails${after}${runText(x)}, which shows ${ofText(x)}`;
  if (x.state === 'unlisted') return `${nameOf(x)} did not run${after}: ${x.why}, so nothing shows that ${ofText(x)} is mended`;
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

// A command kept in the record only shows a defect: once the card it shows one on has landed and the command has passed on what landed, it leaves the record.
export function leaveMended(ctx) {
  const b = ctx.board();
  const gone = [];
  for (const p of b.probes.values()) {
    const card = b.cards.get(p.card);
    if (p.retired || !card || card.kind === 'requirement' || !card.landed) continue;
    if (b.probeGreen(card, p)) gone.push({ do: 'probe.retire', probe: p.id, why: 'what it showed is mended', mended: card.landed.batch });
  }
  if (gone.length) ctx.append(gone);
}
