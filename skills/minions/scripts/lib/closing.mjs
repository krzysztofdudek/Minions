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

// the events that can put away, drop or bring back; a pruning that knocks a card and a change that retires a requirement stand on his words already
export const canClose = (e) => e.do === 'card.mark' || e.do === 'tag' || e.do === 'prune.drop' || (e.do === 'card.edit' && !!e.set?.tags);

const parked = (b, tag) => [tag, ...b.tagAncestors(tag)].map((t) => b.series.get(t)).filter((s) => s?.state === 'parked');

function standing(b, card) {
  const held = card.tags.flatMap((t) => parked(b, t));
  const state = card.mark === 'dropped' ? 'dropped' : card.mark === 'deferred' || held.length ? 'away' : null;
  return { state, deferred: card.mark === 'deferred', byWords: (!!card.mark && card.markBy === 'owner') || held.some((s) => s.parkedBy === 'owner') };
}

// a thing that stays where it was, but no longer by his words, is brought back from them
function actOf(was, now) {
  // a dropped card that is then deferred is put away, and one that only shows again the put away tag it stands under is brought back
  if (was.state !== now.state) return now.state === 'dropped' ? 'drop' : now.state && (!was.state || now.deferred) ? 'put away' : 'bring back';
  return was.byWords && !now.byWords ? 'bring back' : null;
}

function changes(before, after) {
  const out = [];
  for (const card of before.cards.values()) {
    const next = after.cards.get(card.id);
    if (!next || card.done) continue;
    const was = standing(before, card);
    const act = actOf(was, standing(after, next));
    if (act && !(act !== 'bring back' && before.column(card) === 'done')) out.push({ name: `card ${card.no}`, thing: thingOf(before, card), act, filer: card.by, byWords: was.byWords });
  }
  const his = (b, tag) => parked(b, tag).some((s) => s.parkedBy === 'owner');
  for (const tag of before.series.keys()) {
    if (his(before, tag) && !his(after, tag)) out.push({ name: `the tag ${tag}`, thing: 'card', act: 'bring back', filer: null, byWords: true });
  }
  for (const p of before.prunings.values()) {
    if (p.proposed && after.prunings.get(p.id)?.dropped) out.push({ name: `X${p.no}, proposed by ${p.by},`, thing: 'proposal', act: 'drop', filer: p.by, byWords: false });
  }
  return out;
}

const DOING = { 'put away': 'putting away', drop: 'dropping', 'bring back': 'bringing back' };

// compares the board before an act with the board after it, so no command changes by another way what needs his words
export function judgeClosing(ctx, before, after) {
  if (ctx.isOwner) return;
  const words = [];
  const session = [];
  for (const x of changes(before, after)) {
    const rule = needs(x.thing, x.act, x.byWords);
    if ((rule === 'filer' || rule === 'own') && isFiler(ctx, x.filer)) continue;
    (rule === 'lead' || rule === 'own' ? session : words).push({ ...x, rule });
  }
  const said = (list) => [...new Set(list.map((x) => x.act))].map((act) => `${DOING[act]} ${list.filter((x) => x.act === act).map((x) => x.name).join(', ')}`).join(' and ');
  if (!words.length) {
    if (session.length) ctx.requireConsole(said(session));
    return;
  }
  const what = said(words);
  ctx.refuseAgent(what);
  const why = (x) => (x.byWords ? 'his words put it where it is' : `it is ${NAMES[x.thing]}`);
  const takes = (x) => (x.rule === 'filer' ? `it takes his exact words, or ${x.filer}, who filed it` : 'it needs his exact words');
  const reasons = words.length === 1 ? `${why(words[0])}, so ${takes(words[0])}` : words.map((x) => `${x.name}: ${why(x)}, so ${takes(x)}`).join('; ');
  throw new Refusal(`${what} is the owner's: ${reasons}; nothing is recorded`, ctx.retry(`--words "<the owner's exact words>"`, { drop: ['words', 'by'] }));
}
