import { isProposal } from './state.mjs';
import { cut, plural } from './util.mjs';
import { parseLabel } from './ids.mjs';

const loose = (t) => String(t ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const proposes = (f) => !!(f.beyond || f.argues);

// a proposal hangs under what it argues with, else under the requirement it names, else under the requirements of the work it was found in
export function branchOf(b, f, cards) {
  const argued = f.argues ? b.entity(f.argues.ref) : null;
  if (argued?.kind_ === 'card') return [argued.id];
  if (f.requirement) return [f.requirement.id ?? f.requirement];
  return [...new Set(cards.flatMap((c) => b.requirementsOf(c).map((r) => r.id)))];
}

export function sameProposal(b, title) {
  const t = loose(title);
  const open = (c) => isProposal(c) || (!c.accepted && (c.beyond || !!c.argues));
  return t ? [...b.cards.values()].find((c) => open(c) && !c.mark && loose(c.title) === t) ?? null : null;
}

// the tags a finding that is no proposal takes in with the owner's yes: the series and engine tags of the work it was found in, which a rule that lets it in gives it at once
export function findingWorkTags(b, card) {
  const src = card.finding && !card.beyond && !card.argues && card.from ? b.entity(card.from) : null;
  const work = src?.kind_ === 'review' ? b.cardsOf(b.reviewScope(src)) : src?.kind_ === 'batch' ? b.cardsOf(src.cards) : [];
  const have = b.seriesTags();
  return b.inheritedTagsOf(work).filter((t) => have.includes(t) && !b.tagInClosedBranch(t) && !card.tags.includes(t));
}

export function proposalTarget(b, card) {
  return isProposal(card) && !card.mark;
}

function whereText(b, card) {
  const under = b.cardsOf(card.from_cards);
  if (under.length) return under.map((c) => `${c.kind === 'requirement' ? 'requirement' : 'card'} ${c.no} (${plural(b.proposalsUnder(c).length, 'proposal')} there)`).join(', ');
  const tag = card.tags[0];
  return tag ? `the tag ${tag} (${plural(b.proposalsInTag(tag).length, 'proposal')} there)` : 'the top of the tree';
}

export function proposalLines(b, card, { again = false, hang = null } = {}) {
  const outside = hang && b.requirementParent(card)?.kind !== 'requirement';
  const lines = [again
    ? `${cut(card.title, 60)}: it came back, added to proposal ${card.no} (${plural(1 + (card.findings ?? []).length, 'time')})`
    : outside
      ? `${card.no} proposed as a requirement outside the tree${card.tags.length ? `, in the tag ${card.tags[0]}` : ''}: no work and no question by itself; the session that leads the board hangs it under the requirement it belongs to with ${hang}`
      : `${card.no} proposed as a requirement under ${whereText(b, card)}: no work and no question by itself`];
  const asks = b.proposalAsks(card);
  if (asks.length) lines.push(`proposal ${card.no} goes to the owner, since ${asks.map((a) => a.text).join(', and ')}`);
  if (card.finding) lines.push(`proposal ${card.no} waits on the list of findings the owner reads at the release`);
  return lines;
}

// "pruned": "X<n>" says the finding falls under a pruning the brief listed
export function prunedOf(b, raw) {
  if (raw.pruned == null) return {};
  const p = parseLabel(String(raw.pruned));
  const x = p?.kind === 'pruning' ? b.findLabel(p) : null;
  if (!x) return { problem: `"pruned" names the pruning it falls under, X<n>, got ${JSON.stringify(raw.pruned)}` };
  if (!b.pruningInForce(x)) return { problem: `X${x.no} is not in force: leave "pruned" out` };
  return { pruning: x };
}

// the pruning a finding falls under: the one it names, else, for a proposal, the nearest branch pruning in force over the branch it would hang on; a situation pruning closes only what names it
export function pruningOf(b, f, { cards, tags }) {
  if (f.pruned) return b.prunings.get(f.pruned.id ?? f.pruned) ?? null;
  if (!proposes(f)) return null;
  const to = f.addsTo ? b.cards.get(f.addsTo.id ?? f.addsTo) : null;
  if (to && isProposal(to)) return b.pruningsOver({ cards: [to], tags: [], branch: true })[0] ?? null;
  return b.pruningsOver({ cards, tags, branch: true })[0] ?? null;
}

export function knockEvent(b, p, f, from) {
  const to = f.addsTo ? b.cards.get(f.addsTo.id ?? f.addsTo) : null;
  return {
    do: 'prune.knock', pruning: p.id, title: f.title, plain: f.plain ?? undefined, why: f.why ?? undefined, kind: f.kind ?? undefined, from,
    card: to && isProposal(to) && !to.mark ? to.id : undefined, breaks: f.breaks ?? undefined, beyond: f.beyond || undefined, argues: f.argues ?? undefined, named: f.pruned ? true : undefined,
  };
}

export function knockLine(b, f, id) {
  const p = b.prunings.get(id);
  return `"${cut(f.title, 60)}" falls under X${p.no} (${cut(p.what, 60)}): closed there, no card and no question · X${p.no} knocked on ${plural(p.knocks.length, 'time')}`;
}
