import { parseCards, refuseDropped } from './input.mjs';
import { siftOn, siftHomes, offText, NOT_PROOF } from './sift.mjs';
import { treeIndex, homeOf, fixedHome, homeText, homeJson, requirementsCameFrom } from './tree.mjs';
import { isMatter, matterNames } from './door.mjs';
import { Refusal, UsageError, cut, plural } from './util.mjs';

const NONE = 'nothing is recorded';
export const MATTER_PLACE = 'none, it is a matter: work that does not change the product stands outside the tree';

function noTree(ctx) {
  return new Refusal(`the requirement tree has no branches yet: a branch is an agreed requirement that hangs under none and holds at least one agreed requirement; ${NONE}`, ctx.cmd('requirements'));
}

// home <card> [<requirement>]: where a card hangs in the requirement tree, or puts it among a requirement's cards, the link it came from; home --all: the decision model places every card that has none
export function cmdHome(ctx) {
  const a = ctx.args;
  if (a.bool('all')) return homeAll(ctx);
  if (a.bool('again')) throw new UsageError('--again goes with home --all', `${ctx.m} home --all --again`);
  const b = ctx.board();
  if (!a.pos[0]) throw new UsageError('home needs a card, and the requirement to put it under', `${ctx.m} home <card> <requirement>`);
  const card = parseCards(ctx, [a.pos[0]], { what: 'card' })[0];
  if (!treeIndex(b).tops.length) throw noTree(ctx);
  if (!a.pos[1]) {
    refuseDropped(ctx, ['words'], 'putting a card under a requirement');
    const h = homeOf(b, card);
    if (ctx.json) return { card: card.no, home: homeJson(b, h) };
    ctx.out(h ? `card ${card.no}: ${homeText(b, h)}` : isMatter(card) ? `card ${card.no}: ${MATTER_PLACE}` : `card ${card.no} has no place in the tree yet: ${ctx.m} home ${card.no} <requirement>`);
    return;
  }
  const req = parseCards(ctx, [a.pos[1]], { what: 'requirement' })[0];
  if (req.kind !== 'requirement') throw new Refusal(`card ${req.no} is no requirement: a card is put under a requirement of the tree; ${NONE}`, ctx.cmd('requirements'));
  if (isMatter(card)) throw new Refusal(`${matterNames(`card ${card.no}`, [req])}; ${NONE}`, ctx.cmd(`show ${card.no}`));
  const fixed = fixedHome(b, card);
  if (fixed?.by === 'requirement') throw new Refusal(`card ${card.no} is a requirement of the tree: it is its own place; ${NONE}`, ctx.cmd(`show ${card.no}`));
  if (card.kind === 'requirement') throw new Refusal(`card ${card.no} is a requirement: one hangs under another by what it came from; ${NONE}`, ctx.cmd(`edit ${card.no} --from ${req.no}`));
  const why = unprovable(b, req);
  if (why) {
    const near = provableNear(b, req);
    throw new Refusal(`requirement ${req.no} ${why}: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; ${NONE}`,
      near.length ? `do: put it under one of ${near.map((r) => `requirement ${r.no} (${cut(r.title, 50)})`).join(', ')}: ${ctx.cmd(`home ${card.no} ${near[0].no}`)}` : ctx.cmd('requirements'));
  }
  if (card.brings && !card.brings.some((x) => x.ref === req.id)) throw new Refusal(`card ${card.no} stands under what it brings the code to: name a criterion of requirement ${req.no} to move it there; ${NONE}`, ctx.cmd(`edit ${card.no} --under ${req.no}.<n>`));
  if (fixed) {
    if (fixed.req.id === req.id) throw new Refusal(`card ${card.no} stands under requirement ${req.no} already; ${NONE}`, ctx.cmd(`show ${card.no}`));
    throw new Refusal(`card ${card.no} came from requirement ${fixed.req.no}: it stands under it already; ${NONE}`, `do: take that link back first: ${ctx.cmd(`edit ${card.no} --unfrom ${fixed.req.no}`)}`);
  }
  ctx.append([{ do: 'card.edit', card: card.id, set: { from_cards: [...new Set([...card.from_cards, req.id])] }, home: true }]);
  const nb = ctx.board();
  const h = homeOf(nb, nb.cards.get(card.id));
  if (ctx.json) return { card: card.no, home: homeJson(nb, h) };
  ctx.out(`card ${card.no}: ${homeText(nb, h)}`);
}

// why a card cannot stand under a requirement, or null when it can: only an agreed requirement of the tree with criteria of its own backs work
// laid: its first criteria come from an agreed change the card travels with, and count as its own, as they do once that change is in force
export function unprovable(b, r, { laid = false } = {}) {
  if (r.mark === 'dropped') return 'is retired: it was dropped';
  if (r.mark === 'deferred' || b.column(r) === 'parked') return 'is put away';
  if (!r.accepted) return 'is proposed, not agreed';
  if (b.prunedBy(r).length) return 'is pruned';
  if (b.requirementStage(r) === 'stale') return 'is stale';
  if (!laid && b.holdsOthers(r)) return 'only holds others: it has no criteria of its own';
  if (!laid && !r.criteria.length) return 'has no criteria of its own';
  if (!treeIndex(b).at.has(r.id)) return 'is outside the tree: no branch holds it';
  return null;
}

// up to three requirements a card could stand under, nearest first: those under the one named, then those under each requirement above it, then the tree by number
function provableNear(b, req) {
  const out = [];
  const seen = new Set();
  const take = (c) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    if (!unprovable(b, c)) out.push(c);
  };
  const below = (start) => {
    for (let level = [start]; level.length && out.length < 3;) {
      const next = [];
      for (const c of level) {
        take(c);
        next.push(...b.ledTo(c).filter((x) => x.kind === 'requirement' && !seen.has(x.id)));
      }
      level = next;
    }
  };
  below(req);
  for (const up of requirementsCameFrom(b, req)) if (out.length < 3) below(up);
  for (const c of [...treeIndex(b).at.keys()].map((id) => b.cards.get(id)).sort((x, y) => Number(x.no) - Number(y.no))) if (out.length < 3) take(c);
  return out.slice(0, 3);
}

function homeAll(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  if (a.pos.length) throw new UsageError('home --all takes no card: it places every card that has no place yet', `${ctx.m} home --all`);
  if (!siftOn(b)) throw offText(ctx);
  if (!treeIndex(b).tops.length) throw noTree(ctx);
  const again = a.bool('again');
  const placeless = [...b.cards.values()].filter((c) => c.kind !== 'requirement' && !isMatter(c) && !homeOf(b, c)).sort((x, y) => Number(x.no) - Number(y.no));
  const readBefore = placeless.filter((c) => c.home && !c.home.req);
  const todo = again ? placeless : placeless.filter((c) => !readBefore.includes(c));
  if (!todo.length) {
    const text = !placeless.length ? 'every card has a place in the tree already' : `no card to ask about: the decision model read ${plural(readBefore.length, 'card')} as fitting no branch before (home --all --again asks again)`;
    if (ctx.json) return { asked: 0, placed: 0, none: 0, unanswered: 0, left: readBefore.length, calls: 0, tokens: 0, secs: 0, halved: 0, refusedAlone: 0 };
    ctx.out(text);
    return;
  }
  const got = siftHomes(ctx, todo);
  const nb = ctx.board();
  const placed = todo.filter((c) => homeOf(nb, nb.cards.get(c.id))).length;
  const answered = new Set(got.events.flatMap((e) => Object.keys(e.answers ?? {})));
  const none = todo.filter((c) => answered.has(`c${c.no}`) && !homeOf(nb, nb.cards.get(c.id))).length;
  const unanswered = todo.length - placed - none;
  const known = got.events.filter((e) => e.tokens != null);
  const tokens = known.reduce((x, e) => x + e.tokens, 0);
  const secs = Math.round(got.events.reduce((x, e) => x + (e.secs ?? 0), 0) * 10) / 10;
  const halved = got.events.filter((e) => e.refused && e.asked > 1).length;
  const refusedAlone = got.events.filter((e) => e.refused && e.asked === 1).length;
  const failed = got.events.find((e) => e.failed && !(e.refused && e.asked > 1));
  const json = { asked: todo.length, placed, none, unanswered, left: again ? 0 : readBefore.length, calls: got.events.length, tokens: known.length ? tokens : null, secs, halved, refusedAlone };
  if (ctx.json) return json;
  ctx.out(`sifted the place in the tree of ${plural(todo.length, 'card')} with no place yet: ${placed} under a branch, ${none} fit no branch, ${unanswered} got no answer${failed ? ` (${cut(failed.failed, 120)})` : ''}`);
  ctx.out(`it took ${plural(got.events.length, 'call')}, ${known.length ? `${tokens.toLocaleString('en-US')} ${tokens === 1 ? 'token' : 'tokens'}` : 'tokens not reported'} and ${secs} s; ${NOT_PROOF}`);
  if (halved) ctx.out(`the decision model refused ${plural(halved, 'call')} for its size: ${halved === 1 ? 'it was' : 'they were'} split in halves and each half asked again`);
  if (refusedAlone) ctx.out(`the decision model refused ${plural(refusedAlone, 'card')} alone for its size: ${refusedAlone === 1 ? 'it' : 'they'} got no answer`);
  if (!again && readBefore.length) ctx.out(`${plural(readBefore.length, 'card')} left out: the decision model read them as fitting no branch before (home --all --again asks again)`);
}
