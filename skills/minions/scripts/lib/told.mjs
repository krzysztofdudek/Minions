import { plainProblem } from './plain.mjs';
import { plural } from './util.mjs';
import { parseLabel } from './ids.mjs';

// The owner reads what waits on him without opening anything: each thing is told from the plain lines of its cards, never from titles, labels or file names.
// A card without a plain line, or a text of an agent that names a label, keeps the thing from him until the lead writes it up.

const end = (s) => (/[.!?…]["”»]?$|https?:\/\/\S+$/.test(String(s ?? '').trim()) ? String(s).trim() : `${String(s ?? '').trim()}.`);

function plains(cards) {
  return cards.filter((c) => c.plain).map((c) => end(c.plain)).join(' ');
}

function answers(say) {
  return say.map((x) => {
    const word = x.said.slice(x.said.indexOf(': ') + 2);
    return `If you say "${word}", ${end(x.means)}`;
  });
}

const LATEST = 3;

function told(cards, sentences, say, gist, texts = []) {
  const unwritten = cards.filter((c) => !c.plain);
  const unclear = texts.filter((t) => t && plainProblem(t));
  if (unwritten.length || unclear.length) return { told: null, about: null, gist: null, unwritten, unclear };
  const about = sentences.filter(Boolean).map(end);
  return { told: [...about, ...answers(say)], about, gist: gist ?? null, unwritten: [], unclear: [] };
}

export function reproveTold(b, c, r, needs, say) {
  const nos = [...new Set((r.reprove.since ?? [r.reprove]).flatMap((m) => m.cards).reverse())].reverse();
  const reached = nos.map((no) => b.find('card', no)).filter(Boolean);
  const latest = reached.slice(-LATEST);
  const when = r.reprove.provenSince ? 'Since it was last proven' : 'Since it was delivered';
  const waits = needs.tick && needs.look ? 'a fresh look at it and your tick' : needs.tick ? 'your tick' : 'a fresh look at it';
  return told([c, ...latest], [
    `A requirement you agreed was delivered, and it now has to be proven again: ${c.plain ?? ''}`,
    !reached.length ? `${when}, a change reached it`
      : reached.length > latest.length ? `${when}, ${plural(reached.length, 'piece of work', 'pieces of work')} reached it; the latest ${latest.length}: ${plains(latest)}`
        : `${when}, this work reached it: ${plains(reached)}`,
    `It waits for ${waits}`,
  ], say, c.plain);
}

export function ideaTold(b, c, asks, say) {
  if (!asks) return told([c], [`A new idea, not agreed yet: ${c.plain ?? ''}`, 'Nobody works on it until you take it'], say, c.plain);
  const stopped = asks.filter((x) => x.kind === 'stops').flatMap((x) => x.cards.map((no) => b.find('card', no)).filter(Boolean));
  const why = asks.map((x) => {
    if (x.kind === 'stops') return `Work you ordered cannot be finished until it is decided: ${plains(stopped)}`;
    if (x.kind === 'again') return `Agents have come back to it ${plural(x.times, 'time')}`;
    if (x.kind === 'branch') return 'The part of your requirements it falls under is set to ask you first';
    const said = x.refs.map((l) => b.findLabel(parseLabel(l))).filter(Boolean).map((e) => e.kind_ === 'question' ? e.answer?.words ?? e.answer?.text : e.words).filter(Boolean);
    return said.length ? `It goes against what you said: ${said.map((w) => `"${w}"`).join(', ')}` : 'It goes against one of your own rules';
  });
  return told([c, ...stopped], [`A proposed requirement, not agreed yet: ${c.plain ?? ''}`, ...why], say, c.plain);
}

const PARTS = { title: 'its name', criteria: 'what proves it', doc: 'its document', why: 'its reasons' };

function reachOf(t) {
  const parts = [t.requirements.length ? plural(t.requirements.length, 'requirement') : null, t.inWork.length ? plural(t.inWork.length, 'piece of work in progress', 'pieces of work in progress') : null].filter(Boolean);
  return parts.length ? `It reaches ${parts.join(' and ')}` : null;
}

export function changeTold(b, ch, t, say) {
  const reach = reachOf(t);
  if (ch.what === 'edit') {
    const card = b.cards.get(ch.on);
    if (!card) return told([], [], say, null, [ch.summary]);
    const set = ch.set ?? {};
    const parts = Object.keys(set).filter((k) => k !== 'plain' && PARTS[k]).map((k) => PARTS[k]);
    const newPlain = set.plain && set.plain !== card.plain ? set.plain : null;
    return told([card], [
      `A change to a requirement you agreed: ${card.plain ?? ''}`,
      newPlain ? `It would read: ${newPlain}` : null,
      parts.length ? `It changes ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}` : null,
      reach,
      'Until you answer, what you agreed holds',
    ], say, card.plain, newPlain ? [newPlain] : []);
  }
  if (ch.what === 'lift') {
    const p = b.prunings.get(ch.on);
    return pruneTold(b, p ?? { what: '', on: null }, t, say, true);
  }
  const rules = (ch.rules ?? []).map((id) => b.decisions.get(id)).filter(Boolean);
  const [verb, ...pos] = ch.argv ?? [];
  const said = rules.map((d) => d.words ?? d.text);
  const instead = verb === 'decide' ? pos.join(' ').trim() : verb === 'overturn' ? pos.slice(1).join(' ').trim() : '';
  const how = verb === 'narrow' ? (ch.argv.includes('--back') ? 'It would reach again everything it reached before it was narrowed' : 'It would reach less of the work than it does now')
    : instead ? `It would say instead: ${instead}` : 'It would no longer hold';
  return told([], [`A change to ${rules.length > 1 ? 'rules' : 'a rule'} you set, with your words: ${said.map((w) => `"${w}"`).join(', ')}`, how, reach, 'Until you answer, your rule holds as it is'], say, said[0] ?? null, [...rules.filter((d) => !d.words).map((d) => d.text), instead]);
}

export function pruneTold(b, p, t, say, lift = false) {
  const card = p.on ? b.cards.get(p.on) : null;
  const where = card ? `a requirement you agreed: ${card.plain ?? ''}` : 'the work you ordered';
  const reach = reachOf(t);
  return told(card ? [card] : [], [
    lift ? `A proposal to bring back what you left out of ${where}` : `A proposal to leave something out of ${where}`,
    lift ? `What comes back: ${p.what}` : `What would be left out: ${p.what}`,
    !lift && p.why ? `The reason: ${p.why}` : null,
    reach,
  ], say, card?.plain ?? p.what, [p.what, ...(!lift && p.why ? [p.why] : [])]);
}

export function mergeTold(b, cards, url, say) {
  return told(cards, [
    `A pull request is ready for you to merge. It brings: ${plains(cards)}`,
    'Its checks passed, and nobody merges it but you',
    'Once you merge it, the board takes the work in',
    `It is at ${url}`,
  ], say, cards[0]?.plain ?? null);
}

export function lookTold(b, c, links, say) {
  return told([c], [`A finished result waits for you to look at it: ${c.plain ?? ''}`, 'It is kept apart until you have looked', links.length ? `To look at it: ${links.join(' ')}` : null], say, c.plain);
}
