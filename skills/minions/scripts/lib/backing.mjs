import { cut, plural } from './util.mjs';
import { fileCards } from './cmd-board.mjs';
import { brokenAt } from './bring.mjs';

// A card the tool files stands under what the record already says it is about, with no person: the requirements and cards whose criteria name its failed tests,
// the backing of the card a red probe guards, or the criterion a finding names.

// a recorded test meets a named one by its whole name, or by the part after the suite or class a report writes before it ("board > pin"), as namedOutcomes reads it
export const meets = (recorded, name) => recorded === name || recorded.endsWith(` > ${name}`);

// what can back work: a card still agreed, not put away, pruned or stale; a proposal or a dropped card backs nothing
export function canBack(b, c) {
  if (!c || c.mark === 'dropped' || c.mark === 'deferred' || !c.accepted) return false;
  if (['dropped', 'parked'].includes(b.column(c))) return false;
  if (c.kind !== 'requirement') return true;
  return !b.prunedBy(c).length && b.requirementStage(c) !== 'stale';
}

// every criterion that names the test, of a requirement or a card of the repository that can back work; check, when given, keeps the tests of that check
export function testBackers(b, test, { repo = null, check = null } = {}) {
  const out = [];
  for (const c of b.cards.values()) {
    if (!c.named || (c.repo ?? null) !== (repo ?? null) || !canBack(b, c)) continue;
    for (const [k, n] of Object.entries(c.named)) {
      if (check && n.check !== check) continue;
      if (n.tests.some((name) => meets(test, name))) out.push({ card: c, index: Number(k) });
    }
  }
  return out.sort((x, y) => Number(x.card.no) - Number(y.card.no) || x.index - y.index);
}

export const backingCards = (backers) => [...new Map(backers.map((x) => [x.card.id, x.card])).values()];

// the card a red probe's card stands under: what the cards it guards stand under, or the requirement it guards itself
export function probeBacking(b, probe) {
  const out = new Map();
  for (const g of b.guardedCards(probe)) {
    if (g.kind === 'requirement') {
      if (canBack(b, g)) out.set(g.id, g);
      continue;
    }
    for (const c of b.cameFrom(g)) if (canBack(b, c)) out.set(c.id, c);
  }
  return [...out.values()].sort((x, y) => Number(x.no) - Number(y.no));
}

// The tests a red run fails, and the named tests a whole run of the check no longer lists. A test counts as gone only when the target's last whole run of the check listed it
// and this run lists no fewer tests than that one did: a run cut short says nothing of the tests it never reached.
export function redTests(b, run, { repo = null } = {}) {
  if (!run?.tests?.length) return [];
  const out = [...new Set(run.tests.filter((t) => t.outcome === 'failed').map((t) => t.name))].map((name) => ({ name, outcome: 'failed' }));
  if (run.asked || !run.check) return out;
  const before = lastWholeRun(b, run, repo);
  if (!before || run.tests.length < before.tests.length) return out;
  const listed = (r, name) => r.tests.some((t) => meets(t.name, name));
  const gone = new Set();
  for (const c of b.cards.values()) {
    if (!c.named || (c.repo ?? null) !== (repo ?? null) || !canBack(b, c)) continue;
    for (const n of Object.values(c.named)) {
      if (n.check !== run.check) continue;
      for (const name of n.tests) if (!listed(run, name) && listed(before, name)) gone.add(name);
    }
  }
  return [...out, ...[...gone].map((name) => ({ name, outcome: 'missing' }))];
}

function lastWholeRun(b, run, repo) {
  let last = null;
  for (const r of b.runsOfCheck(run.check)) {
    if (r.n >= run.n || r.asked || !r.tests?.length || !b.outcomeRun(r, run.check) || (r.repo ?? null) !== (repo ?? null) || !b.onTarget(r)) continue;
    if (!last || r.n > last.n) last = r;
  }
  return last;
}

// the open card filed for a red or gone test: one per test while it is open, as a check red on the target keeps one defect. A card in Checking
// (landed, something still missing) or put away is open too: only a card that is done or dropped lets the test have a card again
export function openTestCard(b, name, repo) {
  const open = [...b.cards.values()].filter((c) => c.redTest && sameTest(c.redTest.test, name) && (c.repo ?? null) === (repo ?? null) && !['done', 'dropped'].includes(b.column(c)));
  return open.find((c) => !waitsAsFinding(b, c)) ?? open[0] ?? null;
}

// one test under the two names it goes by: the one a criterion gives it and the one a run records
export const sameTest = (a, b) => meets(a, b) || meets(b, a);

export const waitsAsFinding = (b, card) => !!card.finding && !card.accepted && b.column(card) === 'ideas';

// a red result is mended by somebody: the open defect an agent filed for it leaves the list of findings and enters Ready, with what a defect the tool files would carry
export function letHeldIn(ctx, { test, card }, common) {
  const b = ctx.board();
  const now = b.cards.get(card.id);
  const backer = test.backers?.find((x) => x.card.kind === 'requirement');
  if (!backer || !waitsAsFinding(b, now) || b.config.get('intake') === 'closed') return;
  const broken = Number.isInteger(now.breaks?.criterion) ? [] : [{ do: 'card.under', card: now.id, on: backer.card.id, criterion: backer.index + 1, quote: backer.card.criteria[backer.index].text }];
  ctx.append([
    ...broken,
    { do: 'card.edit', card: now.id, set: { tags: [...new Set([...now.tags, ...common.tags])] } },
    ...(common.priority == null ? [] : [{ do: 'card.priority', card: now.id, priority: common.priority, rank: b.minRank() - 1 }]),
    { do: 'card.accept', cards: [now.id], under: true },
  ]);
}

export function backersText(backers) {
  return backers.map((x) => `[run] ${x.index + 1} of ${x.card.kind === 'requirement' ? 'requirement' : 'card'} ${x.card.no} (${cut(x.card.title, 60)})`).join(', ');
}

// the line a check's card carries for the failed tests no requirement names
export function unnamedLine(names, measured = []) {
  if (measured.length) return `${plural(names.length, 'item')} of the scope of ${backersText(measured)} not met: ${cut(names.join('; '), 600)}`;
  return `${plural(names.length, 'failing test')} no requirement names: ${cut(names.join('; '), 600)}`;
}

// a defect under agreed requirements holds no words of its own: it names their criteria and the failed result, and reads as they do
function namingSpec(b, backers, redTest, common) {
  const by = new Map();
  for (const { card, index } of backers) by.set(card.id, [...(by.get(card.id) ?? []), index + 1]);
  const brings = [...by].map(([ref, criteria]) => ({ ref, criteria }));
  return { ...common, fallback: false, brings, redTest, breaks: brokenAt(b, brings), under: { agreed: true }, criteria: [], probe: null };
}

// what to file for each red or gone test that a criterion names: one card per test, standing under every criterion that names it, unless an open card holds it already
export function testCardSpecs(b, tests, { repo = null, check = null, target, source, from, common }) {
  return tests.map((t) => {
    const held = openTestCard(b, t.name, repo);
    if (held) return { test: t, card: held };
    const gone = t.outcome === 'missing';
    const shown = cut(t.name, 100);
    const where = check ? `${check} on ${target}` : `the CI of ${target}`;
    const links = [from].flat().filter(Boolean);
    const agreed = t.backers.filter((x) => x.card.kind === 'requirement');
    if (agreed.length) return { test: t, spec: { ...namingSpec(b, agreed, { test: t.name, check: check ?? agreed[0].card.named[agreed[0].index].check, ...(gone ? { gone } : {}) }, common), from: links } };
    return {
      test: t,
      spec: {
        ...common,
        title: gone ? `Test "${shown}" is gone from ${where}` : `Test "${shown}" fails in ${where}`,
        why: [`${source}: the test "${t.name}" ${gone ? `is no longer listed, though the last whole run of ${check} on ${target} listed it and this one lists no fewer tests` : 'failed'}`,
          `it is named on ${backersText(t.backers)}, so this card stands under ${t.backers.length > 1 ? 'them' : 'it'}`,
          'one card is filed for each red or gone test, and it is filed again only once this one is closed'].join('; '),
        criteria: check && !gone ? [`[run:${check}] the test "${t.name}" passes in ${check} on ${target}`] : [],
        probe: null, from: [...links, ...backingCards(t.backers).map((c) => String(c.no))], redTest: { test: t.name, check: check ?? null },
        namedTest: check && !gone ? { check, test: t.name } : null,
      },
    };
  });
}

// the criteria one check measures over every item of a scope: a red item of it is work they already ask for, so the check's one card stands under them
export function measuredBy(b, check, repo = null) {
  return [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.named && (c.repo ?? null) === (repo ?? null) && canBack(b, c))
    .flatMap((c) => Object.entries(c.named).filter(([, n]) => n.every && n.check === check).map(([k]) => ({ card: c, index: Number(k) })));
}

// split a red run's tests into those a criterion names, each with what names it, and those nobody names
export function sortRedTests(b, tests, { repo = null, check = null } = {}) {
  const named = [];
  const unnamed = [];
  for (const t of tests) {
    const backers = testBackers(b, t.name, { repo, check });
    if (backers.length) named.push({ ...t, backers });
    else if (t.outcome === 'failed') unnamed.push(t.name);
  }
  return { named, unnamed, measured: check && unnamed.length ? measuredBy(b, check, repo) : [] };
}

// files the card of each red or gone test a criterion names, or finds the open one that holds it
export function fileTestCards(ctx, tests, opts) {
  return testCardSpecs(ctx.board(), tests, opts).map((x) => {
    if (x.card) {
      letHeldIn(ctx, x, opts.common);
      return { test: x.test, card: x.card, filed: false };
    }
    const [res] = fileCards(ctx, [x.spec], { silent: true, titleLine: true });
    return { test: x.test, card: res.card, filed: true };
  });
}

// a check whose every failed test has a card of its own needs no card for itself; one with a test nobody names, or no failed test listed at all, keeps it
export const checkCardNeeded = (sorted) => !!sorted.unnamed.length || !sorted.named.some((t) => t.outcome === 'failed');
