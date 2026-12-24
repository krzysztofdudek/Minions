// The board: what its acts make of it. A new part of it, in the constructor of Board below, needs its line in the list of kinds (record/domain/kinds.mjs), which
// says how it is written down; without one no board can be written, and tests/behaviour/Board on files.test.mjs is red. Run that test with the change.
import { KINDS, label, compareNos, parseLabel, splitId, newNumbering, keepNumbering, numberingOf } from './ids.mjs';
import { Config, strictest } from './config.mjs';
import { localDay, short, startOfDay } from './util.mjs';
import { markOf } from './print.mjs';
import { tickedTag, tagAncestors, sortTags, familyOf, actName, tagEventText } from './tags.mjs';
import { splitOption } from './asked.mjs';
import { actInPlace } from './inplace.mjs';
import { lookEntry } from './lookplan.mjs';
import * as about from './about.mjs';
import { selfWaits } from './later.mjs';
import { clockMs, clockNow } from './clock.mjs';
import { windowOpen, opensAt } from './windows.mjs';
import { outcomesFor, speaksFor, namedVerdict, couldNotStart, ownOutcome, CUT_OFF } from './outcomes.mjs';
import { relinkText, RELINKED, AGREED_RELINKED } from './relink.mjs';
import { textOf, leaves, fixed, sameText, sameCriterion, sameWords, rebase } from './rebase.mjs';
import { uncutText } from './shipping.mjs';
import { keepCuts } from './cuts.mjs';
import { keepWords, takeWords } from './gaps.mjs';
import { landedDebt, landedFlags } from './flags.mjs';
import { newProofs, waitAgain, keepProofs, movedProofs, asksAgain, turnedProofs, settleProofs, takeProofBack, broughtIn, returnProof, carryProof, proofOf, metOf, provenAhead, resultsKept, resultsNamed, workOutProofs } from './proofs.mjs';
import { reword, sameNamed, setAsideByCard, saidWhenAgreed, followSaid } from './rewording.mjs';
import { namedLeaves, follow, textBrought, withoutText } from './brought.mjs';
import { doorHold, isMatter, resultAfter, thingOf } from './door.mjs';
import { newLasts, keepLasts, resultKey } from './lasts.mjs';
import { newTally, keepTally, triesUsed, backsCharged, greenKey, twinKey, knownByChecks } from './tally.mjs';

const OPEN_BATCH = new Set(['open', 'reported', 'back']);
// what the owner agrees of an item that goes out: the exact text, the place and whom it goes to
export const ITEM_PARTS = ['text', 'place', 'to'];
// the files that leave with a text, as a yes to it holds them
export const goingOut = (d) => (d.asked?.files ?? []).filter((f) => f.goes_out).map((f) => [f.name, f.sha256]);
// a batch sent back for what its worker did not cause costs it no attempt
const FREE_BACKS = new Set(['below', 'question', 'criteria', 'wording']);
// an edit that gives an agent something new to work to: a card's criteria or why, changed by the owner or by the session that leads the board,
// not by the tool, the engine or a one-decision agent
function countsAsEdit(e) {
  return ['owner', 'lead', 'console'].includes(e.by) && !e.agent && !e.follows && !!e.set && ('criteria' in e.set || 'why' in e.set || 'brings' in e.set);
}

const TOOL_TAGS = new Set(['blocker', 'flaky']);

export const MARKERS_ITEM = 'conflict markers the owner cleared: ';
export const MARKERS_REVIEWED = 'conflict markers a reviewer cleared: ';

const REMOVED_TEST_LINES = /^(deleted test lines: .+) \(-(\d+) \+\d+\)$/;

// a [run] criterion of a requirement has a test of its own when a probe stands for it or it names tests of a check
export const ownTested = (x) => !!(x.tests?.length || x.named);

// only a requirement agreed before tests of its own has a [run] criterion with no test proven by a green run of its check; one nobody agreed has no such proof
const suiteProves = (req) => !!req.agreed && !req.agreed.ownTests;

const ENTRY_KINDS = ['drift', 'doubt'];

const entryId = (review, kind, entry) => `${review}:${kind}:${entry}`;

function openEntry(b, review, kind, entry, e) {
  const id = entryId(review, kind, entry);
  if (!b.entries.has(id)) b.entries.set(id, { id, kind, review, entry, state: 'open', note: null, outcome: null, closedAt: null, closedN: null, call: null, n: e.n, at: e.at });
  return b.entries.get(id);
}

function closeEntry(x, e, outcome) {
  x.state = 'closed';
  x.note = e.note ?? null;
  x.closedAt = e.at;
  x.closedN = e.n;
  x.outcome = outcome;
}

// the lead settles a doubt as the owner would: its keep or its own answer counts, and an answer that hands it on waits for the question it points at
export function doubtJudged(d) {
  if (d.entry.outcome?.kept || d.entry.outcome?.card) return true;
  const a = d.question?.answer;
  return !!a && !a.rewritten && ['owner', 'lead', 'console'].includes(a.by);
}

export function coveredBy(answered, item) {
  if (answered.includes(item)) return true;
  const m = REMOVED_TEST_LINES.exec(item);
  if (!m) return false;
  return answered.some((a) => {
    const n = REMOVED_TEST_LINES.exec(a);
    return n !== null && n[1] === m[1] && Number(m[2]) <= Number(n[2]);
  });
}

const NO_ATTEMPT = new Set(['limit', 'gap', 'remote', 'paused']);

export function isAttempt(a) {
  return !NO_ATTEMPT.has(a.state);
}

function markerFiles(f) {
  const found = f.files ?? String(f.detail ?? '').replace(/ …$/, '').split(', ').filter(Boolean);
  return [...new Set(found.map((m) => m.replace(/:\d+$/, '')))];
}

const SHARED = new Set(['run', 'run.end']);
// The owner's acts are read on every machine of the board. Of one that is about the work of one machine they say that he did it, when and in which words.
// The record refuses such an act with more than that (lib/record/domain/gate.mjs), and one that is on neither list.
const MACHINE_ACTS = new Set([
  'agent.end', 'agent.gone', 'agent.resume', 'agent.start', 'answer.taken', 'batch.adopt', 'batch.cancel', 'batch.fail', 'batch.green', 'batch.join', 'batch.keep', 'batch.land', 'batch.landing', 'batch.mark', 'batch.open',
  'batch.pr', 'batch.report', 'batch.retry', 'batch.revert', 'batch.reverting', 'batch.stand', 'batch.sweep', 'batch.takeover', 'batch.unreverting', 'batch.unshown', 'finding.end', 'gate', 'lead.close', 'lead.open',
  'pr.blind', 'pr.seen', 'pr.wake', 'push', 'push.held', 'remote.down', 'remote.up', 'review.code', 'review.open', 'review.settle', 'review.verdict', 'run', 'run.end', 'runner.fail', 'sift', 'visit.checkout',
]);
// a batch cancelled from another machine names the cards it gave back
const actAlone = ({ id, n, at, do: act, by, words, via, batch, cards }) => Object.fromEntries(Object.entries({ id, n, at, do: act, by, words, via, batch, cards: act === 'batch.cancel' ? cards : undefined }).filter(([, value]) => value !== undefined));
export const SHAPING = ['card.add', 'card.edit', 'card.accept', 'card.consider', 'card.mark', 'card.rank', 'card.priority', 'card.return', 'card.agree', 'tag'];
const ENDS = ['batch.land', 'batch.cancel', 'batch.revert'];

function touched(e) {
  if (e.do === 'card.add') return [e.id];
  if (e.do === 'tag') return null;
  return [e.card, ...(e.cards ?? [])].filter(Boolean);
}

// what is asked about the writing of the record itself: who wrote, from which machine, and when a thing was last written about
function keepWritten(b, e) {
  keepNumbering(b.numbers, e);
  const writer = splitId(e.id)[0];
  b.writers.add(writer);
  b.actsBy.set(e.by, (b.actsBy.get(e.by) ?? 0) + 1);
  if (e.do === 'clone' && e.machine) {
    const known = b.machinesOf.get(writer) ?? b.machinesOf.set(writer, { all: new Set(), last: null }).get(writer);
    known.all.add(e.machine);
    known.last = e.machine;
  } else if (e.do === 'run.end') b.endedRuns.add(e.run);
  else if (e.do === 'batch.land' && !b.landedBy.has(e.batch)) b.landedBy.set(e.batch, writer);
  if (e.duty !== undefined) b.dutyAt.set(e.duty, e.n);
}

// The acts that change a card or a change of the plan which may have ended, and the fields that name it. Of such a thing the board has only a line, so the whole
// of it comes back from the history before the act.
const REACHES = /^(?:card\.(?!add$)|tick$|exhibit$|criterion\.tests$|quote$|probe\.(?:add|attach|detach)$|batch\.(?:open|join|land|report|adopt)$|change|prune\.knock$|duty|number$|renumber$|finding)/;
const NAMES = ['card', 'cards', 'change', 'on', 'target'];
function makeWhole(b, thing) {
  // the versions that took it with them, and the tags it got, came after its last whole form; what only this machine knows of it is in no history
  const { released, tags, proof, stuck, verdicts } = thing;
  const whole = { ...b.past.whole(thing, b), ...(thing.kind_ === 'card' ? { released, tags, proof, stuck, verdicts } : {}) };
  for (const key of Object.keys(thing)) delete thing[key];
  Object.assign(thing, whole);
  if (thing.kind_ !== 'card') return;
  for (const { no, id } of thing.items.map((one) => b.duties.get(one))) if (!b.nos.duty.get(no)) b.nos.duty.set(no, id);
  b.treeMoved(thing);
  waitAgain(b, thing);
}

// a text that went out from a matter which has ended is with the whole of that matter, and the line of the matter has its number
function textOfEnded(b, no) {
  const card = b.past ? [...b.cards.values()].find((one) => one.textNames?.includes(label('duty', no))) : null;
  return card ? b.wholeOf(card).items.map((id) => b.duties.get(id)).find((text) => text.no === no) : null;
}
function bringBack(b, e) {
  const over = (id) => (typeof id === 'string' ? [b.cards.get(id) ?? b.changes.get(id)].filter((x) => x?.over) : []);
  const back = (things) => things.forEach((thing) => makeWhole(b, thing));
  const ids = REACHES.test(e.do) ? [...NAMES.flatMap((key) => [e[key]].flat()), e.part?.on] : [];
  if (e.do === 'batch.land' || e.do === 'batch.revert') ids.push(...(b.batches.get(e.batch)?.cards ?? []));
  // a verdict looks at the finished cards it covers
  if (e.do === 'review.verdict' && b.reviews.has(e.review)) ids.push(...b.reviewScope(b.reviews.get(e.review)));
  back(ids.flatMap(over));
  // a revert puts back what the changes in force that these cards built had replaced, and a new name of a test holds for that too
  const inForce = e.do === 'batch.revert' || e.renames?.length ? [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch.over && ch.cards.some((id) => ids.includes(id) || e.renames?.some((r) => r.card === id))) : [];
  back(inForce);
  for (const { was } of inForce) back([...was?.reqs.keys() ?? [], ...(was?.places ?? []).map((x) => x.card)].flatMap(over));
  // What such a card brings, or takes back, counts for the criteria it names, or with words of its own for all of its requirement's, also of one that was dropped, and
  // for those in the place of a retired one. A revert takes back what the landing brought, whatever its cards name by now, and looks at finished work of other cards too.
  const reach = [...b.cardsOf(ids.filter((id) => typeof id === 'string')), ...(e.do === 'batch.revert' ? [...b.cards.values()].filter(workIn) : [])];
  const landed = e.do === 'batch.revert' ? [...b.batches.get(e.batch)?.brought?.values() ?? []].flatMap(({ list }) => list.map((x) => x.req)) : [];
  const named = new Set([...reach.flatMap((card) => [...(card.brings?.map((x) => x.ref) ?? (card.kind === 'requirement' ? [] : card.from_cards)), card.breaks?.ref]), ...landed]);
  for (const id of named) {
    back(over(id));
    for (const place of b.cards.get(id)?.retired?.into ?? []) named.add(place);
  }
}

// an event is read from a line of JSON, so it holds nothing but plain values, lists and objects
function ownCopy(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(ownCopy);
  const out = {};
  for (const k of Object.keys(v)) out[k] = ownCopy(v[k]);
  return out;
}

// The words, the criteria and the lists that an act gives a card or a change are replaced and never changed, so they are the same wherever they stand: each
// file of the record tells its own whole, and names no place in another.
const GIVES = /^(?:card\.|change|prune|criterion\.tests$)/;

export function fold(events) {
  const b = new Board();
  for (const e of events) b.apply(e);
  b.folding = false;
  b.linked = null;
  settleRepos(b);
  return b;
}

// the product setting may come after the cards that name none, so every card's repository is settled once the replay is whole. A card a batch has taken keeps that batch's repository unless the batch was cancelled; the other cards fall to the product
function settleRepos(b) {
  const { product } = b;
  for (const c of b.cards.values()) {
    const taken = b.batchOf(c);
    const kept = taken && taken.state !== 'cancelled';
    // a matter changes no product, so it is worked in no repository but one it names
    c.repo = c.repoGiven ?? (kept ? taken.repo ?? null : isMatter(c) ? null : product);
  }
}

// Records written before this carry the rule's text after a colon too: endsWithNothing reads them as endings.
export const endingText = (old) => `D${old.no} no longer holds`;

// parts of an answer worked out when they are first read
function onAsking(answer, parts) {
  for (const [k, make] of Object.entries(parts)) {
    Object.defineProperty(answer, k, { enumerable: true, configurable: true, get: () => Object.defineProperty(answer, k, { enumerable: true, value: make() })[k] });
  }
  return answer;
}

function linkIn(links, c) {
  const add = (map, k, v) => (map.get(k) ?? map.set(k, []).get(k)).push(v);
  for (const id of new Set(c.from_cards)) if (id !== c.id) add(links.to, id, c.id);
  for (const id of new Set(c.related)) if (id !== c.id) add(links.back, id, c.id);
}

function linkOut(links, c) {
  for (const id of new Set(c.from_cards)) links.to.set(id, (links.to.get(id) ?? []).filter((x) => x !== c.id));
  for (const id of new Set(c.related)) links.back.set(id, (links.back.get(id) ?? []).filter((x) => x !== c.id));
}

// Asks git where the work of a freed batch is. A command lays it beside the board: the board holds only what a fold gives, which is no function.
const lookers = new WeakMap();
export const looksWith = (board, look) => lookers.set(board, look);

export class Board {
  constructor() {
    this.folding = true;
    this.events = [];
    this.numbers = newNumbering();
    this.writers = new Set();
    this.machinesOf = new Map();
    this.endedRuns = new Set();
    this.landedBy = new Map();
    this.dutyAt = new Map();
    this.actsBy = new Map();
    this.byId = new Map();
    // a board read from a record that holds only what stands has no past entries: who reads it sets what answers for them
    this.past = null;
    this.n = 0;
    this.at = null;
    this.init = null;
    this.goal = null;
    this.closed = null;
    this.cfgRaw = {};
    this.cfgHistory = [];
    this.config = new Config(this.cfgRaw, this.cfgHistory);
    for (const k of Object.values(KINDS)) this[k.map] = new Map();
    this.nos = Object.fromEntries(Object.keys(KINDS).map((k) => [k, new Map()]));
    this.dups = [];
    this.series = new Map();
    this.loopedParents = new Set();
    this.engine = { on: false, at: null };
    this.paused = null;
    this.landing = new Set();
    this.ownerActs = [];
    this.fine = new Set();
    this.cleared = new Map();
    this.endedDoubts = new Set();
    this.cardFindings = new Map();
    this.endedFindings = new Map();
    this.entries = new Map();
    this.laters = new Map();
    // whatever waits for a person, by its id: since when and which lead's thread asked, and of an answered question what the person was shown (waits.mjs).
    // Only a board that holds what stands now keeps it: from the past entries it is worked out
    this.waits = new Map();
    // what he answered in his own words and no lead has read, by the id of the thing: { id, n, at, by, via, words, pick, said, take, taken }
    this.spoken = new Map();
    // the title of the thread that leads the board on each machine that has one, as its last act told it: only that machine can say whether an answer reached it
    this.leadThreads = new Map();
    this.releases = new Map();
    this.owedLines = new Map();
    this.refStates = new Map();
    this.repointed = new Map();
    this.remotes = new Map();
    this.trace = null;
    this.doorStart = null;
    this.pushes = new Map();
    this.pushHolds = new Map();
    this.runnerFails = new Map();
    this.sources = new Map();
    this.sifts = [];
    this.siftIdx = new Map();
    this.cis = new Map();
    this.lasts = newLasts();
    this.gateRuns = [];
    this.oracle = null;
    this.targetMoves = new Map();
    this.proofs = newProofs();
    this.memo = new Map();
    this.tree = null;
    this.linked = null;
    this.runIdx = { probe: new Map(), check: new Map(), batch: new Map() };
    this.travelling = new Set();
    this.commits = null;
    this.bringing = new Set();
    this.outsideOpen = new Map();
    this.outsideRepo = new Map();
    this.outsideHeld = new Map();
    this.outsideTaken = null;
    this.outsideBranches = new Map();
    // the gaps his words let out, by the change or the requirement they are of, and the commits, each as he was shown it (gaps.mjs)
    this.letOut = new Map();
    this.commitsLetOut = new Map();
    // what other machines landed and somebody still has to judge, as their record says it
    this.elsewhere = { flags: new Map(), debt: new Map() };
  }

  // A page asks of each card and probe for its runs; scanning every recorded run for each of them took seconds on a long board.
  indexRun(r, keys = ['probe', 'check', 'batch']) {
    for (const k of keys) {
      if (r[k] == null) continue;
      const m = this.runIdx[k];
      const list = m.get(r[k]);
      if (!list) m.set(r[k], [r]);
      else if (!list.length || list.at(-1).n <= r.n) list.push(r);
      else list.splice(list.findIndex((x) => x.n > r.n), 0, r);
    }
  }

  runsOfProbe(id) { return this.runIdx.probe.get(id) ?? []; }
  siftsOn(on) { return this.siftIdx.get(on) ?? []; }
  runsOfCheck(check) { return this.runIdx.check.get(check) ?? []; }
  runsOfBatch(id) { return this.runIdx.batch.get(id) ?? []; }

  get loop() { return this.init?.loop ?? null; }
  get target() { return this.config.get('target') ?? this.init?.target ?? null; }
  branchOf(repo) {
    const name = repo ?? this.product;
    return (name ? this.config.get(`target.${name}`) : null) ?? this.target;
  }

  get product() { return this.config.product; }

  // What names no repository belongs to the product, whether it was recorded before the product was named or after: a batch, a run, a push or a card that names
  // none is of the same repository as one that names the product. The entry itself keeps what it was recorded with.
  repoKey(repo) { return repo == null || repo === this.product ? '' : repo; }
  sameRepo(x, y) { return this.repoKey(x) === this.repoKey(y); }
  // the name a line for a person gives beside its work: none for the product
  otherRepo(repo) { return this.repoKey(repo) || null; }

  // the repositories these name, each once, and always the one that needs no name
  reposOf(named) { return new Set([null, ...named].map((r) => r ?? this.product)); }
  get mode() { return this.init?.mode ?? 'local'; }

  // A process shares the events it read between all the boards it folds (store.mjs), frozen; the handlers below keep and change
  // parts of them, so a board works on its own copy of each, but for the check runs: they are most of a long record, and no handler changes one.
  apply(e) {
    if (GIVES.test(e.do)) e = fixed(ownCopy(e));
    else if (Object.isFrozen(e) && !SHARED.has(e.do)) e = ownCopy(e);
    this.events.push(e);
    this.byId.set(e.id, e);
    if (this.past) bringBack(this, e);
    this.n = Math.max(this.n, e.n);
    this.at = e.at;
    if (e.by === 'owner') this.ownerActs.push(MACHINE_ACTS.has(e.do) ? actAlone(e) : e);
    keepWritten(this, e);
    const h = HANDLERS[e.do];
    const from = e.card === undefined ? undefined : this.cards.get(e.card)?.from_cards;
    const was = TURNS.has(e.do) || PROVES.has(e.do) ? [...this.travelling] : [];
    if (h) h(this, e);
    if (this.travelling.size) keepHeld(this, e);
    keepLasts(this, e);
    keepTally(this, e, FREE_BACKS);
    keepProofs(this, e, from);
    const follows = this.bringing.size > 0 && MOVES_LEAVES.has(e.do);
    if (follows) followAll(this, e);
    const turned = (TURNS.has(e.do) || PROVES.has(e.do)) && this.travelling.size > 0 && turnChanges(this, e);
    if (turned && this.bringing.size) followAll(this, e);
    if (turned || e.do === 'batch.revert') turnedProofs(this, e, was);
    if (MOVES_LEAVES.has(e.do)) movedProofs(this, e, turned);
    settleProofs(this, e);
    keepCuts(this, e);
    if (this.letOut.size || this.commitsLetOut.size) keepWords(this, e, TURNS.has(e.do) || PROVES.has(e.do));
  }

  create(kind, e, obj) {
    const map = this[KINDS[kind].map];
    obj.id = e.id;
    obj.kind_ = kind;
    obj.no = e.no;
    obj.first = e.no;
    obj.n = e.n;
    obj.at = e.at;
    obj.by = e.by;
    if (e.words != null) obj.words = e.words;
    if (e.via != null) obj.via = e.via;
    map.set(e.id, obj);
    const nos = this.nos[kind];
    if (typeof e.no === 'string') {
      obj.alias = e.no;
      if (!nos.has(e.no)) nos.set(e.no, e.id);
    } else if (nos.has(e.no)) {
      obj.dup = true;
      this.dups.push(obj);
    } else nos.set(e.no, e.id);
    return obj;
  }

  entity(id) {
    for (const k of Object.values(KINDS)) {
      const v = this[k.map].get(id);
      if (v) return v;
    }
    return null;
  }

  label(x) {
    const ent = typeof x === 'string' ? this.entity(x) : x;
    return ent ? label(ent.kind_, ent.no) : String(x);
  }

  // the thing somebody names: of one that ended the board has only its line, and whoever asks for it by its number gets the whole of it,
  // and of a batch or a review the whole of the cards it holds
  wholeOf(thing) {
    if (!thing || !this.past) return thing;
    const held = { card: () => [thing], change: () => [thing], batch: () => this.cardsOf(thing.cards), review: () => this.cardsOf(this.reviewScope(thing)) }[thing.kind_]?.() ?? [];
    for (const one of held) if (one.over) makeWhole(this, one);
    // of a proposal that a pruning closed the proposal itself says what it was
    for (const knock of thing.kind_ === 'pruning' ? thing.knocks : []) {
      const card = this.cards.get(knock.card);
      if (!card?.over || !knock.standing) continue;
      const { plain, why, from, beyond, argues } = this.past.whole(card, this);
      Object.assign(knock, { plain, why, from, beyond, argues });
    }
    return thing;
  }

  find(kind, no) {
    const id = this.nos[kind].get(no);
    return id ? this[KINDS[kind].map].get(id) : kind === 'duty' ? textOfEnded(this, no) : null;
  }

  findLabel(p) {
    return p ? this.find(p.kind, p.no) ?? (p.alt != null ? this.find(p.kind, p.alt) : null) : null;
  }

  cardOf(text) {
    if (text == null || text === '') return null;
    const p = parseLabel(String(text));
    return p?.kind === 'card' ? this.find('card', p.no) : null;
  }

  cardsOf(ids) {
    return (ids ?? []).map((id) => this.cards.get(id)).filter(Boolean);
  }

  // the words of a text that somebody agreed, as they are compared with those of a requirement
  textAgreed(parts) {
    return agreedText(parts);
  }

  scopeCardNumbers(scope) {
    return (scope ?? []).map((s) => (s.startsWith('card:') ? `card:${this.cardsOf(s.slice(5).split(',')).map((c) => c.no).join(',')}` : s));
  }

  // The moment what changed counts from (4.1): the start of today on the machine's clock.
  get since() {
    if (!this._since) this._since = this.sinceAt(startOfDay(clockMs()));
    return this._since;
  }

  get numbering() {
    return numberingOf(this.numbers);
  }

  get actCount() {
    return [...this.actsBy.values()].reduce((sum, count) => sum + count, 0);
  }

  machineOf(writer) {
    return this.machinesOf.get(writer)?.last ?? null;
  }

  // every act of the board, the oldest first: of those before a board that was read only what the history says of them (lib/record/domain/lines.mjs)
  acts() {
    return this.past ? [...this.past.acts(), ...this.events] : this.events;
  }

  // an edit of a card by a worker of the batch that has it, as its report makes one: the document it hands in is no change of the plan
  isItsWork(e) {
    const card = e.do === 'card.edit' ? this.cards.get(e.card) : null;
    return !!card && this.inOpenBatch(card) && this.batchOf(card).workers.includes(e.by);
  }

  // the questions below are about the whole past of the board, which it alone walks
  takenSince(n, ids) {
    if (this.past) return ids.flatMap((id) => this.takenNow(n, id));
    return takenSince(this.events, n, ids);
  }

  takenNow(n, id) {
    const { carried } = this.cards.get(id) ?? {};
    const batches = [...this.batches.values()].filter((x) => x.n > n && x.cards.includes(id));
    return [...(carried?.n > n ? [{ card: id, carrier: carried.carrier }] : []), ...batches.map((x) => ({ card: id, batch: x.no }))];
  }

  tagActs(tag) {
    return this.acts().filter((e) => (actName(e.do) === 'tag' && e.tag === tag) || (e.do === 'tick' && !e.card && tickedTag(e) === tag)).map((e) => ({
      at: e.at, by: e.by, words: e.words ?? null,
      what: e.do === 'tick' ? (e.index == null ? 'ticked' : `ticked criterion ${e.index + 1}`) : tagEventText(e, this.loopedParents.has(e.id)),
    }));
  }

  // what shaped the plan after the act numbered `upTo`: the last such act on each card, and late: the cards that an act of an earlier day shaped, which came since
  shapedSince(upTo) {
    const last = new Map();
    const agreed = new Set();
    const late = new Set();
    let lastTag = null;
    const working = new Map();
    for (const e of this.acts()) {
      let work = e.work ?? false;
      if (e.do === 'batch.open') for (const id of e.cards ?? []) working.set(id, new Set(this.batches.get(e.id)?.workers ?? [e.worker]));
      else if (ENDS.includes(e.do)) for (const id of this.batches.get(e.batch)?.cards ?? []) working.delete(id);
      else if (e.do === 'card.return') working.delete(e.card);
      else if (e.do === 'card.edit') work ||= !!working.get(e.card)?.has(e.by);
      if (e.n <= upTo || !SHAPING.includes(e.do) || work) continue;
      const ids = touched(e);
      if (!this.isSince(e)) {
        for (const id of ids ?? []) late.add(id);
        continue;
      }
      if (!ids) lastTag = e;
      else for (const id of ids) last.set(id, e);
      if (e.do === 'card.agree') for (const id of e.cards ?? []) agreed.add(id);
    }
    return { last, agreed, lastTag, late };
  }

  // the board as it stood after the act numbered `upTo`: the key stays while the acts up to it do, and `then` folds them
  pastUpTo(upTo) {
    if (this.past) return this.past.upTo(upTo);
    const events = this.events.filter((e) => e.n <= upTo);
    let h = 0x811c9dc5;
    for (const e of events) for (let i = 0; i < e.id.length; i++) h = Math.imul(h ^ e.id.charCodeAt(i), 0x01000193);
    return { key: `${upTo}:${events.length}:${h >>> 0}`, then: () => fold(events) };
  }

  // The events that came after those this board was folded from: it is then the board a fold of all of them gives. What a fold leaves for its end, and what
  // a command put on the board to answer from, comes off first.
  more(events) {
    this.oracle = null;
    lookers.delete(this);
    this.ender = undefined;
    this.landing = new Set();
    for (const c of this.cards.values()) c.repo = undefined;
    this.reused();
    this.folding = true;
    for (const e of events) this.apply(e);
    this.folding = false;
    this.linked = null;
    settleRepos(this);
    return this;
  }

  // A board kept for a later round counts its day again, from that round, and forgets each answer. So what is remembered of a board stands in its memo: kept
  // anywhere else by the board, it would outlive what came since.
  reused() {
    this._since = null;
    this.memo.clear();
    return this;
  }

  // Whether something is of a moment or later, by its own time and never by its number: an act that waited on a machine out of reach keeps its time, and gets its
  // number when it is sent. A record's time holds whole seconds, so what is of the same second as the moment counts as after it.
  isSince(thing, { at } = this.since) {
    return Date.parse(thing.at) + 1000 > Date.parse(at);
  }

  // n: the number of the last act before the first one since that moment
  sinceAt(ms) {
    const since = { at: new Date(ms).toISOString() };
    const acts = this.acts();
    const first = acts.reduce((n, e) => (e.n < n && this.isSince(e, since) ? e.n : n), Infinity);
    return { n: acts.reduce((n, e) => (e.n < first && e.n > n ? e.n : n), 0), ...since };
  }

  // a longer question asked while the record is read: what it works out on the way is kept until it is answered
  settled(fn) {
    const { folding } = this;
    // kept from one such question to the next, only while the record is read
    if (folding) this.linked ??= this.linksNow();
    this.folding = false;
    this.memo.clear();
    try {
      return fn();
    } finally {
      this.folding = folding;
      this.memo.clear();
    }
  }

  m(key, fn) {
    if (this.folding) return fn();
    if (!this.memo.has(key)) this.memo.set(key, fn());
    return this.memo.get(key);
  }

  // what hangs under what, worked out at most once after each event that moves a card or a tag: thousands of decisions ask for it while the record is read
  treeNow() {
    this.tree ??= this.growTree();
    return this.tree;
  }

  growTree() {
    return { lines: new Map(), above: new Map() };
  }

  // a card named here changed only its own links; was: those it had before, none for one just filed
  treeMoved(card = null, was = null) {
    this.tree = null;
    if (!card) this.linked = null;
    if (!this.linked) return;
    if (was) linkOut(this.linked, was);
    linkIn(this.linked, card);
  }

  contains(repo, ancestor, commit) {
    if (!ancestor || !commit) return false;
    if (ancestor === commit) return true;
    return this.oracle ? this.oracle(repo, ancestor, commit) : false;
  }

  batchOf(card) {
    return card.batch ? this.batches.get(card.batch) : null;
  }

  inOpenBatch(card) {
    const b = this.batchOf(card);
    return !!b && OPEN_BATCH.has(b.state) && b.active.includes(card.id);
  }

  // How a batch stands, in the one word every question about it starts from: as its own acts left it, or freed once another machine took its cards from it.
  standOf(batch) {
    return this.isFreed(batch) ? 'freed' : batch.state;
  }

  isOpenBatch(batch) {
    return OPEN_BATCH.has(this.standOf(batch));
  }

  openBatches() {
    return [...this.batches.values()].filter((b) => this.isOpenBatch(b));
  }

  freedBatches() {
    return [...this.batches.values()].filter((b) => this.isFreed(b));
  }

  // the commit that has the work of this batch on the target, though the record holds no landing of it, or null
  reached(batch) {
    return lookers.get(this)?.(batch) ?? null;
  }

  // The batch whose work with this card is on the target though the card was freed, and whose landing the record does not hold yet: { batch, commit }, or null
  reachedWith(card) {
    if (!this.past) return null;
    return this.m(`reached:${card.id}`, () => this.freedBatches().filter((x) => x.active.includes(card.id)).map((batch) => ({ batch, commit: this.reached(batch) })).find((x) => x.commit) ?? null);
  }

  liveBatch(x) {
    return !!x && (this.isOpenBatch(x) || (x.state === 'landed' && !x.reverted));
  }

  // A batch of this machine whose cards were freed on another one: a card of it names no batch any more, or one that took it since. Its file still reads as open,
  // for what this machine has yet to do about it.
  isFreed(batch) {
    if (!this.past || !OPEN_BATCH.has(batch.state)) return false;
    return this.cardsOf(batch.active).some(({ batch: now }) => now !== batch.id && !(this.batches.get(now)?.n < batch.n));
  }

  // Two clones may file a card each for the same criteria before either hears of the other, and the second card is dropped then. A batch opened on it by that
  // time would bring the same work a second time.
  secondBatches() {
    return this.m('secondBatches', () => {
      const out = [];
      const live = [...this.batches.values()].filter((x) => this.liveBatch(x));
      for (const c of this.cards.values()) {
        const first = c.mark === 'dropped' && c.twinOf ? this.cards.get(c.twinOf) : null;
        if (!first || first.mark === 'dropped') continue;
        const theirs = live.filter((x) => x.active.includes(first.id));
        for (const x of live.filter((y) => y.active.includes(c.id))) {
          const open = this.isOpenBatch(x) ? [x] : theirs.filter((y) => this.isOpenBatch(y));
          if (open.length) out.push({ card: first, dropped: c, batches: [...theirs, x], open, landed: this.isOpenBatch(x) ? null : x });
        }
      }
      return out;
    });
  }

  secondOf(batch) {
    return this.secondBatches().find((t) => t.open.some((x) => x.id === batch.id)) ?? null;
  }

  slotBatches() {
    return this.openBatches().filter((x) => !this.prWaits(x) && !this.landsByEngine(x) && !this.answerWait(x) && !this.cardWait(x));
  }

  landsByEngine(batch) {
    if (batch.state !== 'reported' || !this.engine.on || !this.config.get('land.auto') || this.deliversPr(batch.repo ?? null) || batch.here || (batch.result ?? 'merge') !== 'merge') return false;
    return !this.needsReview(batch) && !this.batchHold(batch) && this.greenTip(batch);
  }

  greenTip(batch) {
    const lc = this.config.landCheck();
    if (!lc) return true;
    const known = this.knownRed(batch.repo ?? null).some((k) => k.check === lc && !batch.active.includes(k.card.id));
    const ran = batch.tally.greens.get(greenKey(batch.tip, lc));
    return ran === true || (known && ran === false);
  }

  dispatchSlots() {
    const free = this.config.get('wip') - this.slotBatches().length;
    if (!this.deliversAnyPr()) return Math.max(0, free);
    return Math.max(0, Math.min(free, this.config.get('pr.open') - this.openBatches().filter((x) => this.prWaits(x)).length));
  }

  prWaits(batch) {
    return this.deliversPr(batch.repo ?? null) && !batch.here && batch.state === 'reported' && !!batch.green && batch.green.tip === batch.tip;
  }

  lastLook(batch) {
    return batch.looks[batch.looks.length - 1] ?? null;
  }

  joinedUnreported(batch) {
    const last = batch.reports[batch.reports.length - 1]?.n ?? 0;
    return batch.joined.filter((j) => j.n > last && batch.active.includes(j.card)).map((j) => j.card);
  }

  remarkFiled(url) {
    return [...this.cards.values()].some((c) => c.remark?.url === url) || [...this.questions.values()].some((q) => q.remark?.url === url);
  }

  unfiledRemarks(batch) {
    const look = this.lastLook(batch);
    return (look?.remarks ?? []).filter((u) => !this.remarkFiled(u));
  }

  ownerMerges(batch) {
    return this.config.mergeBy(batch.repo ?? null) === 'owner';
  }

  mergeWaitsOnOwner(batch) {
    const look = this.lastLook(batch);
    const report = batch.reports[batch.reports.length - 1]?.n ?? 0;
    return this.inPr(batch) && this.ownerMerges(batch) && !!look && look.n > report && look.mergeable && look.gates === 'green' && !this.unfiledRemarks(batch).length && !this.joinedUnreported(batch).length && !this.batchHold(batch);
  }

  deliversPr(repo = null) {
    return this.config.deliverOf(repo) === 'pr';
  }

  deliversAnyPr() {
    return this.config.deliversAnyPr();
  }

  deliversPush(repo = null) {
    return this.config.deliverOf(repo) === 'push';
  }

  // the target is the branch on the remote, and the one of the same name on this machine only follows it
  landsAtRemote(repo = null) {
    return this.config.deliverOf(repo) !== 'local';
  }

  // whether several machines work this board and share their code; a board kept as the entries of its past asks for no gate
  sharesCode() {
    return !!this.past && this.mode === 'shared';
  }

  inPr(batch) {
    return this.deliversPr(batch.repo ?? null) && batch.state === 'reported' && !!batch.pr && !!batch.green && batch.green.tip === batch.tip;
  }

  requestOf(card) {
    const tags = card.tags.filter((t) => !TOOL_TAGS.has(t)).sort();
    const out = this.outRef(card);
    const refs = out ? [out] : [...(card.refs ?? [])].sort();
    return { tags, refs, key: JSON.stringify([tags, refs]) };
  }

  prBatches() {
    return this.openBatches().filter((x) => this.inPr(x));
  }

  standsOn(batch) {
    const x = batch.on ? this.batches.get(batch.on) : null;
    return x && this.isOpenBatch(x) ? x : null;
  }

  belowMoved(batch) {
    const x = this.standsOn(batch);
    return x && x.tip && batch.onTip && x.tip !== batch.onTip ? x : null;
  }

  orphanOf(batch) {
    const x = batch.on ? this.batches.get(batch.on) : null;
    return x && !this.isOpenBatch(x) && x.state !== 'landed' ? x : null;
  }

  // its branch holds the work of a batch that ended without landing, right under it or further down
  holdsEnded(batch) {
    const seen = new Set();
    for (let x = batch; x && !seen.has(x.id); x = this.standsOn(x)) {
      if (this.orphanOf(x)) return true;
      seen.add(x.id);
    }
    return false;
  }

  stackDepth(batch) {
    const seen = new Set([batch.id]);
    let d = 1;
    for (let x = this.standsOn(batch); x && !seen.has(x.id); x = this.standsOn(x)) {
      seen.add(x.id);
      d++;
    }
    return d;
  }

  below(batch, other) {
    const seen = new Set();
    for (let x = this.standsOn(other); x && !seen.has(x.id); x = this.standsOn(x)) {
      if (x.id === batch.id) return true;
      seen.add(x.id);
    }
    return false;
  }

  prOf(card) {
    const x = this.batchOf(card);
    return x && this.inOpenBatch(card) && this.inPr(x) && !this.holdsEnded(x) ? x : null;
  }

  dispatchBlockers(card) {
    return this.blockers(card).filter((x) => !(x.kind === 'after' && this.prOf(x.card)));
  }

  holdingBack(card) {
    const list = this.dispatchBlockers(card);
    if (!this.deliversPr(card.repo ?? null) || this.column(card) !== 'ready') return list;
    const st = this.stackFor([card]);
    if (st.two) return [...list, { kind: 'two', batches: st.two }];
    return st.deep ? [...list, { kind: 'deep', card: st.via?.after, area: st.area, batch: st.deep }] : list;
  }

  stackFor(cards) {
    const repo = cards[0]?.repo ?? null;
    const ons = new Map();
    const vias = new Map();
    for (const c of cards) {
      for (const x of this.blockers(c)) {
        const pr = x.kind === 'after' ? this.prOf(x.card) : null;
        if (!pr) continue;
        ons.set(pr.id, pr);
        vias.set(pr.id, { card: c, after: x.card });
      }
    }
    const tallest = () => [...ons.values()].filter((x) => ![...ons.values()].some((y) => y.id !== x.id && this.below(x, y)));
    const areas = new Map();
    let held = null;
    for (const area of new Set(cards.map((c) => c.area).filter(Boolean))) {
      const open = this.openBatches().filter((x) => this.sameRepo(x.repo, repo) && x.area === area && this.holdsArea(x) && !this.holdsEnded(x));
      if (!open.length) continue;
      const tops = open.filter((x) => !open.some((y) => this.standsOn(y)?.id === x.id));
      if (!this.deliversPr(repo) || tops.length !== 1 || !this.inPr(tops[0])) {
        held ??= { held: tops.find((x) => !this.inPr(x)) ?? tops[0] ?? open[0], area };
        continue;
      }
      ons.set(tops[0].id, tops[0]);
      areas.set(tops[0].id, area);
    }
    const list = tallest();
    if (list.length > 1) return { two: list };
    const on = list[0] ?? null;
    if (held) return { ...held, on };
    if (on && this.stackDepth(on) + 1 > this.config.get('pr.depth')) return { deep: on, on, via: vias.get(on.id), area: areas.get(on.id) };
    return { on };
  }

  workerAttempts(batch) {
    return triesUsed(batch, isAttempt);
  }

  attemptsUsed(batch) {
    return batch.tally.workers.some(isAttempt) ? this.workerAttempts(batch) : backsCharged(batch);
  }

  markersWaiting(batch) {
    const f = batch.lastBack;
    return batch.state !== 'landed' && f?.kind === 'markers' && !(batch.markersFine && batch.markersFine.n > f.n);
  }

  markersCleared(batch, found) {
    const ok = batch.markersFine;
    return !!ok && found.every((m) => ok.files.includes(m.replace(/:\d+$/, '')));
  }

  // a check red on the target by itself, with the open defect that fixes it; a record from before kept only the landing check's run
  knownFixes(repo) {
    return this.m(`knownFixes:${repo ?? ''}`, () => {
      const fixing = (id) => {
        const c = this.cards.get(id);
        return c && !c.landed && !c.done && !['dropped', 'parked'].includes(this.column(c)) ? c : null;
      };
      const told = knownByChecks(this, repo ?? null, fixing);
      const out = new Map(told.map((k) => [k.key, k]));
      for (const k of this.knownByDefects(repo ?? null, fixing)) {
        const was = out.get(k.key);
        if (!was || was.n < k.n) out.set(k.key, { ...k, card: was?.card ?? k.card });
      }
      return [...out.values()].sort((p, q) => p.n - q.n);
    });
  }

  // a red run on the target files its defects with no landing to say so: the check is known by the open ones, since the run it is red from there
  knownByDefects(repo, fixing) {
    const out = [];
    for (const c of this.cards.values()) {
      const check = c.redTest?.check;
      const from = check && c.from ? this.runs.get(c.from) : null;
      if (!from || from.exit === 0 || !this.isVerdict(from, check) || !this.sameRepo(c.repo, repo) || !fixing(c.id)) continue;
      // a halving runs older commits after the tip, and what passes there mends nothing
      const there = this.verdictsOf(check, repo).filter((r) => r.n >= from.n && !deeper(from, r));
      const green = there.findIndex((r) => r.exit === 0);
      const run = (green < 0 ? there : there.slice(0, green)).at(-1);
      if (run && !out.some((k) => k.check === check)) out.push({ key: `check:${check}`, check, probe: null, card: c, run: run.id, commit: run.commit, n: run.n, batch: null });
    }
    return out;
  }

  // a known check guards again once it is green on the target: on its tip, or at a commit the target took at a landing; without a repository, every repository's
  knownRed(repo) {
    if (repo === undefined) return this.allKnownRed();
    return this.m(`knownRed:${repo ?? ''}`, () => {
      const fixes = this.knownFixes(repo).filter((k) => !k.probe);
      const green = (check) => this.verdictOnTarget(check, repo)?.exit === 0;
      const out = fixes.filter((k) => !green(k.check)).map((k) => ({ ...k, repo: repo ?? null, gate: null, part: k.probe ?? k.check, broke: [] }));
      for (const g of this.gateKnown(repo)) {
        const key = `check:${g.part}`;
        if (out.some((k) => k.key === key) || green(g.part)) continue;
        out.push({ ...g, key, check: g.part, probe: null, repo: g.repo ?? null, run: null });
      }
      return out;
    });
  }

  // the last verdict of a known check on its target while it is red there: what the target fails by itself, to tell a landing's own failures from it
  knownBase(k) {
    const now = this.verdictOnTarget(k.check, k.repo);
    return now && now.exit !== 0 ? now : null;
  }

  // whether a run ended with a verdict of the whole check on the target: not one that was cut off, could not start, ran only chosen tests or ran on changed files
  isVerdict(r, check) {
    return r.check === check && !r.dirty && ownOutcome(r) != null && r.cmd === this.config.check(check)?.cmd && this.onTarget(r)
      && (!r.detached || (r.endCommit ?? null) === (r.commit ?? null));
  }

  // the verdicts of a check on the target of a repository, the newest first
  verdictsOf(check, repo) {
    return this.m(`verdicts:${check}:${repo ?? ''}`, () => (this.lasts.results.get(resultKey(check)) ?? []).filter((r) => this.sameRepo(r.repo, repo) && this.isVerdict(r, check)));
  }

  // The run that says how a check stands on the target now, or null: whatever asks whether a check is red there asks this.
  // The newest code speaks, not the newest run: a halving runs older commits after the tip, and a long run can end after the target moved on.
  // Where another machine ran the check on newer code since and it went the other way, no run of this one says how it stands.
  verdictOnTarget(check, repo) {
    return this.m(`verdict:${check}:${repo ?? ''}`, () => {
      const now = this.verdictsOf(check, repo).reduce((was, r) => (!was || deeper(r, was) ? r : was), null);
      const last = this.proofs.last.get(`${this.repoKey(repo)}\0${check}`);
      return now && last?.no === null && (last.exit === 0) !== (now.exit === 0) ? null : now;
    });
  }

  allKnownRed() {
    const repos = this.reposOf([...this.batches.values(), ...this.gateRuns].map((x) => x.repo ?? null));
    return [...repos].flatMap((r) => this.knownRed(r));
  }

  knownText(k) {
    return `${k.check} (card ${k.card.no} fixes it)`;
  }

  workersOf(card) {
    const b = this.batchOf(card);
    return b ? b.workers : [];
  }

  // one put away tag puts a card away; the repair the tool filed for a red result goes only when every tag of work it carries has
  seriesParked(card) {
    const away = (t) => this.parkedAbove(t) !== null;
    if (!card.redFiled) return card.tags.some(away);
    const work = card.tags.filter((t) => t !== 'flaky');
    return work.length > 0 && work.every(away);
  }

  requirement(cls) {
    return this.config.review(cls ?? 'standard');
  }

  // the commit such a batch lands at is another batch's: nothing of it is this one's to judge or to undo
  broughtNothing(b) {
    return !!b.reports.at(-1)?.empty;
  }

  // every probe a batch replaces, its own cards' or another card's standing one: a reviewer judges each before the batch lands;
  // a landing recorded without its requirement is from when only a replacement of its own card's probe waited for a review
  replacements(b) {
    return b.landed?.ownOnly ? this.swaps(b) : twinsOf(b);
  }

  // the named tests of requirements a batch does not serve that its last report's branch edits: such a batch is reviewed before it lands
  namedEdits(b) {
    return b.reports.at(-1)?.edits ?? [];
  }

  swaps(b) {
    return twinsOf(b).filter((t) => t.own);
  }

  // approved as it stands now: a command, a file or a commit that changed since is a new swap
  swapsApproved(b) {
    return this.replacements(b).every((t) => b.tally.approvedTwins.has(twinKey(t)));
  }

  batchRequirement(b) {
    if (this.replacements(b).length || this.namedEdits(b).length || this.describedFindings(b).length) return 'before';
    const ruled = b.cards.filter((id) => !b.active.includes(id) && this.cards.get(id)?.stuck?.lands && this.cards.get(id).stuck.batch === b.id);
    return strictest(this.cardsOf([...b.active, ...ruled]).map((c) => this.requirement(c.class)));
  }

  batchReviews(b) {
    return b.reviews.map((id) => this.reviews.get(id)).filter(Boolean);
  }

  roundsSpent(b) {
    return b.tally.rounds.size;
  }

  lastVerdict(b) {
    return b.tally.verdict;
  }

  // the command that shows a finding, or the twin that stands in its place now
  standingProbe(id) {
    let p = id ? this.probes.get(id) : null;
    while (p?.retired?.twin) p = this.probes.get(p.retired.twin);
    return p && !p.retired ? p : null;
  }

  // a finding shown by a named result or a command tells by itself when it is mended; one that is only described needs another round
  showsItself(f) {
    return !!f.shown || !!this.standingProbe(f.probe);
  }

  // the confirmed findings a batch still has to mend
  standingFindings(b) {
    return b.tally.mends.filter((x) => !x.end);
  }

  // "V2.1", the first finding of a verdict, as a report, a command and show name it
  findingLabel(key) {
    const at = key.lastIndexOf(':');
    return `V${this.reviews.get(key.slice(0, at))?.no ?? '?'}.${Number(key.slice(at + 1)) + 1}`;
  }

  findingKey(label) {
    const m = String(label ?? '').trim().match(/^V?([\w-]+)\.(\d+)$/i);
    const r = m ? [...this.reviews.values()].find((x) => String(x.no) === m[1]) : null;
    return r?.verdict?.findings[Number(m[2]) - 1]?.confirmed ? `${r.id}:${Number(m[2]) - 1}` : null;
  }

  // the owner's own words a finding says the work breaks: a rule or a boundary of his, or a criterion he agreed; null for a broken test and for what an agent alone wrote
  ownersWords(f) {
    const x = f.breaks;
    if (!x || x.test != null) return null;
    const d = this.decisions.get(x.ref);
    if (d) return d.boundary || d.words || d.by === 'owner' ? { decision: d } : null;
    const c = this.cards.get(x.ref);
    const k = c && Number.isInteger(x.criterion) ? x.criterion : null;
    const at = c?.kind !== 'requirement' && k != null ? this.leafAt(c, k - 1) : null;
    const held = at?.req ?? c;
    return held?.accepted?.by === 'owner' ? { card: held, criterion: at ? at.index + 1 : k } : null;
  }

  // Where a confirmed finding stands: `ended`, with who and why, on an open `batch`, on the `list` the owner reads, or, after its batch was cancelled, with its open `card`
  findingState(key, finding) {
    const batches = [...this.batches.values()].filter((x) => this.isOpenBatch(x) && this.standingFindings(x).some((y) => y.key === key));
    if (batches.length) return { state: 'batch', batches };
    const end = this.endedFindings.get(key);
    if (end && end.how !== 'list') return { state: 'ended', end };
    const card = this.cards.get(end ? end.card : finding.about);
    if (card?.mark === 'dropped') return { state: 'ended', end: { how: 'dropped', by: card.markBy, card: card.id, why: card.markWhy ?? card.markWords, at: card.markAt } };
    return { state: end ? 'list' : 'card', card, end };
  }

  // the findings of a batch or about a card that a review of the finding or whoever leads the board ended, each to be said wherever that work is read
  endedOf(pick) {
    const out = [];
    for (const [key, end] of this.endedFindings) {
      if (end.how !== 'lead' && !(end.how === 'review' && end.why && ['wrong', 'mended'].includes(end.says))) continue;
      const at = key.lastIndexOf(':');
      const review = this.reviews.get(key.slice(0, at));
      const finding = review?.verdict?.findings[Number(key.slice(at + 1))];
      if (finding && pick({ key, end, review, finding })) out.push({ key, end, finding });
    }
    return out;
  }

  // what he reads beside the list, until the next release: a finding the lead ended without his words, and one about his words that a review called wrong
  endedUnasked() {
    const last = Math.max(0, ...[...this.releases.values()].map((x) => x.n));
    return this.endedOf(({ end, finding }) => !end.words && end.n > last && (end.how === 'lead' || (end.says === 'wrong' && this.ownersWords(finding))));
  }

  // the review of one finding, which judges whether the finding itself holds
  findingReview(b, key) {
    return this.batchReviews(b).find((r) => r.finding === key && !r.verdict) ?? null;
  }

  // the last review of a finding on a batch that said it stands
  upheld(b, key) {
    return this.batchReviews(b).findLast((r) => r.finding === key && r.verdict?.says === 'stands') ?? null;
  }

  // the findings that alone sent a batch back while its worker says each is wrong, until a review of it or the lead answers: no worker starts on the batch meanwhile
  disputes(b) {
    const said = b.reports.at(-1);
    const back = b.state === 'back' && said ? this.standingFindings(b).filter((x) => b.lastBack?.unmended?.includes(x.key)) : [];
    const open = back.map((x) => ({ ...x, why: said.disputes.find((d) => d.key === x.key)?.why }));
    return open.every((x) => x.why && !(this.upheld(b, x.key)?.verdict.n > said.n)) ? open : [];
  }

  describedFindings(b) {
    return this.standingFindings(b).filter((x) => !this.showsItself(x.finding));
  }

  // the findings about a card that its next batch starts with
  findingsOn(id) {
    return (this.cardFindings.get(id) ?? []).filter((x) => !this.endedFindings.has(x.key));
  }

  passedAt(b) {
    const v = this.lastVerdict(b);
    if (!v || this.describedFindings(b).length) return null;
    if (v.verdict.verdict === 'approve') return { review: v, tip: b.tally.carried ?? v.to ?? null };
    return { review: v, tip: b.tally.probed?.tip ?? null, probes: true };
  }

  reviewPassed(b) {
    const p = this.passedAt(b);
    if (!p || !this.swapsApproved(b)) return false;
    if (p.probes && p.tip == null) return true;
    return (b.tip ?? null) === p.tip;
  }

  afterPass(b) {
    const p = this.passedAt(b);
    return !!p && p.tip != null && ((b.tip ?? null) !== p.tip || !this.swapsApproved(b));
  }

  needsReview(b) {
    return this.batchRequirement(b) === 'before' && !this.reviewPassed(b);
  }

  openReview(b) {
    return this.batchReviews(b).find((r) => !r.verdict && !r.finding) ?? null;
  }

  isOpenReview(r) {
    const batch = this.batches.get(r.batch);
    return !r.verdict && (r.kind !== 'batch' || (!!batch && this.isOpenBatch(batch)));
  }

  openReviews() {
    return [...this.reviews.values()].filter((r) => this.isOpenReview(r));
  }

  landCheckName() {
    return this.config.landCheck();
  }

  runOk(card, check) {
    if (!check) return null;
    const ok = (r) => r.check === check && r.configured && r.state === 'done' && r.exit === 0 && r.expect !== 'fail' && !r.dirty
      && (!r.detached || (r.endCommit ?? null) === (r.commit ?? null));
    return this.greenAt(card, ok, this.runsOfCheck(check));
  }

  onTarget(r) {
    if (r.where === 'target') return true;
    if (r.where !== 'landing' || !r.commit) return false;
    const ids = r.batch ? [r.batch] : r.group ?? [];
    // of a landing that is only history the board may hold no more than what it brought to the target
    if (ids.some((id) => !this.batches.has(id)) && this.targetMoves.has(r.commit)) return true;
    return ids.map((id) => this.batches.get(id)).some((x) => !!x && (x.landed?.commit === r.commit || (!!x.landed?.checked && x.landed.checked === r.commit) || x.reverted?.commit === r.commit || (!!x.reverted?.checked && x.reverted.checked === r.commit)));
  }

  greenAt(card, pred, runs = [...this.runs.values()]) {
    if (card.landed?.result) {
      for (const r of runs) {
        if (!pred(r) || r.n < card.resetN || r.batch !== card.landed.batch) continue;
        if (card.landed.result === 'report') return r;
        if (r.commit == null) continue;
        if (card.landed.result === 'record' || r.commit === card.landed.tip) return r;
      }
      return null;
    }
    if (card.landed) {
      const commit = card.landed.commit;
      for (const r of runs) {
        if (!pred(r) || r.n < card.resetN) continue;
        if (commit && (r.commit === commit || (card.landed.checked && r.commit === card.landed.checked))) return r;
        if (!commit && r.n > card.landed.n - 50 && (r.batch === card.landed.batch || r.where === 'target')) return r;
      }
      if (!commit) return null;
      for (const r of runs) {
        if (!pred(r) || r.n < Math.max(card.landed.n, card.resetN) || !this.onTarget(r)) continue;
        if (this.sameRepo(r.repo, card.repo) && this.contains(card.repo, commit, r.commit)) return r;
      }
      return null;
    }
    if (card.done) {
      for (const r of runs) {
        if (!pred(r) || r.n <= card.done.n || r.n < card.resetN || r.commit == null) continue;
        if (r.probe || (this.onTarget(r) && this.sameRepo(r.repo, card.repo))) return r;
      }
    }
    return null;
  }

  probeGreen(card, probe) {
    return this.greenAt(card, (r) => r.probe === probe.id && r.state === 'done' && r.exit === 0, this.runsOfProbe(probe.id));
  }

  reviewsCovering(card) {
    const bid = card.landed?.batch ?? card.batch;
    const near = bid ? this.batches.get(bid)?.verdicts ?? [] : [];
    const out = [];
    for (const r of [...near, ...card.verdicts.filter((x) => !near.some((y) => y.id === x.id) && this.looksAt(x, card))].sort((x, y) => x.n - y.n)) {
      if (r.verdict.n < card.resetN) continue;
      const late = r.verdict.verdict === 'findings';
      const about = r.verdict.findings.filter((f) => f.about === card.id || (f.about == null && !late));
      let blocked = about.length > 0;
      if (blocked && !late && card.landed?.batch === r.batch && card.landed.n > r.verdict.n && about.every((f) => f.probe || f.shown)) blocked = false;
      const waits = blocked && late && about.every((f) => f.card && this.cards.get(f.card)) ? about.map((f) => f.card) : null;
      if (waits?.every((id) => this.isDone(this.cards.get(id)))) blocked = false;
      out.push({ review: r, blocked, waits: waits ?? [] });
    }
    return out;
  }

  looksAt(r, card) {
    return Math.max(card.resetN, card.done?.n ?? 0, card.landed?.n ?? 0) < r.n;
  }

  seeOk(card) {
    if (card.landed?.result === 'report') return this.reportSaid(card);
    const workers = this.workersOf(card);
    const since = this.judgedSince(card);
    const s = card.sees.find((x) => x.n > since && !workers.includes(x.by) && x.by !== card.done?.by);
    if (s) return { by: s.by, note: s.note, how: 'see' };
    const r = this.reviewsCovering(card).find((x) => !x.blocked && (since === card.resetN || x.review.verdict.n > since));
    return r ? { by: r.review.reviewer, how: 'review', review: r.review } : null;
  }

  // what a person says of a card counts from here; a repair of a fault is judged only once it has landed
  judgedSince(card) {
    return card.kind === 'defect' && card.brings ? Math.max(card.resetN, card.landed?.n ?? card.done?.n ?? 0) : card.resetN;
  }

  // on a board with no code the report that finished a card is its look: what it said is the proof
  reportSaid(card) {
    const x = this.batches.get(card.landed.batch);
    const r = [...(x?.reports ?? [])].reverse().find((y) => y.cards?.[card.id]);
    return { by: x?.worker ?? null, note: r?.cards[card.id].proof ?? null, how: 'report' };
  }

  // the owner's own look, a tick of his, or his declaration that the card is done: until one of them, a shown result keeps its branch
  ownerLooked(card) {
    return !!card.over || card.sees.some((x) => x.n > card.resetN && x.by === 'owner') || card.ticks.size > 0 || card.done?.by === 'owner';
  }

  cardStatus(card) {
    if (card.over) return { items: [], reviewOk: true, finished: true, satisfied: true };
    return this.m(`status:${card.id}`, () => {
      const items = [];
      const landCheck = this.landCheckName();
      card.criteria.forEach((c, i) => {
        let ok = null;
        let detail = null;
        const named = c.by === 'run' ? this.namedTests(card, i) : null;
        if (named) {
          const x = this.namedAt(card, named);
          ok = x.ok;
          detail = { check: named.check, named: x, ...(x.ok ? { run: x.run } : {}) };
          const open = this.leafTests(card, i).filter((p) => !this.probeGreen(card, p));
          if (open.length) {
            ok = false;
            detail = { check: named.check, named: x, probes: open };
          }
        } else if (c.by === 'run' && this.leafTests(card, i).length) {
          const tests = this.leafTests(card, i).map((p) => ({ probe: p, run: this.probeGreen(card, p) }));
          ok = tests.every((x) => x.run);
          detail = { tests: tests.map((x) => x.probe), probes: tests.filter((x) => !x.run).map((x) => x.probe), run: ok ? tests.map((x) => x.run).sort((x, y) => x.n - y.n).pop() : null };
        } else if (c.by === 'run' && this.leafUntested(card, i)) {
          ok = false;
          detail = { untested: this.leafUntested(card, i) };
        } else if (c.by === 'run' && isMatter(card) && ['show', 'record'].includes(card.landed?.result)) {
          ok = true;
          detail = { report: this.reportSaid(card) };
        } else if (c.by === 'run') {
          const check = c.check || landCheck;
          const r = this.runOk(card, check);
          ok = !!r;
          detail = r ? { run: r } : { check };
        } else if (c.by === 'see') {
          const s = this.seeOk(card);
          ok = !!s;
          detail = s;
        } else if (c.by === 'owner') {
          const since = this.judgedSince(card);
          ok = (card.ticks.has(i) || card.ticks.has('all')) && (since === card.resetN || Math.max(card.tickN?.[i] ?? 0, card.tickN?.all ?? 0) > since);
        } else ok = false;
        items.push({ type: 'criterion', index: i, c, ok, detail });
      });
      for (const pid of card.probes) {
        const p = this.probes.get(pid);
        if (!p || p.retired) continue;
        const r = this.probeGreen(card, p);
        if (!r && card.landed?.result) continue;
        items.push({ type: 'probe', probe: p, ok: !!r, detail: r ? { run: r } : null });
      }
      if (card.landed?.result === 'show') {
        const bare = this.closedByLead(card);
        const closer = bare ? this.closerOf(card) : null;
        const s = this.seeOk(card) ?? closer;
        items.push({ type: 'look', ok: !!s, detail: s });
        if (bare) items.push({ type: 'close', ok: !!closer, detail: closer });
      } else if (this.closedByLead(card)) {
        const closer = this.closerOf(card);
        items.push({ type: 'close', ok: !!closer, detail: closer });
      }
      let reviewOk = true;
      const lb = card.landed ? this.batches.get(card.landed.batch) : null;
      if (lb && lb.landed?.req === 'before' && !this.reviewPassed(lb) && !this.seeOk(card)) reviewOk = false;
      const finished = !!(card.landed || card.done);
      // the items of a matter decide when it closes: never while one is still to go out, and by itself with the last one out
      const satisfied = !this.itemsToGo(card).length && (!!card.done?.out || (!!card.done?.register && !card.landed) || (finished && items.every((x) => x.ok) && reviewOk));
      return { items, reviewOk, finished, satisfied };
    });
  }

  // a reported matter that carries nothing its report could meet
  closedByLead(card) {
    return isMatter(card) && ['record', 'show'].includes(card.landed?.result) && !card.criteria.length;
  }

  // the declaration or, for a shown result, the look of the lead or the owner that closed a matter with no criterion
  closerOf(card) {
    if (card.done && card.done.n > card.landed.n) return card.done;
    if (card.landed.result !== 'show') return null;
    return card.sees.find((x) => x.n > card.resetN && ['owner', 'lead', 'console'].includes(x.by)) ?? null;
  }

  // what goes out from a matter, without what was turned down
  itemsOf(card) {
    return isMatter(card) ? card.items.map((id) => this.duties.get(id)).filter((d) => d.state !== 'skipped') : [];
  }

  itemsToGo(card) {
    return this.itemsOf(card).filter((d) => d.state === 'open');
  }

  column(card) {
    if (card.over) return card.over.how === 'dropped' ? 'dropped' : 'done';
    return this.m(`col:${card.id}`, () => {
      if (card.mark === 'dropped') return 'dropped';
      if (card.kind === 'requirement') {
        if (card.mark === 'deferred' || this.seriesParked(card)) return 'parked';
        if (!card.accepted) return 'ideas';
        return this.requirementState(card).delivered ? 'delivered' : 'agreed';
      }
      if (card.done?.out && this.cardStatus(card).satisfied) return 'done';
      if (this.inOpenBatch(card) || card.holder) return 'doing';
      if (card.landed || card.done) {
        if (this.cardStatus(card).satisfied) return 'done';
        if (card.mark === 'deferred' || this.seriesParked(card)) return 'parked';
        return 'checking';
      }
      if (card.mark === 'deferred' || this.seriesParked(card)) return 'parked';
      if (card.carried && card.accepted) return 'doing';
      if (card.for === 'owner') return 'owner';
      return card.accepted ? 'ready' : 'ideas';
    });
  }

  // the proposals findings left under a branch, a requirement or a card that is its own requirement
  proposalsUnder(card) {
    return this.ledTo(card).filter((c) => isProposal(c) && c.mark !== 'dropped');
  }

  proposalsInTag(tag) {
    const under = (c) => c.tags.some((t) => t === tag || this.tagAncestors(t).includes(tag));
    return [...this.cards.values()].filter((c) => isProposal(c) && c.mark !== 'dropped' && (under(c) || this.cardsOf(c.from_cards).some(under))).sort(byNo);
  }

  // why a proposal reaches the owner: ordered work cannot finish without it, it came back three times, or it goes against his words
  proposalAsks(card) {
    // a proposal a finding filed waits on the list of findings, never in what waits on the owner
    if (!isProposal(card) || card.mark || card.finding) return [];
    const said = [card, ...(card.findings ?? [])];
    const out = [];
    const stopped = this.cardsOf([...new Set(said.map((f) => f.stops).filter(Boolean))]).filter((c) => c.accepted && c.mark !== 'dropped' && !this.isDone(c));
    if (stopped.length) out.push({ kind: 'stops', cards: stopped.map((c) => c.no), text: `work you ordered cannot be finished without deciding it: card${stopped.length > 1 ? 's' : ''} ${stopped.map((c) => c.no).join(' ')}` });
    if (said.length >= 3) out.push({ kind: 'again', times: said.length, text: `it came back ${said.length} times` });
    const words = [...new Set(said.map((f) => f.argues?.ref).filter((id) => ['decision', 'question'].includes(this.entity(id)?.kind_)))];
    if (words.length) out.push({ kind: 'words', refs: words.map((id) => this.label(id)), text: `it goes against your words in ${words.map((id) => this.label(id)).join(' ')}` });
    return out;
  }

  // criteria he agreed are his order of the work
  namesAgreed(card) {
    return !!card.brings?.length && card.brings.every((x) => agreedRequirement(this.cards.get(x.ref)));
  }

  // a matter waits for the owner's own yes, whatever work it came from
  aboutCommissioned(card) {
    if (this.namesAgreed(card)) return true;
    if (card.kind === 'idea' || card.kind === 'requirement' || isMatter(card)) return false;
    if (this.cardsOf(card.caused_by).some((c) => c.accepted) || this.cardsOf(card.from_cards).some((c) => c.accepted)) return true;
    const src = card.from ? this.entity(card.from) : null;
    if (src?.kind_ === 'batch') return true;
    if (src?.kind_ === 'review' && this.cardsOf(this.reviewScope(src)).some((c) => c.accepted)) return true;
    return card.kind === 'defect' && this.landedIn(card.repo ?? null);
  }

  // a fault in the code of a repository where accepted work has landed is a fault in work the owner commissioned
  landedIn(repo) {
    return this.m(`landed:${repo ?? ''}`, () => [...this.cards.values()].some((c) => c.accepted && c.landed && this.sameRepo(this.batches.get(c.landed.batch)?.repo, repo)));
  }

  isDone(card) {
    if (this.folding) return !!(card.landed || card.done);
    return ['done', 'delivered'].includes(this.column(card));
  }

  requirementState(card) {
    return this.m(`req:${card.id}`, () => {
      this.reqVisiting ??= new Set();
      if (this.reqVisiting.has(card.id)) return { cut: [], done: [], seen: [], delivered: false };
      this.reqVisiting.add(card.id);
      try {
        return this.requirementStateOf(card);
      } finally {
        this.reqVisiting.delete(card.id);
      }
    });
  }

  // the changes on their way that a card builds and that are to be read again
  readingAgain(card) {
    if (!this.travelling.size) return [];
    return [...this.travelling].map((id) => this.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && ch.readAgain?.length && ch.cards.includes(card.id));
  }

  // the words of the criteria that the requirements a change retires leave to others, or null for none
  takenOver(ch) {
    const left = changeParts(ch).filter((p) => p.what === 'retire' && p.into?.length).flatMap((p) => (this.cards.get(p.on)?.criteria ?? []).filter((c) => p.into.some((id) => this.cards.get(id)?.criteria.some((x) => sameWords(x, c)))));
    return left.length ? left.map((c) => c.text) : null;
  }

  // the changes that travel with cards to a requirement, not dropped: on their way first, then those in force
  travellingOn(card) {
    return [...this.travelling].map((id) => this.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.applied && partOn(ch, card)).sort(byNo);
  }

  // a change on its way to a requirement, agreed or waiting for the owner's yes, the part of it on that requirement, and how far its cards are
  onItsWay(card) {
    return this.travellingOn(card).filter((ch) => !ch.inForce).map((ch) => ({ ch, part: partOn(ch, card), agreed: changeAgreed(this, ch), ...changeCards(this, ch) }));
  }

  // the agreed changes on their way to a requirement with no criterion of its own yet: it waits on their cards that have not landed
  bringingChanges(card) {
    if (card.kind !== 'requirement' || card.criteria.length) return [];
    return this.onItsWay(card).filter((w) => w.agreed);
  }

  // the cards that build a change to a requirement's text still on its way are not cards of the text in force
  buildingCards(card) {
    return new Set(this.travellingOn(card).filter((ch) => !ch.inForce && partOn(ch, card).what !== 'new').flatMap((ch) => ch.cards));
  }

  // the change on its way that a pruning or a rule waits for, as one of its parts
  partWaitsFor(x) {
    const ch = x?.change ? this.changes.get(x.change) : null;
    return ch && !ch.dropped && !ch.inForce ? ch : null;
  }

  // a criterion of the text in force that a change partly landed changes or takes away does not read not met meanwhile
  changingCriteria(card) {
    const out = new Map();
    for (const w of this.onItsWay(card)) {
      if (!w.landed.length || !w.part.set || !('criteria' in w.part.set)) continue;
      const next = w.part.set.criteria ?? [];
      card.criteria.forEach((c, i) => {
        if (!next.some((x) => x.text === c.text && x.by === c.by && (x.check ?? null) === (c.check ?? null)) && !out.has(i)) out.set(i, w);
      });
    }
    return out;
  }

  // the cards cut from a requirement as it reads now, without those that build a change on its way
  cutOf(card) {
    const building = this.buildingCards(card);
    return this.ledTo(card).filter((c) => c.mark !== 'dropped' && !isProposal(c) && !building.has(c.id));
  }

  requirementStateOf(card) {
    const cut = this.cutOf(card);
    const servedHere = (c) => (c.brings ?? []).filter((x) => x.ref === card.id).flatMap((x) => x.points.map((p) => p.c));
    // whether it is met does not hang on how far its cards are, so that is worked out only for who asks
    const far = {
      done: () => cut.filter((c) => this.isDone(c)),
      // of a card that ended the board knows which of these criteria it served, and each is proven or not as the requirement stands
      seen: () => cut.filter((c) => (c.over ? servedHere(c).some((k) => card.criteria.some((x, i) => x.by === 'run' && x.text === k.text && own.items[i]?.ok)) : this.cardStatus(c).items.some((x) => x.ok && (x.type === 'probe' || x.c.by === 'run')))),
    };
    const changed = changedSinceAgreed(card);
    const own = this.ownProof(card);
    // a requirement under it that is not agreed yet holds nothing
    if (this.holdsOthers(card, cut.filter((c) => c.kind !== 'requirement' || c.accepted))) return onAsking(this.holderState(card, { cut, changed, own }), far);
    const { unmet, standing } = this.brokenNamed(card, own);
    const changing = this.changingCriteria(card);
    const lacks = this.criteriaMet(card).filter((x) => !x.met && !(standing.items[x.index].ok && changing.has(x.index))).map((x) => x.index);
    const inForce = !!card.accepted && !changed && !this.holdsNoText(card) && standing.ok;
    const notMet = inForce ? unmet : [];
    const delivered = inForce && !lacks.length;
    return onAsking({ cut, changed, own, lacks, delivered, notMet, by: delivered ? 'proof' : null, deliveredAt: delivered ? this.provenAt(card, standing) : null }, far);
  }

  // a new requirement on its way holds no text in force until its change comes in
  holdsNoText(card) {
    return this.onItsWay(card).some((w) => w.part.what === 'new');
  }

  // each criterion met or not, whatever cards were cut for it, with since when, and when it last came to be met and stopped being met
  criteriaMet(card) {
    return this.m(`met:${card.id}`, () => metOf(this, card));
  }

  // whether a criterion was met at any moment after the write numbered n
  metAfter(card, index, n) {
    const x = this.criteriaMet(card)[index];
    return !!x && (x.met || (x.lostAt?.n ?? 0) > n);
  }

  // the moment every criterion of a requirement, as it reads now, had been proven on the target, or null; one broken since was proven all the same
  provenOnce(card) {
    if (card.kind !== 'requirement' || !card.accepted || !card.criteria.length || changedSinceAgreed(card) || this.holdsNoText(card)) return null;
    const firsts = this.ownProof(card).items.map((x) => x.once);
    return firsts.every(Boolean) ? firsts.sort((x, y) => x.n - y.n).at(-1) : null;
  }

  // the [run] criteria whose named tests a later run on the target lists as failed or not at all, after they were proven:
  // in force, not met, unless a change partly landed is changing the criterion; standing is the proof as it read before that run, which keeps the requirement in force
  brokenNamed(card, own) {
    const hit = own.items.filter((x) => !x.ok && x.named?.broken && x.named.kept && (x.runs ?? []).every((y) => y.run));
    if (!hit.length) return { unmet: [], standing: own };
    const changing = this.changingCriteria(card);
    const unmet = hit.filter((x) => !changing.has(x.index)).map((x) => ({ index: x.index, check: x.named.check, run: x.named.broken.run, outcomes: x.named.broken.outcomes.filter((o) => o.outcome === 'failed' || o.outcome === 'missing' || (x.named.every && o.outcome !== 'passed')) }));
    const kept = (x) => (x.named.kept ? { ...x, ok: true, run: x.named.kept.run, first: [x.named.kept.first, ...(x.runs ?? []).map((y) => y.first)].filter(Boolean).sort((p, q) => p.n - q.n).pop() } : x);
    const items = own.items.map((x) => (hit.includes(x) ? kept(x) : x));
    return { unmet, standing: { ...own, items, ok: items.length > 0 && items.every((x) => x.ok) } };
  }

  // a requirement with no criteria of its own that holds others has nothing of its own to prove: what is under it carries the proof
  holdsOthers(card, cut = null) {
    if (card.kind !== 'requirement' || card.criteria.length) return false;
    return (cut ?? this.ledTo(card).filter((c) => c.mark !== 'dropped' && !isProposal(c))).some((c) => c.kind === 'requirement');
  }

  // the owner takes every criterion off a requirement that has requirements under it, and changes nothing else it agrees to
  dropsCarriedCriteria(card, set) {
    if (card.kind !== 'requirement' || !card.criteria.length || !('criteria' in set) || set.criteria.length) return false;
    if (['title', 'plain', 'doc'].some((k) => k in set)) return false;
    return this.holdsOthers({ ...card, criteria: [] });
  }

  // a requirement under a holder counts once it is agreed, and not while it is pruned or put away
  heldUnder(card, cut) {
    return cut.filter((c) => c.kind === 'requirement' && c.accepted && !this.prunedBy(c).length && this.column(c) !== 'parked');
  }

  holderState(card, { cut, changed, own }) {
    const under = this.heldUnder(card, cut);
    const states = under.map((c) => ({ card: c, state: this.requirementState(c) }));
    const openUnder = states.filter((x) => !x.state.delivered).map((x) => x.card);
    const delivered = !!card.accepted && !changed && under.length > 0 && !openUnder.length;
    const moments = states.map((x) => x.state.deliveredAt).filter(Boolean).sort((x, y) => x.n - y.n);
    const deliveredAt = delivered ? (moments.at(-1) ?? null) : null;
    return { cut, changed, own, lacks: [], holds: true, under, openUnder, delivered, by: delivered ? 'under' : null, deliveredAt };
  }

  // the requirements that carry the proof of a holder: under it, and under every holder under it
  leavesUnder(card, seen = new Set()) {
    if (seen.has(card.id)) return [];
    seen.add(card.id);
    const r = this.requirementState(card);
    if (!r.holds) return [card];
    return r.under.flatMap((c) => this.leavesUnder(c, seen));
  }

  provenAt(card, own) {
    const first = own.items.map((x) => x.first).filter(Boolean).sort((x, y) => x.n - y.n).pop();
    return first ? this.momentOf(first) : null;
  }

  // a look or a tick recorded with no commit was given at the last landing before it
  momentOf(m) {
    return { n: m.n, at: m.at, commit: m.commit ?? m.tip ?? null };
  }

  // what the record of what stands does not hold, since the board has it from what the record does hold; asked once, when the board was read from there
  workOut() {
    workOutProofs(this);
  }

  // how a run on the target speaks of the tests a criterion names
  outcomesIn(run, named) {
    return outcomesFor(run, named);
  }

  // the results of the tests named on a criterion now, of a requirement or of a change on its way, or null when nothing was kept of them yet
  resultsOf(req, named) {
    return resultsKept(this, req, named);
  }

  resultsNamed() {
    return resultsNamed(this);
  }

  // what this machine landed and somebody still has to judge
  landedToJudge() {
    return { flags: landedFlags(this), debt: landedDebt(this) };
  }

  // the proof of a requirement's own criteria on the target
  ownProof(card) {
    return this.m(`own:${card.id}`, () => proofOf(this, card));
  }

  // since when a criterion of a requirement reads as it does: a proof given before proved another text
  saidSince(card, index) {
    return card.said?.[index]?.n ?? card.agreed?.n ?? 0;
  }

  // every look that meets the [see] criteria of a card, as seeOk takes the first of them
  looksGiven(card) {
    const workers = this.workersOf(card);
    return [
      ...card.sees.filter((x) => x.n > card.resetN && !workers.includes(x.by) && x.by !== card.done?.by).map((x) => ({ by: x.by, note: x.note, n: x.n, at: x.at, commit: x.commit, tip: x.tip, waits: [] })),
      ...this.reviewsCovering(card).filter((x) => !x.blocked || x.waits.length).map(({ review, waits }) => ({ by: review.reviewer, note: null, review, of: review.batch, opened: review.n, n: review.verdict.n, at: review.verdict.at, commit: null, tip: review.tip, waits })),
    ];
  }

  // a probe attached to a requirement stands for none of its criteria: only the probe the requirement is the card of does
  testsOf(card, index) {
    return card.probes.map((id) => this.probes.get(id)).filter((p) => p && !p.retired && p.card === card.id && p.criterion === index);
  }

  // the tests a [run] criterion names by name, all of one check, instead of a command of its own; every: no names, since the check gives one result for each item
  // of the scope the criterion holds over. A card that says which items it is about is proven by those alone, and a defect by the item it shows broken
  namedTests(card, index) {
    const at = this.leafAt(card, index);
    const named = at?.req.named?.[at.index] ?? card.named?.[index] ?? null;
    if (!named?.every || card.kind === 'requirement') return named;
    const items = card.about.length ? card.about : card.redTest?.check === named.check ? [card.redTest.test] : [];
    return items.length ? { check: named.check, tests: items } : named;
  }

  // where a criterion of a card that names requirements stands in their text as it reads now, or null while only a change on its way says it
  leafAt(card, index) {
    const req = card.whence?.[index]?.ref ? this.cards.get(card.whence[index].ref) : null;
    const i = req ? req.criteria.findIndex((c) => sameCriterion(c, card.criteria[index])) : -1;
    return i < 0 ? null : { req, index: i };
  }

  // the tests by command of the requirement's criterion a card names
  leafTests(card, index) {
    const at = this.leafAt(card, index);
    return at ? this.testsOf(at.req, at.index) : [];
  }

  // the requirement whose [run] criterion a card names while no test stands on it: no run of a whole check proves it, as it does not prove the requirement
  leafUntested(card, index) {
    const at = this.leafAt(card, index);
    if (at) return suiteProves(at.req) ? null : at;
    const req = card.whence?.[index]?.ref ? this.cards.get(card.whence[index].ref) : null;
    return req && this.onItsWay(req).some((w) => w.ch.cards.includes(card.id)) ? { req, index: null } : null;
  }

  // the card as it would read naming these requirements and criteria
  readsAs(card, brings) {
    const c = { ...card, brings: namedLeaves(brings) };
    followLeaves(this, c);
    return c;
  }

  // a run that recorded results, of the check run as configured: the whole check, with its own result and those its reader lists, or its command for chosen tests
  outcomeRun(r, check) {
    if (r.probe || r.check !== check || r.state !== 'done' || r.dirty || (!r.tests?.length && !ownOutcome(r))) return false;
    const chk = this.config.check(check);
    if (!chk) return false;
    return r.asked ? !!chk.only && r.cmd === chk.only : r.cmd === chk.cmd;
  }

  // asked for every criterion with named tests, over every run of the check
  outcomeRunsOf(check) {
    return this.m(`outcomes:${check}`, () => this.runsOfCheck(check).filter((r) => this.outcomeRun(r, check)));
  }

  // a card's named tests, where a run of its check would count for it (greenAt): a run there that lists every one as passed proves them, else the last run there says how they went
  namedAt(card, named) {
    const runs = this.outcomeRunsOf(named.check).filter((r) => speaksFor(r, named)).reverse();
    const run = this.greenAt(card, (r) => namedVerdict(outcomesFor(r, named)) === 'green', runs) ?? this.greenAt(card, () => true, runs);
    const outcomes = run ? outcomesFor(run, named) : null;
    const verdict = namedVerdict(outcomes);
    return { check: named.check, tests: named.tests, ...(named.every ? { every: true } : {}), run, outcomes, verdict, ok: verdict === 'green' };
  }

  buildersOf(card) {
    const cards = card.kind === 'requirement' ? this.ledTo(card).filter((c) => c.mark !== 'dropped') : [card];
    return [...new Set(cards.flatMap((c) => [...this.workersOf(c), ...(c.done?.by ? [c.done.by] : [])]))];
  }

  requirementsOf(card) {
    return this.cameFrom(card).filter((c) => c.kind === 'requirement');
  }

  // the cards a card waits for that are still open: it waits until each one is done or dropped
  openWaits(card) {
    return card.after.map((id) => this.cards.get(id)).filter((a) => a && a.mark !== 'dropped' && !this.isDone(a));
  }

  blockers(card) {
    const out = this.openWaits(card).map((a) => ({ kind: 'after', card: a }));
    if (!(card.landed || card.done || this.inOpenBatch(card))) {
      for (const r of this.requirementsOf(card)) {
        if (changedSinceAgreed(r)) out.push({ kind: 'requirement', card: r });
        if (this.suspended(r)) out.push({ kind: 'stale', card: r, until: this.suspendedUntil(r) });
      }
      for (const p of this.prunedBy(card)) out.push({ kind: 'pruned', pruning: p, on: this.prunedOnText(p) });
      for (const ch of this.readingAgain(card)) out.push({ kind: 'readagain', change: ch });
      // work taken in goes out only under agreed requirements
      // a requirement behind it that changed since agreed, is stale or pruned holds it under its own name instead
      if (card.accepted && !out.some((x) => ['requirement', 'stale', 'pruned', 'readagain'].includes(x.kind))) {
        const door = doorHold(this, card);
        if (door) out.push({ kind: 'unbacked', why: door });
      }
    }
    if (this.waitsForRelease(card)) out.push({ kind: 'release', card });
    // a card ruled to land with its batch waits in Ready for that batch to land: a new batch for it would leave the old batch's commit to be taken out
    const ruled = card.stuck?.lands ? this.batches.get(card.stuck.batch) : null;
    if (ruled && this.isOpenBatch(ruled)) out.push({ kind: 'lands', batch: ruled });
    const there = this.inOpenBatch(card) ? null : this.reachedWith(card);
    if (there) out.push({ kind: 'reached', ...there });
    for (const q of this.holdsOn(card)) out.push({ kind: 'question', question: q });
    return out;
  }

  waitsForRelease(card) {
    return this.m(`release:${card.id}`, () => {
      if (this.column(card) !== 'ready') return null;
      const probes = this.liveProbes(card).filter(readsReleaseNotes);
      return probes.length ? probes : null;
    });
  }

  holdsOn(card) {
    return this.questionsOpen().filter((q) => about.holds(this, q, card));
  }

  answerWait(batch) {
    const f = batch.lastBack;
    if (!['open', 'back'].includes(batch.state) || f?.kind !== 'question' || f.n < (batch.reports.at(-1)?.n ?? 0)) return null;
    for (const card of this.cardsOf(batch.active)) {
      const [question] = this.holdsOn(card);
      if (question) return { card, question };
    }
    return null;
  }

  waitsOnOwner(batch) {
    return !!this.answerWait(batch) && this.cardsOf(batch.active).flatMap((card) => this.holdsOn(card)).every((q) => q.to === 'owner' && !about.unreadWords(this, q));
  }

  // a worker's stop answered by a wait for another card: the batch rests until that card is done;
  // only a card the batch already has (its own, or one of a batch it stands on) is no reason to rest,
  // since a batch is never restacked after it opens
  cardWait(batch) {
    return this.cardWaits(batch)[0] ?? null;
  }

  outsideWaits(batch, card) {
    return this.openWaits(card).filter((a) => !this.batchHas(batch, a));
  }

  batchHas(batch, card) {
    if (batch.active.includes(card.id)) return true;
    const pr = this.prOf(card);
    return !!pr && this.below(pr, batch);
  }

  cardWaits(batch) {
    const f = batch.lastBack;
    if (!['open', 'back'].includes(batch.state) || f?.kind !== 'question' || f.n < (batch.reports.at(-1)?.n ?? 0)) return [];
    const reported = batch.reports.at(-1)?.cards ?? {};
    // a batch whose last report gives a card done does not rest: that card lands once its worker reports the waiting card
    if (this.cardsOf(batch.active).some((c) => reported[c.id]?.state === 'done')) return [];
    const out = [];
    for (const card of this.cardsOf(batch.active)) {
      const xs = this.outsideWaits(batch, card);
      if (!xs.length) return [];
      for (const x of xs) out.push({ card, on: x });
    }
    return out;
  }

  waitsOnDebt(batch) {
    const waits = this.cardWaits(batch);
    return waits.length > 0 && waits.every((w) => this.debtCard(w.on));
  }

  batchHold(batch) {
    if ((batch.result ?? 'merge') !== 'merge') return null;
    const seen = new Set();
    for (let x = batch; x && !seen.has(x.id); x = this.standsOn(x)) {
      seen.add(x.id);
      for (const card of this.cardsOf(x.active)) {
        const [question] = this.holdsOn(card);
        if (question) return { card, question };
      }
    }
    return null;
  }

  holdsArea(batch) {
    if (this.waitsOnAnswers(batch) || (batch.state === 'back' && this.cardWait(batch))) return false;
    if (this.landing.has(batch.id)) return true;
    return batch.state !== 'reported' || !(this.batchHold(batch) || this.landsByEngine(batch));
  }

  // only a batch its worker has left gives up its area on a question: one a worker still works in keeps it
  waitsOnAnswers(batch) {
    if (batch.state !== 'back' || !this.answerWait(batch)) return false;
    const reported = batch.reports.at(-1)?.cards ?? {};
    const open = this.cardsOf(batch.active).filter((c) => reported[c.id]?.state !== 'done');
    return open.length > 0 && open.every((c) => this.holdsOn(c).length > 0);
  }

  usesRefs() {
    return [...this.cards.values()].some((c) => c.refs.length && c.mark !== 'dropped');
  }

  outRef(card) {
    if (card.out && card.refs.includes(card.out)) return card.out;
    return card.refs.length === 1 ? card.refs[0] : null;
  }

  noOneRef() {
    if (!this.usesRefs()) return [];
    return [...this.cards.values()].filter((c) => ['ready', 'doing'].includes(this.column(c)) && (c.result ?? 'merge') === 'merge' && !this.outRef(c)).sort(byNo);
  }

  blocked(card) {
    return this.holdingBack(card).length > 0;
  }

  // a matter with no criterion is worked like any other, and the session that leads the board closes it after its report
  unshaped(card) {
    return !isMatter(card) && card.criteria.length === 0 && card.probes.filter((p) => !this.probes.get(p)?.retired).length === 0;
  }

  engineTags() {
    return this.config.get('engine.tags');
  }

  engineTagsText() {
    return this.engineTags()?.join(' ') || null;
  }

  inEngineTags(card) {
    if (this.isRedTargetFix(card)) return true;
    const list = this.engineTags();
    if (!list?.length) return false;
    return card.tags.some((t) => !this.tagInClosedBranch(t) && list.some((v) => t === v || this.tagAncestors(t).includes(v)));
  }

  // taken whatever the list says: a board must not lock itself on a check that is red on its target
  isRedTargetFix(card) {
    if (!card?.id) return false;
    return this.m(`redTargetFix:${card.repo ?? ''}`, () => new Set([
      ...this.knownFixes(card.repo ?? null).map((k) => k.card.id),
      ...this.gateKnown(card.repo ?? null).map((k) => k.card.id),
      ...(this.lasts.redCi.get(this.repoKey(card.repo))?.keys() ?? []),
    ])).has(card.id);
  }

  outsideEngine(card) {
    return this.column(card) === 'ready' && !this.inEngineTags(card);
  }

  outsideHolds() {
    const list = this.engineTags();
    if (!list?.length) return [];
    const holds = new Map();
    for (const y of this.cardsIn('ready').sort(byNo)) {
      if (!this.inEngineTags(y)) continue;
      for (const x of this.dispatchBlockers(y)) {
        if (x.kind !== 'after' || !this.outsideEngine(x.card)) continue;
        if (!holds.has(x.card.id)) holds.set(x.card.id, { card: x.card, held: [], tags: [] });
        const h = holds.get(x.card.id);
        h.held.push(y);
        for (const v of list) if (!h.tags.includes(v) && y.tags.some((t) => t === v || this.tagAncestors(t).includes(v))) h.tags.push(v);
      }
    }
    return [...holds.values()];
  }

  engineTagsLine() {
    const text = this.engineTagsText();
    return text ? `engine tags: ${text} · the engine and the lead take Ready cards with one of these tags or a tag under one; the list changes with the owner's words` : null;
  }

  liveProbes(card) {
    return card.probes.map((id) => this.probes.get(id)).filter((p) => p && !p.retired);
  }

  // every card a probe guards, its own first: a probe that several cards share names each of them
  guardedCards(probe) {
    return guardCards(probe).map((id) => this.cards.get(id)).filter(Boolean);
  }

  cardsIn(column) {
    return [...this.cards.values()].filter((c) => this.column(c) === column).sort(byRank);
  }

  startedAs(card) {
    if (this.inOpenBatch(card)) return 'is in work';
    if (card.landed) return 'has landed';
    if (card.done) return 'is done';
    const col = this.column(card);
    return ['dropped', 'delivered'].includes(col) ? `is ${col}` : null;
  }

  wholeOrder() {
    return this.m('wholeOrder', () => [...this.cards.values()].filter((c) => !this.startedAs(c)).sort(byRank));
  }

  placeOf(card) {
    if (this.startedAs(card)) return null;
    return this.m('places', () => new Map(this.wholeOrder().map((c, i) => [c.id, i + 1]))).get(card.id) ?? null;
  }

  endDate(d) {
    return String(d.until ?? '').startsWith('date:') ? d.until.slice(5) : null;
  }

  endsWithNothing(d) {
    const old = d.overturns ? this.decisions.get(d.overturns) : null;
    return !!old && (d.text === endingText(old) || d.text === `${endingText(old)}: ${old.text}`);
  }

  // While events are replayed, `at` is the event's time: what a rule let in or was built under stays so after its date.
  decisionInForce(d, at) {
    if (d.ended || d.pending || this.endsWithNothing(d)) return false;
    if ((d.scope ?? []).some((f) => f.startsWith('tag:') && this.tagInClosedBranch(f.slice(4)))) return false;
    const day = this.endDate(d);
    if (day) return localDay(at) < day;
    if (d.until) {
      if (String(d.until).startsWith('tag:')) {
        if (this.tagInClosedBranch(d.until.slice(4))) return false;
      } else {
        const c = this.cards.get(d.until);
        if (c && (this.isDone(c) || (d.imported && this.closedAsIssue(c)))) return false;
      }
    }
    return true;
  }

  // the rules in force now that closing this tag would end
  rulesEndingWith(tag) {
    const was = this.decisionsInForce();
    const had = this.series.get(tag);
    this.series.set(tag, { ...had, tag, state: 'closed' });
    const ended = was.filter((d) => !this.decisionInForce(d));
    if (had) this.series.set(tag, had);
    else this.series.delete(tag);
    return ended;
  }

  // Jarl ends 'until issue <n> closes' on any closed status, dropped and deferred too.
  closedAsIssue(c) {
    return c.mark === 'dropped' || c.mark === 'deferred' || this.seriesParked(c) || (c.kind === 'requirement' && !!c.done);
  }

  flagCleared(ref) {
    const c = this.cleared.get(ref);
    if (!c) return null;
    const x = this.batches.get(ref);
    if (x && c.tip && c.tip !== x.tip) return null;
    return c;
  }

  flagDoubts(ref) {
    const out = [];
    for (const x of this.entries.values()) {
      if (x.kind !== 'doubt') continue;
      const r = this.reviews.get(x.review);
      const j = r?.verdict?.flags?.[x.entry - 1];
      if (!j || j.ref !== ref) continue;
      out.push({ entry: x, review: r, doubt: j.doubt, items: j.items ?? [], question: this.doubtQuestion(x) });
    }
    return out;
  }

  // a doubt the lead settled by asking the owner hands it on to the owner's question, and an answer that points at another question to that one
  doubtQuestion(x) {
    const asked = x.outcome?.question ? this.questions.get(x.outcome.question) ?? x.outcome.gone ?? null : null;
    return (asked?.answer?.points && this.questions.get(asked.answer.points)) || asked;
  }

  flagAnswered(ref, items = null) {
    const answered = this.flagDoubts(ref).filter((d) => doubtJudged(d) && !this.endedDoubts.has(d.entry.id));
    if (items && !items.every((i) => answered.some((d) => coveredBy(d.items, i)))) return null;
    return answered.pop() ?? null;
  }

  // the drift entries and doubts of a review's verdict, each settled by the session that leads the board
  reviewEntries(reviewId, kind) {
    return [...this.entries.values()].filter((x) => x.review === reviewId && x.kind === kind).sort((x, y) => x.entry - y.entry);
  }

  reviewEntry(reviewId, kind, entry) {
    return this.entries.get(entryId(reviewId, kind, entry)) ?? null;
  }

  decisionsInForce(at) {
    return [...this.decisions.values()].filter((d) => this.decisionInForce(d, at));
  }

  // every list of rules starts from these: what was recorded once reaches nobody
  standingRules() {
    return this.decisionsInForce().filter((d) => !this.decisionReach(d).once);
  }

  // those of them that reach something open: a rule hung on cards only while one of those, or one that came from them, is still to be done
  openRules() {
    const open = [...this.cards.values()].filter((c) => !['done', 'delivered', 'dropped'].includes(this.column(c)));
    return this.standingRules().filter((d) => !this.hungOnCards(d) || open.some((c) => this.cardMeets(d, c)));
  }

  hungOnCards(d) {
    return this.decisionReach(d).filters.some((f) => f.startsWith('card:'));
  }

  // what a role is told when no card is named: the rules of single cards stay with those cards, in their briefs and their history
  rulesOfRole(role) {
    const list = this.openRules().filter((d) => !this.hungOnCards(d) && ['all', role].some((r) => this.decisionReach(d).roles.includes(r)));
    return { boundaries: this.widestFirst(list.filter((d) => d.boundary)), rules: this.widestFirst(list.filter((d) => !d.boundary)) };
  }

  // read for every rule against every batch in work at each new decision, so a rule's reach is split once for each scope it has had
  decisionReach(d) {
    return reachOf(d).reach;
  }

  reaches(d, role, cards) {
    const r = this.decisionReach(d);
    if (r.once) return false;
    if (!r.roles.includes('all') && !r.roles.includes(role)) return false;
    if (!d.meets) return r.filters.every((f) => cards.some((c) => this.filterMatches(f, c)));
    return !r.filters.length || cards.some((c) => this.cardMeets(d, c));
  }

  // A rule recorded before rules met on one card keeps its meaning: each ground on its own, all of them together.
  clauses(d) {
    return reachOf(d).clauses;
  }

  // the rules that may reach one of these cards: each ground is asked once of all of them together, so a rule left out reaches none of them
  rulesNear(role, cards) {
    const lines = new Set(cards.flatMap((c) => [...this.lineage(c)]));
    const asked = new Map();
    const near = (f) => {
      let hit = asked.get(f);
      if (hit === undefined) asked.set(f, hit = f.startsWith('card:') ? f.slice(5).split(',').some((id) => lines.has(id)) : cards.some((c) => this.filterMatches(f, c)));
      return hit;
    };
    return [...this.decisions.values()].filter((d) => {
      if (d.ended || d.pending) return false;
      const { reach, clauses } = reachOf(d);
      return !reach.once && (reach.roles.includes('all') || reach.roles.includes(role)) && clauses.every((cl) => cl.some(near));
    });
  }

  cardMeets(d, card) {
    return this.clauses(d).every((cl) => cl.some((f) => this.filterMatches(f, card)));
  }

  narrowerOrSame(d1, d2) {
    const c1 = this.clauses(d1);
    return this.clauses(d2).every((cl) => c1.some((x) => x.every((f) => cl.includes(f))));
  }

  filterImplies(f, g) {
    const i = f.indexOf(':');
    const k = f.slice(0, i);
    if (!g.startsWith(k + ':')) return false;
    const v = f.slice(i + 1);
    const w = g.slice(i + 1);
    if (k === 'area') return v === w || v.startsWith(w + '/');
    if (k === 'tag') return v === w || this.tagAncestors(v).includes(w);
    if (k === 'ref') return v === w;
    if (k === 'card') {
      const wide = w.split(',');
      return v.split(',').every((id) => {
        const c = this.cards.get(id);
        return c ? wide.some((x) => this.lineage(c).has(x)) : wide.includes(id);
      });
    }
    return false;
  }

  filterMatches(f, card) {
    const i = f.indexOf(':');
    const k = f.slice(0, i);
    const v = f.slice(i + 1);
    if (k === 'area') return card.area === v || (card.area ?? '').startsWith(v + '/');
    if (k === 'tag') return this.hangsUnderTag(card, v);
    if (k === 'card') return v.split(',').some((id) => this.lineage(card).has(id));
    if (k === 'ref') return card.refs.includes(v) || [...this.lineage(card)].some((id) => this.cards.get(id)?.kind === 'requirement' && this.cards.get(id).refs.includes(v));
    return false;
  }

  // what hangs under a requirement hangs where that requirement hangs, so a rule or a pruning on a tag reaches the cards cut from a requirement under it
  hangsUnderTag(card, tag) {
    const under = (c) => c.tags.some((t) => t === tag || this.tagAncestors(t).includes(tag));
    if (under(card)) return true;
    if (!card.from_cards?.length) return false;
    for (const id of this.lineage(card)) {
      const r = this.cards.get(id);
      if (r && r.id !== card.id && r.kind === 'requirement' && under(r)) return true;
    }
    return false;
  }

  // where a requirement hangs: under the requirements it came from, else under its tags, else at the top of the tree
  requirementParent(card) {
    const reqs = this.requirementsOf(card);
    if (reqs.length) return { kind: 'requirement', cards: reqs };
    if (card.tags.length) return { kind: 'tag', tags: card.tags };
    return null;
  }

  // a card cut from no requirement is its own requirement, and its criteria are its boundary
  boundaryOf(card) {
    if (card.kind === 'requirement') return { own: false, requirements: [card] };
    if (isMatter(card)) return { own: true, requirements: [card], criteria: card.criteria };
    const reqs = [];
    const seen = new Set([card.id]);
    for (let level = this.cameFrom(card); level.length;) {
      const next = [];
      for (const c of level) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        if (c.kind === 'requirement') reqs.push(c);
        next.push(...this.cameFrom(c));
      }
      level = next;
    }
    if (reqs.length) return { own: false, requirements: reqs };
    return { own: true, requirements: [card], criteria: card.criteria };
  }

  // its source or a text above it changed since it was agreed
  stale(card) {
    return this.staleQuotes(card).length > 0 || this.staleAbove(card).length > 0;
  }

  requirementStage(card) {
    if (card.kind !== 'requirement' && !this.boundaryOf(card).own) return null;
    if (this.prunedBy(card).length) return 'pruned';
    if (!card.accepted) return 'proposed';
    if (this.stale(card)) return 'stale';
    if (card.kind !== 'requirement') return this.isDone(card) ? 'delivered' : 'agreed';
    return this.requirementState(card).delivered ? 'delivered' : 'agreed';
  }

  // a quote is stale when the newest copy of its source no longer holds a line it quoted
  quoteChanges(q) {
    const copy = this.sources.get(q.ref)?.copies.at(-1);
    if (!copy || copy.n <= q.copyN) return [];
    const now = new Set(copy.lines.map(sameLine));
    return q.text.filter((t) => !now.has(sameLine(t)));
  }

  staleQuotes(card) {
    return (card.quotes ?? []).filter((q) => this.quoteChanges(q).length);
  }

  // every line of the newest copy of a source, each quoted by an agreed requirement, pruned, proposed, or not decomposed yet
  sourceLines(ref) {
    const copy = this.sources.get(ref)?.copies.at(-1);
    if (!copy) return null;
    const quoting = (list) => list.filter((x) => (x.quotes ?? []).some((q) => q.ref === ref));
    const cards = quoting([...this.cards.values()].filter((c) => c.mark !== 'dropped'));
    const prunings = quoting([...this.prunings.values()].filter((p) => this.pruningInForce(p) || this.pruningProposed(p)));
    const changes = quoting([...this.changes.values()].filter((ch) => !ch.dropped));
    const rules = quoting([...this.decisions.values()].filter((d) => !d.ended));
    const settled = (x) => (x.kind_ === 'change' ? !!(x.applied || x.inForce || changeAgreed(this, x)) : !x.pending);
    const marked = new Set((this.sources.get(ref).context?.text ?? []).map(sameLine));
    const holds = (x, line) => x.quotes.some((q) => q.ref === ref && q.text.some((t) => sameLine(t) === line));
    const lines = [];
    copy.lines.forEach((text, i) => {
      const line = sameLine(text);
      if (!line) return;
      const by = cards.filter((c) => holds(c, line));
      const cut = prunings.filter((p) => !this.pruningProposed(p) && holds(p, line));
      const waiting = prunings.filter((p) => this.pruningProposed(p) && holds(p, line));
      const stage = (c) => this.requirementStage(c) ?? (c.accepted ? 'agreed' : 'proposed');
      const asks = [...changes, ...rules].filter((x) => holds(x, line));
      const agreed = [...by.filter((c) => !['pruned', 'proposed'].includes(stage(c))), ...asks.filter(settled)];
      const pruned = [...cut, ...by.filter((c) => stage(c) === 'pruned')];
      const proposed = [...by.filter((c) => stage(c) === 'proposed'), ...waiting, ...asks.filter((x) => !settled(x))];
      const state = agreed.length ? 'quoted' : pruned.length ? 'pruned' : proposed.length ? 'proposed' : marked.has(line) ? 'context' : 'not decomposed yet';
      const named = state === 'quoted' ? agreed : state === 'pruned' ? pruned : state === 'proposed' ? proposed : [];
      lines.push({ no: i + 1, text, state, by: named.sort((x, y) => x.no - y.no || String(x.kind_).localeCompare(String(y.kind_))) });
    });
    return { ref, copy, copies: this.sources.get(ref).copies, lines };
  }

  suspended(card) {
    return card.kind === 'requirement' && !!card.accepted && (this.staleAbove(card).length > 0 || this.staleQuotes(card).length > 0) && !this.prunedBy(card).length;
  }

  suspendedUntil(card) {
    const above = this.staleAbove(card).length > 0;
    if (!this.staleQuotes(card).length) return 'it is agreed again, rewritten or pruned';
    return above ? 'it is agreed again and quotes the newest copy of its source again, or it is rewritten or pruned' : 'it quotes the newest copy of its source again, is rewritten or pruned';
  }

  staleAbove(card) {
    if (card.kind !== 'requirement' || !card.accepted || !card.agreed) return [];
    return this.m(`staleAbove:${card.id}`, () => {
      const out = [];
      const seen = new Set([card.id]);
      for (let level = this.requirementsOf(card); level.length;) {
        const next = [];
        for (const r of level) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          if (r.accepted && (r.textN ?? 0) > Math.max(card.agreed.n, card.untouched?.[r.id] ?? 0)) out.push(r);
          next.push(...this.requirementsOf(r));
        }
        level = next;
      }
      return out.sort(byNo);
    });
  }

  // the changes that wait on someone: a change that travels with cards waits only for the owner's yes, and one that brings a new requirement waits as that requirement
  // the rule that stands where this one stood, through every replacement
  heirOf(d) {
    let x = d;
    while (x.ended && this.decisions.get(x.ended.by)) x = this.decisions.get(x.ended.by);
    return x;
  }

  // the change on its way whose yes already replaces or ends this rule once it comes into force
  claimOn(ruleId, except = null) {
    for (const id of this.travelling) {
      const ch = this.changes.get(id);
      if (!ch || ch.dropped || ch.inForce || ch.id === except) continue;
      const yes = ch.held ?? changeAgreed(this, ch);
      if (!yes) continue;
      const part = changeParts(ch).find((p) => p.what === 'rule' && this.decisions.get(p.decision)?.replaces.includes(ruleId));
      if (part) return { ch, yes, rule: this.decisions.get(part.decision) };
    }
    return null;
  }

  // a proposal about a rule that has ended since: it can only be dropped
  overtaken(ch) {
    return !ch.travels && ch.what === 'rule' && !ch.applied && !ch.dropped && (ch.rules ?? []).some((id) => !this.ruleStands(id));
  }

  // a rule that is not on the board has ended: nothing takes one off for another reason
  ruleStands(id) {
    const d = this.decisions.get(id);
    return !!d && this.decisionInForce(d);
  }

  pendingChanges(on = null) {
    return [...this.changes.values()].filter((ch) => !ch.applied && !ch.dropped && (on == null || ch.on === on) && !(ch.travels && (ch.what === 'new' || ch.inForce || changeAgreed(this, ch)))).sort(byNo);
  }

  pendingPrunings() {
    return [...this.prunings.values()].filter((p) => this.pruningProposed(p) && !p.change).sort(byNo);
  }

  pruningProposed(p) {
    return !!p.proposed;
  }

  pruningInForce(p, at) {
    if (p.lifted || p.proposed || p.dropped) return false;
    const until = String(p.until ?? '');
    if (until.startsWith('date:')) return localDay(at) < until.slice(5);
    if (until.startsWith('tag:')) return !this.tagInClosedBranch(until.slice(4));
    if (until && !until.startsWith('words:')) {
      const c = this.cards.get(until);
      if (c && this.isDone(c)) return false;
    }
    return true;
  }

  // a pruning reaches its branch and everything under it; only a branch pruning puts what it reaches out, a situation pruning leaves it agreed and at work
  reachesCard(p, card) {
    if (p.on.startsWith('tag:')) return this.hangsUnderTag(card, p.on.slice(4));
    return this.lineage(card).has(p.on);
  }

  prunesCard(p, card) {
    return !!p.branch && this.reachesCard(p, card);
  }

  prunedBy(card) {
    return [...this.prunings.values()].filter((p) => this.pruningInForce(p) && this.prunesCard(p, card));
  }

  pruningsReaching(card) {
    return [...this.prunings.values()].filter((p) => this.pruningInForce(p) && this.reachesCard(p, card));
  }

  prunedCards(p) {
    return [...this.cards.values()].filter((c) => c.mark !== 'dropped' && this.reachesCard(p, c)).sort(byNo);
  }

  prunedOnText(p) {
    if (p.on.startsWith('tag:')) return `tag ${p.on.slice(4)}`;
    const c = this.cards.get(p.on);
    return c ? `${c.kind === 'requirement' ? 'requirement' : 'card'} ${c.no}` : 'a card no longer on the board';
  }

  // the prunings in force over a place a finding would hang: under these cards and tags, nearest first
  pruningsOver({ cards = [], tags = [], branch = false }) {
    const under = (tag) => tags.some((t) => t === tag || this.tagAncestors(t).includes(tag)) || cards.some((c) => this.hangsUnderTag(c, tag));
    const depth = (p) => {
      if (p.on.startsWith('tag:')) return Infinity;
      let best = Infinity;
      for (const c of cards) {
        let level = [c];
        const seen = new Set();
        for (let d = 0; level.length && d < best; d++) {
          if (level.some((x) => x.id === p.on)) best = d;
          const next = [];
          for (const x of level) if (!seen.has(x.id)) { seen.add(x.id); next.push(...this.cameFrom(x)); }
          level = next;
        }
      }
      return best;
    };
    return [...this.prunings.values()]
      .filter((p) => this.pruningInForce(p) && (!branch || p.branch) && (p.on.startsWith('tag:') ? under(p.on.slice(4)) : cards.some((c) => this.lineage(c).has(p.on))))
      .sort((x, y) => depth(x) - depth(y) || y.no - x.no);
  }

  // Scopes of one kind are alternatives on a rule that meets on one card: it stands where the widest alternative that reached the brief's cards puts it.
  groundKey(d, cards = []) {
    const { filters } = this.decisionReach(d);
    const met = d.meets ? cards.filter((c) => this.cardMeets(d, c)) : [];
    const of = (k) => {
      const all = filters.filter((f) => f.startsWith(k + ':'));
      const hit = all.filter((f) => met.some((c) => this.filterMatches(f, c)));
      return (hit.length ? hit : all).map((f) => f.slice(k.length + 1));
    };
    const pick = (depths) => (!depths.length ? 0 : d.meets ? Math.min(...depths) : Math.max(...depths));
    const tag = pick(of('tag').map((t) => this.tagAncestors(t).length + 1));
    const area = pick(of('area').map((a) => a.split('/').length));
    return [of('card').length || of('ref').length ? 1 : 0, tag, area, d.n];
  }

  reachedCards(d) {
    const { filters } = this.decisionReach(d);
    if (!filters.length) return null;
    return [...this.cards.values()].filter((c) => c.mark !== 'dropped' && this.cardMeets(d, c));
  }

  meet(d1, d2) {
    const r1 = this.decisionReach(d1);
    const r2 = this.decisionReach(d2);
    if (r1.once || r2.once) return false;
    const all = (r) => r.roles.includes('all');
    if (!all(r1) && !all(r2) && !r1.roles.some((x) => r2.roles.includes(x))) return false;
    if (this.tagsMeetByTree(d1, d2) || this.areasMeetByTree(d1, d2)) return true;
    const c1 = this.reachedCards(d1);
    const c2 = this.reachedCards(d2);
    if (!c1 || !c2) return true;
    return c1.some((c) => c2.includes(c));
  }

  tagsMeetByTree(d1, d2) {
    const r1 = this.decisionReach(d1);
    const r2 = this.decisionReach(d2);
    if (![...r1.filters, ...r2.filters].every((f) => f.startsWith('tag:'))) return false;
    return r1.filters.some((f) => r2.filters.some((g) => this.tagsOnOneLine(f.slice(4), g.slice(4))));
  }

  tagsOnOneLine(a, b) {
    return a === b || this.tagAncestors(a).includes(b) || this.tagAncestors(b).includes(a);
  }

  areasMeetByTree(d1, d2) {
    const r1 = this.decisionReach(d1);
    const r2 = this.decisionReach(d2);
    if (![...r1.filters, ...r2.filters].every((f) => f.startsWith('area:'))) return false;
    return r1.filters.some((f) => r2.filters.some((g) => this.areasOnOneLine(f.slice(5), g.slice(5))));
  }

  areasOnOneLine(a, b) {
    return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
  }

  givesWayTo(d) {
    return this.decisionsInForce().filter((x) => (x.over ?? []).includes(d.id));
  }

  lineage(card) {
    if (!this.folding) return this.m(`lineage:${card.id}`, () => this.lineOf(card));
    const { lines } = this.treeNow();
    let line = lines.get(card.id);
    if (!line) lines.set(card.id, line = this.lineOf(card));
    return line;
  }

  lineOf(card) {
    const seen = new Set([card.id]);
    const next = [card];
    while (next.length) {
      for (const p of this.cameFrom(next.pop())) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        next.push(p);
      }
    }
    return seen;
  }

  decisionsAbout(card) {
    return [...this.decisions.values()].filter((d) => (d.scope ?? []).some((s) => s.startsWith('card:') && this.filterMatches(s, card)));
  }

  staleDecisions(card) {
    if (!card.doc || card.docN == null) return [];
    return this.decisionsAbout(card).filter((d) => d.n > card.docN && this.decisionInForce(d));
  }

  agentDecisionsSince(since) {
    return [...this.decisions.values()].filter((d) => this.isSince(d, since) && d.by !== 'owner' && this.decisionInForce(d) && !this.decisionReach(d).once);
  }

  overlaps(d1, d2) {
    const r1 = this.decisionReach(d1);
    const r2 = this.decisionReach(d2);
    if (r1.once || r2.once) return false;
    const all = (r) => r.roles.includes('all');
    if (!all(r1) && !all(r2) && !r1.roles.some((x) => r2.roles.includes(x))) return false;
    if (!r1.filters.length || !r2.filters.length) return true;
    if (this.narrowerOrSame(d1, d2) || this.narrowerOrSame(d2, d1)) return true;
    if (this.tagsMeetByTree(d1, d2) || this.areasMeetByTree(d1, d2)) return true;
    return [...this.cards.values()].some((c) => this.cardMeets(d1, c) && this.cardMeets(d2, c));
  }

  overlapping(d) {
    const gone = new Set(d.replaces ?? []);
    return this.decisionsInForce().filter((x) => x.id !== d.id && !gone.has(x.id) && this.overlaps(d, x));
  }

  // the questions whose default these cards, or a card they came from, are worked under
  defaultsFor(cards) {
    const lines = [...new Set(cards.flatMap((c) => [...this.lineage(c)]))].map((id) => this.cards.get(id)).filter(Boolean);
    return [...this.questions.values()].filter((q) => about.runsOnDefault(this, q) && lines.some((c) => about.names(this, q, c)));
  }

  builtUnder(id) {
    return [...this.batches.values()].filter((x) => x.built && (x.built.decisions.includes(id) || x.built.defaults.includes(id)));
  }

  // builtUnder lists every board-wide rule for every batch, so an overturn of such a rule holds on the words of the rule, never on that list alone
  reachedUnder(id) {
    const built = this.builtUnder(id);
    const d = this.decisions.get(id);
    if (!d || this.decisionReach(d).filters.length) return built;
    const words = nameWords(d.text);
    return built.filter((x) => this.cardsOf(x.active.length ? x.active : x.cards).some((c) => [...this.namesOf(c)].some((n) => mentionedIn(words, n))));
  }

  namesOf(card) {
    return this.m(`names:${card.id}`, () => {
      const out = new Set();
      for (const id of this.lineage(card)) {
        const c = this.cards.get(id);
        if (!c) continue;
        out.add(String(c.no));
        const segments = (c.area ?? '').split('/').filter(Boolean);
        for (let i = 1; i <= segments.length; i++) out.add(nameWords(segments.slice(0, i).join('/')));
        for (const t of c.tags ?? []) for (const x of [t, ...this.tagAncestors(t)]) out.add(nameWords(x));
      }
      return out;
    });
  }

  heldIfEnded(id) {
    return this.reachedUnder(id).filter((x) => x.state === 'open' || x.state === 'reported');
  }

  decisionsFor(role, cards, at) {
    const roles = Array.isArray(role) ? role : [role];
    const list = this.decisionsInForce(at).filter((d) => roles.some((r) => this.reaches(d, r, cards)));
    return { boundaries: this.widestFirst(list.filter((d) => d.boundary), cards), rules: this.widestFirst(list.filter((d) => !d.boundary), cards) };
  }

  // the rules a worker's brief would print for these cards, asked the same way while the record is read and afterwards:
  // a rule that ends by a card asks whether that card is done, which a replay otherwise answers from less
  briefRules(cards, at) {
    const ask = () => this.rulesNear('worker', cards).filter((d) => this.decisionInForce(d, at) && this.reaches(d, 'worker', cards)).map((d) => d.id);
    return this.folding ? this.settled(ask) : ask();
  }

  // the agreed text of each criterion of a requirement a card names
  namedAgreed(card) {
    return (card.brings ?? []).flatMap((x) => {
      const agreed = this.cards.get(x.ref)?.agreed?.parts.criteria;
      return x.points.filter((p) => p.c && p.n != null).map((p) => {
        const c = agreed ? agreed.find((y) => sameCriterion(y, p.c)) ?? agreed[p.n - 1] : p.c;
        return `${x.ref} ${c ? `[${c.by}] ${c.text}` : ''}`;
      });
    }).sort();
  }

  // a rule recorded over another stands below it, so that the lower of two rules that contradict each other is the one that holds
  widestFirst(list, cards = []) {
    const keys = new Map(list.map((d) => [d.id, this.groundKey(d, cards)]));
    const out = [...list].sort((x, y) => {
      const a = keys.get(x.id);
      const b = keys.get(y.id);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
      return 0;
    });
    for (const d of [...list].sort((x, y) => x.n - y.n)) {
      const under = (d.over ?? []).map((id) => out.findIndex((x) => x.id === id)).filter((i) => i >= 0);
      const at = out.indexOf(d);
      const last = Math.max(-1, ...under);
      if (last > at) {
        out.splice(at, 1);
        out.splice(last, 0, d);
      }
    }
    return out;
  }

  acceptsMatch(selector, card, by) {
    const parts = String(selector).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return false;
    return parts.every((p) => {
      const i = p.indexOf(':');
      const k = p.slice(0, i);
      const v = p.slice(i + 1);
      if (k === 'kind') return card.kind === v;
      if (k === 'class') return card.class === v;
      if (k === 'area') return card.area === v || (card.area ?? '').startsWith(v + '/');
      if (k === 'tag') return card.tags.some((t) => t === v || this.tagAncestors(t).includes(v));
      if (k === 'ref') return card.refs.some((r) => r === v || r.startsWith(v.toLowerCase() + ':'));
      if (k === 'by') return !card.selfNamed && (v.endsWith('*') ? String(by).startsWith(v.slice(0, -1)) : by === v);
      if (k === 'from') return v === 'remark' ? !!card.remark : v === 'review' && this.entity(card.from)?.kind_ === 'review';
      if (k === 'state') return v === 'agreed' && agreedRequirement(card);
      return false;
    });
  }

  // a finding is no work unless a rule of the owner's own words selects it: and no rule of the lead lets one in
  findingRule(card, by, at) {
    for (const d of this.decisions.values()) {
      if (d.by === 'owner' && d.accepts && this.decisionInForce(d, at) && this.acceptsMatch(d.accepts, card, by)) return d;
    }
    return null;
  }

  reviewScope(r) {
    if (r.kind === 'batch') return this.batches.get(r.batch)?.cards ?? [];
    return [...new Set([...r.covered.flatMap((id) => this.batches.get(id)?.cards ?? []), ...r.looks])];
  }

  reviewBatches(r) {
    return (r.kind === 'batch' ? [r.batch] : r.covered).map((id) => this.batches.get(id)).filter(Boolean);
  }

  reviewCards(r) {
    return [...this.reviewBatches(r).flatMap((x) => this.cardsOf(x.active)), ...this.cardsOf(r.looks)];
  }

  debtBatches(repo, area) {
    return this.m(`debt:${repo}:${area}`, () => [...this.batches.values()].filter((b) => {
      if (b.state !== 'landed' || b.coveredBy || b.landed.result) return false;
      if (repo !== undefined && !this.sameRepo(b.repo, repo)) return false;
      if (area && b.area !== area) return false;
      if (b.landed.req === 'checkpoint') return true;
      if (b.landed.req === 'none') {
        return this.cardsOf(b.active).some((c) => this.waitsForLook(c));
      }
      return false;
    }));
  }

  // the finished cards whose look no batch in the debt brings; a shown card's look may be a review's, because its branch stays until the owner has looked (sweepShown)
  debtLooks(repo, area) {
    return this.m(`looks:${repo}:${area}`, () => {
      const inDebt = new Set(this.debtBatches(repo).flatMap((x) => x.active));
      return [...this.cards.values()].filter((c) => this.sameRepo(c.repo, repo) && (!area || c.area === area) && !inDebt.has(c.id)
        && this.column(c) === 'checking' && this.waitsForLook(c) && !this.waitsForBlocker(c)).sort(byNo);
    });
  }

  waitsForBlocker(card) {
    return this.reviewsCovering(card).some((x) => x.blocked && x.review.verdict.findings.some((f) => {
      const fix = f.confirmed && f.about === card.id && f.card ? this.cards.get(f.card) : null;
      return !!fix && fix.mark !== 'dropped' && !this.isDone(fix);
    }));
  }

  debtRepos() {
    return this.reposOf([...[...this.batches.values()].map((x) => x.repo ?? null), ...[...this.cards.values()].filter((c) => c.done).map((c) => c.repo ?? null)]);
  }

  debt(repo, area) {
    const bs = this.debtBatches(repo, area);
    const looks = this.debtLooks(repo, area);
    return { batches: bs, looks, cards: bs.reduce((s, b) => s + b.active.length, looks.length), lines: bs.reduce((s, b) => s + (b.landed.lines ?? 0), 0) };
  }

  debtCard(card) {
    const d = this.debt(card.repo ?? null);
    return d.looks.some((c) => c.id === card.id) || d.batches.some((x) => x.active.includes(card.id));
  }

  // with no threshold set, the debt is reviewed at the release, or once nothing else moves while a batch is still open
  debtOver(d, factor = 1) {
    const cards = this.config.get('checkpoint.cards');
    const lines = this.config.get('checkpoint.lines');
    return (cards != null && d.cards > factor * cards) || (lines != null && d.lines > factor * lines);
  }

  waitsForLook(card) {
    return !card.over && (card.landed?.result === 'show' || card.criteria.some((cr) => cr.by === 'see')) && !this.seeOk(card);
  }

  looksOverdue(d, nowMs = clockMs()) {
    if (this.config.get('checkpoint.look') == null) return [];
    const limit = this.config.get('checkpoint.look') * 60000;
    const over = (at) => nowMs - Date.parse(at) > limit;
    return [...d.batches.flatMap((x) => this.cardsOf(x.active).filter((c) => this.waitsForLook(c) && over(x.landed.at))), ...d.looks.filter((c) => over((c.landed ?? c.done).at))];
  }

  debtDue(d) {
    return this.debtOver(d) || this.looksOverdue(d).length > 0;
  }

  questionsOpen() {
    return [...this.questions.values()].filter((q) => this.awaitsAnswer(q));
  }

  awaitsAnswer(q) {
    return !q.answer && !this.withdrawnOf(q);
  }

  withdrawnOf(q) {
    return this.m(`withdrawn:${q.id}`, () => {
      if (q.answer || about.unreadWords(this, q)) return null;
      if (q.withdrawn) return { why: q.withdrawn.why, final: true };
      const decided = this.decidedByTick(q);
      if (decided) return decided;
      const over = about.overSince(this, q);
      return over ? { why: `every card it holds (${over.map((c) => c.no).join(' ')}) is dropped or done`, cards: over } : null;
    });
  }

  tagTickOwed(tag) {
    const s = this.series.get(tag);
    return !!s && !s.ticks.has('all') && s.criteria.some((x, i) => x.by === 'owner' && !s.ticks.has(i));
  }

  tagTickedAfter(tag, n) {
    const s = this.series.get(tag);
    if (!s) return false;
    const whenOf = (i) => Math.max(s.tickN?.[i] ?? 0, s.tickN?.all ?? 0);
    const owed = s.criteria.flatMap((x, i) => (x.by === 'owner' ? [i] : []));
    return (s.tickN?.all ?? 0) > n || (owed.length > 0 && !this.tagTickOwed(tag) && Math.max(...owed.map(whenOf)) > n);
  }

  cardTickedAfter(card, criteria, n) {
    if (card.tickN?.all > n) return true;
    // of a card that ended every tick it asked for is given
    if (card.over) return Object.values(card.tickN).some((tick) => tick > n);
    const owed = this.cardStatus(card).items.filter((x) => x.type === 'criterion' && x.c.by === 'owner' && (!criteria || criteria.includes(x.index)));
    return owed.length > 0 && owed.every((x) => x.ok) && Math.max(...owed.map((x) => card.tickN?.[x.index] ?? 0)) > n;
  }

  // his tick, or his sending the card back, decides a question that asks for that tick and nothing else, once every tick it asks for is given
  decidedByTick(q) {
    const asked = about.asksTick(this, q);
    if (!asked) return null;
    const cards = this.cardsOf(asked.cards.map((x) => x.id));
    const how = cards.map((c, i) => (asked.cards[i].back && c.returns.some((r) => r.n > q.n) ? 'sent back' : this.cardTickedAfter(c, asked.cards[i].criteria, q.n) ? 'ticked' : null));
    if (!how.every(Boolean) || !asked.tags.every((t) => this.tagTickedAfter(t, q.n))) return null;
    const why = [...cards.map((c, i) => `card ${c.no} was ${how[i]}`), ...asked.tags.map((t) => `the tag ${t} was ticked`)].join(' and ');
    return { why: `${why} after the question was asked`, final: true };
  }

  // what somebody still has to do with a question that was answered
  leftToDo(q) {
    return about.leftToDo(this, q);
  }

  // whether an answer that made no rule is told by the briefs of the cards it is about
  briefTells(q) {
    return about.briefTells(q.answer);
  }

  // what a question names, with each reach of several kinds as its grounds: whoever takes a question off the record asks what is still open of it
  namedBy(q) {
    const { cards, refs, tags, meets } = about.aboutOf(this, q);
    return { cards, refs, tags, meets: [...meets].map((d) => this.clauses(d)) };
  }

  allFinished(cards) {
    return cards.length > 0 && cards.every((c) => ['done', 'delivered', 'dropped'].includes(this.column(c)));
  }

  originOf(q) {
    let at = q;
    while (at?.rewrites && this.questions.get(at.rewrites)) at = this.questions.get(at.rewrites);
    return at;
  }

  lastOf(q) {
    let at = q;
    while (at?.answer?.rewritten && this.questions.get(at.answer.rewritten)) at = this.questions.get(at.answer.rewritten);
    return at;
  }

  ownerQuestions() {
    return this.questionsOpen().filter((q) => q.to === 'owner' && !about.unreadWords(this, q) && !this.laterOf(`q:${q.id}`));
  }

  // a question put off until a card that waits for its answer would never come back, so it is not off
  laterOf(key) {
    const l = this.laters.get(key);
    if (!l || this.laterOver(l.until)) return null;
    const q = key.startsWith('q:') ? this.questions.get(key.slice(2)) : null;
    return q && selfWaits(this, l.until, about.cardsHeld(this, q).map((c) => c.id)) ? null : l;
  }

  laterOver(until) {
    if (until.day) return localDay() >= until.day;
    if (until.card) {
      const c = this.cards.get(until.card);
      return !c || c.mark === 'dropped' || this.isDone(c);
    }
    return this.series.get(until.tag)?.state === 'closed' || !this.cardsLeft(until.tag).length;
  }

  cardsLeft(tag) {
    return this.tagCards(tag).filter((c) => c.mark !== 'dropped' && !this.isDone(c));
  }

  lastGate(repo, name) {
    return this.gateRuns.findLast((g) => g.gate === name && this.sameRepo(g.repo, repo)) ?? null;
  }

  // what an interval gate found red and filed: known and being fixed while its card is open, so it is charged to nobody else
  gateKnown(repo) {
    const out = [];
    for (const g of this.gateRuns) {
      if (repo !== undefined && !this.sameRepo(g.repo, repo)) continue;
      for (const f of g.filed) {
        const card = this.cards.get(f.card);
        if (!card || out.some((k) => k.card.id === card.id) || this.isDone(card) || ['dropped', 'parked'].includes(this.column(card))) continue;
        out.push({ gate: g.gate, repo: g.repo, part: f.part, broke: f.broke ?? g.broke ?? [], commit: g.commit, card });
      }
    }
    return out;
  }

  lastRun(pred, runs = this.runs.values()) {
    let last = null;
    for (const r of runs) if (pred(r)) last = r;
    return last;
  }

  ownerTicksWaiting() {
    const out = [];
    for (const c of this.cards.values()) {
      if (!(c.landed || c.done) || c.mark === 'dropped') continue;
      const st = this.cardStatus(c);
      if (c.done?.out && st.satisfied) continue;
      const pending = st.items.filter((x) => x.type === 'criterion' && x.c.by === 'owner' && !x.ok);
      if (pending.length) out.push({ card: c, pending });
    }
    for (const s of this.series.values()) {
      if (this.tagInClosedBranch(s.tag)) continue;
      const pending = s.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'owner' && !s.ticks.has(x.i) && !s.ticks.has('all'));
      if (pending.length) out.push({ series: s, pending });
    }
    return out;
  }

  seriesTags() {
    return [...new Set([...this.series.keys(), ...[...this.series.values()].map((s) => s.parent).filter(Boolean), ...[...this.cards.values()].flatMap((c) => c.tags)])].sort();
  }

  tagParent(tag) {
    return this.series.get(tag)?.parent ?? null;
  }

  tagAncestors(tag) {
    if (!this.folding) return this.m(`above:${tag}`, () => tagAncestors(this.series, tag));
    const { above } = this.treeNow();
    let list = above.get(tag);
    if (!list) above.set(tag, list = tagAncestors(this.series, tag));
    return list;
  }

  // the windows that reach a card: its own, and those of its tags and of the tags above them
  windowsOf(card) {
    const out = card.window ? [{ window: card.window, tag: null }] : [];
    for (const t of new Set(card.tags.flatMap((x) => [x, ...this.tagAncestors(x)]))) {
      const w = this.series.get(t)?.window;
      if (w) out.push({ window: w, tag: t });
    }
    return out;
  }

  windowKey(card) {
    return [...new Set(this.windowsOf(card).map((w) => w.window))].sort().join(',');
  }

  // the windows shut now for these cards, and when all that reach them are open again; null when none is shut
  shut(cards, now = clockNow()) {
    const all = [cards].flat().filter(Boolean).flatMap((c) => this.windowsOf(c));
    const windows = all.filter((w, i) => !windowOpen(w.window, now) && all.findIndex((x) => x.window === w.window && x.tag === w.tag) === i);
    return windows.length ? { windows, opens: opensAt(all.map((w) => w.window), now) } : null;
  }

  tagChildren(tag) {
    return sortTags([...this.series.values()].filter((s) => s.parent === tag).map((s) => s.tag));
  }

  closedAbove(tag) {
    return [tag, ...this.tagAncestors(tag)].find((t) => this.series.get(t)?.state === 'closed') ?? null;
  }

  parkedAbove(tag) {
    return [tag, ...this.tagAncestors(tag)].find((t) => this.series.get(t)?.state === 'parked') ?? null;
  }

  tagInClosedBranch(tag) {
    return this.closedAbove(tag) !== null;
  }

  // a tag under a closed tag reads as closed; the record of the tag itself is left as it is
  tagState(tag) {
    return this.tagInClosedBranch(tag) ? 'closed' : (this.series.get(tag)?.state ?? 'open');
  }

  // filing refuses a card into a closed tag, so a closed release is not carried on
  releaseTagsOf(cards) {
    const out = new Set();
    for (const c of cards) {
      for (const t of c.tags) {
        for (const v of [t, ...this.tagAncestors(t)]) if (familyOf(v) === 'release' && !this.tagInClosedBranch(v)) out.add(v);
      }
    }
    return sortTags([...out]);
  }

  engineTagsOf(cards) {
    const list = this.engineTags() ?? [];
    if (!list.length) return [];
    const out = new Set();
    for (const c of cards) {
      for (const t of c.tags) {
        if (!this.tagInClosedBranch(t) && list.some((v) => t === v || this.tagAncestors(t).includes(v))) out.add(t);
      }
    }
    return sortTags([...out]);
  }

  inheritedTagsOf(cards) {
    return sortTags([...new Set([...this.releaseTagsOf(cards), ...this.engineTagsOf(cards)])]);
  }

  findingTagsOf(given = []) {
    const list = this.engineTags() ?? [];
    const release = (t) => [t, ...this.tagAncestors(t)].some((v) => familyOf(v) === 'release');
    const engine = (t) => list.some((v) => t === v || this.tagAncestors(t).includes(v));
    return sortTags([...new Set(given.filter(Boolean))].filter((t) => !release(t) && !engine(t)));
  }

  findingsWaiting() {
    return [...this.cards.values()].filter((c) => c.finding && this.column(c) === 'ideas').sort(byRank);
  }

  // a board whose engine takes one tag gives it to a card filed from work no card of that tag stands behind
  filedTagsOf(cards, given = []) {
    const tags = [...new Set([...given.filter(Boolean), ...this.inheritedTagsOf(cards)])];
    const list = this.engineTags() ?? [];
    if (list.length !== 1 || this.engineTagsOf([{ tags }]).length) return sortTags(tags);
    const only = list[0];
    if (this.tagInClosedBranch(only) || !this.seriesTags().includes(only)) return sortTags(tags);
    return sortTags([...tags, only]);
  }

  tagSubtree(tag) {
    const out = new Set([tag]);
    for (const s of this.series.values()) if (s.parent && this.tagAncestors(s.tag).includes(tag)) out.add(s.tag);
    return out;
  }

  tagCards(tag) {
    const tree = this.tagSubtree(tag);
    return [...this.cards.values()].filter((c) => c.tags.some((t) => tree.has(t)));
  }

  seriesProgress(tag) {
    const cards = this.tagCards(tag).filter((c) => c.mark !== 'dropped' && !isProposal(c));
    return { done: cards.filter((c) => this.isDone(c)).length, total: cards.length };
  }

  ownerWords(sinceN = 0) {
    const out = [];
    let last = null;
    for (const e of this.ownerActs) {
      if (e.n <= sinceN) continue;
      const did = e.do === 'later' && e.back ? 'later.back' : e.do;
      if (last && last.words === (e.words ?? null) && last.via === (e.via ?? null) && e.n === last.lastN + 1) {
        last.what.push(did);
        last.lastN = e.n;
        this.actCovers(e).forEach((x) => last.covered.add(x));
        continue;
      }
      last = { words: e.words ?? null, what: [did], via: e.via ?? null, at: e.at, n: e.n, lastN: e.n, covered: new Set(this.actCovers(e)) };
      out.push(last);
    }
    return out;
  }

  // each sentence of his since a moment, once however often it was recorded and whatever came between: what was done with its acts, the cards and prunings they covered, and how and when it was last recorded
  ownerSentences(since) {
    const out = new Map();
    for (const e of this.ownerActsSince(since)) {
      const words = e.words ?? null;
      if (!out.has(words)) out.set(words, { words, what: [], via: null, at: null, n: 0, covered: new Set() });
      const s = out.get(words);
      s.what.push(e.do === 'later' && e.back ? 'later.back' : e.do);
      s.via = e.via ?? null;
      s.at = e.at;
      s.n = e.n;
      this.actCovers(e).forEach((x) => s.covered.add(x));
    }
    return [...out.values()];
  }

  // the acts of the owner since a moment, each as one act: what the owner's words list and the count of Health count
  ownerActsSince(since) {
    return this.ownerActs.filter((e) => this.isSince(e, since));
  }

  // the cards and prunings one act of the owner covered, by their labels
  actCovers(e) {
    if (e.do === 'tick' && tickedTag(e)) return [];
    const ids = e.do === 'prune.accept' ? e.prunings ?? [e.pruning] : ['tick', 'card.accept', 'card.agree', 'card.done'].includes(e.do) ? e.cards ?? (e.card ? [e.card] : []) : [];
    return ids.map((id) => this.cards.get(id) ?? this.prunings.get(id)).filter(Boolean).map((x) => this.label(x));
  }

  linksNow() {
    const links = { to: new Map(), back: new Map() };
    for (const c of this.cards.values()) linkIn(links, c);
    return links;
  }

  links() {
    if (this.folding) this.linked ??= this.linksNow();
    return this.linked ?? this.m('links', () => this.linksNow());
  }

  cameFrom(card) {
    return this.cardsOf([...new Set(card.from_cards)].filter((id) => id !== card.id)).sort(byNo);
  }

  ledTo(card) {
    return this.cardsOf(this.links().to.get(card.id) ?? []).sort(byNo);
  }

  relatedOf(card) {
    return this.cardsOf([...new Set([...card.related, ...(this.links().back.get(card.id) ?? [])])].filter((id) => id !== card.id)).sort(byNo);
  }

  // a card stands before or after those that have not ended: one that ended has no place among them any more
  ranks() {
    return [...this.cards.values()].filter((c) => c.mark !== 'dropped' && !workIn(c)).map((c) => c.rank);
  }

  minRank() {
    const ranks = this.ranks();
    return ranks.length ? ranks.reduce((m, rank) => Math.min(m, rank)) : 0;
  }

  maxRank() {
    const ranks = this.ranks();
    return ranks.length ? ranks.reduce((m, rank) => Math.max(m, rank)) : 0;
  }
}

const byNo = compareNos;

// the probes the last report replaces; one that guards a card of the batch counts only while the batch still has that card
export function twinsOf(batch) {
  return (batch.reports.at(-1)?.probe_twins ?? []).filter((t) => !t.own || batch.active.includes(t.own));
}

function guardCards(p) {
  return [p.card, ...(p.attached ?? []).map((a) => a.card)];
}

// "card 3", or "cards 1 and 3" for the cards one probe guards
export function cardsPhrase(cards) {
  const nos = cards.map((c) => c.no);
  if (nos.length <= 1) return nos.length ? `card ${nos[0]}` : 'no card';
  return `cards ${nos.slice(0, -1).join(', ')} and ${nos.at(-1)}`;
}

// what a probe says of the cards it guards: "card 1: about page", "cards 1 and 2: about page · contact page"
export function guardText(cards) {
  return `${cardsPhrase(cards)}: ${cards.map((c) => c.title).join(' · ')}`;
}

export function secondText({ card, dropped, open, landed }) {
  const why = landed ? `B${landed.no} brought them to the target already` : `card ${dropped.no} was dropped as the later of the two`;
  return `cards ${card.no} and ${dropped.no} name the same criteria, filed in two places: ${why}, so ${open.map((x) => `B${x.no}`).join(' and ')} cannot land: cancel it`;
}

// the fix the tool files for a check red on the target: it stands before every card with a priority, and no command sets it
export const FIX_PRIORITY = 0;

const priorityOf = (c) => (c.priority == null ? Infinity : c.priority);

// cards with a priority start first, from the smallest number; inside one priority, and among the cards without one, the order of their rank
export function byRank(a, b) {
  const pa = priorityOf(a);
  const pb = priorityOf(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return a.rank - b.rank || compareNos(a, b);
}

function redOnTarget(b, run) {
  if (run.state !== 'done' || run.where !== 'target' || run.dirty || run.failedLanding) return false;
  if (!(run.exit !== 0 || run.flaky) || couldNotStart(run)) return false;
  if (run.probe) {
    const p = b.probes.get(run.probe);
    const c = p ? b.cards.get(p.card) : null;
    return !!c && !p.retired && b.isDone(c);
  }
  return run.configured && run.exit !== CUT_OFF;
}

// of two runs of the target the one whose commit holds more commits ran newer code; a shallow clone counts none, and then the order of the record tells
const deeper = (a, b) => a.depth != null && b.depth != null && a.depth > b.depth;

const askedFor = (c) => !!c?.accepted && c.accepted.rule !== 'defect';

// a requirement a finding proposed, beyond what is written or arguing with it, that nobody has agreed: it is no work and no question by itself
export function isProposal(card) {
  return card.kind === 'requirement' && !card.accepted && (card.beyond || !!card.argues);
}

function foundInAskedWork(b, card) {
  const src = card.from ? b.entity(card.from) : null;
  if (src?.kind_ === 'run' && redOnTarget(b, src)) return true;
  let where = false;
  let scope = [];
  if (src?.kind_ === 'review' && src.verdict) {
    where = true;
    scope = b.cardsOf(b.reviewScope(src));
  } else if (src?.kind_ === 'batch' && src.reports.length) {
    scope = b.cardsOf(src.cards);
    where = scope.some((c) => c.accepted);
  }
  const charged = b.cardsOf(card.caused_by);
  if (charged.some((c) => c.accepted && c.landed)) where = true;
  if (!where) return false;
  if (card.caused_by.length) return charged.length === card.caused_by.length && charged.every(askedFor);
  return scope.length > 0 && scope.every(askedFor);
}

function toolSawIt(b, card) {
  const src = card.from ? b.entity(card.from) : null;
  return card.probes.length > 0 || (src?.kind_ === 'run' && redOnTarget(b, src));
}

const oneHopDefect = (b, card, e) => card.kind === 'defect' && !e.waits && foundInAskedWork(b, card) && toolSawIt(b, card);

// two clones whose engines cut at the same moment each write a card: the one the record orders second goes
function dropTwin(b, card, e) {
  const named = (c) => (c.brings ?? []).flatMap((x) => x.points.filter((p) => p.n != null).map((p) => `${x.ref}.${p.n}`));
  const mine = new Set(named(card));
  const first = [...b.cards.values()].find((c) => c !== card && c.cut && c.mark !== 'dropped' && !c.done && !c.landed && named(c).some((n) => mine.has(n)));
  if (!first) return;
  Object.assign(card, { mark: 'dropped', twinOf: first.id, markWhy: `card ${first.no} names the same criteria`, markAt: e.at, markN: e.n });
}

// the rule that let a finding in is named when it is filed, so a rule of his recorded later does not take in, on a replay, findings that waited
function findingLetIn(b, card, e) {
  if (!e.let_in || ['idea', 'requirement'].includes(card.kind) || isProposal(card) || card.beyond || card.argues || e.unbacked) return null;
  const d = b.decisions.get(e.let_in);
  if (!d || d.by !== 'owner' || !d.accepts || !b.decisionInForce(d, e.at) || !b.acceptsMatch(d.accepts, card, e.by)) return null;
  return { rule: 'decision', decision: d.id, by: e.by, n: e.n };
}

// a card the engine or the session that leads the board filed under criteria of requirements the owner agreed: his agreement of them is the authority
function underAgreed(b, card, e) {
  if (!e.under) return false;
  // a card the engine cut names agreed criteria and nothing else
  if (e.cut) return (card.brings ?? []).every((x) => agreedRequirement(b.cards.get(x.ref)));
  if (card.kind !== 'defect') return !!card.brings?.length && card.brings.every((x) => { const r = b.cards.get(x.ref); return !!r && agreedRequirement(r) && !r.mark; });
  if (!Number.isInteger(card.breaks?.criterion)) return false;
  const req = b.cards.get(card.breaks.ref);
  return !!req && agreedRequirement(req) && !req.mark && !!req.criteria[card.breaks.criterion - 1];
}

function acceptAtAdd(b, card, e) {
  // a requirement brought as a part of a change is agreed by the yes on the change, never by the words it was filed with
  if (e.in_change) return null;
  // the mark is written when the card is filed, so a record from before it replays with its cards accepted as they were
  if (card.finding || (e.matter && e.by !== 'owner')) return findingLetIn(b, card, e);
  // this check comes before the owner's words: they would accept an idea otherwise
  if (card.kind === 'idea' || isProposal(card) || card.beyond || card.argues) return null;
  // filed with no agreed requirement behind it on a board that changes a product: it waits in Ideas, whatever words or rules it came with
  if (e.unbacked) return null;
  if (e.by === 'owner') return { rule: 'owner', by: 'owner', n: e.n, words: e.words ?? null, at: e.at };
  if (card.for === 'owner') return null;
  if (e.imported) return null;
  if (underAgreed(b, card, e)) return { rule: 'under', by: e.by, n: e.n };
  if (oneHopDefect(b, card, e)) return { rule: 'defect', by: e.by, n: e.n };
  // a requirement is agreed only by the owner's words; no rule agrees one for an agent
  if (card.kind === 'requirement') return null;
  const d = b.findingRule(card, e.by, e.at);
  return d ? { rule: 'decision', decision: d.id, by: e.by, n: e.n } : null;
}

const RELEASE_NOTES = 'CHANGELOG.md';
// The release writes only the top file and a batch may not edit it, so only a probe that reads that file waits for the release.
const TOP_RELEASE_NOTES = /(?<![\p{L}\p{N}_.\/}-])(?:\.\/|\{dir\}\/)?CHANGELOG\.md(?![\p{L}\p{N}_.\/-])/u;

export function readsReleaseNotes(probe) {
  return TOP_RELEASE_NOTES.test(String(probe.cmd ?? '').split('\\').join('/'));
}

// a card carried outside a batch: who carries it and where its progress is written, so a restart can tell
export function carriedText(card) {
  const x = card.carried;
  return x ? `carried outside a batch by ${x.carrier}${x.progress ? `, progress in ${x.progress}` : ''}` : null;
}

// a card an open batch holds while someone carries it outside one: the record took both, each on a check made before the other was written
export function twoCarriers(b, card) {
  return card.carried && b.inOpenBatch(card) ? { batch: b.batchOf(card), carrier: card.carried.carrier } : null;
}

export function twoCarriersText(b, card) {
  const x = twoCarriers(b, card);
  return x ? `card ${card.no} has two carriers: B${x.batch.no} and ${x.carrier} outside a batch` : null;
}

// a check made on a board read up to event n does not see what another process wrote since: a card carried or given to a batch after that read
function takenSince(events, n, ids) {
  const want = new Set(ids);
  const out = [];
  for (const e of events) {
    if (e.n <= n) continue;
    if (e.do === 'card.carry' && !e.off && want.has(e.card)) out.push({ card: e.card, carrier: e.carrier });
    else if (e.do === 'batch.open') for (const id of e.cards ?? []) if (want.has(id)) out.push({ card: id, batch: e.no });
  }
  return out;
}

export function blockerText(x) {
  if (x.kind === 'after') return `card ${x.card.no}`;
  if (x.kind === 'requirement') return `requirement ${x.card.no}, changed since agreed`;
  if (x.kind === 'stale') return `requirement ${x.card.no}, stale: suspended until ${x.until}`;
  if (x.kind === 'pruned') return `${x.on}, pruned by X${x.pruning.no}`;
  if (x.kind === 'readagain') return `C${x.change.no}, to be read again: ${readAgainText(x.change)}`;
  if (x.kind === 'release') return `the release (a probe reads ${RELEASE_NOTES})`;
  if (x.kind === 'lands') return `B${x.batch.no}, which lands its work with the card back in Ready`;
  if (x.kind === 'reached') return `B${x.batch.no}, whose work is on the target at ${short(x.commit)} since before the card was freed: that landing is not in the record yet`;
  if (x.kind === 'deep') return `${x.card ? `card ${x.card.no}, in` : `area ${x.area}, held by`} B${x.batch.no}'s pull request (a batch on it would go over pr.depth)`;
  if (x.kind === 'two') return `the pull requests of ${x.batches.map((y) => `B${y.no}`).join(' and ')} (a batch stands on one)`;
  if (x.kind === 'unbacked') return x.why.kind === 'unagreed' ? `${x.why.changes.map((ch) => `C${ch.no}`).join(' ')}, waiting for the owner's yes` : 'no agreed requirement behind it';
  return `Q${x.question.no}`;
}

export function agreedText(card) {
  return [
    `title: ${card.title}`,
    ...(card.plain ? [`for the owner: ${card.plain}`] : []),
    ...card.criteria.map((c) => `criterion: [${c.by}${c.by === 'run' && c.check ? `:${c.check}` : ''}] ${c.text}`),
    ...(card.doc ? ['document:', ...card.doc.split('\n')] : []),
  ].join('\n');
}

export function staleDocumentText(card, decisions) {
  const n = decisions.length;
  return `card ${card.no} has ${n} decision${n === 1 ? '' : 's'} since its document last changed: rewrite the card on its current state, or turn it into a requirement`;
}

export const sameLine = (t) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

// a quote to a point follows that criterion's words, not its number: its index among the criteria now, -1 once they no longer hold it, null for a quote of the whole card
export function quotePoint(card, q) {
  if (!q.point) return null;
  const want = sameLine(q.point.text);
  return (card.criteria ?? []).findIndex((c) => sameLine(c.text) === want);
}

// an agreement that carries it holds the requirement's [run] criteria to tests of their own; one recorded before it keeps the whole suite as their proof
export const OWN_TESTS = 'own';

export function changedSinceAgreed(card) {
  return card.kind === 'requirement' && !!card.agreed && agreedText(card) !== card.agreed.text;
}

export function agreedRequirement(card) {
  return card.kind === 'requirement' && !!card.accepted && !changedSinceAgreed(card);
}

const reaches = new WeakMap();
function reachOf(d) {
  let known = reaches.get(d);
  if (!known || known.scope !== d.scope || known.meets !== d.meets || known.boundary !== d.boundary) {
    const reach = splitReach(d);
    reaches.set(d, known = { scope: d.scope, meets: d.meets, boundary: d.boundary, reach, clauses: splitClauses(d, reach.filters) });
  }
  return known;
}

function splitClauses(d, filters) {
  if (!d.meets) return filters.map((f) => [f]);
  const kinds = new Map();
  for (const f of filters) {
    const k = f.slice(0, f.indexOf(':'));
    kinds.set(k, [...(kinds.get(k) ?? []), f]);
  }
  return [...kinds.values()];
}

function splitReach(d) {
  const roles = [];
  const filters = [];
  let once = false;
  for (const s of d.scope ?? []) {
    if (s === 'once') once = true;
    else if (['lead', 'all', 'worker', 'reviewer'].includes(s)) roles.push(s);
    else filters.push(s);
  }
  if (once) return { once: true, roles: [], filters };
  if (!roles.length) roles.push(filters.length || d.boundary ? 'all' : 'lead');
  if (d.boundary) return { roles: ['all'], filters };
  return { roles, filters };
}

const builtSets = new WeakMap();
function builtSet(list) {
  let set = builtSets.get(list);
  if (set?.size !== list.length) builtSets.set(list, set = new Set(list));
  return set;
}

function buildsUnder(b, batch, at, near = null) {
  if (!batch?.built) return;
  const cards = b.cardsOf(batch.active);
  const { decisions } = batch.built;
  const had = builtSet(decisions);
  const more = (near ?? b.rulesNear('worker', cards)).filter((d) => !had.has(d.id) && b.reaches(d, 'worker', cards) && b.decisionInForce(d, at));
  // the order of two new rules may hang on a rule the batch has already, so two or more are placed among all that reach it
  const rules = more.length > 1 ? b.decisionsFor('worker', cards, at) : { boundaries: [], rules: more };
  for (const d of [...rules.boundaries, ...rules.rules]) {
    if (had.has(d.id)) continue;
    decisions.push(d.id);
    had.add(d.id);
  }
  for (const q of b.defaultsFor(cards)) if (!batch.built.defaults.includes(q.id)) batch.built.defaults.push(q.id);
}

// most rules reach no batch in work, so they are left out once for all the batches and not once for each
// what a worker's turn starts from, which tells later whether a rule or an agreed text is new to its batch
function metBy(b, batch, at) {
  const cards = b.cardsOf(batch.active);
  return Object.fromEntries(cards.map((c) => [c.id, { rules: b.briefRules([c], at), criteria: b.namedAgreed(c) }]));
}

function workBuildsUnder(b, at) {
  const work = [...b.batches.values()].filter((x) => x.built && (x.state === 'open' || x.state === 'back'));
  if (!work.length) return;
  const near = b.rulesNear('worker', work.flatMap((x) => b.cardsOf(x.active)));
  for (const x of work) buildsUnder(b, x, at, near);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sayingRe = (s, flags) => new RegExp(`(?<!\\p{L})${escapeRe(s)}(?!\\p{L})`, flags);
const nameWords = (s) => String(s ?? '').toLowerCase().replace(/[:_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const mentionedIn = (words, name) => (/^\d+$/.test(name) ? new RegExp(`(?<![\\p{L}\\d.])${name}(?![\\p{L}\\d]|\\.\\d)`, 'u') : sayingRe(name, 'iu')).test(words);

const AGREED_PARTS = ['title', 'plain', 'criteria', 'doc'];

function agreedParts(card, keys = AGREED_PARTS) {
  return Object.fromEntries(keys.map((k) => [k, k === 'criteria' ? fixed([...card.criteria]) : card[k] ?? null]));
}

// every part his yes agrees, as a person is shown it: what he reads, its print, its mark and the agreement all go by this one list
export const agreedShown = (card) => Object.fromEntries(AGREED_PARTS.map((k) => [k, k === 'criteria' ? card.criteria.map((x) => ({ by: x.by, check: x.check ?? null, text: x.text })) : card[k] ?? null]));

export const textMark = (card) => markOf(agreedShown(card));

// a yes that was given to another text than the one that stands agrees nothing: the requirement waits for him again
function unagree(c, e, was = c.accepted) {
  c.demoted = { was, by: e.by, n: e.n, at: e.at, text: true };
  c.accepted = null;
  c.agreed = null;
}

function pinAgreed(card, e, again = false, keys = AGREED_PARTS) {
  if (card.kind !== 'requirement' || !card.accepted || (!again && card.agreed)) return;
  const before = card.agreed ?? null;
  const parts = { ...(card.agreed?.parts ?? agreedParts(card)), ...agreedParts(card, keys) };
  const text = agreedText(parts);
  // a tick on the text agreed again unchanged still stands: the text has read so since the agreement that first gave it
  const since = card.agreed && card.agreed.text === text ? card.agreed.since ?? card.agreed.n : e.n;
  const act = before && actText(before.parts) === actText(parts) ? before.act ?? before.n : e.n;
  card.agreed = fixed({ text, parts, said: saidWhenAgreed(before, parts.criteria, e), act, by: e.by, ...(e.by === 'owner' && e.words ? { words: e.words } : {}), n: e.n, at: e.at, since, ...(again ? { again: true } : {}), ...(e.tests === OWN_TESTS && !(act !== e.n && !before.ownTests) ? { ownTests: true } : {}) });
  followSaid(card);
}

// what the product does under a requirement: its agreed text without the title and the line for the owner
const actText = (c) => agreedText({ title: '', criteria: c.criteria, doc: c.doc });

// before the text of a requirement changes: the product goes on doing the text that is in it, until the new one comes in
function keepsDoing(b, req) {
  if (!req.agreed || changedSinceAgreed(req)) return;
  const did = b.provenOnce(req) ? req.agreed.text : !req.criteria.length || hasLanded(b, req) ? b.settled(() => uncutText(b, req)) : null;
  if (did == null) return;
  req.did = did;
  req.didN = b.n;
}

const tipOf = (b, card) => b.proofs.tips.get(b.repoKey(card.repoGiven)) ?? null;

function targetMoved(b, e) {
  for (const commit of [e.commit, e.checked]) if (commit && !b.targetMoves.has(commit)) b.targetMoves.set(commit, e.n);
}

// a text the product went on doing went out of it with the landing that brought it
function undoes(reqs, landedN) {
  for (const req of reqs) if (landedN < (req.didN ?? 0)) req.did = null;
}

// a text not proven came into the product only with a card or a change of its requirement; asked first, since most edits of one meet neither
function hasLanded(b, req) {
  for (const c of b.cards.values()) if (workIn(c) && c.from_cards.includes(req.id)) return true;
  return b.travellingOn(req).some((ch) => ch.inForce);
}

function accept(b, card, e) {
  card.accepted = acceptAtAdd(b, card, e);
  card.thing = thingOf(b, card);
  pinAgreed(card, e);
  // a finding no rule lets in still takes the class of the work it is in, ready for the owner's yes
  if ((card.accepted?.rule === 'defect' || (card.finding && oneHopDefect(b, card, e))) && !card.classGiven) {
    card.class = b.cardsOf(card.caused_by).some((c) => c.class === 'critical') ? 'critical' : 'routine';
  }
}

// a card that names a renamed requirement by its title names it by the new one: what was agreed or proposed on its text stays as it was
function followTitle(b, c, e) {
  const swap = (t) => relinkText(t, e.follows);
  const before = agreedText(c);
  setCard(b, c, c.brings ? withoutText(e.set) : e.set);
  if (c.agreed?.parts) {
    const parts = { ...c.agreed.parts };
    for (const k of AGREED_RELINKED) if (parts[k]) parts[k] = swap(parts[k]);
    c.agreed = fixed({ ...c.agreed, parts, text: agreedText(parts) });
  }
  const after = agreedText(c);
  for (const ch of b.changes.values()) {
    if (ch.on !== c.id || ch.applied || ch.dropped || !ch.set) continue;
    ch.set = { ...ch.set };
    for (const k of RELINKED) if (typeof ch.set[k] === 'string') ch.set[k] = swap(ch.set[k]);
    if (ch.base === before) ch.base = after;
  }
}

const CARD_FIELDS = ['title', 'why', 'plain', 'criteria', 'class', 'difficulty', 'kind', 'area', 'tags', 'after', 'caused_by', 'from', 'from_cards', 'related', 'far_from', 'far_related', 'repo', 'rank', 'doc', 'for', 'needs', 'result', 'on', 'out', 'pick', 'window', 'asked'];
const LIST_FIELDS = ['tags', 'after', 'caused_by', 'criteria', 'from_cards', 'related', 'far_from', 'far_related', 'needs'];
const CARD_LISTS = ['refs', 'about'];

// who made each link a card came from and when: home marks the one it made
function relink(card, e) {
  const now = Array.isArray(e.set.from_cards) ? e.set.from_cards : [];
  const was = card.linked ?? {};
  card.linked = Object.fromEntries(now.map((id) => [id, was[id] ?? { by: e.by, n: e.n, at: e.at, ...(e.home ? { home: true } : {}) }]));
}

function setCard(b, card, set) {
  const was = { id: card.id, from_cards: card.from_cards, related: card.related };
  for (const k of CARD_FIELDS) {
    if (!(k in set)) continue;
    let v = set[k];
    if (LIST_FIELDS.includes(k)) v = Array.isArray(v) ? v : [];
    card[k] = fixed(v);
  }
  for (const k of CARD_LISTS) {
    card[k] ??= [];
    if (k in set) card[k] = fixed(Array.isArray(set[k]) ? set[k].filter((x) => typeof x === 'string') : []);
  }
  card.class ??= 'standard';
  card.difficulty ??= 'ordinary';
  card.kind ??= 'task';
  if ('repo' in set) card.repoGiven = set.repo ?? null;
  if (card.id && ('from_cards' in set || 'related' in set)) b.treeMoved(card, was);
}

// the text of a requirement a card brings the code to: what the change it builds leaves, else the text as it stands; brought: the criteria that change brings
export function leafText(b, card, req) {
  const now = textOf(req);
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.applied || ch.inForce || !ch.cards.includes(card.id)) continue;
    const p = partOn(ch, req);
    if (p?.what === 'new') return { text: now, brought: now.criteria.map((_, i) => i) };
    if (p?.what !== 'edit' || !p.set) continue;
    const base = partBase(req, p) ?? now;
    const text = leaves(base, p.set);
    return { text, brought: text.criteria.map((_, i) => i).filter((i) => !base.criteria.some((c) => sameCriterion(c, text.criteria[i]))) };
  }
  return { text: now, brought: [] };
}

function followLeaves(b, card) {
  const named = [];
  for (const x of card.brings) {
    const req = b.cards.get(x.ref);
    if (!req) continue;
    const { text, brought } = leafText(b, card, req);
    follow(x, text.criteria, brought);
    named.push({ ref: x.ref, text, points: x.points });
  }
  if (!named.length) return;
  const { whence, ...text } = textBrought(card, named);
  const was = card.criteria ?? [];
  setCard(b, card, text);
  card.said = card.criteria.map((c) => card.said?.[was.findIndex((x) => sameWords(x, c))] ?? { n: b.n });
  card.whence = whence;
  card.named = Object.fromEntries(whence.map((from, i) => [i, from.point ? from.point.named : from.test]).filter(([, tests]) => tests));
}

// a card reads as its requirements do until its work is in: from then on it keeps the words it was built to
function followAll(b, e) {
  for (const id of b.bringing) {
    const c = b.cards.get(id);
    if (workIn(c) || c.mark === 'dropped') continue;
    if (e.do === 'card.edit' && e.card !== id && !b.travelling.size && !c.brings.some((x) => x.ref === e.card)) continue;
    followLeaves(b, c);
  }
}

// the writes after which a requirement may read otherwise, or a card whose work was in may be open again
export const MOVES_LEAVES = new Set(['card.edit', 'card.mark', 'card.accept', 'card.done', 'card.return', 'batch.land', 'batch.revert', 'change', 'change.agree', 'change.hold', 'change.join', 'change.part', 'change.apply', 'change.drop', 'change.rewrite']);

// the tests a card named on a criterion its change brings are the requirement's once that criterion is in force: they win over what stood there,
// and those of two cards of the change stand together
function giveTests(b, ch, card) {
  (card.whence ?? []).forEach((from, i) => {
    const at = from.point ? b.leafAt(card, i) : null;
    if (!at) return;
    for (const x of card.brings ?? []) if (x.ref === from.ref) setAsideByCard(at.req, x, card.criteria[i]);
    if (!from.point.named) return;
    at.req.named ??= {};
    const had = at.req.named[at.index] ?? null;
    const mine = ch.was.tests.find((t) => t.given && sameNamed(t.given, had));
    if (mine && had.check !== from.point.named.check) return;
    const given = fixed(mine ? { ...had, tests: [...new Set([...had.tests, ...from.point.named.tests])] } : { ...from.point.named });
    at.req.named[at.index] = given;
    if (mine) mine.given = given;
    else ch.was.tests.push({ given, over: had, card: at.req.id });
  });
}

// the tests named on a criterion of the change before it was in force go with it
function giveAhead(b, ch) {
  for (const x of ch.ahead) {
    const req = b.cards.get(x.on);
    const i = req?.criteria.findIndex((c) => sameWords(c, x.c)) ?? -1;
    if (i < 0) continue;
    const { named: given } = x;
    ch.was.tests.push({ given, over: req.named?.[i] ?? null, card: req.id });
    (req.named ??= {})[i] = given;
  }
}

const namedAs = (req, named) => Object.keys(req?.named ?? {}).find((k) => sameNamed(req.named[k], named)) ?? null;

// the tests named on a criterion of a card, by another name: wherever they stand for it
function namedAnew(b, card, was, now) {
  const anew = (holder, key) => { if (sameNamed(holder[key], was)) holder[key] = now; };
  for (const k of Object.keys(card.named)) anew(card.named, k);
  for (const x of [...(card.whence ?? []).map((from) => from.point), ...(card.brings ?? []).flatMap((leaf) => [...leaf.points, ...leaf.known]), ...(card.aside ?? [])]) if (x) anew(x, 'named');
  for (const id of b.travelling) for (const t of b.changes.get(id).was?.tests ?? []) for (const key of ['given', 'over', 'named']) anew(t, key);
}

// the writes after which a change that travels with cards may come into force, or drop with its last card
const TURNS = new Set(['change', 'change.agree', 'change.hold', 'change.join', 'change.part', 'change.rewrite', 'card.accept', 'card.add', 'card.edit', 'card.mark', 'card.done', 'card.return', 'batch.land', 'batch.revert']);

// the writes that may prove a criterion no card names, which only a change that waits for nothing else asks about
const PROVES = new Set(['criterion.tests', 'probe.add', 'run', 'run.end', 'card.see', 'tick', 'review.verdict']);

const workIn = (c) => !!(c.landed || c.done);

// A change that travels with cards is a set of parts: the one it was filed with, then those that joined it. Each part on a requirement
// brings it (new), changes its text (edit) or retires it; a part on a rule brings or ends one (rule); a part may prune.
const REQUIREMENT_PARTS = new Set(['new', 'edit', 'retire']);

export function changeParts(ch) {
  if (!ch?.travels) return [];
  return [{ what: ch.what, on: ch.on, set: ch.set, base: ch.base, baseParts: ch.baseParts ?? null, after: ch.after ?? null, primary: true }, ...(ch.parts ?? [])];
}

// the text of a requirement a part was written on; a part filed before that was kept knows it only while it still reads as the text in force
export function partBase(req, p) {
  if (p.baseParts) return p.baseParts;
  return p.base != null && p.base === agreedText(req) ? textOf(req) : null;
}

// the changes on their way a change is written onto, each on the requirement where the two meet; cannot: written again on that one, it does not go cleanly,
// so the two do not both hold as written
export function meetsOf(b, ch) {
  const out = new Map();
  const live = (x) => !!x && !x.dropped && !x.inForce && !x.applied;
  for (const p of changeParts(ch)) {
    const x = p.what === 'edit' && p.after ? b.changes.get(p.after) : null;
    const req = b.cards.get(p.on);
    if (live(x) && req) out.set(`${x.id}|${req.id}`, { change: x, req, part: p, cannot: false });
  }
  for (const r of ch.readAgain ?? []) {
    const x = r.by ? b.changes.get(r.by) : null;
    const req = b.cards.get(r.on);
    if (live(x) && x.id !== ch.id && req) out.set(`${x.id}|${req.id}`, { change: x, req, part: partOn(ch, req), cannot: true });
  }
  return [...out.values()];
}

export function readsAgain(ch, reqId) {
  return !!ch?.readAgain?.some((x) => x.on === reqId);
}

const CAUSES = {
  drop: (x) => `C${x.byNo}, which it was written onto, was dropped`,
  revert: (x) => `C${x.byNo}, which it was written onto, was taken out of force by a revert`,
  force: (x) => `C${x.byNo} came into force first`,
  edit: () => 'the text in force was edited',
  apply: (x) => `C${x.byNo} was applied to the text in force`,
  rewrite: (x) => `C${x.byNo}, which it is written onto, was written again`,
};

export function readAgainText(ch) {
  return (ch.readAgain ?? []).map((x) => `on requirement ${x.onNo}, ${(CAUSES[x.cause] ?? CAUSES.edit)(x)}, and its text does not go cleanly onto the text it now stands on`).join('; ');
}

// what the owner's held yes covers, as it reads now; a clean laying onto a newer text keeps what a part changes, so only that is compared
function heldText(b, ch) {
  return JSON.stringify(changeParts(ch).map((p) => {
    if (p.what === 'new') {
      const r = b.cards.get(p.on);
      // of a dropped one the board may hold no text any more
      return ['new', p.on, p.place ?? null, r && (r.mark === 'dropped' ? 'dropped' : [r.title, r.plain, r.criteria, r.doc, false, r.from_cards.filter((id) => b.cards.get(id)?.kind === 'requirement').sort()])];
    }
    if (p.what === 'edit') {
      const before = p.baseParts?.criteria?.map((c) => JSON.stringify(c));
      return ['edit', p.on, Object.keys(p.set ?? {}).sort().map((k) => {
        if (k !== 'criteria' || !before) return [k, p.set[k]];
        const after = p.set.criteria.map((c) => JSON.stringify(c));
        return [k, after.filter((c) => !before.includes(c)), before.filter((c) => !after.includes(c))];
      })];
    }
    return [p.what, p.on ?? null, p.into ?? null, p.decision ?? null, p.pruning ?? null];
  }));
}

// his words agree the text as it read when he said them: what anyone else changes afterwards lets the held yes go and waits for a new one
function keepHeld(b, e) {
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch?.held) continue;
    const text = heldText(b, ch);
    if (ch.held.text === undefined || e.by === 'owner') ch.held.text = text;
    else if (ch.held.text !== text) {
      ch.held = null;
      const req = ch.what === 'new' ? b.cards.get(ch.on) : null;
      if (req?.accepted) {
        req.accepted = null;
        req.agreed = null;
        req.thing = thingOf(b, req);
      }
    }
  }
}

function setPart(ch, reqId, fields) {
  if (ch.what === 'edit' && ch.on === reqId) Object.assign(ch, fields);
  else Object.assign((ch.parts ?? []).find((x) => x.what === 'edit' && x.on === reqId) ?? {}, fields);
}

// Every change on its way to a requirement is written on the text in force or on the text a change before it leaves. When that text changes,
// each is laid onto it again in filing order: a clean rewrite is recorded on the change, and any other marks it to be read again.
function settleWay(b, reqId, e, cause, old = null) {
  const req = b.cards.get(reqId);
  if (!req || req.kind !== 'requirement' || !b.travelling.size) return;
  const now = textOf(req);
  const left = new Map();
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.applied || ch.inForce) continue;
    const p = partOn(ch, req);
    if (p?.what !== 'edit') continue;
    const base = p.baseParts ?? (old && p.base === agreedText(old) ? old : partBase(req, p));
    if (readsAgain(ch, req.id)) {
      left.set(ch.id, leaves(base ?? now, p.set));
      continue;
    }
    let after = p.after ?? null;
    while (after) {
      const x = b.changes.get(after);
      if (x && !x.dropped && !x.applied && x.id !== cause.released) break;
      after = x ? partOn(x, req)?.after ?? null : null;
    }
    const prev = after ? b.changes.get(after) : null;
    const onto = !prev || prev.inForce ? now : left.get(prev.id) ?? now;
    if (base && sameText(base, onto)) {
      if (!p.baseParts || (p.after ?? null) !== after) setPart(ch, req.id, { baseParts: base, after });
      left.set(ch.id, leaves(base, p.set));
      continue;
    }
    const r = base ? fixed(rebase(base, p.set ?? {}, onto)) : { clean: false };
    if (!r.clean) {
      ch.readAgain = [...(ch.readAgain ?? []), { on: req.id, onNo: req.no, cause: cause.cause, by: cause.by ?? null, byNo: b.changes.get(cause.by)?.no ?? null, n: e.n, at: e.at }];
      left.set(ch.id, leaves(base ?? now, p.set));
      continue;
    }
    ch.rewrites.push({ on: req.id, cause: cause.cause, by: cause.by ?? null, was: { set: p.set, baseParts: base, after: p.after ?? null }, set: r.set, baseParts: onto, n: e.n, at: e.at });
    setPart(ch, req.id, { set: r.set, base: agreedText(onto), baseParts: onto, after });
    left.set(ch.id, leaves(onto, r.set));
  }
}

// a change written onto the text of another on its way comes into force after it
function waitsOnOther(b, ch) {
  if (ch.readAgain?.length) return true;
  return changeParts(ch).some((p) => {
    const x = p.what === 'edit' && p.after ? b.changes.get(p.after) : null;
    return !!x && !x.dropped && !x.applied && !x.inForce;
  });
}

export function partOn(ch, card) {
  return changeParts(ch).find((p) => REQUIREMENT_PARTS.has(p.what) && p.on === card.id) ?? null;
}

export function changeCards(b, ch) {
  const all = ch.cards.map((id) => b.cards.get(id)).filter(Boolean);
  const live = all.filter((c) => c.mark !== 'dropped');
  return { all, live, landed: live.filter(workIn) };
}

// the criteria a change adds or rewords, each on its requirement; one whose words stay as they were is neither, nor one a requirement takes over word for word
// from one the change retires into it
export function newCriteria(b, ch) {
  const parts = changeParts(ch);
  const takenOver = (req, c) => (ch.tookOver ? ch.tookOver.includes(c.text) : parts.some((p) => p.what === 'retire' && p.into?.includes(req.id) && b.cards.get(p.on)?.criteria.some((x) => sameWords(x, c))));
  return parts.flatMap((p) => {
    const req = p.what === 'new' || p.what === 'edit' ? b.cards.get(p.on) : null;
    if (!req) return [];
    // of a change that ended the board keeps no texts, and each criterion of the requirement says which change brought it
    if (ch.over && p.what === 'edit') return req.criteria.filter((c, i) => req.said?.[i]?.change === ch.id && !takenOver(req, c)).map((c) => ({ req, part: p, c }));
    if (p.what === 'new') return req.criteria.filter((c) => !takenOver(req, c)).map((c) => ({ req, part: p, c }));
    if (!p.set || !('criteria' in p.set)) return [];
    const base = partBase(req, p) ?? textOf(req);
    return leaves(base, p.set).criteria.filter((c) => !base.criteria.some((x) => sameWords(x, c)) && !takenOver(req, c)).map((c) => ({ req, part: p, c }));
  });
}

// A card names the criteria it brings the code to. One with words of its own names none, so it stands for all those of the requirement it came from.
export function namesCriterion(card, req, c) {
  if (!card.brings) return card.from_cards.includes(req.id);
  return (card.whence ?? []).some((x, i) => x?.ref === req.id && sameWords(card.criteria[i], c));
}

// when every card of a change has words of its own, none says which part it builds, so they build all of it together
const namesIn = (cards) => {
  const whole = cards.every((c) => !c.brings);
  return (c, x) => whole || namesCriterion(c, x.req, x.c);
};

// What a change on its way waits for: open, the cards still to land that name a criterion it adds or rewords; lacking, such criteria no landed card names
// and nothing on the target proves.
// along: the cards of a landing about to be made, which count as landed
export function changeWaits(b, ch, along = new Set()) {
  const fresh = newCriteria(b, ch);
  const cards = [...changeCards(b, ch).live];
  const brought = new Set(fresh.filter((x) => x.part.what === 'new').map((x) => x.req.id));
  // a card filed under a new requirement on its way names its criteria without travelling with the change
  if (brought.size) for (const id of b.bringing) {
    const c = b.cards.get(id);
    if (c.accepted && c.mark !== 'dropped' && !ch.cards.includes(id) && c.brings.some((x) => brought.has(x.ref))) cards.push(c);
  }
  const names = namesIn(cards);
  const naming = cards.filter((c) => fresh.some((x) => names(c, x)));
  const open = naming.filter((c) => !workIn(c) && !along.has(c.id));
  // no card can name a criterion of a requirement dropped meanwhile, so the change does not wait for one
  const unnamed = fresh.filter((x) => x.req.mark !== 'dropped' && !naming.some((c) => names(c, x)));
  return { fresh, open, unnamed, get lacking() { return unnamed.filter((x) => !provenAhead(b, ch, x)); } };
}

const AT_WORK = new Set(['ready', 'doing', 'checking', 'done']);

// an agreed change nobody builds: none of its cards is taken into work, landed or done
export function nobodyBuilds(b, ch) {
  const { live, landed } = changeCards(b, ch);
  return !landed.length && !live.some((c) => AT_WORK.has(b.column(c)));
}

// a change he filed or agreed with his words stays his, also while a part of it waits for his yes again
export const hisChange = (b, ch) => ch.by === 'owner' || !!ch.his || (ch.what === 'new' && b.cards.get(ch.on)?.accepted?.by === 'owner');

export function changeAgreed(b, ch) {
  if (!ch.travels || ch.held) return null;
  if (ch.what !== 'new') return ch.agreed;
  const req = b.cards.get(ch.on);
  return req?.accepted ? { by: req.accepted.by, words: req.accepted.words ?? null, n: req.accepted.n, at: req.accepted.at ?? null } : null;
}

// The text in force turns in the write that lands the last card naming a criterion the change adds or rewords, once each of them is named by a landed card
// or met on the target already; a change with no such criterion turns with the owner's yes. What it replaced is kept, so a revert can turn it back.
function turnChanges(b, e) {
  let turned = false;
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.applied || ch.inForce || (PROVES.has(e.do) && !ch.awaitsProof)) continue;
    ch.awaitsProof = false;
    const req = b.cards.get(ch.on);
    if (!req || req.mark === 'dropped') continue;
    const { all, live } = changeCards(b, ch);
    if (!all.some(workIn) && (!live.length || ch.settle?.way === 'revert')) {
      const last = (e.do === 'card.mark' ? all.find((c) => e.cards?.includes(c.id)) : null) ?? all.at(-1);
      ch.dropped = { by: e.by, words: e.words ?? null, why: live.length ? 'its landed parts were reverted, as the owner chose when he dropped its card' : `its last card${last ? ` ${last.no}` : ''} was dropped while none of its cards had landed`, n: e.n, at: e.at, withCards: true };
      dropParts(b, ch, e);
      b.travelling.delete(id);
      for (const p of changeParts(ch)) if (p.what === 'edit') settleWay(b, p.on, e, { cause: 'drop', by: ch.id });
      turned = true;
      continue;
    }
    const agreed = changeAgreed(b, ch);
    if (agreed) agreeParts(b, ch, agreed);
    if (ch.settle?.way === 'revert' || !agreed || waitsOnOther(b, ch)) continue;
    const waits = changeWaits(b, ch);
    if (waits.open.length) continue;
    ch.awaitsProof = waits.lacking.length > 0;
    if (ch.awaitsProof) continue;
    turnIn(b, ch, live, e);
    turned = true;
  }
  return turned;
}

// one yes agrees the whole change: a requirement it brings as a part is agreed by it, in the write of that yes
function agreeParts(b, ch, agreed) {
  for (const p of ch.parts ?? []) {
    const req = p.what === 'new' ? b.cards.get(p.on) : null;
    if (!req || req.accepted || req.mark === 'dropped') continue;
    req.accepted = { rule: 'change', change: ch.id, by: agreed.by, n: agreed.n, ...(agreed.by === 'owner' ? { words: agreed.words ?? null, at: agreed.at } : {}) };
    req.shelved = null;
    req.thing = thingOf(b, req);
    pinAgreed(req, { by: agreed.by, n: agreed.n, at: agreed.at, tests: OWN_TESTS });
    asksAgain(b, req.id);
  }
}

function dropParts(b, ch, e) {
  for (const p of ch.parts ?? []) {
    if (p.what === 'prune') {
      const x = b.prunings.get(p.pruning);
      if (x?.proposed) {
        x.proposed = false;
        x.dropped = { by: e.by, why: `C${ch.no}, which it was a part of, was dropped`, words: e.words ?? null, withdrawn: false, n: e.n, at: e.at };
      }
    } else if (p.what === 'rule') {
      const d = b.decisions.get(p.decision);
      if (d?.pending && !d.ended) d.ended = { by: ch.id, n: e.n };
    }
  }
}

function turnIn(b, ch, live, e) {
  const agreed = changeAgreed(b, ch);
  ch.was = { reqs: new Map(), tests: [], places: [], rules: [], prunings: [] };
  ch.inForce = { by: e.by, do: e.do, batch: e.batch ?? null, n: e.n, at: e.at };
  const parts = changeParts(ch);
  const keep = (req) => {
    if (!ch.was.reqs.has(req.id)) ch.was.reqs.set(req.id, { parts: agreedParts(req), agreed: req.agreed, textN: req.textN ?? null, docN: req.docN ?? null, mark: req.mark, markWhy: req.markWhy, markBy: req.markBy, markWords: req.markWords, markAt: req.markAt, markN: req.markN, retired: req.retired ?? null });
  };
  // a requirement its account answers keeps its agreement under the new text: somebody said what happens to it
  const untouched = Object.keys(ch.account ?? {}).map((id) => b.cards.get(id)).filter((c) => c?.kind === 'requirement');
  for (const p of parts) {
    const req = REQUIREMENT_PARTS.has(p.what) ? b.cards.get(p.on) : null;
    if (!req || p.what === 'retire') continue;
    keep(req);
    keepsDoing(b, req);
    if (p.what === 'edit' && p.set) {
      const old = textOf(req);
      turnText(b, req, p.set, ch, agreed, e);
      ch.was.reqs.get(req.id).left = textOf(req);
      for (const u of untouched) u.untouched = { ...(u.untouched ?? {}), [req.id]: e.n };
      settleWay(b, req.id, e, { cause: 'force', by: ch.id }, old);
    }
  }
  for (const p of parts.filter((x) => x.what === 'retire')) {
    const req = b.cards.get(p.on);
    if (!req) continue;
    keep(req);
    const into = (p.into ?? []).map((id) => b.cards.get(id)).filter(Boolean);
    moveTests(b, ch, req, into);
    for (const c of req.criteria) for (const to of into) if (to.criteria.some((x) => sameWords(x, c))) carryProof(b, req, to, c);
    const place = { ...(p.place ?? {}) };
    if (p.into?.length === 1) for (const c of b.cards.values()) if (c.kind !== 'requirement' && c.mark !== 'dropped' && !workIn(c) && c.from_cards.includes(req.id) && !place[c.id]) place[c.id] = p.into[0];
    for (const [cardId, to] of Object.entries(place)) {
      const c = b.cards.get(cardId);
      if (!c || c.mark === 'dropped' || workIn(c) || !c.from_cards.includes(req.id)) continue;
      ch.was.places.push({ card: c.id, from: c.from_cards, linked: c.linked ?? null, brings: c.brings ?? null });
      c.from_cards = [...new Set(c.from_cards.map((x) => (x === req.id ? to : x)))];
      // whoever joined it to the retired one joined it to the one in its place
      if (c.linked) c.linked = Object.fromEntries(c.from_cards.flatMap((x) => { const link = c.linked[x] ?? (x === to ? c.linked[req.id] : null); return link ? [[x, link]] : []; }));
      // the criterion is the one of the same words there: one that stands under the same number says something else
      if (c.brings) c.brings = c.brings.map((x) => (x.ref === req.id ? { ...x, ref: to, seen: b.cards.get(to)?.criteria ?? [] } : x));
      b.treeMoved();
    }
    req.mark = 'dropped';
    req.markWhy = `retired by C${ch.no}${p.into?.length ? `, replaced by requirement ${p.into.map((id) => b.cards.get(id)?.no).join(' ')}` : ''}`;
    req.markBy = agreed?.by ?? e.by;
    req.markWords = agreed?.words ?? null;
    req.markAt = e.at;
    req.markN = e.n;
    req.retired = { change: ch.id, into: [...(p.into ?? [])], n: e.n, at: e.at };
  }
  for (const p of parts) {
    if (p.what === 'rule') {
      const d = b.decisions.get(p.decision);
      if (!d) continue;
      const ended = d.replaces.map((id) => b.decisions.get(id)).filter((old) => old && !old.ended);
      ch.was.rules.push({ decision: d.id, ended: ended.map((old) => old.id), by: d.by, words: d.words });
      // the rule stands on the owner's yes to the change that brought it
      if (agreed?.by === 'owner' && d.by !== 'owner') Object.assign(d, { by: 'owner', words: agreed.words ?? null });
      d.pending = null;
      d.inForceN = e.n;
      for (const old of ended) old.ended = { by: d.id, n: e.n };
    } else if (p.what === 'prune') {
      const x = b.prunings.get(p.pruning);
      if (!x?.proposed) continue;
      ch.was.prunings.push(x.id);
      x.proposed = false;
      x.accepted = { by: agreed?.by ?? e.by, words: agreed?.words ?? null, group: null, change: ch.id, n: e.n, at: e.at };
    }
  }
  if (ch.was.rules.length) workBuildsUnder(b, e.at);
  giveAhead(b, ch);
  for (const c of live) giveTests(b, ch, c);
}

function turnText(b, req, set, ch, agreed, e) {
  const was = agreedText(req);
  const { criteria } = req;
  const keys = AGREED_PARTS.filter((k) => k in set);
  setCard(b, req, set);
  reword(b, req, criteria, e);
  req.reread = null;
  if ('doc' in set) req.docN = e.n;
  if (agreedText(req) !== was) {
    pinAgreed(req, { by: agreed.by, n: e.n, at: e.at, tests: OWN_TESTS, change: ch.id }, true, keys);
    req.textN = e.n;
  }
}

// the tests named on a criterion of a requirement a change retires go with the criterion to the requirement that carries it on, word for word
function moveTests(b, ch, req, into) {
  const same = (x, y) => x.text === y.text && x.by === y.by;
  const target = (k) => {
    for (const s of into) {
      const j = s.criteria.findIndex((c) => same(c, req.criteria[k]));
      if (j >= 0) return { s, j };
    }
    return null;
  };
  req.criteria.forEach((_, k) => {
    const to = target(k);
    if (!to) return;
    for (const id of [...req.probes]) {
      const p = b.probes.get(id);
      if (!p || p.retired || p.card !== req.id || p.criterion !== k) continue;
      ch.was.tests.push({ probe: p.id, card: req.id, criterion: k });
      p.card = to.s.id;
      p.criterion = to.j;
      req.probes = req.probes.filter((x) => x !== p.id);
      to.s.probes.push(p.id);
    }
    const named = req.named?.[k];
    if (named && !to.s.named?.[to.j]) {
      ch.was.tests.push({ named, card: req.id, criterion: k, to: to.s.id });
      to.s.named ??= {};
      to.s.named[to.j] = named;
      delete req.named[k];
    }
  });
}

// a revert of a landing that brought what a change in force adds or rewords takes the change out of force in the revert's own write: every part turns back
function turnBack(b, batch, e) {
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch?.inForce) continue;
    const fresh = newCriteria(b, ch);
    const names = namesIn(changeCards(b, ch).live);
    if (!b.cardsOf(ch.cards.filter((c) => batch.active.includes(c))).some((c) => !workIn(c) && fresh.some((x) => names(c, x)))) continue;
    const was = ch.was;
    const settles = [];
    if (was) {
      for (const t of [...was.tests].reverse()) {
        const from = b.cards.get(t.card);
        if (t.given) {
          const k = namedAs(from, t.given);
          if (k != null && t.over) from.named[k] = t.over;
          else if (k != null) delete from.named[k];
        } else if (t.probe) {
          const p = b.probes.get(t.probe);
          const now = p ? b.cards.get(p.card) : null;
          if (!p || !from) continue;
          if (now) now.probes = now.probes.filter((x) => x !== p.id);
          p.card = t.card;
          p.criterion = t.criterion;
          from.probes.push(p.id);
        } else if (from) {
          const to = b.cards.get(t.to);
          const k = namedAs(to, t.named);
          if (k != null) delete to.named[k];
          from.named ??= {};
          from.named[t.criterion] = t.named;
        }
      }
      for (const pl of was.places) {
        const c = b.cards.get(pl.card);
        if (!c) continue;
        c.from_cards = pl.from;
        if (pl.linked) c.linked = pl.linked;
        if (pl.brings) c.brings = pl.brings;
        b.treeMoved();
      }
      for (const [reqId, w] of was.reqs) {
        const req = b.cards.get(reqId);
        if (!req) continue;
        const now = textOf(req);
        settles.push({ reqId, old: now });
        if (w.left && !sameText(now, w.left)) {
          // a change that came into force on the same requirement since stays: only what this one brought is taken out
          const r = rebase(w.left, now, w.parts);
          if (r.clean) {
            setCard(b, req, r.set);
            reword(b, req, now.criteria, e);
            pinAgreed(req, { by: e.by, n: e.n, at: e.at, tests: OWN_TESTS }, true);
            req.textN = e.n;
          } else req.reread = { change: ch.id, changeNo: ch.no, n: e.n, at: e.at };
          Object.assign(req, { mark: w.mark, markWhy: w.markWhy, markBy: w.markBy, markWords: w.markWords, markAt: w.markAt, markN: w.markN, retired: w.retired });
          continue;
        }
        if (agreedText(req) !== agreedText(w.parts)) {
          const { criteria } = req;
          setCard(b, req, w.parts);
          reword(b, req, criteria, e);
        }
        req.agreed = w.agreed;
        followSaid(req);
        req.textN = w.textN;
        req.docN = w.docN;
        Object.assign(req, { mark: w.mark, markWhy: w.markWhy, markBy: w.markBy, markWords: w.markWords, markAt: w.markAt, markN: w.markN, retired: w.retired });
      }
      for (const r of was.rules) {
        const d = b.decisions.get(r.decision);
        if (!d) continue;
        if (r.ended) {
          Object.assign(d, { by: r.by, words: r.words });
          d.pending = ch.id;
          d.inForceN = null;
          for (const oid of r.ended) {
            const old = b.decisions.get(oid);
            if (old?.ended?.by === d.id) old.ended = null;
          }
        }
      }
      for (const pid of was.prunings) {
        const x = b.prunings.get(pid);
        if (x) {
          x.proposed = true;
          x.accepted = null;
        }
      }
    }
    ch.outs.push({ ...ch.inForce, out: { batch: batch.id, by: e.by, n: e.n, at: e.at } });
    ch.inForce = null;
    ch.was = null;
    for (const x of settles) settleWay(b, x.reqId, e, { cause: 'revert', by: ch.id, released: ch.id }, x.old);
  }
}

// the entries of the lists of what is not in the tree, on the board's own repository, that a landing opened before the rule took hold or that stood before the lists were first taken
function olderOutside(b) {
  let n = 0;
  for (const [k, v] of b.outsideOpen) if (b.sameRepo(b.outsideRepo.get(k), null) && (v === null || !b.doorStart || (v.n ?? 0) < b.doorStart.n)) n++;
  return n;
}

const sameOptions = (a, b) => a.options.length === b.options.length && a.options.every((o, i) => o === b.options[i]);
const samePick = (old, next, id) => (sameOptions(old, next) ? old.passed.find((p) => p.id === id)?.same ?? null : null);

// what the old wording held goes to the new one
function carryOver(b, q, next, e) {
  next.rewrites = q.id;
  for (const x of b.batches.values()) if (x.built?.defaults.includes(q.id) && !x.built.defaults.includes(next.id)) x.built.defaults.push(next.id);
  const off = b.laters.get(`q:${q.id}`);
  if (off && !b.laters.has(`q:${next.id}`)) b.laters.set(`q:${next.id}`, off);
  for (const x of b.entries.values()) if (x.outcome?.question === q.id) x.outcome = { ...x.outcome, question: next.id };
}

// whether what he says of a thing in his own words can still be taken
const hearsWords = {
  question: (b, q) => b.awaitsAnswer(q),
  duty: (b, d) => !!d.card && d.state === 'open' && !d.agreed,
  card: (b, c) => (c.for === 'owner' ? !c.done && c.mark !== 'dropped' : !c.accepted && !c.done && !c.mark),
};

// The parts of a card's words that its own worker wrote since the plan last did, each as the plan has it.
export const PLANNED = ['title', 'plain', 'criteria', 'doc'];
function keepPlanned(card, set, work) {
  const parts = PLANNED.filter((key) => key in set);
  const planned = { ...card.planned };
  for (const key of parts) {
    if (!work) delete planned[key];
    else if (!Object.hasOwn(planned, key)) planned[key] = card[key] ?? null;
  }
  if (card.planned || Object.keys(planned).length) card.planned = Object.keys(planned).length ? planned : null;
}

const HANDLERS = {
  init(b, e) {
    b.init = { target: e.target, mode: e.mode, loop: e.loop, commit: e.commit ?? null, standing: e.standing === true, at: e.at, n: e.n };
    b.goal = e.goal;
  },
  share(b, e) {
    if (b.init) b.init = { ...b.init, mode: 'shared', loop: e.loop, shared: { at: e.at, n: e.n } };
  },
  goal(b, e) {
    b.goal = e.goal;
  },
  config(b, e) {
    if (String(e.key).startsWith('runner.')) b.runnerFails.clear();
    const prev = b.cfgRaw[e.key];
    b.cfgHistory.push({ key: e.key, value: e.value, old: prev?.value, by: e.by, words: e.words, n: e.n, at: e.at, id: e.id, preset: e.preset });
    b.cfgRaw[e.key] = { value: e.value, by: e.by, words: e.words, n: e.n, at: e.at, preset: e.preset };
  },
  tag(b, e) {
    const s = b.series.get(e.tag) ?? { tag: e.tag, title: null, criteria: [], state: 'open', ticks: new Set(), declared: false, n: e.n, at: e.at };
    if (e.title != null) s.title = e.title;
    if (Array.isArray(e.criteria)) s.criteria = e.criteria;
    if (e.state) {
      if (e.state !== s.state) s.stateAt = e.at;
      // who put it away first stays, until the owner says it with his words; giving it a title says nothing of where it stands
      if (e.state === 'parked' && (e.state !== s.state || (e.by === 'owner' && !e.declare))) s.parkedBy = e.by;
      s.state = e.state;
    }
    if (e.declare || e.title != null || (e.criteria ?? []).length) {
      s.declared = true;
      s.by = e.by;
      s.words = e.words;
    }
    if (e.why) s.why = e.why;
    if ('window' in e) s.window = e.window ?? null;
    b.series.set(e.tag, s);
    if ('parent' in e) {
      const parent = typeof e.parent === 'string' && e.parent ? e.parent : null;
      // Two copies of the record can each set one half of a loop; the half that comes later in the merged order is not taken.
      if (parent && (parent === e.tag || tagAncestors(b.series, parent).includes(e.tag))) b.loopedParents.add(e.id);
      else s.parent = parent;
      b.treeMoved();
    }
  },
  'card.add'(b, e) {
    const card = {
      title: e.title ?? '', why: e.why ?? null, plain: null, criteria: [], class: 'standard', difficulty: 'ordinary', kind: 'task', area: null, tags: [], after: [],
      caused_by: [], from: null, from_cards: [], related: [], far_from: [], far_related: [], repo: null, rank: e.rank ?? (typeof e.no === 'number' ? e.no : b.maxRank() + 1), priority: Number.isInteger(e.priority) ? e.priority : null, window: null, for: null, needs: [], result: null, on: null, pick: null,
      doc: null, out: null, shelved: null, accepted: null, unshownWork: null, mark: null, markWhy: null, markAt: null, markN: null, batch: null, landed: null, done: null, items: [], sees: [], ticks: new Set(), probes: [], verdicts: [],
      exhibits: [], returns: [], findings: [], proof: null, released: null, stuck: null, resetN: 0, backN: 0, tickN: {}, tickWhen: {},
    };
    setCard(b, card, e);
    card.linked = Object.fromEntries(card.from_cards.map((id) => [id, { by: e.by, n: e.n, at: e.at }]));
    card.docN = card.doc ? e.n : null;
    card.remark = remarkOf(e);
    card.imported = e.imported ?? null;
    card.firstVersion = e.first_version ?? null;
    card.source = e.source ?? null;
    card.classGiven = e.class != null;
    card.breaks = e.breaks ?? null;
    card.redTest = e.red_test ?? null;
    card.passed = null;
    card.redFiled = e.red_filed === true;
    card.seen = e.seen ?? null;
    card.beyond = !!e.beyond;
    card.argues = e.argues ?? null;
    card.stops = e.stops ?? null;
    card.finding = e.finding === true;
    card.selfNamed = e.self_named === true;
    b.create('card', e, card);
    b.treeMoved(card);
    about.filedForAnswer(b, card);
    if (Array.isArray(e.brings)) {
      card.brings = namedLeaves(e.brings);
      b.bringing.add(card.id);
      followLeaves(b, card);
    }
    card.cut = e.cut === true;
    accept(b, card, e);
    if (card.cut) dropTwin(b, card, e);
  },
  'card.edit'(b, e) {
    const c = b.cards.get(e.card);
    if (!c || !e.set) return;
    if (countsAsEdit(e)) c.editN = e.n;
    keepPlanned(c, e.set, b.isItsWork(e));
    if (e.follows) return followTitle(b, c, e);
    const names = Array.isArray(e.set.brings);
    const set = names || c.brings ? withoutText(e.set) : e.set;
    const was = c.kind === 'requirement' && c.agreed ? agreedText(c) : null;
    if (was != null && AGREED_PARTS.some((k) => k in set)) keepsDoing(b, c);
    const old = c.kind === 'requirement' && b.travelling.size ? textOf(c) : null;
    const had = c.refs;
    const { criteria } = c;
    const owned = c.for === 'owner';
    const { kind } = c;
    if ('from_cards' in e.set) relink(c, e);
    const before = e.proposed && c.accepted?.by === 'owner' ? textMark(c) : null;
    setCard(b, c, set);
    // its writer saw it proposed, so the yes that stands was given without this text
    if (before && before !== textMark(c)) unagree(c, e);
    if ('from' in set) about.filedForAnswer(b, c);
    c.result = resultAfter({ for: owned ? 'owner' : null }, c);
    // handed back before he took it, it still waits for him
    if (owned && c.for !== 'owner' && !c.accepted) {
      c.handedBack = true;
      c.thing = thingOf(b, c);
    } else if (!owned && c.for === 'owner' && !c.accepted) {
      delete c.handedBack;
      c.thing = thingOf(b, c);
    }
    if (c.kind === 'requirement') reword(b, c, criteria, e);
    if (names && !workIn(c)) {
      c.brings = namedLeaves(set.brings, c.brings ?? []);
      b.bringing.add(c.id);
    }
    if ('red_test' in set) {
      c.redTest = set.red_test ?? null;
      c.passed = null;
    }
    if ('breaks' in set) c.breaks = set.breaks;
    if (old && !sameText(old, textOf(c))) {
      c.reread = null;
      settleWay(b, c.id, e, { cause: e.change ? 'apply' : 'edit', by: e.change ?? null }, old);
    }
    for (const id of Array.isArray(e.untouched) ? e.untouched : []) {
      const u = b.cards.get(id);
      if (u) u.untouched = { ...(u.untouched ?? {}), [c.id]: e.n };
    }
    if ('doc' in set) c.docN = e.n;
    if (owned && c.for !== 'owner' && e.by !== 'owner') c.handedBack = { n: e.n, at: e.at, by: e.by };
    for (const ref of [...had, ...c.refs]) if (had.includes(ref) !== c.refs.includes(ref)) b.repointed.set(ref, e.n);
    if (e.set.class != null) c.classGiven = true;
    // read off the edit itself, so that one written by a clone with an older copy of the tool waits for his yes as well
    if (kind !== 'requirement' && c.kind === 'requirement' && e.by !== 'owner' && c.accepted && c.agreed?.text !== agreedText(c)) {
      c.accepted = null;
      c.agreed = null;
      c.thing = thingOf(b, c);
    }
    pinAgreed(c, e);
    if (was != null && c.kind === 'requirement' && agreedText(c) !== was) {
      const keys = AGREED_PARTS.filter((k) => k in e.set);
      if (e.keeps && c.accepted && c.agreed) {
        const parts = { ...c.agreed.parts, ...agreedParts(c, keys) };
        c.agreed = fixed({ ...c.agreed, text: agreedText(parts), parts, said: null, kept: { by: e.by, n: e.n, at: e.at } });
        return;
      }
      if (e.by === 'owner' || e.filing) {
        const before = c.agreed.text;
        pinAgreed(c, e, true, keys);
        // the requirements under a holder carry what its criteria said: its criteria going does not turn them back
        if (c.agreed.text !== before && !e.carriedBelow) c.textN = e.n;
      }
    }
  },
  'card.agree'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (!c) continue;
      const changed = changedSinceAgreed(c);
      pinAgreed(c, e, true);
      if (changed) c.textN = e.n;
    }
  },
  release(b, e) {
    const r = { version: e.version, date: e.date, cards: [...(e.cards ?? [])], batch: e.batch ?? null, repo: e.repo ?? null, words: e.words ?? null, n: e.n, at: e.at, outsideOld: b.sameRepo(e.repo, null) && b.outsideTaken ? olderOutside(b) : null };
    b.releases.set(`${b.repoKey(r.repo)}@${r.version}`, r);
    for (const id of r.cards) {
      const c = b.cards.get(id);
      if (c) c.released = { version: r.version, date: r.date, n: e.n, at: e.at };
    }
  },
  'card.finding'(b, e) {
    const c = b.cards.get(e.card);
    if (c) (c.findings ??= []).push({ title: e.title ?? '', plain: e.plain ?? null, why: e.why ?? null, kind: e.kind ?? 'defect', from: e.from ?? null, requirement: e.requirement ?? null, breaks: e.breaks ?? null, beyond: !!e.beyond, argues: e.argues ?? null, stops: e.stops ?? null, by: e.by, n: e.n, at: e.at });
  },
  // the owner's mark of a requirement about the form of the code: a release gives it no line while it stands
  'card.form'(b, e) {
    const c = b.cards.get(e.card);
    if (c?.kind === 'requirement') c.form = !!e.form;
  },
  'card.accept'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      const waited = c && !c.accepted;
      if (waited && c.kind === 'requirement' && e.texts?.[id] && e.texts[id] !== textMark(c)) {
        unagree(c, e, { rule: e.by === 'owner' ? 'owner' : 'accept', by: e.by, n: e.n });
        continue;
      }
      if (c && !c.accepted && c.shelved) c.accepted = c.shelved;
      if (c) c.shelved = null;
      const rule = e.by === 'owner' ? null : e.let_in?.[id];
      if (c && !c.accepted && rule) c.accepted = { rule: 'decision', decision: rule, by: e.by, n: e.n };
      if (c && !c.accepted && e.under) c.accepted = { rule: 'under', by: e.by, n: e.n };
      // a requirement moved from another board keeps the words and days of his yes there, not those of the move
      const said = e.said?.[id];
      if (c && !c.accepted) c.accepted = { rule: e.by === 'owner' ? 'owner' : e.session ? 'session' : 'accept', by: e.by, n: e.n, ...(e.by === 'owner' ? { words: e.words ?? null, at: e.at } : {}), ...(e.answer ? { answer: e.answer } : {}), ...(said?.first ?? {}) };
      if (c && c.kind === 'idea' && (e.tasks ?? []).includes(id)) c.kind = 'task';
      if (waited) c.thing = thingOf(b, c);
      if (c && e.unshown) c.unshownWork = { by: e.by, note: e.note ?? null, n: e.n, at: e.at };
      if (c) pinAgreed(c, said ? { ...e, ...said.text } : e);
    }
  },
  // an agreement that carried no owner's words is taken back: the requirement keeps its place, children, tests and cards, and waits for his yes
  'card.demote'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (c?.kind !== 'requirement' || !c.accepted) continue;
      c.demoted = { was: c.accepted, by: e.by, n: e.n, at: e.at };
      c.accepted = null;
      c.agreed = null;
    }
  },
  // the criterion of a text in force a defect breaks, named when it is taken into work
  'card.under'(b, e) {
    const c = b.cards.get(e.card);
    if (c && b.cards.has(e.on)) c.breaks = { ref: e.on, criterion: e.criterion, quote: e.quote ?? '' };
  },
  // only an older record holds it: the column is gone, so a card taken into consideration is an idea again, and its acceptance waits for its way back
  'card.consider'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (!c) continue;
      if (e.back) {
        if (c.shelved && !c.accepted) c.accepted = c.shelved;
        c.shelved = null;
      } else if (c.accepted) {
        c.shelved = c.accepted;
        c.accepted = null;
      }
    }
  },
  'card.mark'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      // who put it away first stays, until the owner says it with his words
      if (!c || (c.mark && c.mark === e.state && (e.by !== 'owner' || c.markBy === 'owner'))) continue;
      c.mark = e.state === 'open' ? null : e.state;
      c.twinOf = null;
      if (c.mark) c.carried = null;
      if (c.mark === 'dropped') b.spoken.delete(id);
      c.markWhy = e.why ?? null;
      c.markBy = e.by;
      c.markWords = e.words ?? null;
      c.markAt = e.at;
      c.markN = e.n;
      if (e.answer) c.markAnswer = e.answer;
      else delete c.markAnswer;
    }
    const ch = e.settle ? b.changes.get(e.settle.change) : null;
    if (ch?.travels && !ch.dropped && !ch.inForce && ['narrow', 'revert'].includes(e.settle.way)) {
      ch.settle = { way: e.settle.way, cards: [...(e.cards ?? [])], by: e.by, words: e.words ?? null, n: e.n, at: e.at };
      const set = e.settle.way === 'narrow' && e.settle.set && typeof e.settle.set === 'object' ? e.settle.set : null;
      const req = set ? b.cards.get(ch.on) : null;
      if (set && ch.what === 'edit' && ch.set) {
        ch.set = { ...ch.set, ...set };
        settleWay(b, ch.on, e, { cause: 'rewrite', by: ch.id });
      } else if (set && ch.what === 'new' && req) {
        const { criteria } = req;
        setCard(b, req, set);
        reword(b, req, criteria, e);
        pinAgreed(req, e, true, AGREED_PARTS.filter((k) => k in set));
      }
    }
  },
  'card.rank'(b, e) {
    const c = b.cards.get(e.card);
    if (c) c.rank = e.rank;
  },
  'card.priority'(b, e) {
    const c = b.cards.get(e.card);
    if (!c) return;
    c.priority = Number.isInteger(e.priority) ? e.priority : null;
    if (Number.isFinite(e.rank)) c.rank = e.rank;
  },
  'card.done'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (!c) continue;
      c.done = { by: e.by, note: e.note ?? null, n: e.n, at: e.at, ...(e.register ? { register: true } : {}), ...(e.answer ? { answer: e.answer } : {}) };
      c.carried = null;
      b.spoken.delete(id);
    }
  },
  'card.carry'(b, e) {
    const c = b.cards.get(e.card);
    if (c) c.carried = e.off ? null : { carrier: e.carrier, progress: e.progress ?? null, by: e.by, n: e.n, at: e.at, clone: splitId(e.id)[0], ...(e.machine ? { person: e.person ?? null, machine: e.machine } : {}) };
  },
  'card.see'(b, e) {
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (c) c.sees.push({ by: e.by, note: e.note ?? null, n: e.n, at: e.at, commit: e.commit ?? null, tip: tipOf(b, c) });
    }
  },
  'card.return'(b, e) {
    const c = b.cards.get(e.card);
    if (!c) return;
    if (c.kind === 'requirement') {
      keepsDoing(b, c);
      returnProof(b, c, e);
    } else if (workIn(c)) takeProofBack(b, c, e, { returned: true });
    c.returns.push({ why: e.why ?? e.words ?? null, by: e.by, words: e.words, n: e.n, at: e.at });
    c.landed = null;
    // his words that a matter filed as done is not done are his accept of it
    if (c.done?.register && !c.accepted && e.by === 'owner') {
      c.accepted = { rule: 'owner', by: 'owner', n: e.n, words: e.words ?? null, at: e.at };
      c.thing = thingOf(b, c);
    }
    c.done = null;
    c.ticks = new Set();
    c.tickN = {};
    c.tickWhen = {};
    c.resetN = e.n;
    c.backN = e.n;
    c.rank = b.minRank() - 1;
    c.mark = null;
  },
  prune(b, e) {
    b.create('pruning', e, { on: e.on, branch: !!e.branch, what: e.what ?? '', why: e.why ?? '', until: e.until ?? null, group: typeof e.group === 'string' ? e.group : null, lifted: null, knocks: [], proposed: e.proposed === true || !!e.change, proposal: e.proposed === true || e.change ? { by: e.by, at: e.at } : null, accepted: null, dropped: null, change: e.change ?? null, ...(Array.isArray(e.outside) && e.outside.length ? { outside: [...new Set(e.outside.map(String))] } : {}) });
  },
  // more entries of what is not in the tree join a proposed cut of the same branch, so that the owner answers one item per branch
  'prune.outside'(b, e) {
    const p = b.prunings.get(e.pruning);
    if (!p?.proposed || !Array.isArray(e.keys)) return;
    p.cuts = p.cuts ?? [{ what: p.what, why: p.why }];
    if (e.cut?.why) p.cuts.push({ what: e.cut.what, why: e.cut.why });
    p.outside = [...new Set([...(p.outside ?? []), ...e.keys.map(String)])];
    if (typeof e.what === 'string' && e.what) p.what = e.what;
  },
  // the lists of what is not in the tree, taken at a landing: each entry it opened keeps that landing until it closes
  'outside.taken'(b, e) {
    const at = { batch: e.batch ?? null, commit: e.commit ?? null, at: e.at, n: e.n };
    for (const k of e.opened ?? []) {
      b.outsideOpen.set(k, e.first ? null : at);
      b.outsideRepo.set(k, e.repo ?? null);
    }
    for (const k of e.closed ?? []) {
      b.outsideOpen.delete(k);
      b.outsideRepo.delete(k);
    }
    b.outsideTaken = { ...at, counts: e.counts ?? null, repo: e.repo ?? null };
    if (e.branches && typeof e.branches === 'object') b.outsideBranches.set(e.repo ?? null, e.branches);
    if (b.doorStart && b.doorStart.outsideOld == null) b.doorStart.outsideOld = olderOutside(b);
  },
  'outside.take'(b, e) {
    for (const k of e.keys ?? []) b.outsideHeld.set(String(k), { requirement: e.requirement, by: e.by, n: e.n, at: e.at });
  },
  'prune.accept'(b, e) {
    for (const id of e.prunings ?? [e.pruning]) {
      const p = b.prunings.get(id);
      if (!p?.proposed || p.change) continue;
      p.proposed = false;
      p.accepted = { by: e.by, words: e.words ?? null, group: e.group ?? null, n: e.n, at: e.at };
    }
  },
  'prune.drop'(b, e) {
    const p = b.prunings.get(e.pruning);
    if (!p?.proposed) return;
    p.proposed = false;
    p.dropped = { by: e.by, why: e.why ?? null, words: e.words ?? null, withdrawn: !!e.withdrawn, n: e.n, at: e.at };
  },
  // a finding or a proposed requirement that fell under a pruning: it is closed there, and the pruning counts it
  'prune.knock'(b, e) {
    const p = b.prunings.get(e.pruning);
    if (!p) return;
    p.knocks.push({ title: e.title ?? '', plain: e.plain ?? null, why: e.why ?? null, kind: e.kind ?? null, from: e.from ?? null, card: e.card ?? null, breaks: e.breaks ?? null, beyond: !!e.beyond, argues: e.argues ?? null, named: !!e.named, standing: !!e.standing, by: e.by, n: e.n, at: e.at });
    const c = e.card ? b.cards.get(e.card) : null;
    if (c && !c.mark) {
      c.mark = 'dropped';
      c.markWhy = `under X${p.no}: ${p.what}`;
      c.markBy = e.by;
      c.markAt = e.at;
      c.markN = e.n;
      c.prunedUnder = p.id;
    }
  },

  'door.start'(b, e) {
    b.doorStart ??= { n: e.n, at: e.at, commit: e.commit ?? null, outsideOld: b.outsideTaken ? olderOutside(b) : null };
  },
  // the owner's words release over what the gate showed them
  'gate.over': takeWords,
  trace(b, e) {
    if (['start', 'out'].includes(e.state)) b.trace = { state: e.state, by: e.by, words: e.words ?? null, req: e.req ?? null, n: e.n, at: e.at };
  },
  change(b, e) {
    const cards = Array.isArray(e.cards) ? [...new Set(e.cards)] : [];
    const travels = cards.length > 0;
    b.create('change', e, { what: e.what, on: e.on ?? null, set: e.set ?? null, base: e.base ?? null, argv: Array.isArray(e.argv) ? e.argv.map(String) : null, summary: e.summary ?? '', touched: e.touched ?? null, rules: Array.isArray(e.rules) ? e.rules : [], scope: Array.isArray(e.scope) ? e.scope : [], applied: null, dropped: null,
      travels, cards, agreed: travels && e.by === 'owner' && !e.held ? { by: e.by, words: e.words ?? null, n: e.n, at: e.at } : null, held: travels && e.held ? { words: e.words ?? null, n: e.n, at: e.at } : null, inForce: null, outs: [], settle: null, was: null, parts: [],
      baseParts: e.baseParts && typeof e.baseParts === 'object' ? e.baseParts : null, after: e.after ?? null, rewrites: [], readAgain: null, account: {}, ahead: [], his: false, awaitsProof: false });
    if (travels) b.travelling.add(e.id);
  },
  // held: the owner's words a change was filed with agree it once its account answers every candidate
  'change.agree'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch?.travels || ch.dropped) return;
    if (e.held) {
      if (!ch.held) return;
      ch.agreed = { by: 'owner', words: ch.held.words ?? null, n: e.n, at: e.at };
      ch.held = null;
      return;
    }
    if (!ch.agreed) ch.agreed = { by: e.by, words: e.words ?? null, n: e.n, at: e.at };
    if (e.by === 'owner') ch.his = true;
    ch.held = null;
  },
  'change.hold'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch?.travels || ch.dropped || ch.inForce) return;
    const req = ch.what === 'new' ? b.cards.get(ch.on) : null;
    const words = ch.what === 'new' ? req?.accepted?.words ?? null : ch.agreed?.words ?? null;
    ch.held = { words, n: e.n, at: e.at };
    ch.agreed = null;
  },
  'change.join'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch?.travels || ch.dropped || ch.inForce) return;
    const fresh = (e.cards ?? []).filter((id) => !ch.cards.includes(id));
    if (!fresh.length) return;
    ch.cards.push(...fresh);
  },
  // a part joins a change on its way; one that joins after the owner's yes without his words leaves the change waiting for his yes again
  'change.part'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch?.travels || ch.dropped || ch.inForce || !e.part || typeof e.part !== 'object') return;
    const p = { ...e.part, by: e.by, n: e.n, at: e.at };
    const same = (ch.parts ?? []).findIndex((x) => x.what === p.what && REQUIREMENT_PARTS.has(p.what) && x.on === p.on);
    if (same >= 0) ch.parts[same] = { ...ch.parts[same], ...p, place: { ...(ch.parts[same].place ?? {}), ...(p.place ?? {}) } };
    else ch.parts.push(p);
    if (e.by !== 'owner') {
      ch.agreed = null;
      ch.held = null;
    }
  },
  'change.apply'(b, e) {
    const ch = b.changes.get(e.change);
    if (ch && !ch.applied && !ch.dropped) ch.applied = { by: e.by, words: e.words ?? null, note: e.note ?? null, n: e.n, at: e.at };
  },
  'change.drop'(b, e) {
    const ch = b.changes.get(e.change);
    if (ch && !ch.applied && !ch.dropped) {
      ch.dropped = { by: e.by, words: e.words ?? null, why: e.why ?? null, n: e.n, at: e.at };
      if (ch.travels) dropParts(b, ch, e);
    }
    if (ch && !ch.inForce) b.travelling.delete(ch.id);
    if (ch?.travels && !ch.inForce) for (const p of changeParts(ch)) if (p.what === 'edit') settleWay(b, p.on, e, { cause: 'drop', by: ch.id });
  },
  // a part to be read again is written anew on the text it stands on; a rewrite by anyone but the owner leaves the change waiting for his yes again
  'change.rewrite'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch?.travels || ch.dropped || ch.inForce || !e.set) return;
    const p = changeParts(ch).find((x) => x.what === 'edit' && x.on === e.on);
    if (!p) return;
    const was = { set: p.set, baseParts: p.baseParts ?? null, after: p.after ?? null };
    setPart(ch, e.on, { set: e.set, base: e.base ?? null, baseParts: e.baseParts ?? null, after: e.after ?? null });
    ch.readAgain = (ch.readAgain ?? []).filter((x) => x.on !== e.on);
    if (!ch.readAgain.length) ch.readAgain = null;
    ch.rewrites.push({ on: e.on, cause: 'hand', by: e.by, was, set: e.set, baseParts: e.baseParts ?? null, n: e.n, at: e.at });
    if (e.by !== 'owner') {
      ch.agreed = null;
      ch.held = null;
    }
    settleWay(b, e.on, e, { cause: 'rewrite', by: ch.id });
  },
  // what a change says of a requirement or a rule it touches: changed, retired, narrowed, or untouched and why
  'change.account'(b, e) {
    const ch = b.changes.get(e.change);
    if (!ch || ch.applied || ch.dropped || ch.inForce || !Array.isArray(e.on)) return;
    for (const id of e.on) ch.account[id] = { answer: e.answer, why: e.why ?? null, by: e.by, words: e.words ?? null, n: e.n, at: e.at };
  },
  sift(b, e) {
    if (e.on == null) return;
    const s = { task: e.task ?? null, on: e.on, finding: e.finding ?? null, file: e.file ?? null, run: e.run ?? null, copy: e.copy ?? null, asked: e.asked ?? 0, answers: e.answers && typeof e.answers === 'object' ? e.answers : {}, tokens: Number.isFinite(e.tokens) ? e.tokens : null, secs: e.secs ?? null, failed: e.failed ?? null, unclear: Array.isArray(e.unclear) && e.unclear.length ? e.unclear : null, ...(typeof e.step === 'string' ? { step: e.step } : {}), ...(e.refused ? { refused: e.refused } : {}), ...(typeof e.key === 'string' ? { key: e.key } : {}), ...(Array.isArray(e.reqs) ? { reqs: e.reqs } : {}), by: e.by, n: e.n, at: e.at, writer: splitId(e.id)[0], machine: e.machine ?? null };
    b.sifts.push(s);
    const list = b.siftIdx.get(e.on);
    if (list) list.push(s);
    else b.siftIdx.set(e.on, [s]);
  },
  // a mark adds to the lines marked before for the source; a line is matched by its words, so a line that moved keeps its mark
  'source.context'(b, e) {
    const s = b.sources.get(e.ref);
    if (!s) return;
    if (!e.lines?.length) {
      s.context = null;
      return;
    }
    const words = new Map([...(s.context?.text ?? []), ...(e.text ?? [])].map((t) => [sameLine(t), t]));
    s.context = { day: e.day, copy: e.copy, text: [...words.values()], by: e.by, n: e.n, at: e.at };
  },
  // a pair of lines is matched by its words, so that a line that moved keeps it
  'source.override'(b, e) {
    const s = b.sources.get(e.ref);
    if (!s || !e.over) return;
    const words = (lines) => (lines ?? []).map(sameLine).join('\n');
    const same = (o) => o.over === e.over && words(o.byText) === words(e.byText) && words(o.text) === words(e.text);
    const kept = (s.overrides ?? []).filter((o) => (e.lines?.length ? !same(o) : o.over !== e.over));
    s.overrides = e.lines?.length ? [...kept, { over: e.over, day: e.day ?? null, copyN: e.copy ?? null, lines: e.lines, text: e.text ?? [], byLines: e.byLines ?? [], byText: e.byText ?? [], by: e.by, n: e.n, at: e.at }] : kept;
  },
  'source.under'(b, e) {
    const s = b.sources.get(e.ref);
    if (s) s.under = e.under ?? null;
  },
  'source.copy'(b, e) {
    let s = b.sources.get(e.ref);
    if (!s) b.sources.set(e.ref, (s = { ref: e.ref, copies: [] }));
    // of an earlier copy only its day, its length and who brought it are asked for
    s.copies = s.copies.map((c) => (c.lines ? { day: c.day, held: c.lines.length, by: c.by } : c));
    s.copies.push({ day: e.day, lines: Array.isArray(e.lines) ? e.lines.map(String) : [], by: e.by, n: e.n, at: e.at });
  },
  quote(b, e) {
    const on = b.cards.get(e.on) ?? b.prunings.get(e.on) ?? b.changes.get(e.on) ?? b.decisions.get(e.on);
    if (!on) return;
    const quotes = on.quotes ?? [];
    let kept;
    // a quote of the whole card replaces the whole one; taken off, it takes with it the quotes of points the card no longer has
    if (e.point == null) kept = quotes.filter((q) => q.ref !== e.ref || (q.point && (e.lines?.length || quotePoint(on, q) >= 0)));
    else {
      // quoting a point replaces what that point quoted of the source, and takes the same lines off a point that is gone: they moved
      const lines = new Set(e.lines ?? []);
      kept = quotes.filter((q) => {
        if (q.ref !== e.ref || !q.point) return true;
        const at = quotePoint(on, q);
        return at !== e.point - 1 && !(at < 0 && q.lines.some((n) => lines.has(n)));
      });
    }
    on.quotes = e.lines?.length ? [...kept, { ref: e.ref, day: e.day, copyN: e.copy, lines: e.lines, text: e.text ?? [], ...(e.point != null ? { point: { n: e.point, text: e.pointText ?? '' } } : {}), by: e.by, n: e.n, at: e.at }] : kept;
  },
  'prune.lift'(b, e) {
    const p = b.prunings.get(e.pruning);
    if (p && !p.lifted) p.lifted = { by: e.by, words: e.words ?? null, why: e.why ?? null, n: e.n, at: e.at };
  },
  tick(b, e) {
    const idx = e.index == null ? 'all' : e.index;
    const tag = tickedTag(e);
    if (tag) {
      const s = b.series.get(tag);
      s?.ticks.add(idx);
      if (s) (s.tickN ??= {})[idx] = e.n;
    } else {
      for (const id of e.cards ?? [e.card]) {
        const c = b.cards.get(id);
        if (!c) continue;
        const commit = e.commits?.[id] ?? e.commit ?? null;
        c.ticks.add(idx);
        c.tickN[idx] = e.n;
        c.tickWhen[idx] = { n: e.n, at: e.at, commit, tip: tipOf(b, c) };
      }
    }
  },
  exhibit(b, e) {
    b.cards.get(e.card)?.exhibits.push({ file: e.file, caption: e.caption ?? null, batch: e.batch ?? null, at: e.at, n: e.n, by: e.by, sha: e.sha ?? null, bytes: e.bytes ?? null, writer: splitId(e.id)[0] });
  },
  'probe.add'(b, e) {
    const p = b.create('probe', e, { card: e.card, cmd: e.cmd, run: e.run ?? null, retired: null, review: e.review ?? null, replaces: e.replaces ?? null, criterion: Number.isInteger(e.criterion) ? e.criterion : null, batch: e.batch ?? null, attached: [] });
    const green = e.green ? b.runs.get(e.green) : null;
    if (green && !green.probe) {
      green.probe = p.id;
      b.indexRun(green, ['probe']);
    }
    const c = b.cards.get(e.card);
    if (!c) return;
    c.probes.push(p.id);
    if (e.filed && !c.accepted) accept(b, c, { by: c.by, n: e.n });
  },
  'criterion.tests'(b, e) {
    const c = b.cards.get(e.card);
    if (!c || !Number.isInteger(e.criterion)) return;
    if (Array.isArray(e.probes)) {
      for (const id of e.probes) if (c.probes.includes(id)) Object.assign(b.probes.get(id), { criterion: e.criterion, covers: e.why ?? null });
      return;
    }
    const ch = e.change ? b.changes.get(e.change) : null;
    const tests = Array.isArray(e.tests) && (e.tests.length || e.every) && e.check ? fixed({ check: e.check, tests: e.tests, ...(e.every ? { every: true } : {}), ...(e.why ? { why: e.why } : {}), n: e.n, at: e.at, by: e.by }) : null;
    if (e.change) {
      const p = ch && partOn(ch, c);
      const crit = p?.what === 'edit' && tests ? leaves(partBase(c, p) ?? textOf(c), p.set).criteria[e.criterion] : null;
      if (crit) ch.ahead = [...ch.ahead.filter((x) => x.on !== c.id || !sameWords(x.c, crit)), { on: c.id, c: crit, named: tests }];
      return;
    }
    const at = b.leafAt(c, e.criterion);
    const from = at ? null : c.whence?.[e.criterion];
    if (from?.point) from.point.named = tests;
    else if (from && tests) {
      if (c.redTest?.check !== tests.check) c.passed = null;
      c.redTest = { ...c.redTest, check: tests.check, tests: tests.tests };
    }
    const on = at ? at.req : c;
    const index = at ? at.index : e.criterion;
    on.named ??= {};
    if (tests) on.named[index] = tests;
    else delete on.named[index];
  },
  'probe.retire'(b, e) {
    const p = b.probes.get(e.probe);
    if (p) p.retired = { why: e.why, by: e.by, words: e.words, n: e.n, at: e.at, twin: e.twin ?? null, decision: e.decision ?? null, mended: e.mended ?? null };
  },
  'probe.unretire'(b, e) {
    const p = b.probes.get(e.probe);
    if (!p) return;
    p.retired = null;
    // the owner's word, a reviewer's clearance and the answers to doubts cover the replacement they were given for: undoing that replacement ends them
    b.fine.delete(p.id);
    b.cleared.delete(p.id);
    for (const d of b.flagDoubts(p.id)) b.endedDoubts.add(d.entry.id);
  },
  'probe.attach'(b, e) {
    const p = b.probes.get(e.probe);
    if (!p) return;
    const green = e.green ? b.runs.get(e.green) : null;
    if (green && !green.probe) {
      green.probe = p.id;
      b.indexRun(green, ['probe']);
    }
    for (const card of e.cards ?? []) {
      if (!b.cards.has(card) || guardCards(p).includes(card)) continue;
      p.attached.push({ card, n: e.n, replaces: e.replaces ?? null });
      b.cards.get(card).probes.push(p.id);
    }
  },
  'batch.open'(b, e) {
    const cards = e.cards ?? [];
    const first = b.cards.get(cards[0]);
    const batch = b.create('batch', e, {
      cards: [...cards], active: [...cards], worker: e.worker, workers: [e.worker], model: e.model ?? null, repo: e.repo ?? null,
      branch: e.branch ?? null, base: e.base ?? null, worktree: e.worktree ?? null, landing: null, person: e.person ?? null, machine: e.machine ?? null, here: !!e.here, own: !!e.own, snapshot: e.snapshot ?? null, bring: !!e.bring, adopted: null, area: first?.area ?? null, on: e.on ?? null, onTip: e.on_tip ?? (e.on ? e.base ?? null : null),
      state: 'open', reports: [], marks: [], fails: [], backs: 0, lastBack: null, markersFine: null, reviews: [], landed: null, reverted: null, reverting: null, cancelled: null, busy: null,
      green: null, pr: null, tip: null, takeovers: [], lastEventN: e.n, lastEventAt: e.at, result: e.result ?? 'merge', copyOf: e.copy_of ?? null, kept: null, sweep: null, looks: [], wakes: [], joined: [], left: [], blind: null,
      built: e.built ? { decisions: [...e.built.decisions ?? []], defaults: [...e.built.defaults ?? []] } : null,
      carrier: e.carrier ? { name: e.carrier, n: e.n, at: e.at } : null, stands: [], tally: newTally(), verdicts: [],
    });
    for (const id of cards) {
      const c = b.cards.get(id);
      if (c) {
        const was = c.batch ? b.batches.get(c.batch) : null;
        if (!b.inOpenBatch(c)) {
          if (was && was !== batch && OPEN_BATCH.has(was.state) && was.cards.includes(id)) {
            was.cards = was.cards.filter((x) => x !== id);
            was.left.push({ card: id, to: batch.id, why: c.stuck?.state ?? null, n: e.n, at: e.at });
          }
          c.batch = batch.id;
        }
        c.stuck = null;
      }
    }
  },
  'batch.unshown'(b, e) {
    const batch = b.batches.get(e.batch);
    if (batch) touch(batch, e);
  },
  'batch.mark'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.marks.push({ n: e.n, at: e.at, by: e.by, tip: e.tip ?? null, mark: true });
    touch(batch, e);
  },
  'batch.report'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    if (e.carrier && !batch.carrier) batch.carrier = { name: e.carrier, n: e.n, at: e.at };
    batch.reports.push({ n: e.n, writer: splitId(e.id)[0], machine: e.machine ?? null, at: e.at, by: e.by, tip: e.tip, cards: e.cards ?? {}, not_covered: e.not_covered ?? null, test_rewrites: Array.isArray(e.test_rewrites) ? e.test_rewrites : [], probe_twins: Array.isArray(e.probe_twins) ? e.probe_twins : [], disputes: Array.isArray(e.disputes) ? e.disputes : [], empty: !!e.empty, ruling: e.ruling ?? null, links: Array.isArray(e.links) ? e.links : [], commits: e.commits && typeof e.commits === 'object' ? e.commits : null, message: typeof e.message === 'string' ? e.message : null, placed: Array.isArray(e.placed) ? e.placed : [], accounts: Array.isArray(e.test_accounts) ? e.test_accounts : [], renames: Array.isArray(e.renames) ? e.renames : [], edits: Array.isArray(e.edits_named) ? e.edits_named : [] });
    batch.landing = null;
    batch.links = Array.isArray(e.links) ? e.links : [];
    batch.tip = e.tip ?? batch.tip;
    if (e.on_tip) batch.onTip = e.on_tip;
    if (e.base) batch.base = e.base;
    batch.state = 'reported';
    batch.green = null;
    batch.remote = false;
    touch(batch, e);
    const keep = [];
    const was = batch.active;
    const waits = new Set(e.waiting ?? []);
    const lands = new Set(e.lands ?? []);
    for (const id of batch.active) {
      const r = e.cards?.[id];
      const c = b.cards.get(id);
      if (r && r.state === 'stuck' && waits.has(id)) {
        keep.push(id);
        if (c) c.stuck = { note: r.note ?? null, state: 'stuck', batch: batch.id, n: e.n, waits: true };
      } else if (r && r.state === 'done') {
        keep.push(id);
        if (c?.stuck?.waits) c.stuck = null;
        if (c) c.proof = r.proof ?? c.proof;
      } else if (c) {
        const lost = r?.reproduced === false;
        c.stuck = { note: r?.note ?? (r ? null : 'missing from the report'), state: r?.state ?? 'missing', batch: batch.id, n: e.n, ...(lands.has(id) ? { lands: true } : {}), ...(lost ? { unreproduced: true } : {}) };
        if (lost) c.unreproduced = { note: r.note ?? null, batch: batch.id, n: e.n };
      }
    }
    batch.active = keep;
  },
  'batch.landing'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch || batch.state !== 'reported') return;
    batch.landing = { commit: e.commit, from: e.from ?? null, checked: e.checked ?? null, group: Array.isArray(e.group) ? e.group : null, commits: e.commits && typeof e.commits === 'object' ? e.commits : null, n: e.n, at: e.at };
  },
  'batch.fail'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.remote = false;
    if (e.kind !== 'busy' && e.kind !== 'waits' && e.kind !== 'known') batch.landing = null;
    const f = { kind: e.kind, detail: e.detail ?? null, run: e.run ?? null, commit: e.commit ?? null, card: e.card ?? null, check: e.check ?? null, probe: e.probe ?? null, files: e.files ?? null, questions: e.questions ?? null, ...(e.was ? { was: e.was } : {}), ...(e.unmended ? { unmended: e.unmended } : {}), n: e.n, at: e.at };
    batch.fails.push(f);
    touch(batch, e);
    const run = e.run ? b.runs.get(e.run) : null;
    if (run && !['busy', 'waits', 'known'].includes(e.kind)) run.failedLanding = true;
    if (e.kind === 'waits' || e.kind === 'known') return;
    if (e.kind === 'busy' || e.kind === 'hook' || e.kind === 'refused') {
      batch.busy = f;
      return;
    }
    batch.busy = null;
    batch.green = null;
    if (e.kind === 'closed') batch.pr = null;
    batch.state = 'back';
    if (e.kind !== 'question' && e.kind !== 'criteria' && e.kind !== 'wording' && e.kind !== 'readagain') batch.backs++;
    batch.lastBack = f;
    buildsUnder(b, batch, e.at);
  },
  'batch.land'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.busy = null;
    batch.landed = { commit: e.commit ?? null, checked: e.checked ?? null, depth: e.depth ?? null, run: e.run ?? null, auto: !!e.auto, protect: e.protect ?? [], lines: e.lines ?? 0, n: e.n, at: e.at, req: e.req ?? null, ownOnly: !e.req, result: e.result ?? null, kept: e.kept ?? null, tip: e.tip ?? null, from: e.from ?? null, commits: e.commits && typeof e.commits === 'object' ? e.commits : null, stood: e.stood && typeof e.stood === 'object' ? e.stood : null, untold: e.untold && typeof e.untold === 'object' ? e.untold : null, unnamed: Array.isArray(e.unnamed) ? e.unnamed : [], served: e.served && typeof e.served === 'object' ? e.served : null, files: Array.isArray(e.files) ? e.files : null };
    batch.landing = null;
    if (!e.result) targetMoved(b, e);
    for (const r of Array.isArray(e.renames) ? e.renames : []) {
      const named = b.cards.get(r.card)?.named?.[r.criterion];
      if (named?.tests?.includes(r.from)) namedAnew(b, b.cards.get(r.card), named, fixed({ ...named, tests: [...new Set(named.tests.map((t) => (t === r.from ? r.to : t)))] }));
    }
    batch.landed.req ??= b.batchRequirement(batch);
    batch.state = 'landed';
    batch.remote = false;
    touch(batch, e);
    const late = new Set(b.joinedUnreported(batch));
    batch.active = batch.active.filter((id) => !late.has(id));
    for (const id of late) {
      const c = b.cards.get(id);
      if (c) c.stuck = { note: 'it joined the pull request after the last report, and the pull request was merged without it', state: 'missing', batch: batch.id, n: e.n };
    }
    for (const id of batch.active) {
      const c = b.cards.get(id);
      if (!c) continue;
      // another machine freed it after its work had reached the target: the landing finishes it all the same, whoever holds it by now
      if (c.holder || !c.batch) Object.assign(c, { batch: batch.id, holder: null, carried: null });
      c.landed = { batch: batch.id, commit: e.commit ?? null, checked: e.checked ?? null, depth: e.depth ?? null, n: e.n, at: e.at, result: e.result ?? null, tip: e.tip ?? null };
    }
  },
  'batch.green'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.remote = false;
    batch.green = { commit: e.commit, target: e.target ?? null, tip: e.tip ?? null, run: e.run ?? null, n: e.n, at: e.at };
    touch(batch, e);
  },
  'batch.pr'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.pr = { url: e.url, base: e.base ?? null, by: e.by, n: e.n, at: e.at };
    touch(batch, e);
  },
  'pr.seen'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    const gates = ['green', 'red', 'pending'].includes(e.gates) ? e.gates : 'pending';
    batch.looks.push({ gates, remarks: Array.isArray(e.remarks) ? e.remarks.filter((x) => typeof x === 'string') : [], mergeable: !!e.mergeable, note: e.note ?? null, tool: !!e.tool, by: e.by, n: e.n, at: e.at });
  },
  'pr.blind'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    const seen = [...batch.looks].reverse().find((l) => l.tool);
    const since = batch.blind && (!seen || batch.blind.n > seen.n) ? batch.blind.since : e.at;
    batch.blind = { said: String(e.said ?? ''), since, n: e.n, at: e.at };
  },
  'pr.wake'(b, e) {
    const batch = b.batches.get(e.batch);
    if (batch) batch.wakes.push({ why: e.why ?? null, by: e.by, n: e.n, at: e.at });
  },
  'batch.join'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    for (const id of e.cards ?? []) {
      const c = b.cards.get(id);
      if (!c || batch.active.includes(id)) continue;
      if (!batch.cards.includes(id)) batch.cards.push(id);
      batch.active.push(id);
      batch.joined.push({ card: id, n: e.n, at: e.at, by: e.by });
      c.batch = batch.id;
      c.stuck = null;
    }
    touch(batch, e);
  },
  'batch.reverting'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.reverting = { commit: e.commit, branch: e.branch, why: e.why ?? null, run: e.run ?? null, n: e.n, at: e.at, by: e.by };
    touch(batch, e);
  },
  'batch.unreverting'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.reverting = null;
    touch(batch, e);
  },
  'batch.revert'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.reverted = { commit: e.commit ?? null, checked: e.checked ?? null, why: e.why ?? null, n: e.n, at: e.at, by: e.by };
    batch.reverting = null;
    batch.state = 'reverted';
    targetMoved(b, e);
    const move = Object.freeze({ n: e.n, commit: e.commit ?? null, checked: e.checked ?? null, depth: e.depth ?? null, repo: batch.repo ?? null });
    // a card left out of the landing may have commits in it all the same
    for (const c of b.cardsOf(batch.cards)) {
      const { list, reqs } = broughtIn(b, batch, c);
      takeProofBack(b, c, e, { move, brought: list });
      undoes(reqs, batch.landed?.n ?? 0);
    }
    for (const c of b.cardsOf(batch.active)) {
      c.resetN = e.n;
      // landed again by a batch that stands, its work is in
      if (c.landed && c.landed.batch !== batch.id) continue;
      c.landed = null;
      c.backN = e.n;
    }
    turnBack(b, batch, e);
  },
  'batch.keep'(b, e) {
    const batch = b.batches.get(e.batch);
    if (batch && ['owner', 'lead', 'console'].includes(e.by)) batch.kept = { by: e.by, words: e.words ?? null, n: e.n, at: e.at };
  },
  'batch.sweep'(b, e) {
    const batch = b.batches.get(e.batch);
    if (batch) batch.sweep = { branch: e.branch ?? null, n: e.n, at: e.at };
  },
  'batch.adopt'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch || !batch.bring || batch.adopted) return;
    batch.worktree = e.worktree ?? null;
    batch.branch = e.branch ?? null;
    batch.machine = e.machine ?? batch.machine;
    batch.adopted = { by: e.by, n: e.n, at: e.at };
    if (e.carrier && !batch.carrier) batch.carrier = { name: e.carrier, n: e.n, at: e.at };
    touch(batch, e);
  },
  'batch.takeover'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.takeovers.push({ worker: e.worker, model: e.model ?? null, why: e.why ?? null, n: e.n, at: e.at, by: e.by, via: e.via ?? null, hand: !!e.hand });
    batch.carrier = e.hand && e.carrier ? { name: e.carrier, n: e.n, at: e.at } : null;
    batch.worker = e.worker;
    batch.workers.push(e.worker);
    if (e.model) batch.model = e.model;
    if (batch.state === 'back' || batch.state === 'reported') batch.state = 'open';
    touch(batch, e);
  },
  // the engine's agent stood down for the carrier: the hold is the carrier's again, and its stale time starts over
  'batch.stand'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) return;
    batch.stands.push({ agent: e.agent ?? null, carrier: e.carrier ?? null, note: e.note ?? null, n: e.n, at: e.at, by: e.by });
    touch(batch, e);
  },
  'batch.cancel'(b, e) {
    const batch = b.batches.get(e.batch);
    if (!batch) {
      // the batch lies on another machine, and what every machine has of it is that it holds these cards
      for (const c of b.cardsOf(e.cards ?? [])) if (c.holder?.batch === e.batch) Object.assign(c, { batch: null, holder: null, carried: null });
      return;
    }
    batch.cancelled = { why: e.why ?? null, n: e.n, at: e.at, by: e.by };
    batch.state = 'cancelled';
    for (const c of b.cardsOf(batch.active)) {
      const other = c.batch === batch.id ? [...b.batches.values()].filter((x) => x !== batch && b.liveBatch(x) && x.active.includes(c.id)).sort((x, y) => x.n - y.n)[0] : null;
      if (other) c.batch = other.id;
    }
  },
  run(b, e) {
    const r = b.create('run', e, {
      check: e.check ?? null, cmd: e.cmd ?? null, repo: e.repo ?? null, where: e.where ?? 'other', batch: e.batch ?? null, group: Array.isArray(e.group) ? e.group : null, review: e.review ?? null,
      probe: e.probe ?? null, commit: e.commit ?? null, depth: e.depth ?? null, lacks: e.lacks ?? null, dirty: !!e.dirty, state: e.state ?? 'done', exit: e.exit ?? null, secs: e.secs ?? null,
      tail: e.tail ?? '', not_covered: e.not_covered ?? null, pid: e.pid ?? null, expect: e.expect ?? 'pass', flaky: !!e.flaky,
      refused: e.refused ?? null, detached: e.state === 'running', endCommit: null, firstNo: e.no, log: e.log ?? null, failing: Array.isArray(e.failing) ? e.failing : null, machine: e.machine ?? null,
      configured: !e.probe && !e.asked && e.check !== 'probe' && !!e.cmd && b.config.check(e.check)?.cmd === e.cmd,
      asked: Array.isArray(e.asked) ? e.asked : null, began: e.began ?? e.n, tests: Array.isArray(e.tests) ? e.tests : null, tests_note: e.tests_note ?? null, ciBranch: e.ci_branch ?? null,
    });
    const batch = r.batch ? b.batches.get(r.batch) : null;
    b.indexRun(r);
    if (batch) touch(batch, e);
  },
  'run.end'(b, e) {
    const r = b.runs.get(e.run);
    if (!r) return;
    r.state = ['lost', 'gap', 'cut'].includes(e.state) ? e.state : 'done';
    r.exit = e.exit ?? null;
    r.secs = e.secs ?? r.secs;
    r.tail = e.tail ?? r.tail;
    r.log = e.log ?? r.log;
    r.failing = Array.isArray(e.failing) ? e.failing : r.failing;
    r.endN = e.n;
    r.endAt = e.at;
    r.endCommit = e.commit ?? null;
    if (Array.isArray(e.tests)) r.tests = e.tests;
    if (e.tests_note) r.tests_note = e.tests_note;
  },
  'review.open'(b, e) {
    const r = b.create('review', e, {
      kind: e.kind ?? 'batch', batch: e.batch ?? null, repo: e.repo ?? null, from: e.from ?? null, to: e.to ?? null, paths: e.paths ?? null, folder: e.folder ?? null, area: e.area ?? null,
      reviewer: e.reviewer, model: e.model ?? null, worktree: e.worktree ?? null, borrowed: !!e.borrowed, round: e.round ?? 1, passed: e.passed ?? null, merged: e.merged ?? null, verdict: null, covered: [], looks: Array.isArray(e.looks) ? e.looks : [], code: e.code ?? null,
      opener: e.by, flags: Array.isArray(e.flags) ? e.flags : [], machine: e.machine ?? null, finding: e.finding ?? null, why: e.why ?? null,
    });
    if (r.kind === 'batch') {
      const batch = b.batches.get(r.batch);
      if (batch) {
        batch.reviews.push(r.id);
        touch(batch, e);
      }
    } else {
      b.folding = true;
      r.covered = b.debtBatches(r.repo ?? null, r.area ?? undefined).map((x) => x.id);
    }
  },
  'review.verdict'(b, e) {
    const r = b.reviews.get(e.review);
    if (!r) return;
    r.verdict = { ...(r.finding ? { says: e.says ?? null, because: e.because ?? null } : {}), verdict: e.verdict, findings: e.findings ?? [], covered: e.covered ?? null, not_covered: e.not_covered ?? null, drift: e.drift ?? [], flags: Array.isArray(e.flags) ? e.flags : [], n: e.n, at: e.at, writer: splitId(e.id)[0], machine: e.machine ?? null };
    // an older verdict left its drift entries and doubts to the calls opened after it, or asked them of the owner at once
    if (e.entries) {
      r.verdict.drift.forEach((d, i) => openEntry(b, r.id, 'drift', i + 1, e));
      r.verdict.flags.forEach((j, i) => j?.doubt && openEntry(b, r.id, 'doubt', i + 1, e));
    }
    for (const j of r.verdict.flags) {
      if (!j?.clear || e.by !== r.reviewer || !r.flags.some((f) => f.ref === j.ref)) continue;
      const p = b.probes.get(j.ref);
      if (p && !p.retired) continue;
      b.cleared.set(j.ref, { review: r.id, by: e.by, why: String(j.clear), tip: r.kind === 'batch' ? r.to : null, n: e.n, at: e.at });
      const x = b.batches.get(j.ref);
      if (x && b.markersWaiting(x)) x.markersFine = { files: markerFiles(x.lastBack), n: e.n, review: r.id, by: e.by };
    }
    for (const f of r.verdict.findings) {
      const c = f.card ? b.cards.get(f.card) : null;
      if (c && !c.accepted && c.from === r.id) accept(b, c, { by: c.by, n: e.n, waits: !!f.waits });
    }
    if (r.kind === 'batch') {
      const batch = b.batches.get(r.batch);
      // the work of a batch that landed while its review went on is looked at now, and nothing takes it back
      if (batch?.state === 'landed' && !batch.coveredBy && !r.finding) batch.coveredBy = r.id;
      if (batch && e.verdict === 'changes' && b.isOpenBatch(batch)) {
        batch.state = 'back';
        batch.backs++;
        batch.lastBack = { kind: 'changes', review: r.id, n: e.n, at: e.at };
        buildsUnder(b, batch, e.at);
      }
      if (batch) touch(batch, e);
    } else {
      for (const id of r.covered) {
        const batch = b.batches.get(id);
        if (batch && !batch.coveredBy) batch.coveredBy = r.id;
      }
    }
  },
  decision(b, e) {
    const d = b.create('decision', e, {
      text: e.text, scope: e.scope ?? [], replaces: e.replaces ?? [], accepts: e.accepts ?? null, until: e.until ?? null,
      boundary: !!e.boundary, meets: e.meets === 'card' ? 'card' : null, answers: e.answers ?? null, about: e.about ?? null, overturns: e.overturns ?? null, ended: null, imported: e.imported ?? null, over: Array.isArray(e.over) ? e.over : [],
      pending: e.change ?? null, change: e.change ?? null,
    });
    // a rule filed as a part of a change holds nothing, and ends nothing it replaces, until the change comes into force
    if (d.pending) return;
    const answered = d.answers ? b.questions.get(d.answers)?.answer : null;
    // answered on two clones at once: the answer that came first stands, and the rule of the other one holds nothing
    if (answered && splitId(answered.id)[0] !== splitId(e.id)[0]) {
      d.ended = { by: d.answers, n: e.n };
      return;
    }
    if (answered) answered.ruled = true;
    if (Array.isArray(answered?.read)) answered.read.push(d.id);
    for (const id of d.replaces) {
      const old = b.decisions.get(id);
      if (old && !old.ended) old.ended = { by: d.id, n: e.n };
    }
    workBuildsUnder(b, e.at);
  },
  question(b, e) {
    // older boards hold options that turned the engine on: an act changes the board and nothing else, so such an option has none
    const options = Array.isArray(e.options) ? e.options.map(splitOption) : [];
    const look = Array.isArray(e.look) ? e.look.map(lookEntry) : [];
    const q = b.create('question', e, { text: e.text, context: e.context ?? null, default: e.default ?? null, options: options.map((o) => o.choice), leads: options.map((o) => o.leads), previews: options.map((o) => o.preview ?? null), asked: e.asked ?? null, acts: options.map((o) => (o.act && o.act.do !== 'engine' ? o.act : null)), recommend: e.recommend ?? null, because: e.because ?? null, waits: ['option', 'held', 'nothing'].includes(e.waits) ? e.waits : null, meanwhile: e.meanwhile ?? null, allowed: e.allowed ?? null, look, blocks: e.blocks ?? [], refs: Array.isArray(e.refs) ? e.refs : [], scope: Array.isArray(e.scope) && e.scope.length ? e.scope : null, to: e.to ?? 'owner', who: e.who ?? null, card: e.card ?? null, series: typeof (e.tag ?? e.series) === 'string' ? (e.tag ?? e.series) : null, tags: Array.isArray(e.tags) ? e.tags : [], finished: !!e.finished, passed: [], lead: e.lead ?? null, review: e.review ?? null, about: e.about ?? null, detail: e.detail ?? null, remark: remarkOf(e), read: typeof e.read === 'string' ? e.read : null, refused: Number.isInteger(e.refused) ? e.refused : 0, unclear: Array.isArray(e.unclear) && e.unclear.length ? e.unclear : null, answer: null });
    about.askedAnew(b, q);
    if (e.not_before) b.laters.set(`q:${q.id}`, { until: e.not_before, n: e.n, at: e.at, by: e.by, words: null });
    if (e.default) workBuildsUnder(b, e.at);
  },
  later(b, e) {
    for (const key of e.items ?? []) {
      if (e.back) b.laters.delete(key);
      else b.laters.set(key, { until: e.until, n: e.n, at: e.at, by: e.by, words: e.words ?? null, put: true });
    }
  },
  withdraw(b, e) {
    const q = b.questions.get(e.question);
    if (!q || q.answer || q.withdrawn || about.unreadWords(b, q)) return;
    q.withdrawn = { why: e.why, by: e.by, n: e.n, at: e.at };
  },
  'answer.taken'(b, e) {
    const q = b.questions.get(e.question);
    const a = about.unreadWords(b, q) ?? q?.answer;
    if (a?.id === e.answer) a.taken ??= { at: e.at };
  },
  // the first words stand: whoever comes later finds them unread or read
  'answer.words'(b, e) {
    const x = b.entity(e.on);
    if (!x || !hearsWords[x.kind_]?.(b, x) || b.spoken.has(x.id)) return;
    b.spoken.set(x.id, { id: e.id, n: e.n, at: e.at, by: e.by, via: e.via, words: e.words, pick: Number.isInteger(e.pick) ? e.pick : null, said: e.said ?? null, ...(e.take ? { take: true } : {}) });
  },
  // How the words on a text or a card read: as an option, whose act is written beside it, or as a wish to see it anew. Those on a question are read by its answer
  'answer.read'(b, e) {
    if (b.spoken.get(e.on)?.id !== e.of) return;
    b.spoken.delete(e.on);
    if (e.read === 'anew') b.entity(e.on).anew = e.at;
  },
  answer(b, e) {
    const q = b.questions.get(e.question);
    const next = q && e.rewritten ? b.questions.get(e.rewritten) : null;
    const words = about.unreadWords(b, q);
    // an answer that does not name the words that stand was given by one who had not seen them
    const unseen = (words?.id ?? null) !== (e.of ?? null);
    // on two clones at once an answer or a withdrawal can come first: it stands, and the new wording comes off the list with the reason
    if (next && (q.withdrawn || q.answer || unseen)) {
      next.withdrawn ??= { why: `Q${q.no} was ${q.withdrawn ? 'withdrawn' : 'answered'} first, so this new wording of it was not taken`, by: e.by, n: e.n, at: e.at };
      return;
    }
    if (!q || q.answer || unseen) return;
    if (next) carryOver(b, q, next, e);
    b.spoken.delete(q.id);
    const pick = Number.isInteger(e.pick) && q.options[e.pick - 1] != null ? e.pick : null;
    // acting: the act of the option comes next, and until it is there the answer is still to be carried out
    const act = pick ? (q.acts[pick - 1] ? (e.refused ? 'refused' : e.acting ? 'open' : 'done') : null) : q.acts.some(Boolean) && !e.rewritten && e.read !== 'rule' ? 'open' : null;
    const heldThen = act === 'open' && !pick && q.acts.some((x) => x && actInPlace(b, x));
    q.answer = { text: e.text, scope: e.scope ?? [], by: e.by, words: e.words, via: e.via, who: e.who ?? null, n: e.n, at: e.at, id: e.id, pick, act, heldThen, refused: e.refused ?? null, ...(e.said ? { said: e.said } : {}), ...(words ? { spoken: words } : {}), ...(e.read ? { read: e.read === 'rule' ? [] : e.read } : {}), ...(e.take ? { take: true } : {}), ...(e.rewritten ? { rewritten: e.rewritten } : {}), ...(e.points ? { points: e.points } : {}) };
    const owes = e.rewritten || e.points ? [] : about.owedBy(b, q, e);
    if (owes.length) q.answer.owes = owes;
    const aimed = e.points ? b.questions.get(e.points) : null;
    if (aimed && !aimed.answer) aimed.passed.push({ id: q.id, same: e.same ?? null });
    for (const x of b.questions.values()) {
      if (x.answer?.points !== q.id) continue;
      if (e.rewritten) {
        x.answer = { ...x.answer, points: e.rewritten };
        if (next && !next.answer) next.passed.push({ id: x.id, same: samePick(q, next, x.id) });
      } else x.answer = { ...q.answer, relayed: q.id };
    }
    const l = q.lead && !e.rewritten ? b.leads.get(q.lead) : null;
    if (l && l.state === 'open') {
      l.state = 'closed';
      l.note = `${e.said?.person ?? 'the owner'} answered Q${q.no}: ${e.text}`;
      l.closedAt = e.at;
    }
    if (l && e.by !== 'engine') {
      const orig = l.situation === 'stuck' ? b.questions.get(l.ref) : null;
      if (orig && !orig.answer) orig.answer = { ...q.answer, via: q.answer.via, relayed: q.id };
    }
  },
  'answer.act'(b, e) {
    const q = b.questions.get(e.question);
    if (!q?.answer) return;
    if (e.nothing) {
      q.answer.owes = [];
      return;
    }
    const pick = Number.isInteger(e.pick) && q.options[e.pick - 1] != null ? e.pick : null;
    q.answer.pick = pick ?? q.answer.pick;
    q.answer.act = pick && q.acts[pick - 1] ? (e.refused ? 'refused' : 'done') : 'none';
    q.answer.refused = e.refused ?? null;
  },
  renumber(b, e) {
    const ent = b.entity(e.target);
    if (!ent) return;
    const nos = b.nos[ent.kind_];
    if (ent.kind_ === 'card') b.treeMoved();
    if (!ent.dup && nos.get(ent.no) === ent.id) nos.delete(ent.no);
    ent.no = e.no;
    if (!nos.has(e.no)) {
      nos.set(e.no, ent.id);
      if (ent.dup) {
        delete ent.dup;
        b.dups = b.dups.filter((x) => x !== ent);
      }
    }
  },
  number(b, e) {
    const ent = b.entity(e.target);
    if (!ent || typeof ent.no === 'number' || typeof e.no !== 'number') return;
    const nos = b.nos[ent.kind_];
    if (ent.kind_ === 'card') b.treeMoved();
    ent.no = e.no;
    ent.numbered = { n: e.n, at: e.at };
    if (nos.has(e.no)) {
      ent.dup = true;
      b.dups.push(ent);
    } else nos.set(e.no, ent.id);
  },
  fine(b, e) {
    if (!['owner', 'lead', 'console'].includes(e.by) || !e.ref) return;
    const p = b.probes.get(e.ref);
    for (const d of b.flagDoubts(e.ref)) {
      const said = `the ${e.by === 'owner' ? 'owner' : 'lead'} said the change is fine`;
      if (d.entry.state === 'open') closeEntry(d.entry, { ...e, note: said }, null);
      if (d.question && !d.question.answer) d.question.answer = { text: said, scope: [], by: e.by, words: e.words, via: e.via, who: null, n: e.n, at: e.at, id: e.id, settled: true };
    }
    const x = b.batches.get(e.ref);
    if (x && x.state !== 'landed') {
      if (b.markersWaiting(x)) x.markersFine = { files: markerFiles(x.lastBack), n: e.n };
      return;
    }
    if (!p || p.retired) b.fine.add(e.ref);
  },
  'review.code'(b, e) {
    const r = b.reviews.get(e.review);
    if (!r || r.verdict) return;
    r.code = e.code ?? null;
    r.codeBy = e.by;
    if (e.by !== 'engine') r.opener = e.by;
    if (e.taken) r.taken = true;
  },
  engine(b, e) {
    // switched off a second time: since when, by whom and why stay those of the first
    if (!e.on && !b.engine.on && b.engine.at) return;
    b.engine = { on: !!e.on, at: e.at, n: e.n, ...(e.on ? {} : { by: e.by ?? null, why: e.why ?? null }) };
  },
  // a hard stop after a soft one keeps the moment the board stopped, so its start still finds every agent either one ended
  pause(b, e) {
    b.paused = e.on === false ? null : { at: b.paused?.at ?? e.at, n: b.paused?.n ?? e.n, by: e.by ?? null, soft: !!e.soft };
  },
  'agent.start'(b, e) {
    b.runnerFails.delete(e.role);
    b.create('agent', e, { role: e.role, ref: e.ref ?? null, runner: e.runner ?? null, model: e.model ?? null, pid: e.pid ?? null, attempt: e.attempt ?? 1, state: 'running', exit: null, secs: null, usage: null, key: e.key ?? null, machine: e.machine ?? null });
    const batch = e.ref ? b.batches.get(e.ref) : null;
    if (batch) touch(batch, e);
    if (batch && e.role === 'worker') b.agents.get(e.id).seen = metBy(b, batch, e.at);
  },
  'visit.checkout'(b, e) {
    const a = b.agents.get(e.agent);
    if (a) a.checkout = { path: e.path, branch: e.branch ?? null, batch: e.batch ?? a.ref };
  },
  'agent.end'(b, e) {
    const a = b.agents.get(e.agent);
    if (!a) return;
    a.state = e.state ?? 'done';
    a.exit = e.exit ?? null;
    a.secs = e.secs ?? null;
    a.usage = e.usage ?? null;
    a.limit = e.limit ?? null;
    a.gap = e.gap ?? null;
    a.endAt = e.at;
    a.endN = e.n;
  },
  'agent.resume'(b, e) {
    const a = b.agents.get(e.agent);
    if (!a) return;
    a.pid = e.pid ?? null;
    a.thread = e.thread ?? null;
    a.resumes = (a.resumes ?? 0) + 1;
    a.resumedN = e.n;
    const batch = a.role === 'worker' ? b.batches.get(a.ref) : null;
    if (batch) a.seen = metBy(b, batch, e.at);
    if (e.back) a.told = (a.told ?? 0) + 1;
    // an agent the board's stop ended is at work again, in the same thread, under the same number and attempt
    if (e.again) Object.assign(a, { state: 'running', exit: null, endAt: null, endN: null });
  },
  'agent.gone'(b, e) {
    const a = b.agents.get(e.agent);
    if (a) a.gone = { thread: e.thread ?? null, n: e.n, at: e.at };
  },
  'remote.down'(b, e) {
    const key = b.repoKey(e.repo);
    b.remotes.set(key, { since: b.remotes.get(key)?.since ?? e.at, at: e.at, n: e.n, remote: e.remote, said: e.said });
    const batch = e.batch ? b.batches.get(e.batch) : null;
    if (batch) batch.remote = true;
  },
  // a runner that could not start an agent, until one of its agents starts or a runner setting changes
  'runner.fail'(b, e) {
    b.runnerFails.set(e.role, { role: e.role, ref: e.ref ?? null, said: e.said ?? '', n: e.n, at: e.at });
  },
  'remote.up'(b, e) {
    b.remotes.delete(b.repoKey(e.repo));
  },
  push(b, e) {
    b.pushes.set(b.repoKey(e.repo), { remote: e.remote, branch: e.branch, target: e.target ?? null, commit: e.commit, state: e.state, said: e.said ?? null, theirs: e.theirs ?? null, at: e.at, n: e.n });
  },
  // a hold for a CI command that cannot answer keeps the time it began until a push ends it; a hold for a run that goes ends it too
  'push.held'(b, e) {
    const key = b.repoKey(e.repo);
    const prev = b.pushHolds.get(key);
    const open = !!prev?.said && prev.n > (b.pushes.get(key)?.n ?? 0);
    b.pushHolds.set(key, { commit: e.commit, said: e.said ?? null, since: open && e.said ? prev.since : e.at, at: e.at, n: e.n });
  },
  gate(b, e) {
    const before = b.lastGate(e.repo ?? null, e.gate);
    const since = e.state === 'red' && before?.state === 'red' ? before.since : e.n;
    // the last result of each gate, and the earlier ones that filed what mends them
    b.gateRuns = b.gateRuns.filter((g) => g !== before || g.filed.length);
    b.gateRuns.push({ gate: e.gate, repo: e.repo ?? null, commit: e.commit ?? null, state: e.state, red: e.red ?? [], broke: e.broke ?? [], filed: e.filed ?? [], since, n: e.n, at: e.at });
  },
  ci(b, e) {
    b.cis.set(b.repoKey(e.repo), { commit: e.commit, branch: e.branch, state: e.state, said: e.said ?? null, tests: e.tests ?? [], card: e.card ?? null, at: e.at, n: e.n });
  },
  'batch.retry'(b, e) {
    const batch = b.batches.get(e.batch);
    if (batch) batch.remote = false;
  },
  // an older record's one-off lead calls: read as they were, and a call on a drift entry or a doubt opened and settled that entry
  'lead.open'(b, e) {
    const l = b.create('lead', e, { situation: e.situation, ref: e.ref ?? null, entry: e.entry ?? null, key: e.key ?? null, cards: e.cards ?? [], sentences: e.sentences ?? [], state: 'open', note: null, outcome: null });
    if (ENTRY_KINDS.includes(e.situation) && e.ref && e.entry) openEntry(b, e.ref, e.situation, e.entry, e).call = l.id;
  },
  'lead.close'(b, e) {
    const l = b.leads.get(e.lead);
    if (l) {
      l.state = 'closed';
      l.note = e.note ?? null;
      l.closedAt = e.at;
      l.closedN = e.n;
      l.outcome = e.outcome ?? null;
      const q = e.outcome?.question ? b.questions.get(e.outcome.question) : null;
      if (q && l.situation === 'drift') q.review ??= l.ref;
      const x = ENTRY_KINDS.includes(l.situation) && l.ref && l.entry ? b.reviewEntry(l.ref, l.situation, l.entry) : null;
      if (x?.state === 'open') closeEntry(x, e, e.outcome ?? null);
    }
  },
  'review.settle'(b, e) {
    const x = b.reviewEntry(e.review, e.kind, e.entry);
    if (!x || x.state !== 'open') return;
    closeEntry(x, e, e.outcome ?? null);
    const q = e.outcome?.question ? b.questions.get(e.outcome.question) : null;
    if (q && x.kind === 'drift') q.review ??= x.review;
  },
  'owed.line'(b, e) {
    if (e.by !== 'owner' || !e.system || !e.moment) return;
    const key = `${e.system} ${e.moment}`;
    if (e.text == null || e.text === '') b.owedLines.delete(key);
    else b.owedLines.set(key, { key, system: e.system, moment: e.moment, text: String(e.text), by: e.by, words: e.words, via: e.via, n: e.n, at: e.at, id: e.id });
  },
  'ref.state'(b, e) {
    if (!e.ref) return;
    b.refStates.set(e.ref, { columns: Array.isArray(e.columns) ? e.columns : [], done: !!e.done, n: e.n });
  },
  duty(b, e) {
    const d = b.create('duty', e, { system: e.system ?? null, moment: e.moment ?? null, ref: e.ref ?? null, text: e.text ?? '', line: e.line ?? null, cards: e.cards ?? [], state: 'open', closed: null });
    if (e.card) Object.assign(d, { card: e.card, place: e.place ?? '', to: e.to ?? '', agreed: null, out: null, ...(e.asked ? { asked: e.asked } : {}) });
    if (e.card) b.cards.get(e.card)?.items.push(d.id);
  },
  // his yes holds for what he read: a change of the text, the place or whom it goes to takes it back
  'duty.edit'(b, e) {
    const d = b.duties.get(e.duty);
    if (!d?.card || d.state !== 'open') return;
    const reads = () => JSON.stringify([ITEM_PARTS.map((k) => d[k]), goingOut(d)]);
    const was = reads();
    for (const k of ITEM_PARTS) if (typeof e[k] === 'string') d[k] = e[k];
    if (e.asked) d.asked = e.asked;
    if (reads() !== was) Object.assign(d, { agreed: null, edited: e.at });
  },
  'duty.agree'(b, e) {
    const d = b.duties.get(e.duty);
    if (!d?.card || d.state !== 'open' || e.by !== 'owner' || ITEM_PARTS.some((k) => d[k] !== e[k]) || JSON.stringify(goingOut(d)) !== JSON.stringify(e.files ?? [])) return;
    d.agreed = { by: e.by, words: e.words ?? null, n: e.n, at: e.at, ...(e.answer ? { answer: e.answer } : {}) };
  },
  'duty.done'(b, e) {
    const d = b.duties.get(e.duty);
    if (d?.card && !d.agreed) return;
    if (d?.card && d.state === 'open') d.out = { at: e.when ?? e.at, where: e.where ?? '' };
    closeDuty(b, e, 'done', e.note);
    closeByItems(b, d, e);
  },
  'duty.skip'(b, e) {
    closeDuty(b, e, 'skipped', e.why);
    closeByItems(b, b.duties.get(e.duty), e);
  },
  close(b, e) {
    b.closed = { summary: e.summary ?? null, at: e.at, n: e.n };
  },
};

HANDLERS.series = HANDLERS.tag;

// the names of the acts that change a board; the record asks of each whether another machine may get it (lib/record/domain/gate.mjs)
export const HANDLED = Object.keys(HANDLERS);

function closeDuty(b, e, state, note) {
  const d = b.duties.get(e.duty);
  if (!d || d.state !== 'open') return;
  b.spoken.delete(d.id);
  d.state = state;
  d.closed = { by: e.by, note: note ?? null, words: e.words ?? null, n: e.n, at: e.at, ...(e.answer ? { answer: e.answer } : {}) };
}

// a matter closes in the write that leaves every item of it out; with each one turned down nothing went out, and it closes as any other matter
function closeByItems(b, d, e) {
  const c = d?.card ? b.cards.get(d.card) : null;
  const items = c ? b.itemsOf(c) : [];
  if (!items.length || items.some((x) => x.state !== 'done')) return;
  c.done = { by: e.by, note: `out: ${items.map((x) => b.label(x)).join(' ')}`, n: e.n, at: e.at, out: true };
  c.carried = null;
}

function remarkOf(e) {
  return e.remark && typeof e.remark.url === 'string' ? { batch: e.remark.batch ?? null, url: e.remark.url } : null;
}

function touch(batch, e) {
  batch.lastEventN = e.n;
  batch.lastEventAt = e.at;
}

