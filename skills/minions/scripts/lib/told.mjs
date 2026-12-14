import { plainProblem, ownerSample, readsEnglish } from './plain.mjs';
import { plural } from './util.mjs';
import { parseLabel } from './ids.mjs';
import { changeParts, changeCards, meetsOf, partOn } from './state.mjs';

// The owner reads what waits on him without opening anything: each thing is told from the plain lines of its cards, never from titles, labels or file names.
// A card without a plain line, or a text of an agent that names a label, keeps the thing from him until the lead writes it up.
// Every sentence is the tool's own: in English, with the lines written for him, counts and addresses put in. An owner who writes in another language is told each
// sentence as the board's phrase for it, written once in his language by whoever leads the board: until a sentence has one, the thing is held back from him, and told in English once it has waited too long.
// He reads English unless neither his own words nor the lines written for him read so, and one of them holds letters English has not.

const end = (s) => (/[.!?…]["”»]?$|https?:\/\/\S+$/.test(String(s ?? '').trim()) ? String(s).trim() : `${String(s ?? '').trim()}.`);

function plains(cards) {
  return cards.filter((c) => c.plain).map((c) => end(c.plain)).join(' ');
}

// en: the sentence in English; key: the same with {1}, {2}… where the values go, the sentence a phrase is written for; values: what goes there
const said = (en, key = en, values = []) => ({ en, key, values });
const line = (frame, own) => ({ ...said(frame.replace('{1}', () => own ?? ''), frame, [own ?? '']), own: own ?? '' });
const ownOf = (x) => x.own ?? '';

export const fillPhrase = (text, values) => text.replace(/\{(\d+)\}/g, (all, i) => (values[Number(i) - 1] ?? all));
export const slotsOf = (text) => [...new Set(String(text).match(/\{\d+\}/g) ?? [])].sort();

function answers(say) {
  return say.map((x) => {
    const word = x.said.slice(x.said.indexOf(': ') + 2);
    // the value is the reply word alone: a placeholder after it (<what is wrong>) is English and must not reach a phrase in his language
    const reply = word.replace(/ <[^<>]*>$/, '');
    return said(`If you say "${word}", ${end(x.means)}`, `If you say "{1}", ${end(x.means)}`, [reply]);
  });
}

const LATEST = 3;

const FOREIGN = /[^\P{L}a-zA-Z]/u;

export function readsEnglishHere(b, written) {
  const sample = ownerSample(b);
  return (sample && readsEnglish(sample)) || readsEnglish(written) || ![sample, written].some((t) => t && FOREIGN.test(t));
}

function told(b, cards, sentences, say, gist, texts = []) {
  const unwritten = cards.filter((c) => !c.plain);
  const unclear = texts.filter((t) => t && plainProblem(t));
  if (unwritten.length || unclear.length) return { told: null, about: null, gist: null, unwritten, unclear };
  const parts = sentences.filter(Boolean).map((x) => (typeof x === 'string' ? said(x) : x)).filter((x) => x.en.trim());
  const written = (cards.length ? cards.map((c) => c.plain) : parts.map(ownOf)).filter((x) => x && !/^https?:\/\//.test(x)).join(' ');
  const english = { told: [...parts.map((x) => end(x.en)), ...answers(say).map((x) => x.en)], about: parts.map((x) => end(x.en)), gist: gist ?? null, unwritten: [], unclear: [] };
  if (readsEnglishHere(b, written)) return english;
  const all = [...parts, ...answers(say)];
  const unphrased = [...new Set(all.filter((x) => !b.phrases.has(x.key)).map((x) => x.key))];
  if (unphrased.length) return { told: null, about: null, gist: null, unwritten: [], unclear: [], unphrased, english };
  const his = (x) => end(fillPhrase(b.phrases.get(x.key).text, x.values));
  return { told: all.map(his), about: parts.map(his), gist: gist ?? null, unwritten: [], unclear: [] };
}

export function reproveTold(b, c, r, needs, say) {
  const nos = [...new Set((r.reprove.since ?? [r.reprove]).flatMap((m) => m.cards).reverse())].reverse();
  const reached = nos.map((no) => b.find('card', no)).filter(Boolean);
  const latest = reached.slice(-LATEST);
  const when = r.reprove.provenSince ? 'Since it was last proven' : 'Since it was delivered';
  const waits = needs.tick && needs.look ? 'a fresh look at it and your tick' : needs.tick ? 'your tick' : 'a fresh look at it';
  const many = reached.length > latest.length;
  return told(b, [c, ...latest], [
    line('A requirement you agreed was delivered, and it now has to be proven again: {1}', c.plain),
    !reached.length ? `${when}, a change reached it`
      : many ? { ...said(`${when}, ${plural(reached.length, 'piece of work', 'pieces of work')} reached it; the latest ${latest.length}: ${plains(latest)}`, `${when}, {1} pieces of work reached it; the latest {2}: {3}`, [String(reached.length), String(latest.length), plains(latest)]), own: plains(latest) }
        : line(`${when}, this work reached it: {1}`, plains(reached)),
    `It waits for ${waits}`,
  ], say, c.plain);
}

export function ideaTold(b, c, asks, say) {
  if (!asks) return told(b, [c], [line('A new idea, not agreed yet: {1}', c.plain), 'Nobody works on it until you take it'], say, c.plain);
  const stopped = asks.filter((x) => x.kind === 'stops').flatMap((x) => x.cards.map((no) => b.find('card', no)).filter(Boolean));
  const why = asks.map((x) => {
    if (x.kind === 'stops') return line('Work you ordered cannot be finished until it is decided: {1}', plains(stopped));
    if (x.kind === 'again') return said(`Agents have come back to it ${plural(x.times, 'time')}`, 'Agents have come back to it {1} time(s)', [String(x.times)]);
    if (x.kind === 'branch') return 'The part of your requirements it falls under is set to ask you first';
    const words = x.refs.map((l) => b.findLabel(parseLabel(l))).filter(Boolean).map((e) => e.kind_ === 'question' ? e.answer?.words ?? e.answer?.text : e.words).filter(Boolean);
    return words.length ? line('It goes against what you said: {1}', words.map((w) => `"${w}"`).join(', ')) : 'It goes against one of your own rules';
  });
  return told(b, [c, ...stopped], [line('A proposed requirement, not agreed yet: {1}', c.plain), ...why], say, c.plain);
}

export function unbackedIdeaTold(b, c, say) {
  return told(b, [c], [line('A new idea, not agreed yet: {1}', c.plain)], say, c.plain);
}

const PARTS = { title: 'its name', criteria: 'what proves it', doc: 'its document', why: 'its reasons' };

function reachOf(t) {
  const r = t.requirements.length;
  const w = t.inWork.length;
  const req = plural(r, 'requirement');
  const work = plural(w, 'piece of work in progress', 'pieces of work in progress');
  if (r && w) return said(`It reaches ${req} and ${work}`, 'It reaches {1} requirement(s) and {2} piece(s) of work in progress', [String(r), String(w)]);
  if (r) return said(`It reaches ${req}`, 'It reaches {1} requirement(s)', [String(r)]);
  if (w) return said(`It reaches ${work}`, 'It reaches {1} piece(s) of work in progress', [String(w)]);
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
    rules: parts.filter((p) => p.what === 'rule' || p.what === 'narrow').length,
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
  return out.filter((x, i) => out.findIndex((y) => (y.en ?? y) === (x.en ?? x)) === i);
}

function travelLines(x) {
  return [
    x.promises || x.rules ? said(`It also changes ${plural(x.promises, 'other promise')} and ${plural(x.rules, 'rule')} of yours`, 'It also changes {1} other promise(s) and {2} rule(s) of yours', [String(x.promises), String(x.rules)]) : null,
    ...x.holders.map((c) => line('It starts a new part of your requirements near the top, which only your words agree: {1}', c.plain)),
    x.cards.length ? line('The work that builds it: {1}', plains(x.cards)) : null,
    'It comes into force once all of that work has landed',
  ];
}

export function changeTold(b, ch, t, say) {
  const reach = reachOf(t);
  const x = changeReach(b, ch);
  if (ch.what === 'new') {
    const card = b.cards.get(ch.on);
    if (!card) return told(b, [], [], say, null, [ch.summary]);
    return told(b, [card, ...x.holders.filter((c) => c.id !== card.id), ...x.cards], [
      line('A new promise, not agreed yet: {1}', card.plain),
      'Nothing promises this today',
      ...travelLines(x),
    ], say, card.plain);
  }
  if (ch.what === 'edit') {
    const card = b.cards.get(ch.on);
    if (!card) return told(b, [], [], say, null, [ch.summary]);
    const set = ch.set ?? {};
    const parts = Object.keys(set).filter((k) => k !== 'plain' && PARTS[k]).map((k) => PARTS[k]);
    const newPlain = set.plain && set.plain !== card.plain ? set.plain : null;
    return told(b, [card, ...x.holders, ...x.cards], [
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
  const [verb, ...pos] = ch.argv ?? [];
  const words = rules.map((d) => d.words ?? d.text);
  const instead = verb === 'decide' ? pos.join(' ').trim() : verb === 'overturn' ? pos.slice(1).join(' ').trim() : '';
  const how = verb === 'narrow' ? (ch.argv.includes('--back') ? 'It would reach again everything it reached before it was narrowed' : 'It would reach less of the work than it does now')
    : instead ? line('It would say instead: {1}', instead) : 'It would no longer hold';
  const quoted = words.map((w) => `"${w}"`).join(', ');
  return told(b, [], [line(`A change to ${rules.length > 1 ? 'rules' : 'a rule'} you set, with your words: {1}`, quoted), how, reach, 'Until you answer, your rule holds as it is'], say, words[0] ?? null, [...rules.filter((d) => !d.words).map((d) => d.text), instead]);
}

export function pruneTold(b, p, t, say, lift = false) {
  const card = p.on ? b.cards.get(p.on) : null;
  const reach = reachOf(t);
  const where = (frame) => (card ? line(`${frame} a requirement you agreed: {1}`, card.plain) : `${frame} the work you ordered`);
  const cuts = p.cuts?.length > 1 ? p.cuts : [{ what: p.what, why: p.why }];
  return told(b, card ? [card] : [], [
    where(lift ? 'A proposal to bring back what you left out of' : 'A proposal to leave something out of'),
    ...cuts.flatMap((c) => [
      line(lift ? 'What comes back: {1}' : 'What would be left out: {1}', c.what),
      !lift && c.why ? line('The reason: {1}', c.why) : null,
    ]),
    reach,
  ], say, card?.plain ?? p.what, cuts.flatMap((c) => [c.what, ...(!lift && c.why ? [c.why] : [])]));
}

export function mergeTold(b, cards, url, say) {
  return told(b, cards, [
    line('A pull request is ready for you to merge. It brings: {1}', plains(cards)),
    'Its checks passed, and nobody merges it but you',
    'Once you merge it, the board takes the work in',
    said(`It is at ${url}`, 'It is at {1}', [url]),
  ], say, cards[0]?.plain ?? null);
}

// the first item of a board with no requirement tree: whether its work is traced to what the product promises
export function traceTold(b, say) {
  return told(b, [], [
    'The work on this board cannot be traced to what the product promises: the board has no list of promises yet',
    line('If you start one, it begins from the goal you gave the board: {1}', b.goal ?? ''),
    'Agents then write under it what the product already does, and new work enters only under a promise you agreed',
    'If this board builds no product, you can take it out instead, and it goes on as it does now',
  ], say, b.goal ?? null);
}

export function lookTold(b, c, links, say) {
  return told(b, [c], [line('A finished result waits for you to look at it: {1}', c.plain), 'It is kept apart until you have looked', links.length ? said(`To look at it: ${links.join(' ')}`, 'To look at it: {1}', [links.join(' ')]) : null], say, c.plain);
}
