// The kinds of things a board holds, one line for each: the part of the board, its file, the shape that writes and reads it (shapes.mjs), and where it lies.
// SHARED goes to every machine of the board; OWN is this machine's alone, for its own work, and is never sent.
//
// Whoever adds a part to the board (the constructor of Board in state.mjs) gives it its line here, or one in NOT_WRITTEN with the reason. Until then no board
// can be written, and tests/behaviour/Board on files.test.mjs is red: run it with the change. It proves a part only when an act of its orders fills it, so an
// act that no order there makes is added to them too (tests/Random orders of the board kit.mjs, tests/Board on files kit.mjs).
//
// A part that two kinds hold is written by the first of them here, and the other names it (spelling.mjs). So a kind whose things are named by others, and stay
// where they are, stands before those others: the runs and the reviews first of all.
//
// A thing that goes to every machine and holds something only this one has, its runs, reviews and batches, has a second line for that: the first writes the
// thing without it, the second writes it into a file of this machine.
import { GREEN_RUN, LAST_RUN, RETIRED, STANDING } from './criteria.mjs';
import { DEBT, FLAGS, LET_OUT } from './owed.mjs';
import { GATES, GATES_BROKEN_BY, GREEN_RUNS, LAST_RUNS, NAMED_RESULTS, OTHER_RESULTS } from './results.mjs';
import { FIELD, LINES, LIST, NUMBERED, byRepository, named, numbered, ownFields } from './shapes.mjs';

const SHARED = 'shared';
const OWN = 'own';

const kind = (part, file, shape, lies) => Object.freeze({ part, place: Object.freeze(part.split('.')), file, shape, lies });

const OF_A_PROBE = ['run', 'review', 'batch'];
const OF_A_RELEASE = ['batch'];
const OF_A_KNOWN_RED = ['run'];

export const KINDS = Object.freeze([
  kind('runs', 'log/runs', LINES, OWN),
  kind('reviews', 'work/reviews', NUMBERED, OWN),
  kind('cards', 'cards', numbered({ standing: STANDING }), SHARED),
  kind('endedFindings', 'work/findings.json', FIELD, OWN),
  kind('batches', 'work/batches', NUMBERED, OWN),
  kind('probes', 'probes', numbered({ last: LAST_RUN, greens: GREEN_RUN, retired: RETIRED }, OF_A_PROBE), SHARED),
  kind('probes', 'work/probes.json', ownFields([...OF_A_PROBE, 'retired.mended']), OWN),
  kind('decisions', 'rules', NUMBERED, SHARED),
  kind('questions', 'questions', NUMBERED, SHARED),
  kind('duties', 'duties', NUMBERED, SHARED),
  kind('changes', 'changes', NUMBERED, SHARED),
  kind('prunings', 'prunings', NUMBERED, SHARED),
  kind('agents', 'work/agents', LINES, OWN),
  kind('leads', 'work/leads', LINES, OWN),
  kind('ownerActs', 'said', LIST, SHARED),
  kind('sifts', 'log/sifts', LIST, OWN),

  kind('n', 'board.json', FIELD, SHARED),
  kind('at', 'board.json', FIELD, SHARED),
  kind('init', 'board.json', FIELD, SHARED),
  kind('goal', 'board.json', FIELD, SHARED),
  kind('closed', 'board.json', FIELD, SHARED),
  kind('paused', 'board.json', FIELD, SHARED),
  kind('trace', 'board.json', FIELD, SHARED),
  kind('doorStart', 'board.json', FIELD, SHARED),
  kind('cfgRaw', 'settings.json', FIELD, SHARED),
  kind('cfgHistory', 'settings.json', FIELD, SHARED),
  kind('engine', 'work/engine.json', FIELD, OWN),

  kind('nos.card', 'numbers.json', FIELD, SHARED),
  kind('nos.probe', 'numbers.json', FIELD, SHARED),
  kind('nos.decision', 'numbers.json', FIELD, SHARED),
  kind('nos.question', 'numbers.json', FIELD, SHARED),
  kind('nos.duty', 'numbers.json', FIELD, SHARED),
  kind('nos.pruning', 'numbers.json', FIELD, SHARED),
  kind('nos.change', 'numbers.json', FIELD, SHARED),
  kind('dups', 'numbers.json', FIELD, SHARED),
  kind('numbers', 'numbers.json', FIELD, SHARED),
  kind('nos.batch', 'work/numbers.json', FIELD, OWN),
  kind('nos.review', 'work/numbers.json', FIELD, OWN),
  kind('nos.run', 'work/numbers.json', FIELD, OWN),
  kind('nos.agent', 'work/numbers.json', FIELD, OWN),
  kind('nos.lead', 'work/numbers.json', FIELD, OWN),

  kind('writers', 'clones.json', FIELD, SHARED),
  kind('machinesOf', 'clones.json', FIELD, SHARED),
  kind('landedBy', 'work/batches.json', FIELD, OWN),
  // it names the agents that wrote, and every act changes it
  kind('actsBy', 'log/counts.json', FIELD, OWN),
  kind('dutyAt', 'duties.json', FIELD, SHARED),

  kind('laters', 'waits.json', FIELD, SHARED),
  kind('owedLines', 'waits.json', FIELD, SHARED),
  kind('refStates', 'refs.json', FIELD, SHARED),
  kind('repointed', 'refs.json', FIELD, SHARED),
  kind('sources', 'sources', named((ref) => [ref], ([ref]) => ref), SHARED),
  kind('series', 'tags.json', FIELD, SHARED),
  kind('loopedParents', 'tags.json', FIELD, SHARED),
  kind('travelling', 'changes.json', FIELD, SHARED),
  kind('bringing', 'changes.json', FIELD, SHARED),
  kind('outsideOpen', 'outside.json', FIELD, SHARED),
  kind('outsideRepo', 'outside.json', FIELD, SHARED),
  kind('outsideHeld', 'outside.json', FIELD, SHARED),
  kind('outsideTaken', 'outside.json', FIELD, SHARED),
  kind('outsideBranches', 'outside.json', FIELD, SHARED),

  kind('cardFindings', 'work/findings.json', FIELD, OWN),
  // what was said to a flag names the batch and the review it was said of; what is left to judge goes to every machine by its commit
  kind('fine', 'work/flags.json', FIELD, OWN),
  kind('cleared', 'work/flags.json', FIELD, OWN),
  kind('endedDoubts', 'work/flags.json', FIELD, OWN),
  kind('entries', 'work/flags.json', FIELD, OWN),
  kind('elsewhere.flags', 'flags', FLAGS, SHARED),
  kind('elsewhere.debt', 'debt', DEBT, SHARED),
  kind('releases', 'releases', named((key, { version }) => [key.slice(0, -version.length - 1), version], ([repo, version]) => `${repo}@${version}`, OF_A_RELEASE), SHARED),
  kind('releases', 'work/releases.json', ownFields(OF_A_RELEASE), OWN),
  kind('letOut', 'released-over.json', LET_OUT, SHARED),
  kind('commitsLetOut', 'released-over.json', FIELD, SHARED),

  kind('proofs.last', 'checks', LAST_RUNS, SHARED),
  kind('proofs.whole', 'checks', GREEN_RUNS, SHARED),
  kind('proofs.tests', 'checks', NAMED_RESULTS, SHARED),
  kind('proofs.tests', 'work/results.json', OTHER_RESULTS, OWN),
  kind('gateRuns', 'checks', GATES, SHARED),
  kind('gateRuns', 'work/gates.json', GATES_BROKEN_BY, OWN),
  kind('cis', 'ci', byRepository('last'), SHARED),
  kind('lasts.redCi', 'ci', byRepository('red'), SHARED),
  kind('lasts.known', 'known', named((key) => key.split('\0'), (names) => names.join('\0'), OF_A_KNOWN_RED), SHARED),
  kind('lasts.known', 'work/known.json', ownFields(OF_A_KNOWN_RED), OWN),
  kind('proofs.reverts', 'target.json', FIELD, SHARED),
  kind('proofs.tips', 'target.json', FIELD, SHARED),
  kind('proofs.repos', 'target.json', FIELD, SHARED),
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

// What a board holds and no file has, each with why. Whatever is neither here nor above cannot be written: it is an error and not a part that is lost.
export const NOT_WRITTEN = Object.freeze({
  events: 'the past entries, which the record does not keep',
  byId: 'the past entries by their name',
  config: 'worked out again from the settings',
  siftIdx: 'worked out again from the sifts',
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
  targetMoves: 'worked out again from the batches this machine landed',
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
  for (const run of board.runs.values()) {
    board.indexRun(run);
    if (run.endN !== undefined) board.endedRuns.add(run.id);
  }
  for (const sift of board.sifts) {
    if (!board.siftIdx.has(sift.on)) board.siftIdx.set(sift.on, []);
    board.siftIdx.get(sift.on).push(sift);
  }
}
