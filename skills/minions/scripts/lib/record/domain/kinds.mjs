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
import { GIVEN, THINGS } from './machine.mjs';
import { FIELD, LIST, NUMBERED } from './shapes.mjs';

const SHARED = 'shared';
const OWN = 'own';

const kind = (part, file, shape, lies) => Object.freeze({ part, place: Object.freeze(part.split('.')), file, shape, lies });

export const KINDS = Object.freeze([
  kind('runs', 'log', THINGS.runs, OWN),
  kind('reviews', 'work', THINGS.reviews, OWN),
  kind('cards', 'cards', NUMBERED, SHARED),
  kind('endedFindings', 'work/findings.json', FIELD, OWN),
  kind('batches', 'work', THINGS.batches, OWN),
  kind('probes', 'probes', NUMBERED, SHARED),
  kind('decisions', 'rules', NUMBERED, SHARED),
  kind('questions', 'questions', NUMBERED, SHARED),
  kind('duties', 'duties', NUMBERED, SHARED),
  kind('changes', 'changes', NUMBERED, SHARED),
  kind('prunings', 'prunings', NUMBERED, SHARED),
  kind('agents', 'work', THINGS.agents, OWN),
  kind('leads', 'work', THINGS.leads, OWN),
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
  kind('nos.batch', 'work/numbers.json', GIVEN('batches'), OWN),
  kind('nos.review', 'work/numbers.json', GIVEN('reviews'), OWN),
  kind('nos.run', 'work/numbers.json', GIVEN('runs'), OWN),
  kind('nos.agent', 'work/numbers.json', GIVEN('agents'), OWN),
  kind('nos.lead', 'work/numbers.json', GIVEN('leads'), OWN),

  kind('writers', 'clones.json', FIELD, SHARED),
  kind('machinesOf', 'clones.json', FIELD, SHARED),
  kind('landedBy', 'work/batches.json', FIELD, OWN),
  // it names the agents that wrote, and every act changes it
  kind('actsBy', 'work/counts.json', FIELD, OWN),
  kind('dutyAt', 'duties.json', FIELD, SHARED),

  kind('laters', 'waits.json', FIELD, SHARED),
  kind('owedLines', 'waits.json', FIELD, SHARED),
  kind('refStates', 'refs.json', FIELD, SHARED),
  kind('repointed', 'refs.json', FIELD, SHARED),
  kind('sources', 'sources.json', FIELD, SHARED),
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
  kind('fine', 'flags.json', FIELD, SHARED),
  kind('cleared', 'flags.json', FIELD, SHARED),
  kind('endedDoubts', 'flags.json', FIELD, SHARED),
  kind('entries', 'flags.json', FIELD, SHARED),
  kind('releases', 'releases.json', FIELD, SHARED),
  kind('letOut', 'releases.json', FIELD, SHARED),
  kind('commitsLetOut', 'releases.json', FIELD, SHARED),

  kind('proofs.landCheck', 'proofs.json', FIELD, SHARED),
  kind('proofs.counted', 'proofs.json', FIELD, SHARED),
  kind('proofs.recent', 'proofs.json', FIELD, SHARED),
  kind('proofs.tests', 'proofs.json', FIELD, SHARED),
  kind('proofs.whole', 'proofs.json', FIELD, SHARED),
  kind('proofs.reverts', 'proofs.json', FIELD, SHARED),
  kind('proofs.tried', 'proofs.json', FIELD, SHARED),
  kind('proofs.tips', 'proofs.json', FIELD, SHARED),
  kind('proofs.waiting', 'proofs.json', FIELD, SHARED),
  kind('proofs.touched', 'proofs.json', FIELD, SHARED),
  kind('proofs.asks', 'proofs.json', FIELD, SHARED),
  kind('proofs.defects', 'proofs.json', FIELD, SHARED),
  kind('proofs.requirements', 'proofs.json', FIELD, SHARED),
  kind('proofs.changed', 'proofs.json', FIELD, SHARED),
  kind('proofs.far', 'proofs.json', FIELD, SHARED),
  kind('proofs.parents', 'proofs.json', FIELD, SHARED),
  kind('proofs.hears', 'proofs.json', FIELD, SHARED),
  kind('proofs.repos', 'proofs.json', FIELD, SHARED),

  kind('lasts.results', 'checks.json', FIELD, SHARED),
  kind('lasts.greens', 'checks.json', FIELD, SHARED),
  kind('lasts.ran', 'checks.json', FIELD, SHARED),
  kind('lasts.known', 'checks.json', FIELD, SHARED),
  kind('lasts.redCi', 'checks.json', FIELD, SHARED),
  kind('gateRuns', 'checks.json', FIELD, SHARED),
  kind('cis', 'checks.json', FIELD, SHARED),
  kind('targetMoves', 'target.json', FIELD, SHARED),
  kind('commits', 'target.json', FIELD, SHARED),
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
