import fs from 'node:fs';
import { head } from './git.mjs';

const listed = (list) => JSON.stringify((list ?? []).map((c) => [c.text, c.by ?? null, c.check ?? null]));

// its worker was sent with the criteria as they read then, and only a batch sent back reaches it
export function criteriaBack(ctx, card, criteria, { named = false } = {}) {
  const b = ctx.board();
  if (!criteria || !b.inOpenBatch(card)) return null;
  if (listed(criteria) === listed(card.criteria)) return null;
  const x = b.batchOf(card);
  const at = (x.worktree && fs.existsSync(x.worktree) ? head(x.worktree) : null) ?? x.tip;
  const who = ctx.isOwner ? 'the owner' : ctx.who.by;
  return {
    event: { do: 'batch.fail', batch: x.id, kind: 'criteria', card: card.id, was: card.criteria, detail: `${who} changed ${named ? `the text of a requirement card ${card.no} names, and with it ` : ''}the criteria of card ${card.no} after B${x.no} was sent to its worker`, commit: at ?? undefined },
    line: `B${x.no} carries card ${card.no}: back to its worker, whose next report answers the criteria as they read now`,
  };
}

// what each card of an open batch reads from the requirements it names, taken before a write
export function namedCriteria(b) {
  const read = new Map();
  for (const id of b.bringing) if (b.inOpenBatch(b.cards.get(id))) read.set(id, [...b.cards.get(id).criteria]);
  return read;
}

// the send-backs for the cards that read otherwise after a write; a card the write itself sent back is left out
export function namedBacks(ctx, read, written) {
  const told = new Set(written.filter((e) => e.do === 'batch.fail' && e.kind === 'criteria').map((e) => e.card));
  const b = ctx.board();
  return [...read].filter(([id]) => !told.has(id))
    .map(([id, criteria]) => criteriaBack(ctx, { ...b.cards.get(id), criteria }, b.cards.get(id).criteria, { named: true }))
    .filter(Boolean);
}
