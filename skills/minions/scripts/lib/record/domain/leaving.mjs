// What leaves the record, and what comes back to it. A thing that has ended is written whole once, with what ended it beside it, and a second write on top of
// that one takes its file away (use-cases/act.mjs). So its last version is found in the history, and whoever reads the newest state meets only what holds.
//
//   a rule         that was ended, whose day, tag or card is over, or that reaches only cards of which none is open
//   a question     when nobody can be told anything that is left to do about it (leftToDo in about.mjs). An answer of somebody other than the owner makes no rule, so it stays
//                  until no card it is about is open: the briefs of these cards tell it from the question
//   a text         that is owed to another system and went out, or never will
//
// The line of the second write says what left, and with what: "Q12; D7 with 5 6; D3 with C7". When a card, a tag, a reference or a change named there is open
// again, what left with it is put back as it was before the act that opened it is applied, and so is what an act names by itself.
import { labelOf } from './labels.mjs';
import { filesOf } from './shapes.mjs';

const FOLDER = { decisions: 'rules', questions: 'questions', duties: 'duties' };
const PART = { D: 'decisions', Q: 'questions', O: 'duties' };

const isOpen = (board, card) => (card.kind === 'requirement' ? card.mark !== 'dropped' : !['done', 'delivered', 'dropped'].includes(board.column(card)));
const GROUND = /^(card|tag|ref|area):(.+)$/;
// A card or a requirement that is not met, for the rules that last until it is. A requirement that was met and is not any more was open all along by the names above.
const UNMET = 'unmet ';

// The names by which something open can still be reached: each open card and whatever it came from, the references of these, and each tag and change that holds.
// What was closed is told as well, since a tag that nobody made is open.
export function openNames(board) {
  const names = new Set();
  for (const card of board.cards.values()) {
    if (!board.isDone(card)) names.add(`${UNMET}${labelOf(board, card.id)}`);
    if (!isOpen(board, card)) continue;
    for (const id of board.lineage(card)) {
      names.add(labelOf(board, id));
      if (id === card.id || board.cards.get(id)?.kind === 'requirement') for (const ref of board.cards.get(id)?.refs ?? []) names.add(`ref:${ref}`);
    }
  }
  for (const tag of board.series.keys()) if (!board.tagInClosedBranch(tag)) names.add(`tag:${tag}`);
  for (const change of board.changes.values()) if (!change.inForce && !change.applied) names.add(labelOf(board, change.id));
  return names;
}

// the names of one ground of a scope: a card for each of its ids
function namesOf(board, ground) {
  const [, kind, value] = ground.match(GROUND) ?? [];
  return kind === 'card' ? value.split(',').map((id) => labelOf(board, id)) : [ground];
}

const holdsStill = (board, open, name) => open.has(name) || name.startsWith('area:') || (name.startsWith('tag:') && !board.tagInClosedBranch(name.slice('tag:'.length)));

// The cards, tags and the requirement a rule hangs on. All of them, since another one can end while the rule is away with the first.
function groundsOf(board, rule) {
  const ends = rule.until && !board.endDate(rule) ? [rule.until.startsWith('tag:') ? rule.until : labelOf(board, rule.until)] : [];
  return [...new Set([...rule.scope.filter((one) => /^(card|tag):/.test(one)).flatMap((one) => namesOf(board, one)), ...ends])];
}

// why a rule goes: the names that would bring it back, null while it stays
function ruleLeaves(board, open, rule) {
  if (rule.pending) return null;
  if (rule.ended || board.endsWithNothing(rule)) {
    const { change } = (rule.ended ? board.decisions.get(rule.ended.by) : rule) ?? {};
    return change ? [labelOf(board, change), ...groundsOf(board, rule)] : [];
  }
  const over = board.clauses(rule).some((grounds) => grounds.every((one) => one.startsWith('card:')) && grounds.flatMap((one) => namesOf(board, one)).every((name) => !open.has(name)));
  return (over && !board.decisionReach(rule).once) || !board.decisionInForce(rule, board.at) ? groundsOf(board, rule) : null;
}

function questionLeaves(board, open, question) {
  const { answer } = question;
  if (question.asked?.permanent && answer && !answer.rewritten && !answer.points) return null;
  if (board.leftToDo(question).length) return null;
  if (!answer) {
    const withdrawn = board.withdrawnOf(question);
    if (!withdrawn) return null;
    if (question.withdrawn) return [];
  } else {
    if (answer.rewritten) return [];
    // it waits with the question it was passed on to
    if (answer.points) {
      const other = board.questions.get(answer.points);
      return other && !other.answer ? questionLeaves(board, open, other) : [];
    }
    if (answer.ruled || !board.briefTells(question)) return [];
  }
  const { cards, refs, tags, meets } = board.namedBy(question);
  const names = [...[...cards].map((id) => labelOf(board, id)), ...[...refs].map((ref) => `ref:${ref}`), ...[...tags].map((tag) => `tag:${tag}`)];
  const grounds = meets.map((clauses) => clauses.map((one) => one.flatMap((ground) => namesOf(board, ground))));
  const reached = names.some((name) => holdsStill(board, open, name)) || grounds.some((clauses) => clauses.every((one) => one.some((name) => holdsStill(board, open, name))));
  return reached ? null : [...new Set([...names, ...grounds.flat(2)])];
}

// What leaves with the acts that made this board: { label, file, names } for each, names being what brings it back
export function leaving(board, open = openNames(board)) {
  const why = {
    decisions: (rule) => ruleLeaves(board, open, rule),
    questions: (question) => questionLeaves(board, open, question),
    duties: (text) => (text.state !== 'open' && !(text.card && board.cards.has(text.card)) ? [] : null),
  };
  return Object.entries(why).flatMap(([part, leaves]) => {
    const files = filesOf(FOLDER[part], board[part]);
    return [...board[part].values()].flatMap((thing) => {
      const names = leaves(thing);
      return names ? [{ label: labelOf(board, thing.id), file: files.get(thing.id), names }] : [];
    });
  });
}

const escaped = (name) => name.replace(/[%;\s]/g, encodeURIComponent);

export const goneText = (gone) => gone.map(({ label, names }) => (names.length ? `${label} with ${names.map(escaped).join(' ')}` : label)).join('; ');

// what such a line says went: { label, names } for each
export const goneOf = (text) => text.split('; ').map((one) => {
  const [label, list = ''] = one.split(' with ');
  return { label, names: list.split(' ').filter(Boolean).map(decodeURIComponent) };
});

// the files of what left with one of these names, by what the lines of the second writes say of it
export function filesGoneWith(texts, names) {
  const left = texts.flatMap(goneOf).filter((one) => one.names.some((name) => names.has(name)));
  return new Set(left.map((one) => fileOfLabel(one.label)).filter(Boolean));
}

// The files of the questions and rules with these ids, by the last text of each: a line of a write says a number alone. The newest lines come first.
export function filesNamed(texts, ids, textOf) {
  const left = new Set(ids);
  const files = [];
  const labels = new Set([...texts].reverse().flatMap(goneOf).map((one) => one.label));
  for (const label of labels) {
    if (!left.size) break;
    const file = fileOfLabel(label);
    const text = file && textOf(file);
    if (text && left.delete(JSON.parse(text).id)) files.push(file);
  }
  return files;
}

const HUNDRED = 100;
export function fileOfLabel(label) {
  const [, letter, no] = label.match(/^([DQO])(\d+)$/) ?? [];
  return letter ? `${FOLDER[PART[letter]]}/${Math.floor(no / HUNDRED)}/${no}.json` : null;
}

export const isRule = (label) => /^D\d+$/.test(label);

// whether a file is of a kind that leaves the record when it ends
export const mayGo = (file) => Object.values(FOLDER).some((folder) => file.startsWith(`${folder}/`));

// the names that are open now and were not before, and of what was met and is not any more its name
export const openedSince = (before, after) => new Set([...after].filter((name) => !before.has(name)).map((name) => (name.startsWith(UNMET) ? name.slice(UNMET.length) : name)));
