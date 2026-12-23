// What a criterion of a requirement holds as values: whether it is met, since when, on which commit and by which results, or what broke it, and when it
// last turned either way. No reader searches past runs, landings or reverts for them. A result belongs to the tests it is of and to the command that gave it: what the last runs on the target
// said of them is kept whoever names them, and a criterion reads it there, so tests named elsewhere for a time are heard all the same. What a criterion holds
// itself is which results count for it: the act that takes work off the target, or takes a card back, says there and then that only a result given after it, on
// a commit that holds what the criterion waits for, counts again.
import { quotedAt } from './breaks.mjs';
import { allPassed, outcomesByName, outcomesFor, speaksFor, namedVerdict, breaksProof, itemsMet, ownOutcome, namedOutcomes, coversNames } from './outcomes.mjs';
import { notRunOf } from './runs.mjs';
import { sameWords } from './rebase.mjs';
import { isNamed, namedEarlier } from './rewording.mjs';
import { hold, keepHeld } from './shipping.mjs';
import { keepUnproven } from './gaps.mjs';
import { changeParts, namesCriterion, newCriteria } from './state.mjs';

// the newest results of a check or of a command kept for a criterion they are named on later, whole runs and runs of chosen tests each
const KEPT = 20;

export function newProofs() {
  return { landCheck: null, counted: null, last: new Map(), recent: new Map(), tests: new Map(), whole: new Map(), reverts: new Map(), tried: new Map(), tips: new Map(), waiting: new Map(), touched: new Set(), asks: new Set(), defects: new Map(), requirements: [], changed: new Set(), far: new Set(), parents: new Set(), hears: new Map(), repos: new Set() };
}

const workIn = (c) => !!(c.landed || c.done);
// a requirement somebody still works to: what a dropped one holds rests until it is brought back, and an ended card is asked nothing more
const stands = (req) => req.kind === 'requirement' && req.mark !== 'dropped';

const sameRepo = (b, req, x) => b.sameRepo(req.repoGiven, x.repo);

// whether a run was made at code that holds a move of the target, a landing or a revert. The target only grows, so of two of its commits the one with more
// commits in it holds the other. The number of a run says when it was written, not which code it ran at: it answers only where git counted no commits.
function holds(b, move, r) {
  if (!move.commit || !r.commit || !b.sameRepo(move.repo, r.repo)) return r.n > move.n;
  if (r.commit === move.commit || r.commit === move.checked) return true;
  if (r.lacks && r.lacks === move.commit) return false;
  if (move.depth != null && r.depth != null) return r.depth > move.depth;
  const at = b.targetMoves.get(r.commit);
  return at == null ? r.n > move.n : at >= move.n;
}

// How the code of two runs stands on the target: below 0 when the first is the older, 0 when neither is known to be. Code that lacks a revert the board knew of
// is behind the target, however many commits of its own it has.
function codeOrder(b, r, than) {
  if (!r.commit || !than.commit || r.commit === than.commit) return 0;
  if (!r.lacks !== !than.lacks) return r.lacks ? -1 : 1;
  if (r.depth != null && than.depth != null) return r.depth - than.depth;
  const at = b.targetMoves.get(r.commit);
  const other = at == null ? null : b.targetMoves.get(than.commit);
  return other == null ? 0 : at - other;
}

// a run at older code says nothing against another, whichever was written first, nor does one written before it at the same code
function behind(b, r, than) {
  const by = codeOrder(b, r, than);
  return by < 0 || (by === 0 && r.n < than.n);
}

// n: since when the criterion reads as it does; born: the landing that brought these words into force. back: the last act that took back what met it; runs:
// what a run must come after; move: what the code of a run must hold; mended: the last act that brought a returned card's work in again; taken: the cards
// whose work was taken back; returned: those of them the owner returned; judged: the last landing that repaired a fault a person judges, so nothing said before it
// counts; repairs: the defects that did, whose ticks count here too; marks: the first result that counted, for each tests it named, when the tests themselves
// were proven before that.
function fresh(req, c) {
  return { req: req.id, c, n: null, born: null, back: 0, runs: 0, move: null, mended: 0, taken: [], returned: [], judged: 0, repairs: [], marks: new Map(), looks: [], ok: false, met: false, metAt: null, lostAt: null };
}

function forget(slot) {
  Object.assign(slot, { marks: new Map(), looks: [] });
}

function bornOf(b, said) {
  const change = said?.change ? b.changes.get(said.change) : null;
  return change?.inForce?.do === 'batch.land' ? landingOf(b, change.inForce.batch, change.inForce.n) : null;
}

function landingOf(b, id, n) {
  const batch = b.batches.get(id);
  return Object.freeze({ n, commit: batch?.landed?.commit ?? null, checked: batch?.landed?.checked ?? null, depth: batch?.landed?.depth ?? null, repo: batch?.repo ?? null });
}

// the values of each criterion a requirement has now, found by its words; those of words that went stay beside them, since a revert can bring the words back
function slotsOf(b, req) {
  const p = req.standing ??= { criteria: null, said: null, agreed: null, now: [], aside: [] };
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
  const had = now.find((x) => sameWords(x.c, c)) ?? req.standing.aside.find((x) => sameWords(x.c, c));
  if (had) return had;
  const slot = fresh(req, c);
  req.standing.aside.push(slot);
  return slot;
}

// the card the owner returned that a criterion waits for: not landed again, and not dropped
const waitsFor = (b, slot) => slot.returned.map((id) => b.cards.get(id)).filter((c) => c && c.mark !== 'dropped' && !workIn(c)).at(-1) ?? null;

const madeAt = (move, r) => !!move && !!r.commit && (r.commit === move.commit || r.commit === move.checked);

// the check that lands the card which brings a criterion's text into force runs before the write that brings it in, at the very commit that landed
function counts(b, slot, r, { named = false, since = slot.n } = {}) {
  if (r.n <= slot.runs) return false;
  if (r.n <= since && !(named && madeAt(slot.born, r))) return false;
  return !slot.move || holds(b, slot.move, r);
}

// What the runs on the target said of tests named together: a run that speaks for all of them and lists every one as passed proves them; until one does, the last
// such run says which failed, which it does not list and which it skipped. A later run that lists one failed or not at all takes the proof away until a run lists
// them all as passed again; kept is the green that run broke, and broken the run that broke it. Gives whether they turned, or fail now and did not before.
function takeNamed(b, x, r, byName) {
  if (r.cmd !== (r.asked ? x.only : x.cmd) || !speaksFor(r, x)) return false;
  const against = (x.green ?? x.broken ?? x.last)?.run;
  if (against && behind(b, r, against)) return false;
  const was = x.green;
  const failed = !!x.broken;
  // most runs say again what the one before them said
  if (was && !x.every && allPassed(r, x.tests, byName)) {
    x.last = { run: r, outcomes: was.outcomes };
    x.green = x.last;
    return false;
  }
  x.last = { run: r, outcomes: outcomesFor(r, x, byName) };
  if (namedVerdict(x.last.outcomes) === 'green') {
    x.green = x.last;
    x.first ??= r;
    x.once ??= r;
    x.kept = null;
    x.broken = null;
  } else if (breaksProof(x.last.outcomes, x)) {
    if (x.green) x.kept = { run: x.green.run, first: x.first };
    x.green = null;
    x.first = null;
    x.broken = x.last;
  }
  return !was !== !x.green || failed !== !!x.broken;
}

const commandsOf = ({ cmd = null, only = null }) => `${cmd}\0${only}`;

const listed = new WeakMap();
function listOf(named) {
  if (named.every) return 'every';
  if (!listed.has(named.tests)) listed.set(named.tests, JSON.stringify(named.tests));
  return listed.get(named.tests);
}

const within = (map, key) => map.get(key) ?? map.set(key, new Map()).get(key);

// The values of the tests a criterion names, of the check as it is set now: what they said under its command before is kept beside it, and is read again when that
// command is put back. Tests first named together now, or first asked for under these commands, begin with the results the board keeps.
function valuesOf(b, req, named) {
  const { tests, recent } = b.proofs;
  const { cmd = null, only = null } = b.config.check(named.check) ?? {};
  const list = listOf(named);
  const known = within(within(within(tests, named.check), b.repoKey(req.repoGiven)), commandsOf({ cmd, only }));
  const had = known.get(list);
  if (had) return had;
  const x = { key: `${named.check}\0${cmd}\0${only}\0${list}`, check: named.check, cmd, only, own: named.tests.includes(named.check), tests: Object.freeze([...named.tests]), every: !!named.every, last: null, green: null, first: null, once: null, kept: null, broken: null };
  known.set(list, x);
  for (const r of recent.get(named.check) ?? []) if (b.sameRepo(r.repo, req.repoGiven)) takeNamed(b, x, r);
  return x;
}

export const resultsKept = (b, req, named) => b.proofs.tests.get(named.check)?.get(b.repoKey(req.repoGiven))?.get(commandsOf(b.config.check(named.check) ?? {}))?.get(listOf(named)) ?? null;

// the results of the tests that a criterion names now, or that a change on its way names
export function resultsNamed(b) {
  const named = b.proofs.requirements.filter(stands).flatMap((req) => Object.values(req.named ?? {}).map((x) => [req, x]));
  const ahead = [...b.travelling].flatMap((id) => b.changes.get(id).ahead.map((x) => [b.cards.get(x.on), x.named]));
  return new Set([...named, ...ahead].map(([req, x]) => resultsKept(b, req, x)).filter(Boolean));
}

// the first result that counts for a criterion in a stretch of green ones: the first of the stretch, or the first after what the criterion counts from, which
// for tests it names only now is the oldest of those the board keeps
function firstOf(slot, key, first, oldest, ok) {
  const mark = slot.marks.get(key) ?? {};
  if (ok(first)) mark.first = first;
  else if (!(mark.first?.n >= first.n)) mark.first = oldest();
  mark.once ??= mark.first;
  slot.marks.set(key, mark);
  return mark;
}

// what the tests a criterion names say of it: their values, as far as they count for it
function namedFor(b, req, slot, named) {
  const x = valuesOf(b, req, named);
  const ok = (r) => counts(b, slot, r, { named: true });
  const at = (y) => (y && ok(y.run) ? y : null);
  const green = at(x.green);
  const oldest = () => {
    const passed = (r) => r.n >= x.first.n && sameRepo(b, req, r) && ok(r) && r.cmd === (r.asked ? x.only : x.cmd) && speaksFor(r, x) && namedVerdict(outcomesFor(r, x)) === 'green';
    const r = (b.proofs.recent.get(x.check) ?? []).filter(passed).sort((y, z) => y.n - z.n)[0];
    return r ?? green.run;
  };
  const mark = green ? firstOf(slot, x.key, x.first, oldest, ok) : slot.marks.get(x.key);
  const keeps = green ? null : at(x.kept);
  return {
    green, last: at(x.last), first: mark && green ? mark.first : null, once: (x.once && ok(x.once) ? x.once : mark?.once) ?? null, broken: green ? null : at(x.broken),
    kept: keeps && { run: keeps.run, first: ok(keeps.first) ? keeps.first : mark?.first ?? keeps.run },
  };
}

// the last green run once this one is known, and the first there was
function greenAfter(b, x, r) {
  if (!x) return { green: r, first: r };
  if (!behind(b, r, x.green)) x.green = r;
  return x;
}

const provesWhole = (r) => r.configured && r.exit === 0 && r.expect !== 'fail';
const provenByWhole = (b, req, index) => !!req.agreed && !req.agreed.ownTests && !b.testsOf(req, index).length;
const wholeKey = (b, repo, check) => `${b.repoKey(repo)}\0${check}`;

// the last green run of a command, or of a whole check, and the first, as far as they count for a criterion
function greenFor(b, slot, key, x) {
  const ok = (r) => counts(b, slot, r);
  if (!x?.green || !ok(x.green)) return { run: null, first: null };
  return { run: x.green, first: firstOf(slot, key, x.first, () => x.green, ok).first };
}

// the requirements that name one of these lists of tests of a check now
function namingNow(b, check, turned) {
  const lists = new Set([...turned].map(listOf));
  return b.proofs.requirements.filter((req) => Object.values(req.named ?? {}).some((x) => x.check === check && lists.has(listOf(x))));
}

function takeCheck(b, r) {
  const { landCheck, touched, tests, whole, recent } = b.proofs;
  // a run that lists no result speaks for the check's own name alone
  const listing = !!r.tests?.length;
  const repo = b.repoKey(r.repo);
  const turned = new Set();
  const heard = [...tests.get(r.check)?.get(repo)?.values() ?? []].flatMap((lists) => [...lists.values()].filter((x) => listing || x.own));
  // a run lists hundreds of results, and the criteria name a few of them
  const byName = heard.length ? outcomesByName(r.tests ?? [], new Set(heard.flatMap((x) => x.tests))) : null;
  for (const x of heard) if (takeNamed(b, x, r, byName)) turned.add(x);
  const last = b.proofs.last.get(wholeKey(b, repo, r.check));
  if (r.configured && !(last && behind(b, r, last))) b.proofs.last.set(wholeKey(b, repo, r.check), r);
  const proves = provesWhole(r);
  if (proves) whole.set(wholeKey(b, repo, r.check), greenAfter(b, whole.get(wholeKey(b, repo, r.check)), r));
  const list = recent.get(r.check) ?? recent.set(r.check, []).get(r.check);
  list.push(r);
  if (list.length > KEPT) {
    const alike = list.filter((x) => !!x.asked === !!r.asked);
    if (alike.length > KEPT) list.splice(list.indexOf(alike[0]), 1);
  }
  // a criterion turns with its tests, or with the first of their results that counts for it
  for (const id of new Set([...b.proofs.hears.get(r.check) ?? [], ...(turned.size ? namingNow(b, r.check, turned) : []).map((req) => req.id)])) {
    const req = b.cards.get(id);
    if (!sameRepo(b, req, r)) continue;
    const slots = slotsOf(b, req);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const named = req.named?.[i];
      if (slot.c.by !== 'run' || (named ? named.check !== r.check || !(listing || named.tests.includes(r.check)) : !proves || (slot.c.check || landCheck) !== r.check || !provenByWhole(b, req, i))) continue;
      const x = named ? valuesOf(b, req, named) : null;
      if (x ? turned.has(x) || (!slot.met && x.green?.run === r) : !slot.met) touched.add(req.id);
    }
  }
}

function takeCommand(b, r) {
  const p = b.probes.get(r.probe);
  if (!p) return;
  const green = r.exit === 0;
  const req = b.cards.get(p.card);
  const slot = req?.kind === 'requirement' && p.criterion != null ? slotsOf(b, req)[p.criterion] : null;
  if (!notRunOf(r) && !(p.last && behind(b, r, p.last))) p.last = r;
  if (green) p.greens = greenAfter(b, p.greens, r);
  if (slot && (!green || !slot.met)) b.proofs.touched.add(req.id);
}

function takeOnTarget(b, r) {
  if (r.probe) takeCommand(b, r);
  else takeCheck(b, r);
  for (const [id, reqs] of b.proofs.defects) {
    const card = b.cards.get(id);
    if (r.probe ? b.probes.get(r.probe)?.card === id : takeShown(b, card, r)) for (const req of reqs) b.proofs.touched.add(req);
  }
}

// Whether the named result that shows a defect passes on the target stands on the defect (passed), by the act that saw it: the first run of the stretch in which
// it passes, or null. So every machine of the board reads the same, whichever of them ran the check. A run that says the same again changes nothing.
function takeShown(b, card, r) {
  const { check, test } = card.redTest ?? {};
  if (check !== r.check || !coversNames(r, [test]) || !namedReqs(b, card).some((req) => sameRepo(b, req, r))) return false;
  const last = b.proofs.last.get(wholeKey(b, b.repoKey(r.repo), check));
  if ([card.passed, last].some((x) => x && behind(b, r, x))) return false;
  const passes = namedVerdict(namedOutcomes(r, [test])) === 'green';
  if (passes === !!card.passed) return false;
  card.passed = passes ? Object.freeze({ n: r.n, at: r.at, commit: r.commit, depth: r.depth ?? null, lacks: r.lacks ?? null, repo: b.repoKey(r.repo) }) : null;
  return true;
}

// the criterion a card says it breaks, where it stands now
export function breaksAt(b, card) {
  const req = b.cards.get(card.breaks?.ref);
  if (!req || (!card.breaks.criterion && req.kind !== 'requirement')) return [];
  const index = quotedAt(req, card.breaks);
  return req.criteria[index] ? [{ req, index }] : [];
}

// the criteria a defect names: those its cards bring it, else the one it says it breaks
export function brokenBy(b, card) {
  if (card.brings) return (card.whence ?? []).map((_, k) => b.leafAt(card, k)).filter(Boolean);
  return breaksAt(b, card);
}

// the requirements a defect names, whether or not the criterion still stands there
function namedReqs(b, card) {
  const refs = card.brings ? (card.whence ?? []).map((x) => x?.ref) : [card.breaks?.ref];
  return b.cardsOf([...new Set(refs.filter(Boolean))]).filter((x) => x.kind === 'requirement');
}

// whether everything that shows a defect passes on the target; one that nothing shows is mended by its work alone
function shownMended(b, card, req) {
  const commands = b.liveProbes(card).filter((p) => p.card === card.id);
  if (!card.redTest && !commands.length) return false;
  return (!card.redTest || (!!card.passed && sameRepo(b, req, card.passed))) && commands.every((p) => p.last && sameRepo(b, req, p.last) && p.last.exit === 0);
}

const unfinished = (card) => card.kind === 'defect' && card.mark !== 'dropped' && !workIn(card);

// a defect is in work from the write that takes it in until it is finished or put away
const inWork = (card) => unfinished(card) && !!card.accepted && !card.mark;

// the defects in work that hold a criterion, the first filed first: each takes its "met" away until it is mended, whatever its results say
const openOn = (b, req, index) => [...b.proofs.defects.keys()].map((id) => b.cards.get(id))
  .filter((card) => inWork(card) && brokenBy(b, card).some((x) => x.req === req && x.index === index) && !shownMended(b, card, req)).sort((x, y) => x.n - y.n);

const heldBy = (b, card) => (inWork(card) ? [...new Set(brokenBy(b, card).filter(({ req }) => stands(req)).map((x) => x.req.id))] : []);

// Every defect that names a criterion and is not finished, with the requirements whose criteria it holds now: none while it waits or is put away, while no text
// says its criterion, or once the requirement was dropped. A board may hold thousands that name none, and each act that can move a criterion asks all of these.
function keepDefect(b, card) {
  const { defects, touched } = b.proofs;
  const was = defects.get(card.id) ?? [];
  const now = heldBy(b, card);
  for (const id of [...was, ...now]) touched.add(id);
  if (unfinished(card) && (card.breaks || card.brings)) defects.set(card.id, now);
  else defects.delete(card.id);
}

// most runs are of a command that guards a card, and prove no criterion of a requirement
function saysOfCriteria(b, r) {
  if (r.probe) return b.cards.get(b.probes.get(r.probe)?.card)?.kind === 'requirement';
  return r.tests?.length > 0 || !!ownOutcome(r);
}

// a run at a commit a landing is about to make counts once the target holds that commit
function arrive(b, r) {
  if (r.state !== 'done' || r.dirty || !saysOfCriteria(b, r)) return;
  if (b.onTarget(r)) return takeOnTarget(b, r);
  if (r.where !== 'landing' || !r.commit) return;
  for (const id of r.batch ? [r.batch] : r.group ?? []) {
    const had = b.proofs.tried.get(id);
    if (had?.commit === r.commit) had.runs.push(r);
    else b.proofs.tried.set(id, { commit: r.commit, runs: [r] });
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
  if (e.commit) b.proofs.tips.set(b.repoKey(batch.repo), e.commit);
  for (const id of batch.active) mend(b, id, landingOf(b, batch.id, e.n));
  batch.brought = new Map(b.cardsOf(batch.cards).map((card) => [card.id, { names: namesOf(card), list: broughtBy(b, card).map(({ req, c }) => ({ req: req.id, c })) }]));
  takeTried(b, batch.id);
}

function moveTo(b, slot, move) {
  if (move?.commit && sameRepo(b, b.cards.get(slot.req), move)) slot.move = move;
  else if (move) slot.runs = Math.max(slot.runs, move.n);
}

// A fault a person judges is mended for him only by what he, or another, says of the repaired work: no look and no tick given before the repair landed counts
function repaired(b, card, move) {
  if (card?.kind !== 'defect') return;
  for (const { req, index } of brokenBy(b, card)) {
    const slot = req.kind === 'requirement' ? slotsOf(b, req)[index] : null;
    if (!slot || slot.c.by === 'run') continue;
    forget(slot);
    slot.mended = move.n;
    slot.judged = move.n;
    slot.repairs = [...slot.repairs.filter((x) => x !== card.id), card.id];
    b.proofs.touched.add(req.id);
  }
}

// his tick on the card that repaired a criterion of his is the tick that criterion waits for
function repairTicks(b, req, slot, index) {
  return slot.repairs.flatMap((id) => {
    const card = b.cards.get(id);
    if (!card?.brings || card.mark === 'dropped' || !workIn(card)) return [];
    return (card.whence ?? []).flatMap((_, k) => {
      const at = b.leafAt(card, k);
      return at?.req === req && at.index === index ? [card.tickWhen?.[k], card.tickWhen?.all].filter(Boolean) : [];
    });
  });
}

// a card the owner returned has its work in again: what was given before that was at the work he returned
function mend(b, id, move) {
  repaired(b, b.cards.get(id), move);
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

const namesOf = (card) => (card.brings ? card.brings.flatMap((x) => x.points.map((p) => `${x.ref}.${p.n}`)) : card.from_cards).join(' ');

// The criteria a landing brought the code to with a card. A card the owner returned can name another one by now, which this landing brought nothing of; one that
// names the same brought its words as they read now too.
export function broughtIn(b, batch, card) {
  const then = batch.brought?.get(card.id);
  if (!then) return { list: broughtBy(b, card), reqs: b.requirementsOf(card) };
  const list = then.list.flatMap(({ req, c }) => carriers(b, b.cards.get(req), c).map((r) => ({ req: r, c })));
  if (then.names === namesOf(card)) return { list: [...list, ...broughtBy(b, card)], reqs: [...list.map((x) => x.req), ...b.requirementsOf(card)] };
  return { list, reqs: list.map((x) => x.req) };
}

// Work of a card is taken back: it clears what proved the criteria the card brought the code to, also those of a change not in force yet
export function takeProofBack(b, card, e, { returned = false, move = null, brought = broughtBy(b, card) } = {}) {
  for (const { req, c } of brought) {
    const slot = slotOf(b, req, c);
    clear(b, slot, e.n);
    moveTo(b, slot, move);
    slot.taken = [...slot.taken.filter((id) => id !== card.id), card.id];
    if (returned || slot.returned.includes(card.id)) waitOn(b, slot, card.id);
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
  for (const k of ['back', 'runs', 'mended', 'judged']) z[k] = Math.max(z[k], a[k]);
  z.repairs = [...new Set([...z.repairs, ...a.repairs])];
  if (a.move && !(z.move?.n > a.move.n)) z.move = a.move;
  z.taken = [...new Set([...z.taken, ...a.taken])];
  for (const id of a.returned) waitOn(b, z, id);
  if (!z.metAt && !z.lostAt) Object.assign(z, { met: a.met, metAt: a.metAt, lostAt: a.lostAt });
  b.proofs.touched.add(to.id);
}

// A verdict is kept with the batches it judged and with the cards it was asked to look at. One on a single finding says nothing of the work.
function keepVerdict(b, e) {
  const r = b.reviews.get(e.review);
  if (!r || r.finding) return;
  const v = { kind_: 'review', id: r.id, kind: r.kind, batch: r.batch, reviewer: r.reviewer, n: r.n, tip: b.proofs.tips.get(b.repoKey(r.repo)) ?? null, verdict: { verdict: r.verdict.verdict, n: r.verdict.n, at: r.verdict.at, findings: r.verdict.findings.filter((f) => f.confirmed) } };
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
      if (y.n <= since || y.n <= slot.judged || n < slot.mended || !sawIt) return [];
      return [{ by: y.by, note: y.note, review: y.review?.id ?? null, given: y.n, n, at: y.at, commit: y.commit, tip: y.n < inAt.n ? b.proofs.tips.get(b.repoKey(at.req.repoGiven)) ?? null : y.tip, waits: Object.freeze([...y.waits]), card: card.id }];
    });
    // a look of a review that only another machine has stays while the work it saw does
    const elsewhere = slot.looks.filter((y) => y.card === card.id && y.given > Math.max(since, slot.judged, card.resetN) && y.n >= slot.mended && !y.review && !card.sees.some((x) => x.n === y.given));
    slot.looks = [...slot.looks.filter((y) => y.card !== card.id), ...elsewhere, ...looks];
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
  const runs = tests.map((p) => ({ probe: p, ...greenFor(b, slot, p.id, p.greens && sameRepo(b, req, p.greens.green) ? p.greens : null) }));
  const ok = runs.every((x) => x.run);
  const first = ok ? lastOf(runs.map((x) => x.first)) : null;
  return { ok, run: ok ? lastOf(runs.map((x) => x.run)) : null, first, once: first, runs };
}

// a criterion with named tests and tests by command needs both proven
function ownTestsProof(b, req, slot, index, tests) {
  const of = req.named[index];
  const x = namedFor(b, req, slot, of);
  const shown = x.green ?? x.last;
  const named = { check: of.check, tests: of.tests, ...(of.every ? { every: true } : {}), ...(of.why ? { why: of.why } : {}), run: shown?.run ?? null, outcomes: shown?.outcomes ?? null, verdict: namedVerdict(shown?.outcomes ?? null), ok: !!x.green, first: x.first, once: x.once, kept: x.kept, broken: x.broken };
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
    const { run, first } = greenFor(b, slot, check, b.proofs.whole.get(wholeKey(b, req.repoGiven, check)));
    return { ...at, ok: !!run, run, check, first, once: first, tests: [], untested: true, suite: true };
  }
  if (c.by === 'see') {
    const all = looksOn(b, req, slot);
    return { ...at, ok: all.length > 0, see: all.at(-1) ?? null, first: all[0] ?? null, once: all[0] ?? null };
  }
  const after = Math.max(req.agreed?.act ?? req.agreed?.n ?? 0, slot.back, slot.mended);
  const repairs = repairTicks(b, req, slot, index);
  const tick = [req.tickWhen?.[index], req.tickWhen?.all, ...repairs].filter((t) => t && t.n > after).sort((x, y) => x.n - y.n)[0] ?? null;
  return { ...at, ok: Math.max(req.tickN?.[index] ?? 0, req.tickN?.all ?? 0, ...repairs.map((t) => t.n)) > after, first: tick, once: tick };
}

// the proof of a requirement's own criteria on the target, read from what each of them holds
export function proofOf(b, req) {
  if (req.kind !== 'requirement') return { items: [], ok: false };
  const items = slotsOf(b, req).map((slot, i) => {
    const x = proven(b, req, slot, i);
    const held = waitsFor(b, slot);
    const defects = openOn(b, req, i);
    if (!held) return defects.length ? { ...x, ok: false, first: null, defects, lacksResult: !x.ok || redNow(b, req, x) } : x;
    return { ...x, ok: false, first: null, once: null, held, ...(x.named ? { named: { ...x.named, kept: null } } : {}) };
  });
  return { items, ok: items.length > 0 && items.every((x) => x.ok) };
}

const redNow = (b, req, x) => (x.tests ?? []).some((p) => p.last && sameRepo(b, req, p.last) && p.last.exit !== 0);

// Each criterion met or not. metAt is the moment it last came to be met and lostAt the moment it last stopped being met, with the act that did it; both stay
// when the card that met it is dropped or its landing reverted. since is the first proof of the stretch in which it is met now.
export function metOf(b, req, own = proofOf(b, req)) {
  const slots = req.kind === 'requirement' ? slotsOf(b, req) : [];
  return own.items.map((x) => ({ index: x.index, c: x.c, ok: !!x.ok, met: !!x.ok && !redNow(b, req, x), items: itemsMet(x.named), since: x.first ?? null, metAt: slots[x.index].metAt, lostAt: slots[x.index].lostAt }));
}

export function provenAhead(b, ch, { req, part, c }) {
  if (part.what === 'new') return !!b.criteriaMet(req).find((x) => sameWords(x.c, c))?.met;
  const x = ch.ahead.find((y) => y.on === req.id && sameWords(y.c, c));
  if (!x) return false;
  // what took work back from the criterion holds for the tests named on it before the change is in force too
  const slot = slotOf(b, req, c);
  const { green } = valuesOf(b, req, x.named);
  return !!green && !waitsFor(b, slot) && counts(b, slot, green.run, { since: x.named.n });
}

// what an act says of a criterion it turned. The run, the review and the batch behind it are the machine's own, so the check of a run stands here, and the cards
// of a landing.
function actOf(b, e) {
  const check = b.runs.get(e.do === 'run' ? e.id : e.run)?.check;
  const cards = e.card ? null : e.cards ?? b.batches.get(e.batch ?? b.reviews.get(e.review)?.batch)?.active;
  return { n: e.n, at: e.at, do: e.do, ...(check ? { check } : {}), ...(e.card ? { card: e.card } : {}), ...(cards?.length ? { cards: Object.freeze([...cards]) } : {}), ...(e.change ? { change: e.change } : {}) };
}

// the checks whose green result would prove what of a requirement is not proven yet
function checksAwaited(b, req) {
  return req.standing.now.flatMap(({ c, ok }, i) => {
    if (c.by !== 'run' || ok) return [];
    if (req.named?.[i]) return [req.named[i].check];
    return provenByWhole(b, req, i) && !isNamed(namedEarlier(b, req, i)) ? [c.check || b.proofs.landCheck] : [];
  });
}

function hear(b, req) {
  const { hears } = b.proofs;
  for (const known of hears.values()) known.delete(req.id);
  if (!stands(req)) return;
  for (const check of checksAwaited(b, req)) (hears.get(check) ?? hears.set(check, new Set()).get(check)).add(req.id);
}

// What a board that was read works out from the cards, the settings and what each criterion holds, and keeps up to date from then on.
export function workOutProofs(b) {
  const p = b.proofs;
  p.landCheck = b.landCheckName();
  p.requirements = [...b.cards.values()].filter((card) => card.kind === 'requirement');
  p.parents = new Set(p.requirements.flatMap((req) => req.from_cards));
  for (const card of b.cards.values()) if (unfinished(card)) keepDefect(b, card);
  p.touched.clear();
  for (const req of p.requirements) {
    waitAgain(b, req);
    if (req.standing?.proven !== undefined) hear(b, req);
  }
}

// what the criteria of a requirement that was read wait for
export function waitAgain(b, req) {
  const { now = [], aside = [] } = req.standing ?? {};
  for (const slot of [...now, ...aside]) for (const id of slot.returned) waitOn(b, slot, id);
}

function turnMarks(b, req, e) {
  if (!stands(req)) {
    hear(b, req);
    return;
  }
  const slots = slotsOf(b, req);
  // words the requirement no longer says are met by nothing, until it says them again
  for (const slot of req.standing.aside) if (slot.met) Object.assign(slot, { met: false, ok: false, lostAt: Object.freeze(actOf(b, e)) });
  const own = proofOf(b, req);
  const proven = own.items.length > 0 && own.items.every((x) => x.once);
  if (proven !== !!req.standing.proven) {
    b.proofs.changed?.add(req.id);
    b.proofs.far.add(req.id);
  }
  req.standing.proven = proven;
  for (const x of metOf(b, req, own)) {
    const slot = slots[x.index];
    if (x.met && !slot.met) slot.metAt = Object.freeze({ ...actOf(b, e), commit: x.since?.commit ?? x.since?.tip ?? null });
    const defect = own.items[x.index].defects?.[0];
    if (!x.met && slot.met) slot.lostAt = Object.freeze({ ...actOf(b, e), ...(defect ? { card: defect.id } : {}) });
    if (x.met !== slot.met || x.ok !== slot.ok) {
      b.proofs.changed?.add(req.id);
      b.proofs.far.add(req.id);
    }
    Object.assign(slot, { met: x.met, ok: x.ok });
  }
  hear(b, req);
  if (b.letOut.size) keepUnproven(b, req, own, slots.map((slot) => slot.met));
}

// a returned card that is dropped holds its criteria no longer, and a proof given after that counts; opened again, it holds them again
function marked(b, e) {
  for (const id of e.cards ?? []) {
    const card = b.cards.get(id);
    // one that stood so before is as it was
    if (!card || workIn(card) || card.markN !== e.n) continue;
    for (const slot of b.proofs.waiting.get(id) ?? []) clear(b, slot, e.n);
  }
}

// what named no repository and what names the product are of one repository from now on
function nameProduct(b) {
  const p = b.proofs;
  for (const k of ['tips', 'reverts']) p[k] = new Map([...p[k]].map(([repo, commit]) => [b.repoKey(repo || null), commit]));
  p.whole = new Map([...p.whole].map(([key, x]) => [wholeKey(b, x.green.repo, x.green.check), x]));
  p.last = new Map([...p.last].map(([, r]) => [wholeKey(b, r.repo, r.check), r]));
  for (const [check, repos] of p.tests) {
    const now = new Map();
    for (const [repo, commands] of repos) for (const [set, lists] of commands) {
      const into = within(within(now, b.repoKey(repo || null)), set);
      for (const [list, x] of lists) {
        const had = into.get(list);
        into.set(list, had?.last?.run.n > (x.last?.run.n ?? 0) ? had : x);
      }
    }
    p.tests.set(check, now);
  }
}

// A card finished with no commit of its own stands on work others brought, and the record does not say whose. A look or a tick at what only such cards bring was
// given to the work on the target then, so a revert of a batch that was in at the time ends it.
function goneUnder(b, e) {
  const batch = b.batches.get(e.batch);
  if (!batch?.landed || b.broughtNothing(batch)) return;
  const bare = (card) => !card.landed || b.broughtNothing(b.batches.get(card.landed.batch));
  for (const req of b.proofs.requirements) {
    // no finished card names a criterion of one that is still told by its line alone
    if (req.over || !sameRepo(b, req, batch)) continue;
    slotsOf(b, req).forEach((slot, i) => {
      if (!slot.met || slot.c.by === 'run') return;
      const naming = b.ledTo(req).filter((card) => workIn(card) && card.mark !== 'dropped' && card.brings && namesCriterion(card, req, slot.c));
      if (naming.length && naming.every(bare) && proven(b, req, slot, i).first?.n > batch.landed.n) clear(b, slot, e.n);
    });
  }
}

const TAKE = {
  run: (b, e) => arrive(b, b.runs.get(e.id)),
  'run.end': (b, e) => b.runs.has(e.run) && arrive(b, b.runs.get(e.run)),
  'batch.land': landed,
  'batch.revert'(b, e) {
    if (e.commit) b.proofs.reverts.set(b.repoKey(b.batches.get(e.batch)?.repo), e.commit);
    takeTried(b, e.batch);
    goneUnder(b, e);
  },
  'card.done': (b, e) => (e.cards ?? []).forEach((id) => mend(b, id, Object.freeze({ n: e.n, commit: null }))),
  'card.mark': marked,
  'review.verdict': keepVerdict,
  config(b, e) {
    if (!/^(checks\.|land\.|product$)/.test(String(e.key))) return;
    if (e.key === 'product') nameProduct(b);
    const was = b.proofs.landCheck;
    b.proofs.landCheck = b.landCheckName();
    const [, name, part] = /^checks\.([^.]+)\.(.+)$/.exec(e.key) ?? [];
    if (part && !['cmd', 'only', 'when'].includes(part)) return;
    const { landCheck } = b.proofs;
    for (const req of b.proofs.requirements) {
      const asks = (c, i) => c.by === 'run' && (req.named?.[i] ? req.named[i].check === name : !c.check || c.check === name);
      if (!name || landCheck !== was || req.criteria.some(asks)) b.proofs.touched.add(req.id);
    }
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
const CARDS = new Set(['card.add', 'card.edit', 'card.accept', 'card.agree', 'card.demote', 'card.mark', 'card.done', 'card.see', 'card.return', 'card.under', 'tick', 'probe.add', 'probe.retire', 'probe.unretire', 'criterion.tests', 'batch.open', 'batch.join', 'batch.cancel', 'batch.takeover', 'batch.land', 'batch.revert', 'review.verdict', 'prune.knock']);
// those after which the product may do another thing under a requirement, also when no criterion turned
const DOES = new Set(['card.add', 'card.edit', 'card.accept', 'card.agree', 'card.demote', 'card.mark', 'card.done', 'card.return', 'batch.land', 'batch.revert', 'prune.knock']);

function cardsOf(b, e) {
  const ids = [e.card, ...(Array.isArray(e.cards) ? e.cards : []), ...(Array.isArray(e.renames) ? e.renames : []).map((r) => r.card), b.probes.get(e.probe)?.card];
  if (e.do === 'card.add') ids.push(e.id);
  const r = e.do === 'review.verdict' ? b.reviews.get(e.review) : null;
  for (const id of r ? [r.batch, ...r.covered] : [e.batch]) ids.push(...(b.batches.get(id)?.cards ?? []));
  if (r) ids.push(...r.looks);
  return b.cardsOf([...new Set(ids.filter(Boolean))]);
}

const isRequirement = (b, id) => b.cards.get(id)?.kind === 'requirement';

// the requirements under one hang on its text
function addWithUnder(b, id, seen = new Set()) {
  if (seen.has(id) || !isRequirement(b, id)) return;
  seen.add(id);
  b.proofs.far.add(id);
  if (b.proofs.parents.has(id)) for (const c of b.ledTo(b.cards.get(id))) addWithUnder(b, c.id, seen);
}

// one that others stand under gives no line of its own, so what becomes of the last of them turns it too
function addAbove(b, id) {
  for (const up of b.cards.get(id)?.from_cards ?? []) if (isRequirement(b, up)) b.proofs.far.add(up);
}

// the product may do another thing under a requirement, under those that hang on it and under those it stands under
export function asksAgain(b, id) {
  addWithUnder(b, id);
  addAbove(b, id);
}

// every requirement a change says something of: those of its parts, those that take over what it retires, and those its cards build
function reachedBy(b, ch) {
  const ids = [ch.on, ...changeParts(ch).flatMap((p) => [p.on, ...(p.into ?? []), ...Object.values(p.place ?? {})]), ...b.cardsOf(ch.cards).flatMap((c) => c.from_cards)];
  return [...new Set(ids)].filter((id) => isRequirement(b, id));
}

// What a kind of write can change of what the product does under a requirement: far, under any of them; alone, a card's write that takes nothing from a text that
// is proven; takes, one that brings no text in; brings, one that takes none out.
const kinds = new Map();
function kindOf(name) {
  if (!kinds.has(name)) {
    const far = /^(source|quote)/.test(name);
    const is = (...names) => names.includes(name);
    kinds.set(name, { far, always: far || is('tag', 'release') || name.startsWith('change'), does: DOES.has(name) || is('tag') || name.startsWith('change'), alone: is('card.add', 'card.edit', 'card.accept', 'card.mark', 'card.done', 'batch.land'), takes: is('card.add', 'card.accept'), brings: is('batch.land', 'card.done') });
  }
  return kinds.get(name);
}

function markChanged(b, e) {
  const kind = kindOf(e.do);
  const p = b.proofs;
  // a version asks every requirement, so what it is compared with later misses no write
  if (kind.far || e.do === 'release' || (e.do === 'tag' && e.state)) {
    p.changed = null;
    return;
  }
  if (kind.does) {
    const named = new Set([e.card, ...(Array.isArray(e.cards) ? e.cards : [])]);
    for (const id of p.asks) {
      const req = b.cards.get(id);
      if (req.textN === e.n || req.markN === e.n || req.accepted?.n === e.n) asksAgain(b, id);
      // a write of its own, or of a change; a card's alone takes nothing from a text that is proven
      if (named.has(id) || !kind.alone) p.far.add(id);
      p.changed.add(id);
    }
    // an account says what becomes of the requirements it names, any other write of a change may turn those the change reaches
    const ch = b.changes.get(e.do === 'change' ? e.id : e.change);
    for (const id of e.do === 'change.account' ? [e.on].flat() : ch ? reachedBy(b, ch) : []) if (isRequirement(b, id)) p.far.add(id);
  }
  for (const id of p.far) p.changed.add(id);
}

const hasLook = (req) => req.criteria.some((c) => c.by === 'see');

// asks: the product may do another thing under these requirements; touched: a criterion of theirs may read otherwise. What a card brings to a [run] criterion
// comes with its results, and what it takes away is cleared where it is taken, so of a card's own writes only looks are left.
function touch(b, card, named = false) {
  const { asks, touched } = b.proofs;
  if (card.kind === 'requirement') {
    asks.add(card.id);
    // nothing can have proven a proposal just filed
    if (!card.standing && !card.accepted) slotsOf(b, card);
    else touched.add(card.id);
    return;
  }
  gather(b, card);
  keepDefect(b, card);
  // a criterion can wait for a returned card that names another one by now
  for (const slot of b.proofs.waiting.get(card.id) ?? []) touched.add(slot.req);
  for (const id of card.from_cards) {
    const req = b.cards.get(id);
    if (req?.kind !== 'requirement') continue;
    asks.add(id);
    if (named || hasLook(req) || card.kind === 'defect') touched.add(id);
  }
}

const NAMES = new Set(['criterion.tests', 'probe.add', 'probe.retire', 'probe.unretire']);

// from: the requirements the card of this write stood under before it
export function keepProofs(b, e, from) {
  if (!TAKE[e.do] && !CARDS.has(e.do) && e.card === undefined) return;
  // a requirement is in the repositories its cards and their batches name
  if (e.commit && e.depth != null) b.proofs.counted = { commit: e.commit, depth: e.depth };
  const repo = e.repo ?? e.set?.repo;
  if (typeof repo === 'string') b.proofs.repos.add(repo);
  if ((e.do === 'card.add' ? e.kind : e.do === 'card.edit' && e.set?.kind) && b.cards.has(e.card ?? e.id)) {
    const card = b.cards.get(e.card ?? e.id);
    b.proofs.requirements = [...b.proofs.requirements.filter((x) => x !== card), ...(card.kind === 'requirement' ? [card] : [])];
    if (card.standing) hear(b, card);
    // only a requirement's criteria are met or not
    if (card.kind !== 'requirement') delete card.standing;
    asksAgain(b, card.id);
  }
  const card = b.cards.get(e.do === 'card.add' ? e.id : e.card);
  if (card && card.from_cards !== from) {
    if (card.kind === 'requirement') {
      for (const id of card.from_cards) b.proofs.parents.add(id);
      asksAgain(b, card.id);
    }
    for (const id of from ?? []) if (isRequirement(b, id)) b.proofs.far.add(id);
  }
  TAKE[e.do]?.(b, e);
  if (CARDS.has(e.do)) for (const card of cardsOf(b, e)) touch(b, card, NAMES.has(e.do));
}

// After an act that can move a criterion, once every card was told where those it names stand now: a defect lets go of one that no text says any more, and holds
// it again from the act that puts it back.
export function movedProofs(b, e, turned) {
  const { defects } = b.proofs;
  if (!defects.size) return;
  // of the cards only a requirement's own write moves a criterion of others, unless the write turns a change
  const written = turned || e.set?.kind || !e.do.startsWith('card.') ? null : cardsOf(b, e);
  const all = !written || written.some((card) => card.kind === 'requirement');
  for (const id of all ? [...defects.keys()] : written.map((card) => card.id).filter((x) => defects.has(x))) {
    const was = defects.get(id);
    const card = b.cards.get(id);
    const now = heldBy(b, card);
    if (now.length !== was.length || now.some((x) => !was.includes(x))) keepDefect(b, card);
  }
}

// after a change came into force or went out of it, or was dropped with its last card
export function turnedProofs(b, e, was) {
  for (const id of new Set([...was, ...b.travelling])) {
    const ch = b.changes.get(id);
    if (e.do === 'batch.revert' || ch.inForce?.n === e.n || ch.dropped?.n === e.n) for (const on of reachedBy(b, ch)) asksAgain(b, on);
    if (!b.travelling.has(id)) continue;
    for (const p of changeParts(ch)) if (isRequirement(b, p.on)) b.proofs.touched.add(p.on);
    for (const card of b.cardsOf(ch.cards)) touch(b, card, true);
  }
}

// what the product does under it cannot have changed: nobody agreed it yet, or a card moved under a text that stays as it is
function doesTheSame(b, r, { takes, brings }) {
  const was = r.held?.at(-1);
  if (!was || b.proofs.far.has(r.id) || was.agreed !== (r.agreed?.text ?? null)) return false;
  if (!r.accepted) return was.did === null;
  const inForce = was.did !== null && was.did === was.agreed;
  return inForce ? brings || !!r.standing?.proven : !!takes;
}

export function settleProofs(b, e) {
  const p = b.proofs;
  if (!p.asks.size && !p.touched.size && !p.far.size && p.changed?.size === 0 && !kindOf(e.do).always) return;
  markChanged(b, e);
  p.asks.clear();
  if (p.touched.size) {
    const ids = [...p.touched];
    p.touched.clear();
    for (const id of ids) turnMarks(b, b.cards.get(id), e);
  }
  if (p.changed !== null && !p.changed.size) return;
  // what the product does under a requirement is kept at the write that changes it, so a version known only from its git tag finds it as it was then
  const apart = [...p.repos].some((x) => b.otherRepo(x));
  const reqs = p.changed === null ? p.requirements.filter((req) => !req.over) : [...p.changed].map((id) => b.cards.get(id)).filter((r) => apart || !doesTheSame(b, r, kindOf(e.do)));
  p.changed = new Set();
  p.far.clear();
  // under what nobody agreed the product does nothing, and there is nothing to ask for that
  for (const x of reqs) if (!x.accepted) hold(x, e, null, []);
  const agreed = reqs.filter((x) => x.accepted);
  if (agreed.length) b.settled(() => keepHeld(b, agreed, e, apart));
}
