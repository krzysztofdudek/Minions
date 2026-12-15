import { homeOf } from './tree.mjs';
import { unprovable } from './homes.mjs';
import { alreadyDecided } from './sift.mjs';

const FINISHED = ['done', 'delivered', 'dropped'];

const standsUnderAgreed = (b, c) => {
  if (c.kind === 'requirement' || !c.accepted) return false;
  const h = homeOf(b, c);
  return !!h && !unprovable(b, h.req);
};

// a card whose worker stopped twice, a batch that came back after its last takeover, or a call that no lead decides (the engine asks it of the owner) cannot move without the owner's answer, whatever home its cards have
const waitsOnOwner = (b, q, open) => open.some((c) => !!b.stopHold(c))
  || b.openBatches().some((x) => x.takeovers.length >= b.config.get('takeovers') && x.active.some((id) => q.blocks.includes(id)))
  || (!!q.lead && b.originOf(q).by === 'engine');

// a question to the lead about cards that are all finished asks about nothing any more
function leadQuestionDone(b, q) {
  const cards = b.heldAll(q);
  return cards.length > 0 && cards.every((c) => FINISHED.includes(b.column(c)) || !!c.landed);
}

export function withdrawalFor(b, q) {
  if (q.to === 'lead') return leadQuestionDone(b, q) ? { why: `every card it holds (${b.heldAll(q).map((c) => c.no).join(' ')}) is done, dropped or landed` } : null;
  if (q.to !== 'owner') return null;
  const open = b.heldAll(q).filter((c) => !FINISHED.includes(b.column(c)));
  if (!open.length) return null;
  if (open.every((c) => standsUnderAgreed(b, c)) && !waitsOnOwner(b, q, open)) return { why: `every card it holds (${open.map((c) => c.no).join(' ')}) stands under an agreed requirement` };
  const decided = alreadyDecided(b, q);
  return decided ? { why: decided } : null;
}
