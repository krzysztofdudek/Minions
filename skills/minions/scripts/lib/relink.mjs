import { cut } from './util.mjs';

// the texts of a card that may point to a requirement by its title, and the ones of them its agreed text holds
export const RELINKED = ['doc', 'plain', 'why'];
export const AGREED_RELINKED = ['doc', 'plain'];

export function fileStem(no, title) {
  const t = String(title).replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${no} ${cut(t, 80).replace(/…$/, '').replace(/[ .]+$/, '')}`;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const spaces = (s) => s.replace(/ /g, '%20');

function forms(no, title) {
  const raw = `${no} ${title}`;
  const stem = fileStem(no, title);
  return [raw, stem, spaces(raw), spaces(stem), encodeURIComponent(raw), encodeURIComponent(stem)];
}

function decoded(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function targetIs(target, stem) {
  const t = decoded(target.replace(/^<|>$/g, '').replace(/#.*$/, '')).split('/').at(-1);
  return t === stem || t === `${stem}.md`;
}

// a requirement is named by its title as "<no> <title>" or as the name of its exported file, written plain or as a link's address; the text of a link to that file may be the bare title
export function relinkText(text, { no, was, title }) {
  if (typeof text !== 'string' || !text || was === title) return text;
  const olds = forms(no, was);
  const news = forms(no, title);
  const swap = new Map();
  olds.forEach((o, i) => { if (!swap.has(o)) swap.set(o, news[i]); });
  const keys = [...swap.keys()].sort((x, y) => y.length - x.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}%])(?:${keys.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const stem = fileStem(no, title);
  return text
    .replace(re, (m) => swap.get(m))
    .replace(new RegExp(`\\[${esc(was)}\\]\\(([^)\\n]*)\\)`, 'gu'), (m, target) => (targetIs(target, stem) ? `[${title}](${target})` : m));
}

// the edits that make every card naming a requirement by its old title name it by the new one: they keep the state of what they touch, so no change waits for the owner
export function followEdits(b, req, was) {
  if (req.kind !== 'requirement' || was === req.title) return [];
  const follows = { card: req.id, no: req.no, was, title: req.title };
  const swap = (t) => relinkText(t, follows);
  const out = [];
  for (const c of b.cards.values()) {
    if (c.mark === 'dropped') continue;
    const set = {};
    if (!c.brings) for (const k of RELINKED) if (c[k] && swap(c[k]) !== c[k]) set[k] = swap(c[k]);
    const agreed = !!c.agreed?.parts && AGREED_RELINKED.some((k) => c.agreed.parts[k] && swap(c.agreed.parts[k]) !== c.agreed.parts[k]);
    const waiting = b.pendingChanges(c.id).some((ch) => ch.set && RELINKED.some((k) => typeof ch.set[k] === 'string' && swap(ch.set[k]) !== ch.set[k]));
    if (Object.keys(set).length || agreed || waiting) out.push({ do: 'card.edit', card: c.id, set, follows });
  }
  return out;
}

export function followLine(b, events, req) {
  const nos = events.map((e) => b.cards.get(e.card)?.no).filter((n) => n != null).sort((x, y) => x - y);
  if (!nos.length) return null;
  const one = nos.length === 1;
  return `${one ? 'the card that names' : `the ${nos.length} cards that name`} requirement ${req.no} by its title ${one ? 'names' : 'name'} it by the new one, and ${one ? 'stays as agreed as it was' : 'stay as agreed as they were'}: ${nos.join(' ')}`;
}
