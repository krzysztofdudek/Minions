import { brokenBy } from './proofs.mjs';
import { notRunOf } from './runs.mjs';
import { unprovable } from './tree.mjs';
import { fileCards } from './cmd-board.mjs';
import { changedSinceAgreed } from './state.mjs';
import { plural, Refusal } from './util.mjs';

// What the engine orders by itself: a card for each criterion of an agreed leaf under its tags that the target does not meet and no unfinished card names.

const MOST_CRITERIA = 2;

function requirementsAbove(b, req, seen = new Set()) {
  if (seen.has(req.id)) return [];
  seen.add(req.id);
  return [req, ...b.requirementsOf(req).flatMap((c) => requirementsAbove(b, c, seen))];
}

const onTheList = (b, req) => b.engineTagsOf(requirementsAbove(b, req)).length > 0;

// a criterion an agreed change on its way rewords or removes is not built to the text it is leaving
function leaving(b, req, c) {
  return b.onItsWay(req).some((w) => w.agreed && (w.part.what === 'retire' || (w.part.set?.criteria && !w.part.set.criteria.some((x) => x.text === c.text && x.by === c.by && (x.check ?? null) === (c.check ?? null)))));
}

// a test nobody has heard of yet, since no run of its check could look, says nothing of the work
function said(b, item) {
  if (item.untested) return true;
  if (item.named?.run) return true;
  return (item.tests ?? []).some((p) => b.runsOfProbe(p.id).some((r) => r.state === 'done' && !r.dirty && !notRunOf(r) && b.onTarget(r)));
}

function namedByUnfinished(b) {
  const out = new Set();
  for (const card of b.cards.values()) {
    if (card.kind === 'requirement' || card.mark === 'dropped' || b.isDone(card)) continue;
    for (const x of card.brings ?? []) for (const p of x.points) if (p.n != null) out.add(`${x.ref}.${p.n}`);
    if (card.kind === 'defect') for (const at of brokenBy(b, card)) out.add(`${at.req.id}.${at.index + 1}`);
    card.criteria.forEach((_, i) => {
      const at = b.leafAt(card, i);
      if (at) out.add(`${at.req.id}.${at.index + 1}`);
    });
  }
  return out;
}

export function cardsToOpen(b) {
  const leaves = [...b.cards.values()].filter((r) => r.kind === 'requirement' && !unprovable(b, r) && !changedSinceAgreed(r) && !b.holdsNoText(r) && onTheList(b, r)).sort((x, y) => Number(x.no) - Number(y.no));
  if (!leaves.length) return [];
  const taken = namedByUnfinished(b);
  return leaves.flatMap((req) => {
    const met = b.criteriaMet(req);
    const items = b.ownProof(req).items;
    const open = req.criteria.map((c, i) => ({ c, i })).filter(({ c, i }) => !met[i].met && !taken.has(`${req.id}.${i + 1}`) && said(b, items[i]) && !leaving(b, req, c)).map(({ i }) => i + 1);
    const out = [];
    for (let at = 0; at < open.length; at += MOST_CRITERIA) out.push({ req, criteria: open.slice(at, at + MOST_CRITERIA) });
    return out;
  });
}

const specOf = (b) => ({ req, criteria }) => ({
  brings: [{ ref: req.id, criteria }], kind: 'task', under: { agreed: true }, cut: true, criteria: [],
  tags: b.filedTagsOf(requirementsAbove(b, req)), after: [], caused_by: [], repo: req.repo ?? undefined,
});

// one leaf the tool refuses keeps no other leaf from its card
export function openCards(ctx) {
  const b = ctx.board();
  const away = new Map();
  const leaves = new Map();
  for (const spec of cardsToOpen(b)) {
    const { req } = spec;
    const to = ctx.noCheckout(req.repo) ? away : leaves;
    const key = to === away ? req.repo : req;
    (to.get(key) ?? to.set(key, []).get(key)).push(spec);
  }
  const refused = [...away].map(([repo, specs]) => {
    const nos = [...new Set(specs.map((x) => x.req.no))];
    return `no checkout of ${repo} here: no card is opened for requirement${nos.length > 1 ? 's' : ''} ${nos.join(' ')} (${ctx.cmd(`repo add ${repo} <its folder>`)})`;
  });
  const cards = [];
  for (const [req, specs] of leaves) {
    try {
      cards.push(...fileCards(ctx, specs.map(specOf(b)), { silent: true, titleLine: true }).map((r) => r.card).filter((c) => c.mark !== 'dropped'));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      refused.push(`no card is opened for requirement ${req.no}: ${e.message}`);
    }
  }
  const opened = cards.length ? `${plural(cards.length, 'card')} opened for criteria the target does not meet: ${cards.map((c) => c.no).join(' ')}` : null;
  return { opened, refused };
}
