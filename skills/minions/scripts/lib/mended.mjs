import { goneCards } from './batches.mjs';
import { checkGroup } from './named.mjs';
import { coversNames, namedOutcomes } from './outcomes.mjs';
import { notRunOf } from './runs.mjs';
import { shownText } from './faultshown.mjs';
import { cut } from './util.mjs';

// What shows the defects a batch mends: the command or the named result behind each confirmed finding that sent it back. A finding about a card that left the
// batch goes with that card. One a reviewer has judged since is still looked at, but a result that is no longer listed then holds nothing.
export function defectsMended(b, batch) {
  const gone = new Set(goneCards(b, batch).map((l) => l.card.id));
  const probes = [];
  const results = new Map();
  for (const { no, finding: f, judged } of batch.tally.mends) {
    if (gone.has(f.about)) continue;
    const p = judged ? null : b.standingProbe(f.probe);
    if (p && !probes.includes(p)) probes.push(p);
    if (f.shown) results.set(JSON.stringify([f.shown.check, f.shown.test]), { check: f.shown.check, test: f.shown.test, title: f.title, review: no, judged });
  }
  return { probes, results: [...results.values()] };
}

// How each result that showed a defect goes in this checkout: passed, failed, unrun (its check was stopped, could not start or is gone) or unlisted (the run says nothing of it).
// Only those tests run when their check can run chosen ones, unless a whole run made here lists them; else the whole check runs, since nothing lands on a result nobody looked at.
export function resultsNow(ctx, results, { whole = () => [], ...at }) {
  const out = [];
  for (const check of new Set(results.map((x) => x.check))) {
    const mine = results.filter((x) => x.check === check);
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
      out.push({ ...x, run, state, ...(state === 'unlisted' ? { why: outcome === 'skipped' ? `R${run.no} skipped it` : `R${run.no} does not list it` } : {}) });
    }
  }
  return out;
}

// read in a call of its own: no frame holds the board while the check runs
function checkOf(b, name) {
  const chk = b.config.check(name);
  return { there: !!chk, only: !!chk?.only };
}

// what is said of a result that does not pass: that it still fails is one thing, that nothing looked at it is another
export function unmendedText(x, after = '') {
  const what = shownText(x);
  if (x.state === 'failed') return `${what} still fails${after}`;
  return `${what} did not run${after}: ${x.why}, so nothing shows that "${cut(x.title, 60)}" (V${x.review}) is mended`;
}
