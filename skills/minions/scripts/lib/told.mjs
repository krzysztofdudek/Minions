import { plainProblem, ownerSample, readsEnglish } from './plain.mjs';
import { plural } from './util.mjs';
import { parseLabel } from './ids.mjs';

// The owner reads what waits on him without opening anything: each thing is told from the plain lines of its cards, never from titles, labels or file names.
// A card without a plain line, or a text of an agent that names a label, keeps the thing from him until the lead writes it up.
// The sentences around those lines are the tool's own English: an owner who writes in another language is told only the lines in his, and the page and the commands carry the rest as labels.
// He reads English unless neither his own words nor the lines written for him read so, and one of them holds letters English has not.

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

const line = (frame, own) => ({ frame, own });

const LATEST = 3;

const FOREIGN = /[^\P{L}a-zA-Z]/u;

function told(b, cards, sentences, say, gist, texts = []) {
  const unwritten = cards.filter((c) => !c.plain);
  const unclear = texts.filter((t) => t && plainProblem(t));
  if (unwritten.length || unclear.length) return { told: null, about: null, gist: null, unwritten, unclear };
  const sample = ownerSample(b);
  const written = (cards.length ? cards.map((c) => c.plain) : sentences.filter((x) => x && typeof x !== 'string').map((x) => x.own)).filter((x) => x && !/^https?:\/\//.test(x)).join(' ');
  const english = (sample && readsEnglish(sample)) || readsEnglish(written) || ![sample, written].some((t) => t && FOREIGN.test(t));
  const about = sentences.filter(Boolean).map((x) => (typeof x === 'string' ? (english ? x : null) : english ? x.frame : x.own)).filter((x) => x && String(x).trim()).map(end);
  return { told: english ? [...about, ...answers(say)] : about, about, gist: gist ?? null, unwritten: [], unclear: [] };
}

export function reproveTold(b, c, r, needs, say) {
  const nos = [...new Set((r.reprove.since ?? [r.reprove]).flatMap((m) => m.cards).reverse())].reverse();
  const reached = nos.map((no) => b.find('card', no)).filter(Boolean);
  const latest = reached.slice(-LATEST);
  const when = r.reprove.provenSince ? 'Since it was last proven' : 'Since it was delivered';
  const waits = needs.tick && needs.look ? 'a fresh look at it and your tick' : needs.tick ? 'your tick' : 'a fresh look at it';
  return told(b, [c, ...latest], [
    line(`A requirement you agreed was delivered, and it now has to be proven again: ${c.plain ?? ''}`, c.plain),
    !reached.length ? `${when}, a change reached it`
      : reached.length > latest.length ? line(`${when}, ${plural(reached.length, 'piece of work', 'pieces of work')} reached it; the latest ${latest.length}: ${plains(latest)}`, plains(latest))
        : line(`${when}, this work reached it: ${plains(reached)}`, plains(reached)),
    `It waits for ${waits}`,
  ], say, c.plain);
}

export function ideaTold(b, c, asks, say) {
  if (!asks) return told(b, [c], [line(`A new idea, not agreed yet: ${c.plain ?? ''}`, c.plain), 'Nobody works on it until you take it'], say, c.plain);
  const stopped = asks.filter((x) => x.kind === 'stops').flatMap((x) => x.cards.map((no) => b.find('card', no)).filter(Boolean));
  const why = asks.map((x) => {
    if (x.kind === 'stops') return line(`Work you ordered cannot be finished until it is decided: ${plains(stopped)}`, plains(stopped));
    if (x.kind === 'again') return `Agents have come back to it ${plural(x.times, 'time')}`;
    if (x.kind === 'branch') return 'The part of your requirements it falls under is set to ask you first';
    const said = x.refs.map((l) => b.findLabel(parseLabel(l))).filter(Boolean).map((e) => e.kind_ === 'question' ? e.answer?.words ?? e.answer?.text : e.words).filter(Boolean);
    return said.length ? line(`It goes against what you said: ${said.map((w) => `"${w}"`).join(', ')}`, said.map((w) => `"${w}"`).join(', ')) : 'It goes against one of your own rules';
  });
  return told(b, [c, ...stopped], [line(`A proposed requirement, not agreed yet: ${c.plain ?? ''}`, c.plain), ...why], say, c.plain);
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
    if (!card) return told(b, [], [], say, null, [ch.summary]);
    const set = ch.set ?? {};
    const parts = Object.keys(set).filter((k) => k !== 'plain' && PARTS[k]).map((k) => PARTS[k]);
    const newPlain = set.plain && set.plain !== card.plain ? set.plain : null;
    return told(b, [card], [
      line(`A change to a requirement you agreed: ${card.plain ?? ''}`, card.plain),
      newPlain ? line(`It would read: ${newPlain}`, newPlain) : null,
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
    : instead ? line(`It would say instead: ${instead}`, instead) : 'It would no longer hold';
  const quoted = said.map((w) => `"${w}"`).join(', ');
  return told(b, [], [line(`A change to ${rules.length > 1 ? 'rules' : 'a rule'} you set, with your words: ${quoted}`, quoted), how, reach, 'Until you answer, your rule holds as it is'], say, said[0] ?? null, [...rules.filter((d) => !d.words).map((d) => d.text), instead]);
}

export function pruneTold(b, p, t, say, lift = false) {
  const card = p.on ? b.cards.get(p.on) : null;
  const where = card ? `a requirement you agreed: ${card.plain ?? ''}` : 'the work you ordered';
  const reach = reachOf(t);
  return told(b, card ? [card] : [], [
    line(lift ? `A proposal to bring back what you left out of ${where}` : `A proposal to leave something out of ${where}`, card?.plain),
    line(lift ? `What comes back: ${p.what}` : `What would be left out: ${p.what}`, p.what),
    !lift && p.why ? line(`The reason: ${p.why}`, p.why) : null,
    reach,
  ], say, card?.plain ?? p.what, [p.what, ...(!lift && p.why ? [p.why] : [])]);
}

export function mergeTold(b, cards, url, say) {
  return told(b, cards, [
    line(`A pull request is ready for you to merge. It brings: ${plains(cards)}`, plains(cards)),
    'Its checks passed, and nobody merges it but you',
    'Once you merge it, the board takes the work in',
    line(`It is at ${url}`, url),
  ], say, cards[0]?.plain ?? null);
}

export function lookTold(b, c, links, say) {
  return told(b, [c], [line(`A finished result waits for you to look at it: ${c.plain ?? ''}`, c.plain), 'It is kept apart until you have looked', links.length ? line(`To look at it: ${links.join(' ')}`, links.join(' ')) : null], say, c.plain);
}
