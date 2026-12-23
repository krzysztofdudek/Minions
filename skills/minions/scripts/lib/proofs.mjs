// What a criterion of a requirement holds as values: whether it is met, since when, on which commit and by which results, or what broke it, and when it
// last turned either way. No reader searches past runs, landings or reverts for them. The act that takes work off the target, or takes a card back, clears
// there and then what that work proved, and only a result given after it, on a commit that holds what the criterion waits for, counts again.
import { outcomesFor, speaksFor, namedVerdict, breaksProof, itemsMet, ownOutcome } from './outcomes.mjs';
import { notRunOf } from './runs.mjs';
import { sameWords } from './rebase.mjs';
import { isNamed, namedEarlier } from './rewording.mjs';
import { keepHeld } from './shipping.mjs';
import { changeParts, newCriteria, settleRepos } from './state.mjs';

// the newest results of a check or of a command kept for a criterion they are named on later, whole runs and runs of chosen tests each
const KEPT = 20;

export function newProofs() {
  return { settings: 0, product: null, landCheck: null, recent: new Map(), tried: new Map(), tips: new Map(), waiting: new Map(), touched: new Set(), requirements: [], since: { n: 0, at: null }, changed: new Set(), parents: new Set() };
}

const workIn = (c) => !!(c.landed || c.done);

const repoOf = (b, card) => card.repoGiven ?? b.proofs.product;
const sameRepo = (b, req, x) => (x.repo ?? null) === (repoOf(b, req) ?? null);
const kept = (r) => ({ kind_: 'run', id: r.id, no: r.no, n: r.n, at: r.at, commit: r.commit, depth: r.depth, repo: r.repo, check: r.check, cmd: r.cmd, asked: r.asked, probe: r.probe, exit: r.exit, tampered: r.tampered });

// whether a run was made at code that holds a move of the target, a landing or a revert. The target only grows, so of two of its commits the one with more
// commits in it holds the other. The number of a run says when it was written, not which code it ran at: it answers only where git counted no commits.
function holds(b, move, r) {
  if (!move.commit || !r.commit || (move.repo ?? null) !== (r.repo ?? null)) return r.n > move.n;
  if (r.commit === move.commit || r.commit === move.checked) return true;
  if (move.depth != null && r.depth != null) return r.depth > move.depth;
  const at = b.targetMoves.get(r.commit);
  return at == null ? r.n > move.n : at >= move.n;
}

// a run at code the target had before the code another run was made at says nothing against that one, whichever was written first
function older(b, r, than) {
  if (!r.commit || !than.commit || r.commit === than.commit) return false;
  if (r.depth != null && than.depth != null) return r.depth < than.depth;
  const [at, other] = [r, than].map((x) => b.targetMoves.get(x.commit));
  return at != null && other != null && at < other;
}

// n: since when the criterion reads as it does; born: the landing that brought these words into force. back: the last act that took back what met it; runs:
// what a run must come after; move: what the code of a run must hold; mended: the last act that brought a returned card's work in again; taken: the cards
// whose work was taken back; returned: those of them the owner returned.
function fresh(req, c) {
  return { req: req.id, c, n: null, born: null, back: 0, runs: 0, move: null, mended: 0, taken: [], returned: [], named: null, commands: new Map(), suite: new Map(), looks: [], met: false, metAt: null, lostAt: null };
}

function forget(slot) {
  Object.assign(slot, { named: null, commands: new Map(), suite: new Map(), looks: [] });
}

function bornOf(b, said) {
  const change = said?.change ? b.changes.get(said.change) : null;
  return change?.inForce?.do === 'batch.land' ? landingOf(b, change.inForce.batch, change.inForce.n) : null;
}

function landingOf(b, id, n) {
  const batch = b.batches.get(id);
  return { n, commit: batch?.landed?.commit ?? null, checked: batch?.landed?.checked ?? null, depth: batch?.landed?.depth ?? null, repo: batch?.repo ?? null };
}

// the values of each criterion a requirement has now, found by its words; those of words that went stay beside them, since a revert can bring the words back
function slotsOf(b, req) {
  const p = req.proof ??= { criteria: null, said: null, agreed: null, now: [], aside: [] };
  if (p.criteria === req.criteria && p.said === req.said && p.agreed === req.agreed) return p.now;
  const pool = [...p.now, ...p.aside];
  const now = req.criteria.map((c, i) => {
    const at = p.now[i] && pool.includes(p.now[i]) && sameWords(p.now[i].c, c) ? pool.indexOf(p.now[i]) : pool.findIndex((x) => sameWords(x.c, c));
    const slot = at < 0 ? fresh(req, c) : pool.splice(at, 1)[0];
    const n = b.saidSince(req, i);
    slot.c = c;
    if (slot.n === null || n > slot.n) forget(slot);
    if (slot.n !== n) {
      slot.n = n;
      slot.born = bornOf(b, req.said?.[i]);
      if (slot.born && sameRepo(b, req, slot.born) && !(slot.move?.n > slot.born.n)) slot.move = slot.born;
    }
    return slot;
  });
  Object.assign(p, { criteria: req.criteria, said: req.said, agreed: req.agreed, now, aside: pool });
  return now;
}

function slotOf(b, req, c) {
  const now = slotsOf(b, req);
  const had = now.find((x) => sameWords(x.c, c)) ?? req.proof.aside.find((x) => sameWords(x.c, c));
  if (had) return had;
  const slot = fresh(req, c);
  req.proof.aside.push(slot);
  return slot;
}

// the card the owner returned that a criterion waits for: not landed again, and not dropped
const waitsFor = (b, slot) => slot.returned.map((id) => b.cards.get(id)).filter((c) => c && c.mark !== 'dropped' && !workIn(c)).at(-1) ?? null;

const madeAt = (move, r) => !!move && !!r.commit && (r.commit === move.commit || r.commit === move.checked);

// the check that lands the card which brings a criterion's text into force runs before the write that brings it in, at the very commit that landed
function counts(b, slot, r, { named = false, since = slot.n } = {}) {
  if (r.n <= slot.runs || waitsFor(b, slot)) return false;
  if (r.n <= since && !(named && madeAt(slot.born, r))) return false;
  return !slot.move || holds(b, slot.move, r);
}

// The tests a criterion names by name: a run that speaks for all of them and lists every one as passed proves it; until one does, the last such run says which
// failed, which it does not list and which it skipped. A later run that lists one failed or not at all takes the proof away until a run lists them all as passed
// again; kept is the green that run broke, and broken the run that broke it.
function takeNamed(b, x, r) {
  if (!b.outcomeRun(r, x.of.check) || !speaksFor(r, x.of)) return;
  const decided = (x.green ?? x.broken)?.run;
  if (decided && older(b, r, decided)) return;
  const run = kept(r);
  x.last = { run, outcomes: outcomesFor(r, x.of) };
  if (namedVerdict(x.last.outcomes) === 'green') {
    x.green = x.last;
    x.first ??= run;
    x.once ??= run;
    x.kept = null;
    x.broken = null;
  } else if (breaksProof(x.last.outcomes, x.of)) {
    if (x.green) x.kept = { run: x.green.run, first: x.first };
    x.green = null;
    x.first = null;
    x.broken = x.last;
  }
}

const readsNow = (b, req, x, named) => x?.tests === named.tests && x.settings === b.proofs.settings && x.repo === repoOf(b, req);
const namesOf = (b, req, named) => JSON.stringify([named.check, !!named.every, named.tests, repoOf(b, req)]);

// whether the runs these values stand on are still runs of the check as it is set now
function stillSet(b, x) {
  const chk = b.config.check(x.of.check);
  return [x.green?.run, x.broken?.run, x.last?.run, x.first, x.once].every((r) => !r || (!!chk && r.cmd === (r.asked ? chk.only : chk.cmd)));
}

// The values for these names, begun again from the results the board keeps when the names or the repository are others than they were, or a run they stand on is no
// longer one of the check as it is set.
function namedOn(b, req, was, named, takes) {
  if (readsNow(b, req, was, named)) return was.of === named ? was : Object.assign(was, { of: named });
  const key = namesOf(b, req, named);
  const mark = { of: named, tests: named.tests, settings: b.proofs.settings, repo: repoOf(b, req), key };
  if (was?.key === key && (was.settings === b.proofs.settings || stillSet(b, was))) return Object.assign(was, mark);
  const x = { ...mark, last: null, green: null, first: null, once: null, kept: null, broken: null };
  for (const r of b.proofs.recent.get(named.check) ?? []) if (sameRepo(b, req, r) && takes(r)) takeNamed(b, x, r);
  return x;
}

function namedIn(b, req, slot, index) {
  const named = index == null ? slot.named?.of : req.named?.[index];
  slot.named = named ? namedOn(b, req, slot.named, named, (r) => counts(b, slot, r, { named: true })) : null;
  return slot.named;
}

// the tests named on a criterion of a change before it is in force: the change keeps their values, and what took work back from the criterion holds for them too
function aheadOf(b, x) {
  const req = b.cards.get(x.on);
  const slot = slotOf(b, req, x.c);
  const takes = (r) => counts(b, slot, r, { since: x.named.n });
  x.proof = namedOn(b, req, x.proof, x.named, takes);
  return { req, slot, takes };
}

function takeGreen(map, key, run) {
  const x = map.get(key);
  map.set(key, { run, first: x?.first && x.first.n < run.n ? x.first : run });
}

function commandOn(b, req, slot, p) {
  if (!slot.commands.has(p.id)) {
    slot.commands.set(p.id, { run: null, first: null });
    for (const r of p.greens ?? []) if (sameRepo(b, req, r) && counts(b, slot, r)) takeGreen(slot.commands, p.id, r);
  }
  return slot.commands.get(p.id);
}

const provesWhole = (r) => r.configured && r.exit === 0 && r.expect !== 'fail';

function suiteOn(b, req, slot, check) {
  if (!slot.suite.has(check)) {
    slot.suite.set(check, { run: null, first: null });
    for (const r of b.proofs.recent.get(check) ?? []) if (provesWhole(r) && sameRepo(b, req, r) && counts(b, slot, r)) takeGreen(slot.suite, check, kept(r));
  }
  return slot.suite.get(check);
}

const provenByWhole = (b, req, index) => !!req.agreed && !req.agreed.ownTests && !b.testsOf(req, index).length;

function takeCheck(b, r) {
  const { landCheck, touched } = b.proofs;
  const whole = provesWhole(r);
  for (const req of b.proofs.requirements) {
    if (!sameRepo(b, req, r)) continue;
    const slots = slotsOf(b, req);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const named = req.named?.[i];
      if (slot.c.by !== 'run' || (named ? named.check !== r.check : !whole || (slot.c.check || landCheck) !== r.check || !provenByWhole(b, req, i))) continue;
      const was = slot.met;
      if (named) {
        if (!counts(b, slot, r, { named: true })) continue;
        const x = namedIn(b, req, slot, i);
        takeNamed(b, x, r);
        if (was !== !!x.green) touched.add(req.id);
      } else {
        suiteOn(b, req, slot, r.check);
        if (counts(b, slot, r)) takeGreen(slot.suite, r.check, kept(r));
        if (!was) touched.add(req.id);
      }
    }
    for (const slot of req.proof.aside) if (slot.named?.of.check === r.check && counts(b, slot, r, { named: true })) takeNamed(b, namedIn(b, req, slot), r);
  }
  for (const id of b.travelling) {
    for (const x of b.changes.get(id)?.ahead ?? []) {
      if (x.named.check !== r.check || !b.cards.has(x.on)) continue;
      const { req, takes } = aheadOf(b, x);
      if (sameRepo(b, req, r) && takes(r)) takeNamed(b, x.proof, r);
    }
  }
  const list = [...(b.proofs.recent.get(r.check) ?? []), r];
  const alike = list.filter((x) => !!x.asked === !!r.asked);
  b.proofs.recent.set(r.check, alike.length > KEPT ? list.filter((x) => x !== alike[0]) : list);
}

function takeCommand(b, r) {
  const p = b.probes.get(r.probe);
  if (!p) return;
  const run = kept(r);
  const green = r.exit === 0 && !r.tampered;
  const req = b.cards.get(p.card);
  const slot = req?.kind === 'requirement' && p.criterion != null ? slotsOf(b, req)[p.criterion] : null;
  if (slot && green) {
    commandOn(b, req, slot, p);
    if (sameRepo(b, req, r) && counts(b, slot, r)) takeGreen(slot.commands, p.id, run);
  }
  if (!notRunOf(r) && !(p.last && older(b, r, p.last))) p.last = run;
  if (slot && (!green || !slot.met)) b.proofs.touched.add(req.id);
  if (!green) return;
  (p.greens ??= []).push(run);
  if (p.greens.length > KEPT) p.greens.shift();
}

function takeOnTarget(b, r) {
  if (r.probe) takeCommand(b, r);
  else if (!r.tampered && (r.tests?.length || ownOutcome(r))) takeCheck(b, r);
}

// a run at a commit a landing is about to make counts once the target holds that commit
function arrive(b, r) {
  if (r.state !== 'done' || r.dirty) return;
  if (b.onTarget(r)) return takeOnTarget(b, r);
  if (r.where !== 'landing' || !r.commit) return;
  for (const id of r.batch ? [r.batch] : r.group ?? []) {
    const had = b.proofs.tried.get(id);
    b.proofs.tried.set(id, had?.commit === r.commit ? { ...had, runs: [...had.runs, r] } : { commit: r.commit, runs: [r] });
  }
}

function takeTried(b, id) {
  const now = (b.proofs.tried.get(id)?.runs ?? []).filter((r) => b.onTarget(r));
  b.proofs.tried.delete(id);
  // one run checks a group of batches, and each of them records its own landing
  for (const x of now.length ? b.proofs.tried.values() : []) x.runs = x.runs.filter((r) => !now.includes(r));
  for (const r of now) takeOnTarget(b, r);
}

function landed(b, e) {
  const batch = b.batches.get(e.batch);
  if (!batch) return;
  if (e.commit) b.proofs.tips.set(batch.repo ?? null, e.commit);
  for (const id of batch.active) mend(b, id, landingOf(b, batch.id, e.n));
  takeTried(b, batch.id);
}

function moveTo(b, slot, move) {
  if (move?.commit && sameRepo(b, b.cards.get(slot.req), move)) slot.move = move;
  else if (move) slot.runs = Math.max(slot.runs, move.n);
}

// a card the owner returned has its work in again: what was given before that was at the work he returned
function mend(b, id, move) {
  for (const slot of b.proofs.waiting.get(id) ?? []) {
    if (b.cards.get(id)?.mark === 'dropped') continue;
    forget(slot);
    slot.mended = move.n;
    moveTo(b, slot, move);
    b.proofs.touched.add(slot.req);
  }
}

function clear(b, slot, n) {
  forget(slot);
  slot.back = n;
  slot.runs = Math.max(slot.runs, n);
  b.proofs.touched.add(slot.req);
}

// the requirements that carry a criterion of these words on, once a change retired the one that had it
function carriers(b, req, c, seen = new Set()) {
  if (!req || seen.has(req.id)) return [];
  seen.add(req.id);
  const into = (req.retired?.into ?? []).map((id) => b.cards.get(id)).filter((x) => x?.criteria.some((y) => sameWords(y, c)));
  return [req, ...into.flatMap((x) => carriers(b, x, c, seen))];
}

// the criteria a card brings the code to. One with words of its own names none, so it stands for those of the change it builds, else for all of its requirement's.
function broughtBy(b, card) {
  if (card.brings) return (card.whence ?? []).flatMap((x, i) => (x?.ref ? carriers(b, b.cards.get(x.ref), card.criteria[i]).map((req) => ({ req, c: card.criteria[i] })) : []));
  return b.requirementsOf(card).flatMap((req) => {
    const ch = b.travellingOn(req).find((x) => x.cards.includes(card.id));
    const list = ch ? newCriteria(b, ch).filter((x) => x.req.id === req.id).map((x) => x.c) : req.criteria;
    return list.flatMap((c) => carriers(b, req, c).map((r) => ({ req: r, c })));
  });
}

function waitOn(b, slot, id) {
  slot.returned = [...slot.returned.filter((x) => x !== id), id];
  const list = b.proofs.waiting.get(id) ?? [];
  if (!list.includes(slot)) b.proofs.waiting.set(id, [...list, slot]);
}

// Work of a card is taken back: it clears what proved the criteria the card brought the code to, also those of a change not in force yet
export function takeProofBack(b, card, e, { returned = false, move = null } = {}) {
  for (const { req, c } of broughtBy(b, card)) {
    const slot = slotOf(b, req, c);
    clear(b, slot, e.n);
    moveTo(b, slot, move);
    slot.taken = [...slot.taken.filter((id) => id !== card.id), card.id];
    if (returned || slot.returned.includes(card.id)) waitOn(b, slot, card.id);
    for (const id of b.travelling) for (const x of b.changes.get(id)?.ahead ?? []) if (x.on === req.id && sameWords(x.c, c)) x.proof = null;
  }
}

// the owner takes back a requirement as a whole
export function returnProof(b, req, e) {
  for (const slot of slotsOf(b, req)) clear(b, slot, e.n);
}

// a criterion that a requirement takes over word for word waits there for the same returned card, and at the same code
export function carryProof(b, from, to, c) {
  const a = slotOf(b, from, c);
  const z = slotOf(b, to, c);
  for (const k of ['back', 'runs', 'mended']) z[k] = Math.max(z[k], a[k]);
  if (a.move && !(z.move?.n > a.move.n)) z.move = a.move;
  z.taken = [...new Set([...z.taken, ...a.taken])];
  for (const id of a.returned) waitOn(b, z, id);
  if (!z.metAt && !z.lostAt) Object.assign(z, { met: a.met, metAt: a.metAt, lostAt: a.lostAt });
  b.proofs.touched.add(to.id);
}

// a verdict is kept with the batches it judged and with the cards it was asked to look at
function keepVerdict(b, e) {
  const r = b.reviews.get(e.review);
  if (!r) return;
  const v = { kind_: 'review', id: r.id, no: r.no, kind: r.kind, batch: r.batch, reviewer: r.reviewer, n: r.n, tip: b.proofs.tips.get(r.repo ?? null) ?? null, verdict: { verdict: r.verdict.verdict, n: r.verdict.n, at: r.verdict.at, findings: r.verdict.findings.filter((f) => f.confirmed) } };
  const put = (list) => [...list.filter((x) => x.id !== v.id), v].sort((x, y) => x.n - y.n);
  for (const id of r.kind === 'batch' ? [r.batch] : r.covered) {
    const batch = b.batches.get(id);
    if (batch) batch.verdicts = put(batch.verdicts);
  }
  for (const id of r.looks) {
    const card = b.cards.get(id);
    if (card) card.verdicts = put(card.verdicts);
  }
}

// The looks at a finished card meet the [see] criteria it names, each given to the words the criterion has now. A look given before the card's work was in counts from
// the moment that work went in, but not on a card whose earlier work was taken back: there only the review of the batch that landed it again saw the new work before.
function gather(b, card) {
  if (!card.brings || !card.whence || !workIn(card) || card.mark === 'dropped') return;
  const inAt = card.landed ?? card.done;
  let given = null;
  card.whence.forEach((x, k) => {
    const at = x?.ref && card.criteria[k]?.by === 'see' ? b.leafAt(card, k) : null;
    if (!at) return;
    const slot = slotsOf(b, at.req)[at.index];
    const said = at.req.said?.[at.index] ?? null;
    const brought = said?.change ? b.changes.get(said.change) : null;
    const since = Math.max(card.said?.[k]?.n ?? 0, slot.back, brought?.cards.includes(card.id) ? 0 : slot.n);
    given ??= b.looksGiven(card);
    const looks = given.flatMap((y) => {
      const n = Math.max(y.n, inAt.n);
      const sawIt = !slot.taken.includes(card.id) || (y.review ? y.of === card.landed?.batch || y.opened > inAt.n : y.n > inAt.n);
      return y.n > since && n >= slot.mended && sawIt ? [{ ...y, n, tip: y.n < inAt.n ? b.proofs.tips.get(repoOf(b, at.req) ?? null) ?? null : y.tip, card: card.id }] : [];
    });
    slot.looks = [...slot.looks.filter((y) => y.card !== card.id), ...looks];
  });
}

function looksOn(b, req, slot) {
  const after = Math.max(slot.n, slot.back, slot.mended);
  const all = [...req.sees.filter((x) => x.n > after), ...slot.looks.filter((x) => {
    const card = b.cards.get(x.card);
    return card && card.mark !== 'dropped' && workIn(card) && !x.waits.some((id) => !b.isDone(b.cards.get(id)));
  })];
  if (!all.length) return all;
  const builders = b.buildersOf(req);
  return all.filter((x) => !builders.includes(x.by)).sort((x, y) => x.n - y.n);
}

const lastOf = (list) => list.filter(Boolean).sort((x, y) => x.n - y.n).at(-1) ?? null;

// a criterion with tests by command is proven when each of them is green on the target
function commandsProof(b, req, slot, tests) {
  const runs = tests.map((p) => ({ probe: p, ...commandOn(b, req, slot, p) }));
  const ok = runs.every((x) => x.run);
  const first = ok ? lastOf(runs.map((x) => x.first)) : null;
  return { ok, run: ok ? lastOf(runs.map((x) => x.run)) : null, first, once: first, runs };
}

// a criterion with named tests and tests by command needs both proven
function ownTestsProof(b, req, slot, index, tests) {
  const x = namedIn(b, req, slot, index);
  const shown = x.green ?? x.last;
  const named = { check: x.of.check, tests: x.of.tests, ...(x.of.every ? { every: true } : {}), ...(x.of.why ? { why: x.of.why } : {}), run: shown?.run ?? null, outcomes: shown?.outcomes ?? null, verdict: namedVerdict(shown?.outcomes ?? null), ok: !!x.green, first: x.first, once: x.once, kept: x.green ? null : x.kept, broken: x.green ? null : x.broken };
  const byCmd = tests.length ? commandsProof(b, req, slot, tests) : null;
  const parts = [named, byCmd].filter(Boolean);
  const ok = parts.every((y) => y.ok);
  return { ok, run: ok ? lastOf(parts.map((y) => y.run)) : named.run, first: ok ? lastOf(parts.map((y) => y.first)) : null, once: parts.every((y) => y.once) ? lastOf(parts.map((y) => y.once)) : null, runs: byCmd?.runs ?? [], named };
}

function proven(b, req, slot, index) {
  const { c } = slot;
  const at = { c, index };
  if (c.by === 'run') {
    const check = c.check || b.proofs.landCheck;
    const tests = b.testsOf(req, index);
    const named = req.named?.[index];
    if (named) return { ...at, check: named.check, tests, ...ownTestsProof(b, req, slot, index, tests) };
    if (tests.length) return { ...at, check, tests, ...commandsProof(b, req, slot, tests) };
    const earlier = namedEarlier(b, req, index);
    if (isNamed(earlier)) return { ...at, ok: false, run: null, check, tests, first: null, untested: true, earlier };
    if (!provenByWhole(b, req, index)) return { ...at, ok: false, run: null, check, tests, first: null, untested: true };
    const { run, first } = suiteOn(b, req, slot, check);
    return { ...at, ok: !!run, run, check, first, once: first, tests: [], untested: true, suite: true };
  }
  if (c.by === 'see') {
    const all = looksOn(b, req, slot);
    return { ...at, ok: all.length > 0, see: all.at(-1) ?? null, first: all[0] ?? null, once: all[0] ?? null };
  }
  const after = Math.max(req.agreed?.act ?? req.agreed?.n ?? 0, slot.back, slot.mended);
  const tick = [req.tickWhen?.[index], req.tickWhen?.all].filter((t) => t && t.n > after).sort((x, y) => x.n - y.n)[0] ?? null;
  return { ...at, ok: Math.max(req.tickN?.[index] ?? 0, req.tickN?.all ?? 0) > after, first: tick, once: tick };
}

// the proof of a requirement's own criteria on the target, read from what each of them holds
export function proofOf(b, req) {
  if (req.kind !== 'requirement') return { items: [], ok: false };
  const items = slotsOf(b, req).map((slot, i) => {
    const x = proven(b, req, slot, i);
    const held = waitsFor(b, slot);
    if (!held) return x;
    return { ...x, ok: false, first: null, once: null, held, ...(x.named ? { named: { ...x.named, kept: null } } : {}) };
  });
  return { items, ok: items.length > 0 && items.every((x) => x.ok) };
}

const redNow = (b, req, x) => (x.tests ?? []).some((p) => p.last && sameRepo(b, req, p.last) && (p.last.exit !== 0 || !!p.last.tampered));

// Each criterion met or not. metAt is the moment it last came to be met and lostAt the moment it last stopped being met, with the act that did it; both stay
// when the card that met it is dropped or its landing reverted. since is the first proof of the stretch in which it is met now.
export function metOf(b, req) {
  const slots = req.kind === 'requirement' ? slotsOf(b, req) : [];
  return proofOf(b, req).items.map((x) => ({ index: x.index, c: x.c, met: !!x.ok && !redNow(b, req, x), items: itemsMet(x.named), since: x.first ?? null, metAt: slots[x.index].metAt, lostAt: slots[x.index].lostAt }));
}

export function provenAhead(b, ch, { req, part, c }) {
  if (part.what === 'new') return !!b.criteriaMet(req).find((x) => sameWords(x.c, c))?.met;
  const x = ch.ahead.find((y) => y.on === req.id && sameWords(y.c, c));
  if (!x) return false;
  const { slot } = aheadOf(b, x);
  return !!x.proof.green && !waitsFor(b, slot);
}

const actOf = (b, e) => ({ n: e.n, at: e.at, do: e.do, by: e.by, ...Object.fromEntries(['card', 'cards', 'batch', 'run', 'review', 'change'].filter((k) => e[k] != null).map((k) => [k, e[k]])), ...(e.do === 'run' ? { run: e.id } : {}) });

function turnMarks(b, req, e) {
  const slots = slotsOf(b, req);
  for (const x of metOf(b, req)) {
    const slot = slots[x.index];
    if (x.met && !slot.met) slot.metAt = { ...actOf(b, e), commit: x.since?.commit ?? x.since?.tip ?? null };
    if (!x.met && slot.met) slot.lostAt = actOf(b, e);
    slot.met = x.met;
  }
}

// a returned card that is dropped holds its criteria no longer, and a proof given after that counts; opened again, it holds them again
function marked(b, e) {
  for (const id of e.cards ?? []) {
    const card = b.cards.get(id);
    if (!card || workIn(card)) continue;
    for (const slot of b.proofs.waiting.get(id) ?? []) clear(b, slot, e.n);
  }
}

// the history of the target written anew: the same commits under other names
function renamed(b, e) {
  const map = e.map && typeof e.map === 'object' ? e.map : {};
  const to = (c) => map[c] ?? c;
  const move = (m) => (m && (m.repo ?? null) === (e.repo ?? null) ? { ...m, commit: to(m.commit), checked: to(m.checked) } : m);
  for (const [was, now] of Object.entries(map)) if (b.targetMoves.has(was)) b.targetMoves.set(now, b.targetMoves.get(was));
  const tip = b.proofs.tips.get(e.repo ?? null);
  if (tip) b.proofs.tips.set(e.repo ?? null, to(tip));
  for (const req of b.proofs.requirements) for (const slot of [...slotsOf(b, req), ...req.proof.aside]) Object.assign(slot, { move: move(slot.move), born: move(slot.born) });
}

const TAKE = {
  run: (b, e) => arrive(b, b.runs.get(e.id)),
  'run.end': (b, e) => b.runs.has(e.run) && arrive(b, b.runs.get(e.run)),
  'batch.land': landed,
  'batch.revert': (b, e) => takeTried(b, e.batch),
  'card.done': (b, e) => (e.cards ?? []).forEach((id) => mend(b, id, { n: e.n, commit: null })),
  'card.mark': marked,
  'review.verdict': keepVerdict,
  'history.rewrite': renamed,
  config(b, e) {
    if (!/^(checks\.|land\.|product$)/.test(String(e.key))) return;
    b.proofs.product = b.config.get('product') ?? null;
    b.proofs.landCheck = b.landCheckName();
    b.proofs.settings++;
    for (const req of b.proofs.requirements) b.proofs.touched.add(req.id);
  },
  'probe.add': relabelled,
  'probe.attach': relabelled,
};

// a run made before its command was kept on a card is a run of that command
function relabelled(b, e) {
  const r = e.green ? b.runs.get(e.green) : null;
  if (r?.probe === (e.probe ?? e.id)) arrive(b, r);
}

// the writes of cards after which a criterion they name may read otherwise
const CARDS = new Set(['card.add', 'card.edit', 'card.accept', 'card.agree', 'card.demote', 'card.mark', 'card.done', 'card.see', 'card.return', 'tick', 'probe.add', 'probe.retire', 'probe.unretire', 'criterion.tests', 'batch.open', 'batch.join', 'batch.cancel', 'batch.takeover', 'batch.land', 'batch.revert', 'review.verdict']);

function cardsOf(b, e) {
  const ids = [e.card, ...(Array.isArray(e.cards) ? e.cards : []), ...(Array.isArray(e.renames) ? e.renames : []).map((r) => r.card), b.probes.get(e.probe)?.card];
  if (e.do === 'card.add') ids.push(e.id);
  const r = e.do === 'review.verdict' ? b.reviews.get(e.review) : null;
  for (const id of r ? [r.batch, ...r.covered] : [e.batch]) ids.push(...(b.batches.get(id)?.cards ?? []));
  if (r) ids.push(...r.looks);
  return b.cardsOf([...new Set(ids.filter(Boolean))]);
}

// what the product did under each requirement up to a write that moves the target, or at a release
export function holdNow(b, e, release = null) {
  const p = b.proofs;
  const reqs = release || p.changed === null ? p.requirements : [...p.changed].map((id) => b.cards.get(id));
  if (reqs.length) {
    settleRepos(b);
    b.settled(() => keepHeld(b, reqs, release ? e : p.since, release));
  }
  p.changed = new Set();
  // what is written after a release is no part of it
  p.since = { n: release ? e.n + 1 : e.n, at: e.at };
}

// the writes that change what requirements far from the one they name do
const FAR = /^(prune|source|quote|change\.apply)/;

function changedText(b, e) {
  const p = b.proofs;
  const card = e.do === 'card.add' ? b.cards.get(e.id) : e.do === 'card.edit' ? b.cards.get(e.card) : null;
  if (card?.kind === 'requirement') for (const id of card.from_cards) p.parents.add(id);
  const moved = card?.kind === 'requirement' && e.do === 'card.edit' && !!e.set?.from_cards;
  if (FAR.test(e.do) || moved || [...p.touched].some((id) => p.parents.has(id) && b.cards.get(id).textN === e.n)) p.changed = null;
  if (p.changed) for (const id of p.touched) p.changed.add(id);
  if (p.changed && card?.kind === 'requirement') for (const id of card.from_cards) if (b.cards.get(id)?.kind === 'requirement') p.changed.add(id);
}

function touch(b, card) {
  if (card.kind === 'requirement') return b.proofs.touched.add(card.id);
  gather(b, card);
  for (const x of card.brings ?? []) if (b.cards.get(x.ref)?.kind === 'requirement') b.proofs.touched.add(x.ref);
  for (const id of card.from_cards) if (b.cards.get(id)?.kind === 'requirement') b.proofs.touched.add(id);
  return null;
}

export function keepProofs(b, e) {
  if ((e.do === 'card.add' ? e.kind : e.do === 'card.edit' && e.set?.kind) && b.cards.has(e.card ?? e.id)) {
    const card = b.cards.get(e.card ?? e.id);
    b.proofs.requirements = [...b.proofs.requirements.filter((x) => x !== card), ...(card.kind === 'requirement' ? [card] : [])];
  }
  TAKE[e.do]?.(b, e);
  if (CARDS.has(e.do)) for (const card of cardsOf(b, e)) touch(b, card);
}

// after a change came into force or went out of it
export function turnedProofs(b) {
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    for (const p of changeParts(ch)) if (b.cards.get(p.on)?.kind === 'requirement') b.proofs.touched.add(p.on);
    for (const card of b.cardsOf(ch.cards)) touch(b, card);
  }
}

export function settleProofs(b, e) {
  changedText(b, e);
  if (!b.proofs.touched.size) return;
  const ids = [...b.proofs.touched];
  b.proofs.touched.clear();
  for (const id of ids) turnMarks(b, b.cards.get(id), e);
}
