// What an option of a question does when it is picked, as a list: the name of the act, then what it holds, things by their labels. In what a person was shown each
// thing has the mark of its text behind an @.
import { idOf, labelOf, scopeMeant, scopeSaid } from './labels.mjs';
import { alike } from './usual.mjs';

const NAME = { accept: 'accept', park: 'put away', unpark: 'bring back', return: 'return', drop: 'drop', done: 'done', tick: 'tick', after: 'wait for', overturn: 'overturn', rule: 'rule', fine: 'fine', restore: 'restore', retire: 'retire' };
const DOES = new Map([...Object.entries(NAME).map(([does, name]) => [name, does]), ['agree', 'accept']]);
const UNTIL = 'until';
const TAG = /^tag:/;

function listOf(board, act) {
  const named = (ids) => (ids ?? []).map((id) => labelOf(board, id));
  const what = act.tag ? [`tag:${act.tag}`] : [...named(act.cards), ...named(act.probes), ...named([act.rule, act.ref].filter(Boolean)), ...(act.scope ?? []).map((one) => scopeSaid(board, one))];
  return [NAME[act.do], ...what, ...(act.after ? [UNTIL, ...named(act.after)] : []), ...(act.index != null ? [String(act.index + 1)] : [])];
}

// choice: the words of the option, which are the text of the rule it makes
function actIn(board, [name, ...all], choice) {
  const does = DOES.get(name);
  const things = all.map((one) => idOf(board, one));
  switch (does) {
    case 'after': return { do: does, cards: things.slice(0, all.indexOf(UNTIL)), after: things.slice(all.indexOf(UNTIL) + 1) };
    case 'overturn': return { do: does, rule: things[0] };
    case 'rule': return { do: does, scope: all.map((one) => scopeMeant(board, one)), text: choice };
    case 'fine': case 'restore': return { do: does, ref: things[0] };
    case 'retire': return { do: does, probes: things };
    default:
      if (TAG.test(all[0] ?? '')) return { do: does, tag: all[0].replace(TAG, '') };
      return does === 'tick' && all.length === 2 ? { do: does, cards: [things[0]], index: Number(all[1]) - 1 } : { do: does, cards: things };
  }
}

// an act that would not come back from its list is kept as the board has it
export function actSaid(board, act, choice) {
  if (!Object.hasOwn(NAME, act.do)) return act;
  const list = listOf(board, act);
  return alike(actIn(board, list, choice), act) ? list : act;
}

export const actMeant = (board, said, choice) => (Array.isArray(said) ? actIn(board, said, choice) : said);

const MARK = /@[0-9a-f]{8}$/;
export const unmarked = (list) => list?.map((one) => one.replace(MARK, '')) ?? null;

// an act he was shown names a batch by its number, which only its machine knows: there it is told by the batch itself, in the place of its label
export function shownAct(board, shown, act) {
  if (!shown || !['fine', 'restore'].includes(act?.do)) return shown;
  return shown.map((one) => (one.replace(MARK, '') === board.label(act.ref) ? `${labelOf(board, act.ref)}${one.match(MARK)?.[0] ?? ''}` : one));
}
export const shownActMeant = (board, said) => (said && ['fine', 'restore'].includes(said[0]) ? said.map((one) => {
  const mark = one.match(MARK)?.[0] ?? '';
  const id = one.slice(0, one.length - mark.length);
  return board.entity(id) ? `${board.label(id)}${mark}` : one;
}) : said);
