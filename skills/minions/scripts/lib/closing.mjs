import { isMatter, holdsMatters } from './door.mjs';
import { KINDS } from './ids.mjs';
import { hisChange } from './state.mjs';
import { Refusal } from './util.mjs';

// The one place that says who may put away, drop or bring back a thing of the board, and what it takes.
//   words: only the owner's words
//   filer: his words, or the one who filed it; the session that leads the board is refused unless it filed it
//   lead:  his words, or the session that leads the board
//   own:   his words, the session that leads the board, or the one who filed it
export const CLOSING = Object.freeze({
  requirement: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  promise: { drop: 'words' },
  matter: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  task: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  card: { 'put away': 'words', drop: 'lead', 'bring back': 'lead' },
  finding: { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  'waiting matter': { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  proposal: { 'put away': 'filer', drop: 'filer', 'bring back': 'lead' },
  word: { 'put away': 'words', drop: 'words', 'bring back': 'lead' },
  unaccepted: { 'put away': 'own', drop: 'own', 'bring back': 'lead' },
  tag: { 'put away': 'lead', 'bring back': 'lead' },
});

const NAMES = {
  requirement: 'an agreed requirement', promise: 'what he agreed', matter: 'a matter he ordered', task: 'a task of his own', card: 'an accepted card',
  finding: 'a finding that waits for him', 'waiting matter': 'a matter that waits for him', proposal: 'a proposal that waits for him', word: 'what he filed himself', unaccepted: 'a card not yet taken in', tag: 'a tag',
};

// asked by the record when a card is filed and once more when it is taken in, and kept on it: no later edit of the card changes whose it is
export function thingOf(b, card) {
  const matter = isMatter(card) || (holdsMatters(b) && card.kind !== 'requirement' && !card.brings);
  if (card.accepted) {
    if (card.kind === 'requirement') return 'requirement';
    if (card.for === 'owner') return 'task';
    const named = card.brings || Number.isInteger(card.breaks?.criterion);
    return matter || (!named && card.accepted.by === 'owner') ? 'matter' : 'card';
  }
  if (card.by === 'owner') return 'word';
  if (card.finding) return 'finding';
  if (card.kind === 'requirement') return 'proposal';
  return matter ? 'waiting matter' : 'unaccepted';
}

// the entries that can put away, drop or bring back; a pruning that closes a proposal, a landing and a revert stand on his words already
const CLOSES = new Set(['card.mark', 'tag', 'change.drop', 'prune.drop', 'prune.lift']);
export const canClose = (e) => CLOSES.has(e.do) || (e.do === 'card.edit' && !!e.set?.tags);

const parked = (b, tag) => [tag, ...b.tagAncestors(tag)].map((t) => b.series.get(t)).filter((s) => s?.state === 'parked');
const tagHolds = (held) => held.filter((s) => s.parkedBy === 'owner').map((s) => `tag ${s.tag}`);
const over = (x) => (x ? 'dropped' : null);

// Each kind of thing the board can put away, drop or bring back, with how each of its things stands: state, and the holds his words put on it
const STANDING = {
  card: (b) => [...b.cards.values()].map((c) => {
    const held = c.tags.flatMap((t) => parked(b, t));
    const state = c.mark === 'dropped' ? 'dropped' : c.mark || held.length ? 'away' : null;
    return { id: c.id, name: `card ${c.no}`, thing: c.thing, filer: c.by, state, deferred: c.mark === 'deferred', his: [...(c.mark && c.markBy === 'owner' ? [c.mark] : []), ...tagHolds(held)] };
  }),
  tag: (b) => [...b.series.keys()].map((tag) => {
    const held = parked(b, tag);
    return { id: tag, name: `the tag ${tag}`, thing: 'tag', filer: null, state: held.length ? 'away' : null, his: tagHolds(held) };
  }),
  change: (b) => [...b.changes.values()].map((c) => ({ id: c.id, name: `C${c.no}`, thing: hisChange(b, c) ? 'promise' : 'proposal', filer: c.by, state: over(c.dropped), his: [] })),
  pruning: (b) => [...b.prunings.values()].map((p) => {
    const his = p.change ? hisChange(b, b.changes.get(p.change)) : !p.proposal || !!p.accepted;
    return { id: p.id, name: `X${p.no}`, thing: his ? 'promise' : 'proposal', filer: p.by, state: over(p.dropped ?? p.lifted), his: [] };
  }),
};
// the kinds that are never put away, dropped or brought back: each ends by a command of its own
const ENDS_ITS_OWN_WAY = ['batch', 'run', 'probe', 'review', 'decision', 'question', 'agent', 'lead', 'duty'];
for (const kind of Object.keys(KINDS)) if (!(kind in STANDING) && !ENDS_ITS_OWN_WAY.includes(kind)) throw new Error(`nobody says who may put away, drop or bring back a ${kind}: name it in closing.mjs`);

const standings = (b) => new Map(Object.entries(STANDING).flatMap(([kind, of]) => of(b).map((x) => [`${kind} ${x.id}`, x])));

function actOf(was, now) {
  // a dropped card that is then deferred is put away, and one that only shows again the put away tag it stands under is brought back
  if (was.state !== now.state) return now.state === 'dropped' ? 'drop' : now.state && (!was.state || now.deferred) ? 'put away' : 'bring back';
  return null;
}

// what each act takes: his words once more for whatever they hold where it is, else what the table says
function changes(before, after) {
  const out = [];
  for (const [key, was] of before) {
    const now = after.get(key);
    const lost = was.his.some((h) => !now.his.includes(h));
    const act = actOf(was, now) ?? (lost ? 'bring back' : null);
    if (!act) continue;
    const byWords = lost || (act === 'drop' && was.his.length > 0);
    out.push({ ...was, act, byWords, rule: byWords ? 'words' : CLOSING[was.thing][act] });
  }
  return out;
}

const DOING = { 'put away': 'putting away', drop: 'dropping', 'bring back': 'bringing back' };

const isFiler = (ctx, filer) => ctx.who.by === filer && (filer !== 'lead' || ctx.isSession);

// compares the board before an act with the same board once the act is on it, so no command changes by another way what needs his words
export function judgeClosing(ctx, b, written) {
  const before = standings(b);
  // an entry is written after it is judged, so the board works on a copy of it
  ctx.take(b.more(written.map((e) => Object.freeze({ ...e }))));
  const all = changes(before, standings(b)).filter((x) => !(['filer', 'own'].includes(x.rule) && isFiler(ctx, x.filer)));
  const words = all.filter((x) => ['words', 'filer'].includes(x.rule));
  const said = (list) => [...new Set(list.map((x) => x.act))].map((act) => `${DOING[act]} ${list.filter((x) => x.act === act).map((x) => x.name).join(', ')}`).join(' and ');
  if (!words.length) {
    if (all.length) ctx.requireConsole(said(all));
    return;
  }
  const what = said(words);
  ctx.refuseAgent(what);
  const why = (x) => (x.byWords ? 'his words put it where it is' : `it is ${NAMES[x.thing]}`);
  const takes = (x) => (x.rule === 'filer' ? `it takes his exact words, or ${x.filer}, who filed it` : 'it needs his exact words');
  const reasons = words.length === 1 ? `${why(words[0])}, so ${takes(words[0])}` : words.map((x) => `${x.name}: ${why(x)}, so ${takes(x)}`).join('; ');
  throw new Refusal(`${what} is the owner's: ${reasons}; nothing is recorded`, ctx.retry(`--words "<the owner's exact words>"`, { drop: ['words', 'by'] }));
}
