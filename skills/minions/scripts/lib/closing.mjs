import { isMatter, holdsMatters } from './door.mjs';
import { isProposal } from './state.mjs';
import { Refusal } from './util.mjs';

// The one place that says who may put away, drop or bring back a thing of the board, and what it takes.
//   words: only the owner's words
//   filer: his words, or the one who filed it; the session that leads the board is refused unless it filed it
//   lead:  his words, or the session that leads the board
//   own:   his words, the session that leads the board, or the one who filed it
export const CLOSING = Object.freeze({
  requirement: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  matter: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  task: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  card: { 'put away': 'words', drop: 'lead', 'bring back': 'lead' },
  finding: { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  'waiting matter': { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  proposal: { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  unaccepted: { 'put away': 'own', drop: 'own', 'bring back': 'lead' },
});

const NAMES = {
  requirement: 'an agreed requirement', matter: 'a matter he ordered', task: 'a task of his own', card: 'an accepted card',
  finding: 'a finding that waits for him', 'waiting matter': 'a matter that waits for him', proposal: 'a proposal that waits for him', unaccepted: 'a card not yet taken in',
};

export function thingOf(b, card) {
  const matter = isMatter(card) || (holdsMatters(b) && card.kind !== 'requirement' && !card.brings);
  if (card.accepted) {
    if (card.kind === 'requirement') return 'requirement';
    if (card.for === 'owner') return 'task';
    return matter ? 'matter' : 'card';
  }
  if (card.finding) return 'finding';
  if (isProposal(card)) return 'proposal';
  return matter ? 'waiting matter' : 'unaccepted';
}

// what the owner's words put away or dropped stays his until his words move it again
const needs = (thing, act, byWords) => (byWords ? 'words' : CLOSING[thing][act]);

const isFiler = (ctx, filer) => ctx.who.by === filer && (filer !== 'lead' || ctx.isSession);

// refuses the call that may not do this act to this thing; `what` names the act and the thing for the refusal
export function requireClosing(ctx, { thing, act, filer = null, byWords = false, what }) {
  const rule = needs(thing, act, byWords);
  if (ctx.isOwner) return;
  if ((rule === 'filer' || rule === 'own') && isFiler(ctx, filer)) return;
  if (rule === 'lead' || rule === 'own') {
    ctx.requireConsole(what);
    return;
  }
  ctx.refuseAgent(what);
  const why = byWords ? 'his words put it where it is' : `it is ${NAMES[thing]}`;
  const takes = rule === 'filer' ? `it takes his exact words, or ${filer}, who filed it` : `it needs his exact words`;
  throw new Refusal(`${what} is the owner's: ${why}, so ${takes}; nothing is recorded`, ctx.retry(`--words "<the owner's exact words>"`, { drop: ['words', 'by'] }));
}
