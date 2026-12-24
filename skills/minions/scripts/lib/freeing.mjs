// Who holds a card in work on a board that several machines share, and what frees it from a machine that is not this one. The work of the machine that held it is not
// used then, so only the words of a person free a card, and whatever ends a card that is held elsewhere frees it in the same act.
import { git, isAncestor, revParse } from './git.mjs';
import { machineName } from './machine.mjs';
import { writerId } from './store.mjs';
import { isPresent } from './trial.mjs';
import { Refusal, hasWords, plural, short } from './util.mjs';
import { landingOnTarget, squashFound, targetOf } from './batches.mjs';

const isMine = (ctx, clone) => clone === writerId(ctx.root);

// the person and the machine that take a card now, as the entry of it names them
export function takerHere(ctx) {
  if (ctx.board().mode !== 'shared' || !isPresent(ctx.root)) return {};
  return { person: git(ctx.root, ['config', 'user.name'], { allowFail: true }).out || undefined, machine: machineName(ctx.env) };
}

// { person, machine, since, here, batch, pr, carrier } of a card in work, or null: batch is its label on the machine that has it, which means nothing on another one
export function holding(ctx, card, b = ctx.board()) {
  if (b.mode !== 'shared' || !b.past || b.column(card) !== 'doing') return null;
  const told = (x, fact, rest) => {
    const { person = null, machine = 'another machine' } = { ...(x.person && x.machine ? {} : b.past.writer(fact)), ...(x.person ? { person: x.person } : {}), ...(x.machine ? { machine: x.machine } : {}) };
    return { person, machine, batch: null, pr: null, carrier: null, ...rest };
  };
  if (b.inOpenBatch(card)) {
    const x = b.batchOf(card);
    return told(x, `batch of ${x.at}, act ${x.n}`, { since: x.at, here: true, batch: `B${x.no}`, pr: x.pr?.url ?? null });
  }
  if (card.holder) return told(card.holder, card.holder.batch, { since: card.holder.since, here: false, pr: card.holder.pr ?? null });
  if (!card.carried) return null;
  const { clone, at, n, carrier } = card.carried;
  return told(card.carried, `batch of ${at}, act ${n}`, { since: at, here: !clone || isMine(ctx, clone), carrier });
}

const heldElsewhere = (ctx, card, b = ctx.board()) => {
  const h = holding(ctx, card, b);
  return h && !h.here ? h : null;
};

const whoText = ({ person, machine, since }) => `${person ? `${person} on ` : ''}${machine} since ${since}`;
export const heldByText = (h) => [`held by ${whoText(h)}`, h.carrier ? `carried outside a batch by ${h.carrier}` : null, h.batch, h.pr].filter(Boolean).join(', ');

// card 3 is held by Anna on laptop since …, as a refusal says it, or null when no other machine holds it
export function elsewhereText(ctx, card, b = ctx.board()) {
  const h = heldElsewhere(ctx, card, b);
  return h ? `card ${card.no} is ${heldByText(h)}` : null;
}

// for json
export function heldJson(ctx, card) {
  const h = holding(ctx, card);
  return h ? { held: { person: h.person, machine: h.machine, since: h.since, here: h.here, batch: h.batch, pr: h.pr } } : {};
}

// The entries that free these cards from the other machines that hold them, none when none does; refused without the words of a person. A batch is freed whole.
export function freeing(ctx, cards, why) {
  const b = ctx.board();
  const held = cards.filter((c) => heldElsewhere(ctx, c));
  if (!held.length) return [];
  if (!hasWords(ctx.args.get('words'))) {
    throw new Refusal(`${held.map((c) => elsewhereText(ctx, c)).join('; ')}: the work there will not be used once ${held.length > 1 ? 'they are' : 'it is'} freed, so only the words of a person free ${held.length > 1 ? 'them' : 'it'}; nothing is recorded`,
      ctx.retry(`--words "<the owner's exact words>"`, { drop: ['words'] }));
  }
  ctx.requireOwner('free');
  const batches = new Set(held.map((c) => c.holder?.batch).filter(Boolean));
  return [
    ...[...batches].map((batch) => ({ do: 'batch.cancel', batch, cards: [...b.cards.values()].filter((c) => c.holder?.batch === batch).map((c) => c.id), why })),
    ...held.filter((c) => !c.holder).map((c) => ({ do: 'card.carry', card: c.id, cards: [c.id], off: true, why })),
  ];
}

// under the record's lock: a card that another machine took after this command had read the board is not ended or freed without a word about that machine
export function sameHolders(ctx, cards) {
  const holderOf = (c) => c?.holder?.batch ?? (c?.carried ? `${c.carried.clone} ${c.carried.n}` : null);
  const was = new Map(cards.map((c) => [c.id, holderOf(c)]));
  return (now) => {
    for (const [id, holder] of was) {
      const c = now.cards.get(id);
      if (c && heldElsewhere(ctx, c, now) && holderOf(c) !== holder) throw new Refusal(`${elsewhereText(ctx, c, now)}, which took it while this was being recorded; nothing is recorded`, ctx.cmd(`show ${c.no}`));
    }
  };
}

// what freeing did, for the one who did it; was: the holders before it, as holdersOf gave them
export const holdersOf = (ctx, events) => events.flatMap((e) => e.cards).map((id) => ctx.board().cards.get(id)).map((c) => ({ id: c.id, no: c.no, ...holding(ctx, c) }));
export function freedLines(ctx, was) {
  const b = ctx.board();
  return was.map((h) => `card ${h.no} freed: it was held by ${whoText(h)}, and the work there is not used · ${b.column(b.cards.get(h.id))}`);
}

const freedBy = ({ person, machine, at, words }) => `freed by ${person} on ${machine} at ${at}${words ? `, in the words "${words}"` : ''}`;
const freesOf = (b, card) => (b.mode === 'shared' && b.past ? b.past.frees(card) : []);
export const freesLines = (b, card) => freesOf(b, card).map(freedBy);

// The commit that has the work of a reported batch on the target, though the record holds no landing of it, or null: the landing it had noted before the target
// moved, or its pull request that somebody merged. Asked before anything is said about the work of a batch whose cards were freed.
export function reachedTarget(ctx, batch, b = ctx.board()) {
  if (batch.state !== 'reported') return null;
  const dir = ctx.repoDir(batch.repo ?? null, { quiet: true });
  if (!dir || !b.branchOf(batch.repo ?? null)) return null;
  const tip = revParse(dir, targetOf(b, batch.repo ?? null).ref);
  const there = (commit) => !!tip && !!commit && !!revParse(dir, commit) && isAncestor(dir, commit, tip);
  if (there(batch.landing?.commit)) return batch.landing.commit;
  if (!tip || !batch.tip || batch.tip === batch.base || (batch.result ?? 'merge') !== 'merge') return null;
  if (batch.here) return there(batch.tip) ? batch.tip : null;
  if (!b.deliversPr(batch.repo ?? null) || !revParse(dir, batch.tip)) return null;
  return there(batch.tip) ? landingOnTarget(dir, batch.tip, tip) : squashFound(dir, batch, { tip });
}

// the act that took the cards of this batch away, the last one since it was opened
const freeOf = (b, batch) => b.cardsOf(batch.active).flatMap((c) => freesOf(b, c)).filter(({ n }) => n > batch.n).at(-1) ?? null;
const keptIn = (b, batch) => b.cardsOf(batch.active).filter((c) => c.batch === batch.id);

// how a batch that never landed ended, after "was"
export function endedText(b, batch) {
  if (b.standOf(batch) !== 'freed') return batch.state;
  const free = freeOf(b, batch);
  return free ? freedBy(free) : 'freed on another machine';
}

// the cards of this batch that another machine finished while it was at work here, and by whom, or null
function finishedText(b, batch) {
  const cards = b.cardsOf(batch.active).filter((c) => c.batch !== batch.id && (c.landed || c.done));
  if (freeOf(b, batch) || !cards.length) return null;
  const { at, n, commit } = cards[0].landed ?? cards[0].done;
  const who = b.past.writer(`batch of ${at}, act ${n}`);
  return `card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')} ${cards.length > 1 ? 'were' : 'was'} finished${who ? ` by ${who.person} on ${who.machine}` : ' on another machine'} at ${at}${commit ? `, whose work reached the target at ${short(commit)}` : ''}`;
}

// how a freed batch reads where batches are listed
export function freedState(b, batch) {
  const there = b.reached?.(batch);
  if (there) return `freed after its work reached the target at ${short(there)}: that landing is not in the record yet`;
  return finishedText(b, batch) ? `over: ${finishedText(b, batch)}` : 'freed, its work is not used';
}

// why a batch of this machine is over though its file still reads as open
export function freedText(b, batch) {
  const there = b.reached?.(batch);
  if (there) return `B${batch.no}'s work is on the target at ${short(there)} since before its cards were freed, and that landing is not in the record yet`;
  const [cards, kept] = [b.cardsOf(batch.active), keptIn(b, batch)];
  const finished = finishedText(b, batch);
  if (finished) return `B${batch.no} stops: ${finished}${kept.length ? `; the cancel of B${batch.no} puts ${plural(kept.length, 'card')} it still holds (${kept.map((c) => c.no).join(' ')}) back in Ready` : ''}`;
  return `B${batch.no} holds no card any more: card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')} ${cards.length > 1 ? 'were' : 'was'} ${endedText(b, batch)}, so its work is not used`;
}

export function refuseFreed(ctx, batch, b = ctx.board()) {
  const now = b.batches.get(batch.id);
  if (!now || !b.isFreed(now)) return;
  const move = b.reached?.(now) ? `land B${now.no}` : keptIn(b, now).length ? `cancel B${now.no} --why "…"` : `show ${b.cardsOf(now.active)[0].no}`;
  throw new Refusal(`${freedText(b, now)}; nothing is recorded`, ctx.cmd(move));
}

// the cards that a batch still holds though another machine finished others of it: its cancel gives them back
export const stillHolds = (b, batch) => b.isFreed(batch) && !b.reached?.(batch) && keptIn(b, batch).length > 0;

// what the landing of a batch says of its cards that were freed after its work had reached the target, asked before it is recorded
export function freedMeanwhile(ctx, batch, commit) {
  const b = ctx.board();
  if (!b.past) return [];
  return b.cardsOf(batch.active).filter((c) => c.batch !== batch.id).map((c) => {
    const free = freesOf(b, c).filter(({ n }) => n > batch.n).at(-1);
    const now = heldElsewhere(ctx, c, b);
    return `card ${c.no} was ${free ? freedBy(free) : 'freed on another machine'}, after the target had moved to ${short(commit)}: the landing is recorded as it happened, and the card ${['dropped', 'parked'].includes(b.column(c)) ? `stays ${b.column(c)}` : 'is finished by it'}${now ? `; ${whoText(now)} held it by then and hears that it is finished` : ''}`;
  });
}
