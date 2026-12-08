import { isProposal } from './state.mjs';
import { cut, plural } from './util.mjs';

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
  return t ? [...b.cards.values()].find((c) => isProposal(c) && !c.mark && loose(c.title) === t) ?? null : null;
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

export function proposalLines(b, card, { again = false } = {}) {
  const lines = [again
    ? `${cut(card.title, 60)}: it came back, added to proposal ${card.no} (${plural(1 + (card.findings ?? []).length, 'time')})`
    : `${card.no} proposed as a requirement under ${whereText(b, card)}: no work and no question by itself`];
  const asks = b.proposalAsks(card);
  if (asks.length) lines.push(`proposal ${card.no} goes to the owner, since ${asks.map((a) => a.text).join(', and ')}`);
  return lines;
}
