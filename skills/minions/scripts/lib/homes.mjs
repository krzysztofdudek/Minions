import { parseCards } from './input.mjs';
import { siftOn, siftHomes, offText, NOT_PROOF } from './sift.mjs';
import { treeIndex, homeOf, fixedHome, homeText, homeJson } from './tree.mjs';
import { Refusal, UsageError, cut, plural } from './util.mjs';

const NONE = 'nothing is recorded';

function noTree(ctx) {
  return new Refusal(`the requirement tree has no branches yet: a branch is an agreed requirement that hangs under none and holds at least one agreed requirement; ${NONE}`, ctx.cmd('requirements'));
}

// home <card> [<requirement>]: where a card hangs in the requirement tree, or puts it there by hand; home --all: the decision model places every card that has none
export function cmdHome(ctx) {
  const a = ctx.args;
  if (a.bool('all')) return homeAll(ctx);
  if (a.bool('again')) throw new UsageError('--again goes with home --all', `${ctx.m} home --all --again`);
  const b = ctx.board();
  if (!a.pos[0]) throw new UsageError('home needs a card, and the requirement to put it under', `${ctx.m} home <card> <requirement>`);
  const card = parseCards(ctx, [a.pos[0]], { what: 'card' })[0];
  if (!treeIndex(b).tops.length) throw noTree(ctx);
  if (!a.pos[1]) {
    const h = homeOf(b, card);
    if (ctx.json) return { card: card.no, home: homeJson(b, h) };
    ctx.out(h ? `card ${card.no}: ${homeText(b, h)}` : `card ${card.no} has no place in the tree yet: ${ctx.m} home ${card.no} <requirement>`);
    return;
  }
  const req = parseCards(ctx, [a.pos[1]], { what: 'requirement' })[0];
  if (!treeIndex(b).at.has(req.id)) throw new Refusal(`card ${req.no} is ${req.kind === 'requirement' ? 'a requirement outside the tree: it is not agreed, it is put away or dropped, or no branch holds it' : 'no requirement'}: a card is put under a requirement of the tree; ${NONE}`, ctx.cmd('requirements'));
  const fixed = fixedHome(b, card);
  if (fixed) throw new Refusal(`card ${card.no} ${fixed.by === 'requirement' ? 'is a requirement of the tree: it is its own place' : `came from requirement ${fixed.req.no}: it belongs to its branch, and no hand moves it`}; ${NONE}`, ctx.cmd(`show ${card.no}`));
  ctx.append([{ do: 'card.home', card: card.id, home: req.id, hand: true }]);
  const nb = ctx.board();
  const h = homeOf(nb, nb.cards.get(card.id));
  if (ctx.json) return { card: card.no, home: homeJson(nb, h) };
  ctx.out(`card ${card.no}: ${homeText(nb, h)}`);
}

function homeAll(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  if (a.pos.length) throw new UsageError('home --all takes no card: it places every card that has no place yet', `${ctx.m} home --all`);
  if (!siftOn(b)) throw offText(ctx);
  if (!treeIndex(b).tops.length) throw noTree(ctx);
  const again = a.bool('again');
  const placeless = [...b.cards.values()].filter((c) => !homeOf(b, c)).sort((x, y) => Number(x.no) - Number(y.no));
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
