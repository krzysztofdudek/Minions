import { cut, plural } from './util.mjs';
import { fileCards } from './cmd-board.mjs';
import { brokenAt } from './bring.mjs';
import { changesProduct, isMatter, criteriaNamed } from './door.mjs';
import { namedGroups } from './named.mjs';
import { FIX_PRIORITY, agreedRequirement } from './state.mjs';
import { delivery, resultKey } from './lasts.mjs';

// A card the tool files stands under what the record already says it is about, with no person: the requirements and cards whose criteria name its failed tests,
// or the criterion a finding names.

// a recorded test meets a named one by its whole name, or by the part after the suite or class a report writes before it ("board > pin"), as namedOutcomes reads it
export const meets = (recorded, name) => recorded === name || recorded.endsWith(` > ${name}`);

// what can back work: a card still agreed, not put away, pruned or stale; a proposal or a dropped card backs nothing. cuts: false leaves the prunings out
export function canBack(b, c, { cuts = true } = {}) {
  if (!c || c.mark === 'dropped' || c.mark === 'deferred' || !c.accepted) return false;
  if (c.kind !== 'requirement') return !['dropped', 'parked'].includes(b.column(c));
  return !b.seriesParked(c) && !(cuts && b.prunedBy(c).length) && !b.stale(c);
}

// every criterion that names the test, of a requirement or a card of the repository that can back work; check, when given, keeps the tests of that check
export function testBackers(b, test, { repo = null, check = null } = {}) {
  const out = [];
  for (const c of b.cards.values()) {
    if (!c.named || !b.sameRepo(c.repo, repo) || !canBack(b, c)) continue;
    for (const [k, n] of Object.entries(c.named)) {
      if (check && n.check !== check) continue;
      if (n.tests.some((name) => meets(test, name))) out.push({ card: c, index: Number(k) });
    }
  }
  return out.sort((x, y) => Number(x.card.no) - Number(y.card.no) || x.index - y.index);
}

export const backingCards = (backers) => [...new Map(backers.map((x) => [x.card.id, x.card])).values()];

// The tests a red run fails, and the named tests a whole run of the check no longer lists. A test counts as gone only when the target's last whole run of the check listed it
// and this run lists no fewer tests than that one did: a run cut short says nothing of the tests it never reached.
function redTests(b, run, { repo = null } = {}) {
  if (!run?.tests?.length) return [];
  const out = [...new Set(run.tests.filter((t) => t.outcome === 'failed').map((t) => t.name))].map((name) => ({ name, outcome: 'failed' }));
  if (run.asked || !run.check) return out;
  const before = b.verdictsOf(run.check, repo).find((r) => r.n < run.n && r.tests?.length);
  if (!before || run.tests.length < before.tests.length) return out;
  const listed = (r, name) => r.tests.some((t) => meets(t.name, name));
  const gone = new Set();
  for (const c of b.cards.values()) {
    if (!c.named || !b.sameRepo(c.repo, repo) || !canBack(b, c)) continue;
    for (const n of Object.values(c.named)) {
      if (n.check !== run.check) continue;
      for (const name of n.tests) if (!listed(run, name) && listed(before, name)) gone.add(name);
    }
  }
  return [...out, ...[...gone].map((name) => ({ name, outcome: 'missing' }))];
}

// the open card filed for a red or gone test: one per test while it is open, as a check red on the target keeps one defect. A card in Checking
// (landed, something still missing) or put away is open too: only a card that is done or dropped lets the test have a card again
export function openTestCard(b, name, repo, backers = []) {
  const open = [...b.cards.values()].filter((c) => c.redTest && sameTest(c.redTest.test, name) && b.sameRepo(c.repo, repo) && !['done', 'dropped'].includes(b.column(c)));
  return open.find((c) => !waitsAsFinding(b, c)) ?? open.find((c) => !standsAside(b, c, backers)) ?? null;
}

// one test under the two names it goes by: the one a criterion gives it and the one a run records
export const sameTest = (a, b) => meets(a, b) || meets(b, a);

export const waitsAsFinding = (b, card) => !!card.finding && !card.accepted && b.column(card) === 'ideas';

// a waiting finding holds no result an agreed requirement asks for: nobody may work it, so the result gets a card of its own
const standsAside = (b, card, backers) => waitsAsFinding(b, card) && backers.some((x) => x.card.kind === 'requirement' && agreedRequirement(x.card));

// The work a red result holds up: what is Ready or in work in its repository and whose landing runs the failed check, or, where no configured
// check says (a CI run), names a failed test. A repair of a red result is not held work.
function heldUp(b, { repo, check, tests }) {
  const every = check && b.config.landChecks().includes(check);
  const waits = (g) => (check ? g.check === check : g.names.some((n) => tests.some((t) => sameTest(n, t))));
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && !c.redTest && !isMatter(c) && b.sameRepo(c.repo, repo)
    && ['ready', 'doing'].includes(b.column(c)) && (every || namedGroups(b, [c]).some(waits)));
}

// the tags of a defect for a red result: what its criteria give any card, and every open tag of the work that brought it and of the work it holds up,
// so the engine of whoever stands on it takes the repair
export function redTags(b, { repo = null, check = null, tests = [], brought = [], backers = [] }) {
  const work = [...brought, ...heldUp(b, { repo, check, tests })];
  return givenTags(b, b.filedTagsOf([...brought, ...backers], work.flatMap((c) => c.tags)));
}

// what a repair may be given: no tag that is closed or put away, itself or by one above it
export const givenTags = (b, tags) => tags.filter((t) => !b.tagInClosedBranch(t) && !b.parkedAbove(t));

// an open defect that more work comes to wait for gains the tags it lacks and loses none; a finding that still waits carries no tag of an engine
export function gainTags(ctx, card, tags) {
  const b = ctx.board();
  const now = b.cards.get(card.id);
  if (waitsAsFinding(b, now) || tags.every((t) => now.tags.includes(t))) return;
  ctx.append([{ do: 'card.edit', card: now.id, set: { tags: [...new Set([...now.tags, ...tags])] }, gained: true }]);
}

// a waiting finding that shows the result and says nothing the result does not: the same fault told twice
function saysNoMore(b, card, test, repo) {
  if (!waitsAsFinding(b, card) || !card.redTest || !sameTest(card.redTest.test, test.name) || !b.sameRepo(card.repo, repo)) return false;
  if (card.why || card.doc || card.beyond || card.argues || card.stops || card.seen || card.for || card.about.length || card.probes.length || card.refs.length || card.needs.length || card.findings?.length) return false;
  const asked = new Set(test.backers.filter((x) => x.card.kind === 'requirement' && agreedRequirement(x.card)).map((x) => `${x.card.id}.${x.index + 1}`));
  const named = [...criteriaNamed(card.brings), ...(card.breaks ? [`${card.breaks.ref}.${card.breaks.criterion}`] : [])];
  return !!named.length && named.every((key) => asked.has(key));
}

// each such finding is joined to the open defect of the result, as a second finding of an open defect is, and leaves the list of findings
function joinWaiting(ctx, test, defect, repo) {
  const b = ctx.board();
  if (waitsAsFinding(b, b.cards.get(defect.id))) return;
  for (const c of [...b.cards.values()].filter((x) => x.id !== defect.id && saysNoMore(b, x, test, repo))) {
    ctx.append([
      { do: 'card.finding', card: defect.id, title: ctx.board().cards.get(c.id).title, plain: c.plain ?? null, why: null, kind: c.kind, from: c.id },
      { do: 'card.mark', cards: [c.id], state: 'dropped', why: `the same fault as card ${defect.no}, the defect of the red result: it is joined to it` },
    ]);
  }
}

function backersText(backers) {
  return backers.map((x) => `[run] ${x.index + 1} of ${x.card.kind === 'requirement' ? 'requirement' : 'card'} ${x.card.no} (${cut(x.card.title, 60)})`).join(', ');
}

// the line a CI defect carries for the failed tests no requirement names
export function unnamedLine(names) {
  return `${plural(names.length, 'failing test')} no requirement names: ${cut(names.join('; '), 600)}`;
}

// a defect under agreed requirements holds no words of its own: it names their criteria and the failed result, and reads as they do
function namingSpec(b, backers, redTest, common) {
  const by = new Map();
  for (const { card, index } of backers) by.set(card.id, [...(by.get(card.id) ?? []), index + 1]);
  const brings = [...by].map(([ref, criteria]) => ({ ref, criteria }));
  return { ...common, fallback: false, brings, redTest, breaks: brokenAt(b, brings), under: { agreed: true }, criteria: [], probe: null };
}

// what to file for each test a red CI names and a criterion names: one card per test, standing under every criterion that names it, unless an open card holds it already
function testCardSpecs(b, tests, { repo = null, target, source, common }) {
  return tests.map((t) => {
    const held = openTestCard(b, t.name, repo, t.backers);
    if (held) return { test: t, card: held };
    const agreed = t.backers.filter((x) => x.card.kind === 'requirement');
    if (agreed.length) return { test: t, spec: namingSpec(b, agreed, { test: t.name, check: agreed[0].card.named[agreed[0].index].check }, common) };
    return {
      test: t,
      spec: {
        ...common,
        title: `Test "${cut(t.name, 100)}" fails in the CI of ${target}`,
        why: [`${source}: the test "${t.name}" failed`,
          `it is named on ${backersText(t.backers)}, so this card stands under ${t.backers.length > 1 ? 'them' : 'it'}`,
          'one card is filed for each red test, and it is filed again only once this one is closed'].join('; '),
        criteria: [], probe: null, from: backingCards(t.backers).map((c) => String(c.no)), redTest: { test: t.name, check: null },
      },
    };
  });
}

// the criteria one check measures over every item of a scope: a red item of it is work they already ask for
export function measuredBy(b, check, repo = null) {
  return [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.named && b.sameRepo(c.repo, repo) && canBack(b, c))
    .flatMap((c) => Object.entries(c.named).filter(([, n]) => n.every && n.check === check).map(([k]) => ({ card: c, index: Number(k) })));
}

// split a red CI's tests into those a criterion names, each with what names it, and those nobody names
export function sortRedTests(b, tests, { repo = null } = {}) {
  const named = [];
  const unnamed = [];
  for (const t of tests) {
    const backers = testBackers(b, t.name, { repo });
    if (backers.length) named.push({ ...t, backers });
    else if (t.outcome === 'failed') unnamed.push(t.name);
  }
  return { named, unnamed };
}

// files the card of each red test a criterion names, or finds the open one that holds it
export function fileTestCards(ctx, tests, opts) {
  return testCardSpecs(ctx.board(), tests, opts).map((x) => {
    if (x.card) {
      joinWaiting(ctx, x.test, x.card, opts.repo ?? null);
      gainTags(ctx, x.card, opts.common.tags);
      return { test: x.test, card: x.card, filed: false };
    }
    const [res] = fileCards(ctx, [x.spec], { silent: true, titleLine: true });
    joinWaiting(ctx, x.test, res.card, opts.repo ?? null);
    return { test: x.test, card: res.card, filed: true };
  });
}

// a CI run whose every failed test has a card of its own needs no card for itself
export const checkCardNeeded = (sorted) => !!sorted.unnamed.length || !sorted.named.some((t) => t.outcome === 'failed');

// the criteria of agreed requirements that name the result of a check itself; without a repository, of every one
export function checkBackers(b, check, { repo } = {}) {
  const out = [];
  for (const c of b.cards.values()) {
    if (c.kind !== 'requirement' || !c.named || (repo !== undefined && !b.sameRepo(c.repo, repo)) || !canBack(b, c)) continue;
    for (const [k, n] of Object.entries(c.named)) if (n.check === check && n.tests?.includes(check)) out.push({ card: c, index: Number(k) });
  }
  return out;
}

// the criteria a failed result of a check stands under: those that name it, else those that name the check itself
export function resultBackers(b, name, { repo = null, check }) {
  const named = name === check ? [] : [...testBackers(b, name, { repo, check }).filter((x) => x.card.kind === 'requirement'), ...measuredBy(b, check, repo)];
  return named.length ? named : checkBackers(b, check, { repo });
}

// the open defect of a result; the result of a check itself is told apart from a test that ends in the same word
export function openResultCard(b, name, check, repo, backers = []) {
  if (name !== check) return openTestCard(b, name, repo, backers);
  return [...b.cards.values()].find((c) => c.redTest?.test === check && c.redTest.check === check && b.sameRepo(c.repo, repo) && !['done', 'dropped'].includes(b.column(c)) && !standsAside(b, c, backers)) ?? null;
}

// the results a red run of a check failed, or the check's own where it failed none; each with the criteria it stands under and the open defect that holds it
function checkResults(b, run, { repo = null, check }) {
  const listed = redTests(b, run, { repo });
  const results = listed.some((t) => t.outcome === 'failed') ? listed : [{ name: check, outcome: 'failed' }, ...listed];
  return results.map((t) => {
    const backers = resultBackers(b, t.name, { repo, check });
    return { ...t, backers, held: openResultCard(b, t.name, check, repo, backers) };
  });
}

const unfiled = (results) => results.filter((t) => !t.backers.length && !t.held).map((t) => t.name);

// one open defect for each of these results that a criterion stands behind, with no words of its own; common: what each carries besides
export function fileResults(ctx, results, { check, common }) {
  const out = [];
  for (const t of results) {
    const c = common(t);
    const held = openResultCard(ctx.board(), t.name, check, c.repo ?? null, t.backers);
    if (held) {
      joinWaiting(ctx, t, held, c.repo ?? null);
      gainTags(ctx, held, c.tags);
      out.push({ test: t, card: held, filed: false });
      continue;
    }
    if (!t.backers.length) continue;
    const redTest = { test: t.name, check, ...(t.outcome === 'missing' ? { gone: true } : {}) };
    const [res] = fileCards(ctx, [namingSpec(ctx.board(), t.backers, redTest, c)], { silent: true, titleLine: true });
    joinWaiting(ctx, t, res.card, c.repo ?? null);
    out.push({ test: t, card: res.card, filed: true });
  }
  return out;
}

// what a defect filed for a red run of a check on the target carries, whoever ran it
const redCommon = (b, t, run) => ({
  redFiled: true, fallback: true, class: null, kind: 'defect', area: null, tags: redTags(b, { repo: run.repo ?? null, check: run.check, tests: [t.name], backers: backingCards(t.backers) }), after: [], caused_by: [], from: [`R${run.no}`],
  repo: run.repo ?? undefined, top: true, done: false, priority: FIX_PRIORITY,
});

// Every defect of a red check is filed here, where its run on the target is recorded: from the results that run failed and the open defects alone.
// Null when the run is no red verdict on the target as it stands now.
export function fileRed(ctx, id) {
  const b = ctx.board();
  const run = b.runs.get(id);
  if (!run || run.exit === 0 || b.verdictOnTarget(run.check, run.repo ?? null)?.id !== run.id) return null;
  const results = redResults(b, run);
  return { results, done: fileResults(ctx, results, { check: run.check, common: (t) => redCommon(ctx.board(), t, run) }), none: unfiled(results) };
}

// what a command that ran a check says of the defects its red run filed
export function filedLines(ctx, check, filing) {
  if (!filing) return [];
  const filed = filing.done.filter((x) => x.filed).map((x) => `filed card ${x.card.no} for ${resultText(x.test.name, check)}`);
  return [...filed, ...(filing.none.length ? [`${unfiledText(filing.none, check)}: ${nameCheckCmd(ctx, check)}`] : [])];
}

export const resultText = (name, check) => (name === check ? `the result of check ${check} itself` : `"${cut(name, 80)}"`);

// said where no criterion stands behind a failed result, so that nothing is filed for it
export function unfiledText(names, check) {
  return `no criterion of an agreed requirement names ${names.map((n) => resultText(n, check)).join(', ')}${names.includes(check) ? '' : ` or the result of check ${check} itself`}, so no defect is filed`;
}

export const nameCheckCmd = (ctx, check) => ctx.cmd(`probe <requirement> --test "${check}" --criterion <n>`);

// the configured checks whose own result no criterion of an agreed requirement names, on a board whose work stands under requirements
export function unnamedChecks(b) {
  if (!changesProduct(b)) return [];
  return b.config.checks().map((c) => c.name).filter((name) => !checkBackers(b, name).length);
}

// whether a defect of the result was closed since the run began: a mend that landed is in the run's code or it is not, and any other end counts by its place in the record
function closedSince(b, name, check, run) {
  return [...b.cards.values()].some((c) => {
    if (!c.redTest || !b.sameRepo(c.repo, run.repo ?? null) || !(name === check ? c.redTest.test === check && c.redTest.check === check : sameTest(c.redTest.test, name))) return false;
    const mended = c.landed?.depth ?? null;
    if (mended != null && run.depth != null) return mended > run.depth;
    return Math.max(c.landed?.n ?? 0, c.done?.n ?? 0, c.markN ?? 0) > run.began;
  });
}

// whether the check's verdict on the target before this one failed the result too
function failedBefore(b, name, check, run) {
  const before = b.verdictsOf(check, run.repo ?? null).find((r) => r.n < run.n);
  return !!before && before.exit !== 0 && checkResults(b, before, { repo: run.repo ?? null, check }).some((t) => t.outcome === 'failed' && t.name === name);
}

// The results a red verdict of a check says are broken now: those no mend closed since it began. A check that read a red CI says a result once two of its
// verdicts in a row failed it, and its own result only when that CI named no failed test, as the reading of the CI files the ones it named.
function redResults(b, run) {
  const { check } = run;
  const repo = run.repo ?? null;
  const ci = run.ciBranch ? delivery(b, repo, run.ciBranch).commits.get(run.commit) : null;
  return checkResults(b, run, { repo, check }).filter((t) => !closedSince(b, t.name, check, run)
    && !(ci?.state === 'red' && ((ci.named && t.name === check) || !failedBefore(b, t.name, check, run))));
}

// The checks red on the target with a failed result that no open defect holds: `names` those no criterion stands behind, `owed` those a criterion was
// named for after the run, which its next run files.
export function unfiledReds(b) {
  const out = [];
  for (const { name: check } of b.config.checks()) {
    for (const repo of new Set((b.lasts.results.get(resultKey(check)) ?? []).map((r) => r.repo ?? null))) {
      const run = b.verdictOnTarget(check, repo);
      if (!run || run.exit === 0 || out.some((x) => x.run.id === run.id)) continue;
      const results = redResults(b, run);
      const names = unfiled(results);
      const owed = results.filter((t) => t.backers.length && !t.held).map((t) => t.name);
      if (names.length || owed.length) out.push({ check, run, repo, names, owed });
    }
  }
  return out;
}
