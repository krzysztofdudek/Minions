// The kinds of things a board holds, one line for each: the part of the board, its file, the shape that writes and reads it (shapes.mjs), and where it lies.
// SHARED goes to every machine of the board; OWN is this machine's alone, for its own work, and is never sent.
//
// Whoever adds a part to the board (the constructor of Board in state.mjs) gives it its line here, or one in NOT_WRITTEN with the reason. Until then no board
// can be written, and tests/behaviour/Board on files.test.mjs is red: run it with the change. It proves a part only when an act of its orders fills it, so an
// act that no order there makes is added to them too (tests/Random orders of the board kit.mjs, tests/Board on files kit.mjs).
//
// A part that two kinds hold is written by the first of them here, and the other names it (spelling.mjs). What is SHARED is written before what is OWN, and what a
// machine still works on before its log, so nothing names a place that may go while it stays. A thing that only this machine has, a batch, a run, a review, an
// agent or a call of a lead, is named in the SHARED files by facts and never by its number or its id (names.mjs).
//
// A thing that goes to every machine and holds something only this one has, its runs, reviews and batches, has a second line for that: the first writes the
// thing without it, the second writes it into a file of this machine.
import { LATER, LATER_MERGE, LATER_OF_NOTHING, WAITS } from './beside.mjs';
import { CARDS, HERE } from './cards.mjs';
import { CHANGES, PRUNING, closedCards } from './changes.mjs';
import { GREEN_RUN, LAST_RUN } from './criteria.mjs';
import { MADE_HOLDS, holding } from './holds.mjs';
import { GIVEN, THINGS } from './machine.mjs';
import { DEBT, FLAGS, LET_OUT } from './owed.mjs';
import { QUESTIONS } from './questions.mjs';
import { GATES, GATES_BROKEN_BY, GREEN_RUNS, LAST_RUNS, NAMED_RESULTS, OTHER_RESULTS } from './results.mjs';
import { RULES } from './rules.mjs';
import { SETTINGS } from './settings.mjs';
import { FIELD, LIST, byRepository, field, named, numbered, ownFields, toldBy } from './shapes.mjs';
import { TAGS } from './tags.mjs';
import { OWED, TEXTS } from './texts.mjs';
import { COUNTER, START } from './whole.mjs';

const SHARED = 'shared';
const OWN = 'own';

// holds: what kind of value each field this kind writes into its file has (holds.mjs); lineHolds: the same for a line of it
const kind = (part, file, shape, lies, holds = shape.holds, lineHolds = shape.lineHolds ?? holds) => Object.freeze({ part, place: Object.freeze(part.split('.')), file, shape, lies, holds, lineHolds });

const PRUNINGS = toldBy(PRUNING);
const PROBE_HOLDS = { ...MADE_HOLDS, ...holding({ s: 'kind_ replaces review cmd card', 'o s': 'run retired', 'o s n': 'criterion batch', o: 'last greens', a: 'attached' }) };
// an act of a person, a line each, as the act said it: a field nobody lists here is one of an act that takes it, and any value of it reads
const SAID_HOLDS = holding({
  'a': 'blocks brings cards caused_by changes commits criteria from_cards items leaves needs options outside refs replaces scope tags tasks untouched',
  'a b n s': 'value',
  'a s': 'after',
  'b': 'back boundary branch declare filed matter standing take',
  'b s': 'on',
  'n': 'index meanwhile n  pick rank',
  'o': 'baseParts breaks set settle touched',
  'o s': 'until',
  'o s n b a': 'batch ref run',
  's': 'accepts allowed answers area at base by card change class cmd commit date default difficulty do for from goal id key kind loop machine meets mode moment note overturns parent plain preset pruning  repo result state summary system tag target  text title to version via waits what why words',
  'a b o s': 'tests',
  'n s': 'no',
  'a o s n b': 'question',
});
const OF_A_PROBE = ['run', 'review', 'batch'];
const OF_A_RELEASE = ['batch'];
const OF_A_KNOWN_RED = ['run'];

export const KINDS = Object.freeze([
  kind('runs', 'log', THINGS.runs, OWN),
  kind('reviews', 'work', THINGS.reviews, OWN),
  kind('cards', 'cards', CARDS, SHARED),
  kind('cards', 'work/cards.json', ownFields(HERE), OWN),
  kind('endedFindings', 'work/findings.json', FIELD, OWN),
  kind('batches', 'work', THINGS.batches, OWN),
  kind('probes', 'probes', numbered({ last: LAST_RUN, greens: GREEN_RUN }, OF_A_PROBE, PROBE_HOLDS), SHARED),
  kind('probes', 'work/probes.json', ownFields(OF_A_PROBE), OWN),
  kind('decisions', 'rules', RULES, SHARED),
  kind('questions', 'questions', QUESTIONS, SHARED),
  kind('duties', 'duties', OWED, SHARED),
  kind('duties', 'cards', TEXTS(CARDS), SHARED),
  kind('changes', 'changes', CHANGES, SHARED),
  kind('prunings', 'prunings', PRUNINGS, SHARED),
  kind('waits', 'cards', WAITS('cards', CARDS), SHARED),
  kind('waits', 'changes', WAITS('changes', CHANGES), SHARED),
  kind('waits', 'prunings', WAITS('prunings', PRUNINGS), SHARED),
  kind('agents', 'work', THINGS.agents, OWN),
  kind('leads', 'work', THINGS.leads, OWN),
  kind('ownerActs', 'said', LIST, SHARED, SAID_HOLDS),
  kind('sifts', 'log/sifts', LIST, OWN),

  kind('init', 'board.json', START, SHARED),
  kind('goal', 'board.json', FIELD, SHARED, { goal: 's' }),
  kind('n', 'board.json', field('acts'), SHARED, { acts: 'n' }),
  kind('at', 'board.json', FIELD, SHARED, { at: 's' }),
  kind('closed', 'board.json', FIELD, SHARED, { closed: 'o' }),
  kind('paused', 'board.json', FIELD, SHARED, { paused: 'o s b' }),
  kind('doorStart', 'board.json', FIELD, SHARED, { doorStart: 'o' }),
  kind('nos.card', 'board.json', COUNTER('cards', 'card'), SHARED),
  kind('nos.probe', 'board.json', COUNTER('probes', 'probe'), SHARED),
  kind('nos.decision', 'board.json', COUNTER('decisions', 'rule'), SHARED),
  kind('nos.question', 'board.json', COUNTER('questions', 'question'), SHARED),
  kind('nos.duty', 'board.json', COUNTER('duties', 'text'), SHARED),
  kind('nos.pruning', 'board.json', COUNTER('prunings', 'pruning'), SHARED),
  kind('nos.change', 'board.json', COUNTER('changes', 'change'), SHARED),
  kind('cfgRaw', 'settings.json', SETTINGS(false), SHARED),
  kind('cfgRaw', 'settings.json', SETTINGS(true), OWN),
  kind('engine', 'work/engine.json', FIELD, OWN),

  kind('dups', 'numbers.json', FIELD, SHARED, { dups: 'a' }),
  kind('numbers', 'numbers.json', FIELD, SHARED, { numbers: 'o' }),
  kind('nos.batch', 'work/numbers.json', GIVEN('batches'), OWN),
  kind('nos.review', 'work/numbers.json', GIVEN('reviews'), OWN),
  kind('nos.run', 'work/numbers.json', GIVEN('runs'), OWN),
  kind('nos.agent', 'work/numbers.json', GIVEN('agents'), OWN),
  kind('nos.lead', 'work/numbers.json', GIVEN('leads'), OWN),

  kind('writers', 'clones.json', FIELD, SHARED, { writers: 'o' }),
  kind('machinesOf', 'clones.json', FIELD, SHARED, { machinesOf: 'o' }),
  kind('landedBy', 'work/batches.json', FIELD, OWN),
  // it names the agents that wrote, and every act changes it
  kind('actsBy', 'work/counts.json', FIELD, OWN),
  kind('dutyAt', 'duties.json', FIELD, SHARED, { dutyAt: 'o' }),

  kind('laters', 'later.json', LATER_OF_NOTHING, SHARED),
  kind('laters', 'cards', LATER('cards', CARDS), SHARED),
  kind('laters', 'cards', LATER_MERGE(CARDS), SHARED),
  kind('laters', 'changes', LATER('changes', CHANGES), SHARED),
  kind('laters', 'prunings', LATER('prunings', PRUNINGS), SHARED),
  kind('owedLines', 'owed.json', FIELD, SHARED, { owedLines: 'o a' }),
  kind('refStates', 'refs.json', FIELD, SHARED, { refStates: 'o a' }),
  kind('repointed', 'refs.json', FIELD, SHARED, { repointed: 'o a' }),
  kind('sources', 'sources', named((ref) => [ref], ([ref]) => ref), SHARED, { ref: 's', copies: 'ao', context: 'o' }),
  kind('series', 'tags', TAGS, SHARED),
  kind('outsideOpen', 'outside.json', FIELD, SHARED, { outsideOpen: 's o a' }),
  kind('outsideRepo', 'outside.json', FIELD, SHARED, { outsideRepo: 's o a' }),
  kind('outsideHeld', 'outside.json', FIELD, SHARED, { outsideHeld: 's o a' }),
  kind('outsideTaken', 'outside.json', FIELD, SHARED, { outsideTaken: 'b o a' }),
  kind('outsideBranches', 'outside.json', FIELD, SHARED, { outsideBranches: 's o a' }),

  kind('cardFindings', 'work/findings.json', FIELD, OWN),
  // what was said to a flag names the batch and the review it was said of; what is left to judge goes to every machine by its commit
  kind('fine', 'work/flags.json', FIELD, OWN),
  kind('cleared', 'work/flags.json', FIELD, OWN),
  kind('endedDoubts', 'work/flags.json', FIELD, OWN),
  kind('entries', 'work/flags.json', FIELD, OWN),
  kind('elsewhere.flags', 'flags', FLAGS, SHARED),
  kind('elsewhere.debt', 'debt', DEBT, SHARED),
  kind('releases', 'releases', named((key, { version }) => [key.slice(0, -version.length - 1), version], ([repo, version]) => `${repo}@${version}`, OF_A_RELEASE), SHARED, holding({ n: 'n', s: 'version repo at date batch words', as: 'cards', o: 'outsideOld' })),
  kind('releases', 'work/releases.json', ownFields(OF_A_RELEASE), OWN),
  kind('letOut', 'released-over.json', LET_OUT, SHARED),
  kind('commitsLetOut', 'released-over.json', FIELD, SHARED, { commitsLetOut: 'o a' }),

  kind('proofs.last', 'checks', LAST_RUNS, SHARED),
  kind('proofs.whole', 'checks', GREEN_RUNS, SHARED),
  kind('proofs.tests', 'checks', NAMED_RESULTS, SHARED),
  kind('proofs.tests', 'work/results.json', OTHER_RESULTS, OWN),
  kind('gateRuns', 'checks', GATES, SHARED),
  kind('gateRuns', 'work/gates.json', GATES_BROKEN_BY, OWN),
  kind('cis', 'ci', byRepository('last'), SHARED, { last: 'o' }),
  kind('lasts.redCi', 'ci', byRepository('red'), SHARED, { red: 'o' }),
  kind('lasts.known', 'known', named((key) => key.split('\0'), (names) => names.join('\0'), OF_A_KNOWN_RED), SHARED, holding({ s: 'probe check commit card repo run key', n: 'n' })),
  kind('lasts.known', 'work/known.json', ownFields(OF_A_KNOWN_RED), OWN),
  kind('proofs.reverts', 'target.json', FIELD, SHARED, { 'proofs.reverts': 'o a' }),
  kind('proofs.tips', 'target.json', FIELD, SHARED, { 'proofs.tips': 'o a' }),
  kind('proofs.repos', 'target.json', FIELD, SHARED, { 'proofs.repos': 'o a' }),
  // which act brought each commit in; the batches that tell it lie in the log, which may go
  kind('targetMoves', 'work/target.json', FIELD, OWN),
  // the newest commit whose place on the target git counted here, so that a run there does not ask it again
  kind('proofs.counted', 'work/target.json', FIELD, OWN),
  kind('proofs.recent', 'work/results.json', FIELD, OWN),
  kind('proofs.tried', 'work/results.json', FIELD, OWN),
  kind('lasts.results', 'work/results.json', FIELD, OWN),
  kind('lasts.greens', 'work/results.json', FIELD, OWN),
  kind('lasts.ran', 'work/results.json', FIELD, OWN),
  kind('lasts.deliveries', 'work/pushes.json', FIELD, OWN),
  kind('lasts.carriers', 'work/pushes.json', FIELD, OWN),
  kind('lasts.workedN', 'work/pushes.json', FIELD, OWN),
  kind('pushes', 'work/pushes.json', FIELD, OWN),
  kind('pushHolds', 'work/pushes.json', FIELD, OWN),
  kind('remotes', 'work/trouble.json', FIELD, OWN),
  kind('runnerFails', 'work/trouble.json', FIELD, OWN),
]);

// what only this machine has, in the order it is read
export const MACHINE = Object.freeze(Object.keys(THINGS));

// What a board holds and no file has, each with why. Whatever is neither here nor above cannot be written: it is an error and not a part that is lost.
export const NOT_WRITTEN = Object.freeze({
  events: 'the past entries, which the record does not keep',
  byId: 'the past entries by their name',
  past: 'what answers for the past entries',
  unread: 'the files that do not read, told by whoever reads the record',
  config: 'worked out again from the settings',
  cfgHistory: 'the past settings, which only tell apart what an older version wrote',
  trace: 'that a board once switched its tree on, which nobody asks for any more',
  loopedParents: 'which of the past entries gave a tag no parent',
  siftIdx: 'worked out again from the sifts',
  travelling: 'worked out again from the changes',
  bringing: 'worked out again from the cards',
  runIdx: 'worked out again from the runs',
  endedRuns: 'worked out again from the runs',
  folding: 'a board that is written has been folded whole',
  memo: 'answers kept for a moment',
  _since: 'answers kept for a moment',
  reqVisiting: 'answers kept for a moment',
  tree: 'answers kept until the next act that moves a card or a tag',
  linked: 'answers kept until the next act that moves a card or a tag',
  oracle: 'what a command puts on the board to answer from',
  ender: 'what a command puts on the board to answer from',
  landing: 'what a command puts on the board to answer from',
  commits: 'gathered when it is asked for',
  'proofs.landCheck': 'worked out again from the settings',
  'proofs.requirements': 'worked out again from the cards',
  'proofs.parents': 'worked out again from the cards',
  'proofs.defects': 'worked out again from the cards',
  'proofs.waiting': 'worked out again from what each criterion holds',
  'proofs.hears': 'worked out again from what each criterion holds',
  'proofs.touched': 'empty between two acts',
  'proofs.asks': 'empty between two acts',
  'proofs.changed': 'empty between two acts',
  'proofs.far': 'empty between two acts',
});

// what a board that was read works out again from the parts that were written
export function workOut(board) {
  Object.assign(board.config, { raw: board.cfgRaw, history: board.cfgHistory });
  for (const change of board.changes.values()) if (change.travels && (!change.dropped || change.inForce)) board.travelling.add(change.id);
  for (const card of board.cards.values()) if (card.brings) board.bringing.add(card.id);
  closedCards(board);
  for (const run of board.runs.values()) {
    board.indexRun(run);
    if (run.endN !== undefined) board.endedRuns.add(run.id);
  }
  for (const sift of board.sifts) {
    if (!board.siftIdx.has(sift.on)) board.siftIdx.set(sift.on, []);
    board.siftIdx.get(sift.on).push(sift);
  }
}
