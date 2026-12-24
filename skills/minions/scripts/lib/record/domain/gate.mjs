// The one gate between a board and the files that every machine of it gets. Whatever goes into them passes here:
//
//   a text        one that names a batch, a run, a review, an agent or a call of a lead goes on with its facts, under whatever field it stands (names.mjs)
//   an act        ACTS says of each whether it is about the board or about the work of one machine; of the second kind only OF_WORK may go on
//   a copy        an object that says what such a thing was: only the fields COPIES gives its kind go on
//   a field       ONLY_HERE names those that hold a process, a thread or a place, which mean nothing on another machine
//
// What the gate does not know, an act no list names, a copy of a thing with no list, a field its list does not name, it says to whoever writes the board, and lets
// it go on as it stands. There it says nothing to anybody, but a board that could not be written would be lost for good. The tests take it as an error: each
// of their boards is written after every act (tests/Every act written kit.mjs), so whoever gives the board something new is told there. The speller (spelling.mjs) sends
// each value through pass(), and the finished text of each such file goes through passText(), which finds what a shape wrote by itself and not with the speller.
import { AGENTS_AT, isMade } from './names.mjs';

const BOARD_ACTS = [
  'answer', 'answer.act', 'answer.read', 'answer.words', 'branch.set', 'card.accept', 'card.add', 'card.agree', 'card.carry', 'card.changelog', 'card.confirm', 'card.consider', 'card.cut', 'card.demote', 'card.done', 'card.edit',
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

// what an act about the work of one machine says on the others: who did it, when, in which words and to what; out: of a landing that brought a change into force,
// the revert that took the change out again
const OF_WORK = new Set(['id', 'n', 'at', 'do', 'by', 'words', 'via', 'batch', 'card', 'cards', 'run', 'review', 'change', 'commit', 'out']);

const COPIES = { batch: null, run: null, review: new Set(['kind_', 'id', 'kind', 'batch', 'reviewer', 'n', 'tip', 'verdict']), agent: null, lead: null };

const ONLY_HERE = ['pid', 'thread', 'log', 'worktree', 'checkout'];
// a field named after such a thing holds what names it, and never the number its machine gave it
const NAMED_BY = ['batch', 'run', 'review', 'agent', 'lead'];

const oddIn = (value, known) => Object.keys(value).filter((key) => !known.has(key)).join(', ');

// value: an object on its way into a file of every machine; isHere(id): whether that is the id of something only this machine has; unknown(what): told of each thing
// the gate does not know
export function pass(value, isHere, unknown) {
  // an act has its number on the board; what an option of a question would do has none
  if (typeof value.do === 'string' && typeof value.n === 'number') {
    if (!ACTS.has(value.do)) unknown(`an act ${value.do}, and the list of acts does not say whether it is about the work of one machine`);
    const odd = ACTS.get(value.do) ? oddIn(value, OF_WORK) : '';
    if (odd) unknown(`${odd} of an act ${value.do}, which is about the work of one machine`);
  } else if (Object.hasOwn(COPIES, value.kind_ ?? '') || isHere(value.id)) {
    const known = COPIES[value.kind_];
    const odd = known ? oddIn(value, known) : '';
    if (!known) unknown(`a copy of the ${value.kind_ ?? 'thing'} that only one machine has`);
    if (odd) unknown(`a copy of a ${value.kind_} with ${odd}, which only its machine knows`);
  }
  // under such a name a setting may hold a group of others
  const here = ONLY_HERE.filter((key) => ['string', 'number'].includes(typeof value[key]));
  if (here.length) unknown(`a ${here.join(', ')}, which only one machine has`);
  const counted = NAMED_BY.filter((key) => typeof value[key] === 'number');
  if (counted.length) unknown(`the number of a ${counted.join(', ')}, which only its machine knows`);
}

const FIELD_HERE = new RegExp(`(?<!\\\\)"(?:(?:${ONLY_HERE.join('|')})": ?["\\d]|(?:${NAMED_BY.join('|')})": ?\\d)`);
const TEXT = '"(?:[^"\\\\]|\\\\.)*"';
// a field where the tool names an agent, with its text or its list of texts
const NAMED_TEXT = new RegExp(`(?<!\\\\)"(${AGENTS_AT.join('|')})": ?(${TEXT}|\\[${TEXT}(?:, ?${TEXT})*\\])`, 'g');

// What may be an id wherever it stands in a file: a word, a dot and a number. A sign that JSON wrote with a \ is no part of the word. It is looked for from the
// dot back, since a pattern that begins with the word reads a long word again from each of its letters.
const ENDS = /\.\d+/g;
const IN_WORD = /[\w-]/;
export function mayBeIds(text) {
  const found = new Set();
  for (const { 0: end, index } of text.matchAll(ENDS)) {
    let from = index;
    while (from > 0 && IN_WORD.test(text[from - 1])) from -= 1;
    if (from === index) continue;
    let signs = from;
    while (signs > 0 && text[signs - 1] === '\\') signs -= 1;
    if ((from - signs) % 2) from += text[from] === 'u' ? 5 : 1;
    if (from < index) found.add(text.slice(from, index) + end);
  }
  return found;
}
const TEXTS = new RegExp(TEXT, 'g');

// the ids of what only one machine has, wherever they stand in a finished file
export const idsIn = (text, names) => [...mayBeIds(text)].filter(names.isHere);

// text: a finished file of every machine; names: what this machine alone has (names.mjs)
export function passText(file, text, names, unknown) {
  const round = (what) => unknown(`${file} holds ${what}, which was written round the gate`);
  const field = text.match(FIELD_HERE);
  if (field) round(field[0].slice(0, -1).trimEnd());
  for (const [, key, held] of text.matchAll(NAMED_TEXT)) for (const one of [JSON.parse(held)].flat()) if (names.fact(one, key) !== null) round(`${one} as ${key}`);
  const ids = idsIn(text, names);
  if (!ids.length) return;
  for (const [held] of text.matchAll(TEXTS)) if (ids.some((id) => held.includes(id)) && isMade(JSON.parse(held))) round(JSON.parse(held));
}
