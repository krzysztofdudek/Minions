import { plainProblem } from './plain.mjs';
import { plural } from './util.mjs';
import { parseLabel } from './ids.mjs';
import { changeParts, changeCards, meetsOf, partOn } from './state.mjs';

// The owner reads what waits on him without opening anything: each thing is told from the plain lines of its cards, never from titles, labels or file names.
// A card without a plain line, or a text of an agent that names a label, keeps the thing from him until the lead writes it up.
// Every sentence is the tool's own, in English, with the lines written for him, counts and addresses put in.

const end = (s) => (/[.!?…]["”»]?$|https?:\/\/\S+$/.test(String(s ?? '').trim()) ? String(s).trim() : `${String(s ?? '').trim()}.`);

function plains(cards) {
  return cards.filter((c) => c.plain).map((c) => end(c.plain)).join(' ');
}

const line = (frame, own) => frame.replace('{1}', () => own ?? '');

function answers(say) {
  return say.map((x) => `If you say "${x.said.slice(x.said.indexOf(': ') + 2)}", ${end(x.means)}`);
}

// a sentence the owner's list prints and what he is shown elsewhere leaves out: it moves by itself, or stands there in a part of its own
const aside = (text) => text && { aside: text };

function told(cards, sentences, say, gist, texts = []) {
  const unwritten = cards.filter((c) => !c.plain);
  const unclear = texts.filter((t) => t && plainProblem(t));
  if (unwritten.length || unclear.length) return { told: null, about: null, fixed: null, gist: null, unwritten, unclear };
  const about = sentences.map((x) => x?.aside ?? x).filter((x) => x?.trim()).map(end);
  const fixed = sentences.filter((x) => typeof x === 'string' && x.trim()).map(end);
  return { told: [...about, ...answers(say)], about, fixed, gist: gist ?? null, unwritten: [], unclear: [] };
}

export function ideaTold(b, c, asks, say) {
  if (!asks) return told([c], [line('A new idea, not agreed yet: {1}', c.plain), 'Nobody works on it until you take it'], say, c.plain);
  const stopped = asks.filter((x) => x.kind === 'stops').flatMap((x) => x.cards.map((no) => b.find('card', no)).filter(Boolean));
  const why = asks.map((x) => {
    if (x.kind === 'stops') return line('Work you ordered cannot be finished until it is decided: {1}', plains(stopped));
    if (x.kind === 'again') return `Agents have come back to it ${plural(x.times, 'time')}`;
    const words = x.refs.map((l) => b.findLabel(parseLabel(l))).filter(Boolean).map((e) => e.kind_ === 'question' ? e.answer?.words ?? e.answer?.text : e.words).filter(Boolean);
    return words.length ? line('It goes against what you said: {1}', words.map((w) => `"${w}"`).join(', ')) : 'It goes against one of your own rules';
  });
  return told([c, ...stopped], [line('A proposed requirement, not agreed yet: {1}', c.plain), ...why], say, c.plain);
}

export function unbackedIdeaTold(b, c, say) {
  return told([c], [line('A new idea, not agreed yet: {1}', c.plain)], say, c.plain);
}

const PARTS = { title: 'its name', criteria: 'what proves it', doc: 'its document', why: 'its reasons' };

function touched(t) {
  const r = t.requirements.length;
  const w = t.inWork.length;
  const req = plural(r, 'requirement');
  const work = plural(w, 'piece of work in progress', 'pieces of work in progress');
  if (r && w) return `It reaches ${req} and ${work}`;
  if (r) return `It reaches ${req}`;
  if (w) return `It reaches ${work}`;
  return null;
}

// a requirement at the two top levels of the tree that holds others: a new one is a new branch, and only his words agree it
export function topHolder(b, c) {
  if (c?.kind !== 'requirement' || c.mark === 'dropped') return false;
  const above = [...b.lineage(c)].filter((id) => id !== c.id && b.cards.get(id)?.kind === 'requirement').length;
  return above <= 1 && b.ledTo(c).some((x) => x.kind === 'requirement' && x.mark !== 'dropped');
}

// what else a change that travels with cards alters, the new branches it brings, and the work that builds it, all in its one item
export function changeReach(b, ch) {
  if (!ch.travels) return { promises: 0, rules: 0, cards: [], holders: [] };
  const parts = changeParts(ch).filter((p) => !p.primary);
  return {
    promises: parts.filter((p) => ['edit', 'retire', 'new'].includes(p.what)).length,
    rules: parts.filter((p) => p.what === 'rule').length,
    cards: changeCards(b, ch).live,
    holders: changeParts(ch).filter((p) => p.what === 'new').map((p) => b.cards.get(p.on)).filter((c) => topHolder(b, c)),
  };
}

// a change written onto another on its way to the same promise: one sentence, and the two texts only when the two cannot both hold as written
function meetLines(b, ch) {
  const out = [];
  for (const m of meetsOf(b, ch)) {
    if (!m.cannot) {
      out.push('It is written on top of another change to the same promise that is not in force yet: if that one is dropped or changed, this one is read again');
      continue;
    }
    const other = partOn(m.change, m.req)?.set?.plain ?? null;
    const mine = m.part?.set?.plain ?? null;
    out.push('It and another change to the same promise cannot both hold as written: one of them has to give way');
    if (other) out.push(line('The other change makes it read: {1}', other));
    if (mine) out.push(line('This one makes it read: {1}', mine));
  }
  return [...new Set(out)];
}

function travelLines(x) {
  return [
    x.promises || x.rules ? `It also changes ${plural(x.promises, 'other promise')} and ${plural(x.rules, 'rule')} of yours` : null,
    ...x.holders.map((c) => line('It starts a new part of your requirements near the top, which only your words agree: {1}', c.plain)),
    x.cards.length ? aside(line('The work that builds it: {1}', plains(x.cards))) : null,
    'It comes into force once all of that work has landed',
  ];
}

export function changeTold(b, ch, t, say) {
  const reach = aside(touched(t));
  const x = changeReach(b, ch);
  if (ch.what === 'new') {
    const card = b.cards.get(ch.on);
    if (!card) return told([], [], say, null, [ch.summary]);
    return told([card, ...x.holders.filter((c) => c.id !== card.id), ...x.cards], [
      line('A new promise, not agreed yet: {1}', card.plain),
      'Nothing promises this today',
      ...travelLines(x),
    ], say, card.plain);
  }
  if (ch.what === 'edit') {
    const card = b.cards.get(ch.on);
    if (!card) return told([], [], say, null, [ch.summary]);
    const set = ch.set ?? {};
    const parts = Object.keys(set).filter((k) => k !== 'plain' && PARTS[k]).map((k) => PARTS[k]);
    const newPlain = set.plain && set.plain !== card.plain ? set.plain : null;
    return told([card, ...x.holders, ...x.cards], [
      line('A change to a requirement you agreed: {1}', card.plain),
      newPlain ? line('It would read: {1}', newPlain) : null,
      parts.length ? `It changes ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}` : null,
      reach,
      ...meetLines(b, ch),
      ...(ch.travels ? travelLines(x) : []),
      'Until you answer, what you agreed holds',
    ], say, card.plain, newPlain ? [newPlain] : []);
  }
  if (ch.what === 'lift') {
    const p = b.prunings.get(ch.on);
    return pruneTold(b, p ?? { what: '', on: null }, t, say, true);
  }
  const rules = (ch.rules ?? []).map((id) => b.decisions.get(id)).filter(Boolean);
  const [verb, ...rest] = ch.argv ?? [];
  const pos = rest.filter((x) => !/^--[a-z-]+(=|$)/.test(x));
  const words = rules.map((d) => d.words ?? d.text);
  const instead = verb === 'decide' ? pos.join(' ').trim() : verb === 'overturn' ? pos.slice(1).join(' ').trim() : '';
  const how = instead ? line('It would say instead: {1}', instead) : 'It would no longer hold';
  const quoted = words.map((w) => `"${w}"`).join(', ');
  return told([], [line(`A change to ${rules.length > 1 ? 'rules' : 'a rule'} you set, with your words: {1}`, quoted), how, reach, 'Until you answer, your rule holds as it is'], say, words[0] ?? null, [...rules.filter((d) => !d.words).map((d) => d.text), instead]);
}

export function pruneTold(b, p, t, say, lift = false) {
  const card = p.on ? b.cards.get(p.on) : null;
  const reach = aside(touched(t));
  const where = (frame) => (card ? line(`${frame} a requirement you agreed: {1}`, card.plain) : `${frame} the work you ordered`);
  const cuts = p.cuts?.length > 1 ? p.cuts : [{ what: p.what, why: p.why }];
  return told(card ? [card] : [], [
    where(lift ? 'A proposal to bring back what you left out of' : 'A proposal to leave something out of'),
    ...cuts.flatMap((c) => [
      line(lift ? 'What comes back: {1}' : 'What would be left out: {1}', c.what),
      !lift && c.why ? line('The reason: {1}', c.why) : null,
    ]),
    reach,
  ], say, card?.plain ?? p.what, cuts.flatMap((c) => [c.what, ...(!lift && c.why ? [c.why] : [])]));
}

export function mergeTold(b, cards, url, say) {
  return told(cards, [
    line('A pull request is ready for you to merge. It brings: {1}', plains(cards)),
    'Its checks passed, and nobody merges it but you',
    'Once you merge it, the board takes the work in',
    aside(`It is at ${url}`),
  ], say, cards[0]?.plain ?? null);
}

// the first item of a board with no requirement tree: whether its work is traced to what the product promises
export function traceTold(b, say) {
  return told([], [
    'The work on this board cannot be traced to what the product promises: the board has no list of promises yet',
    line('If you start one, it begins from the goal you gave the board: {1}', b.goal ?? ''),
    'Agents then write under it what the product already does, and new work enters only under a promise you agreed',
    'If this board builds no product, you can take it out instead, and it goes on as it does now',
  ], say, b.goal ?? null);
}

export function lookTold(b, c, links, say, kept) {
  return told([c], [line('A finished result waits for you to look at it: {1}', c.plain), kept ? 'It is kept apart until you have looked' : null, links.length ? `To look at it: ${links.join(' ')}` : null], say, c.plain);
}
