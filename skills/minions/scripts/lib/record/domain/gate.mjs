// The one gate between a board and the files that every machine of it gets. Whatever goes into them passes here, and what only one machine has is known by its
// kind and not by the place it stands at:
//
//   a text        one that names a batch, a run, a review, an agent or a call of a lead goes on with its facts instead (names.mjs)
//   an act        ACTS says of each whether it is about the board or about the work of one machine; of the second kind only OF_WORK may go on
//   a copy        an object that says what such a thing was: only the fields COPIES gives its kind go on
//   a field       ONLY_HERE names those that hold a process, a thread or a place, which mean nothing on another machine
//
// What the gate does not know, it refuses: an act no list names, a copy of a thing with no list, a field its list does not name. So whoever gives the board
// something new is told at the first write, and nothing goes to the others unseen. The speller (spelling.mjs) sends each value through pass(), and the finished text
// of each such file goes through passText(), which refuses what a shape wrote by itself and not with the speller.
const BOARD_ACTS = [
  'answer', 'answer.act', 'answer.read', 'branch.set', 'card.accept', 'card.add', 'card.agree', 'card.carry', 'card.changelog', 'card.confirm', 'card.consider', 'card.cut', 'card.demote', 'card.done', 'card.edit',
  'card.finding', 'card.form', 'card.home', 'card.mark', 'card.priority', 'card.rank', 'card.return', 'card.see', 'card.source', 'card.under', 'change', 'change.account', 'change.agree', 'change.apply', 'change.cut',
  'change.drop', 'change.hold', 'change.join', 'change.part', 'change.rewrite', 'ci', 'ci.seen', 'clone', 'close', 'config', 'criterion.tests', 'decision', 'door.start', 'duty', 'duty.agree', 'duty.done', 'duty.edit',
  'duty.skip', 'engine', 'exhibit', 'fine', 'gate.over', 'goal', 'init', 'later', 'number', 'numbers.hand', 'numbers.take', 'outside.take', 'outside.taken', 'owed.line', 'pause', 'phrase', 'probe.add', 'probe.attach',
  'probe.detach', 'probe.repair', 'probe.retire', 'probe.unretire', 'prune', 'prune.accept', 'prune.drop', 'prune.knock', 'prune.lift', 'prune.outside', 'question', 'quote', 'ref.state', 'release', 'renumber', 'seen',
  'series', 'share', 'source.context', 'source.copy', 'source.override', 'source.under', 'tag', 'tick', 'trace', 'withdraw',
];
const WORK_ACTS = [
  'agent.end', 'agent.gone', 'agent.resume', 'agent.start', 'answer.taken', 'batch.adopt', 'batch.cancel', 'batch.fail', 'batch.green', 'batch.join', 'batch.keep', 'batch.land', 'batch.landing', 'batch.mark', 'batch.open',
  'batch.pr', 'batch.report', 'batch.retry', 'batch.revert', 'batch.reverting', 'batch.stand', 'batch.sweep', 'batch.takeover', 'batch.unreverting', 'batch.unshown', 'finding.end', 'gate', 'lead.close', 'lead.open',
  'pr.blind', 'pr.seen', 'pr.wake', 'push', 'push.held', 'remote.down', 'remote.up', 'review.code', 'review.open', 'review.settle', 'review.verdict', 'run', 'run.end', 'runner.fail', 'sift', 'visit.checkout',
];
// the name of each act, and whether it is about the work of one machine
export const ACTS = new Map([...BOARD_ACTS.map((name) => [name, false]), ...WORK_ACTS.map((name) => [name, true])]);

// what an act about the work of one machine says on the others: who did it, when, in which words and to what
const OF_WORK = new Set(['id', 'n', 'at', 'do', 'by', 'words', 'via', 'batch', 'card', 'cards', 'run', 'review', 'change', 'commit']);

const COPIES = { batch: null, run: null, review: new Set(['kind_', 'id', 'kind', 'batch', 'reviewer', 'n', 'tip', 'verdict']), agent: null, lead: null };

const ONLY_HERE = ['pid', 'thread', 'log', 'worktree', 'checkout'];
// a field named after such a thing holds what names it, and never the number its machine gave it
const NAMED_BY = ['batch', 'run', 'review', 'agent', 'lead'];

const oddIn = (value, known) => Object.keys(value).filter((key) => !known.has(key)).join(', ');

// value: an object on its way into a file of every machine; isHere(id): whether that is the id of something only this machine has; refuse(what): throws
export function pass(value, isHere, refuse) {
  // an act has its number on the board; what an option of a question would do has none
  if (typeof value.do === 'string' && typeof value.n === 'number') {
    if (!ACTS.has(value.do)) refuse(`an act ${value.do}, and the list of acts does not say whether it is about the work of one machine`);
    const odd = ACTS.get(value.do) ? oddIn(value, OF_WORK) : '';
    if (odd) refuse(`${odd} of an act ${value.do}, which is about the work of one machine`);
  } else if (Object.hasOwn(COPIES, value.kind_ ?? '') || isHere(value.id)) {
    const known = COPIES[value.kind_];
    if (!known) refuse(`a copy of the ${value.kind_ ?? 'thing'} that only one machine has`);
    const odd = oddIn(value, known);
    if (odd) refuse(`a copy of a ${value.kind_} with ${odd}, which only its machine knows`);
  }
  // under such a name a setting may hold a group of others
  const here = ONLY_HERE.filter((key) => ['string', 'number'].includes(typeof value[key]));
  if (here.length) refuse(`a ${here.join(', ')}, which only one machine has`);
  const counted = NAMED_BY.filter((key) => typeof value[key] === 'number');
  if (counted.length) refuse(`the number of a ${counted.join(', ')}, which only its machine knows`);
}

const FIELD_HERE = new RegExp(`(?<!\\\\)"(?:(?:${ONLY_HERE.join('|')})": ?["\\d]|(?:${NAMED_BY.join('|')})": ?\\d)`);
const NAME_IN = /(?<!\\)"([wrAL]\d+(?:-\d+)?)"(?!:)/g;
// what stands between a field and a text of it: nothing, or a list of texts before it
const IN_LIST = /(?<!\\)"(\w+)": ?(?:\[(?:"(?:[^"\\]|\\.)*", ?)*)?$/;
const ID_IN = /[\w-]+\.\w*\d/g;

const stringAt = (text, i) => text.slice(text.lastIndexOf('"', i) + 1, text.indexOf('"', i));

// text: a finished file of every machine; names: what this machine alone has (names.mjs)
export function passText(file, text, names) {
  const refuse = (what) => { throw new Error(`the board cannot be written: ${file} holds ${what}, which was written round the gate`); };
  const field = text.match(FIELD_HERE);
  if (field) refuse(field[0].slice(0, -1).trimEnd());
  for (const { 1: name, index } of text.matchAll(NAME_IN)) {
    if (names.fact(name, 'by') === null) continue;
    const before = text.slice(0, index);
    const [, key] = before.slice(before.lastIndexOf('\n', before.lastIndexOf('":')) + 1).match(IN_LIST) ?? [];
    if (key && names.fact(name, key) !== null) refuse(`${name} as ${key}`);
  }
  for (const { 0: id, index } of text.matchAll(ID_IN)) if (names.isHere(id) && names.fact(stringAt(text, index)) !== null) refuse(id);
}
