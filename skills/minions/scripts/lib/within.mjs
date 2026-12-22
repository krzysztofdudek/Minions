import { namesOnly } from './bring.mjs';
import { createHash } from 'node:crypto';
import { partOn } from './state.mjs';
import { siftOn, ask } from './sift.mjs';
import { doorOn, exempt, redFix, unbacked, nearestRequirements } from './door.mjs';
import { unprovable } from './homes.mjs';
import { textOf, leaves } from './rebase.mjs';
import { cut, plural } from './util.mjs';

// A card is a cut of the requirement it hangs under: it promises a person using the product nothing that requirement does not, and nothing against it.
// With the decision model on, the door reads each part of a card (its plain line and each criterion) against the criteria of what it stands under;
// a part read as beyond or against at or above sift.beyond holds the card out of work until an edit makes it fit. The reading is kept with a key of
// both texts, so an edit of the card or of its requirement asks again.

export const BEYOND = 'beyond its requirement';

const CHOICES = {
  inside: 'Inside: everything it promises a person using the product is said by the criteria above, or it only says how the work is built or checked',
  beyond: 'Beyond: it promises behaviour a person using the product would meet that no criterion above says',
  against: 'Against: it promises behaviour that a criterion above contradicts',
};

export const threshold = (b) => b.config.get('sift.beyond') ?? 0.7;

// a card the model reads: work that lands in the product, through the door, with the model on; a card that names its requirement's criteria reads as they do, and his own task, a register entry and a fix of a check red on the target are not read
export function inGate(b, card) {
  if (!siftOn(b) || !doorOn(b)) return false;
  if (!card || card.brings || card.kind === 'requirement' || card.mark === 'dropped' || exempt(card)) return false;
  return !redFix(b, card);
}

// no agreed requirement behind a card in work's way: what dispatch, the engine and the page hold a card for, read from the record alone
export function doorHold(b, card) {
  if (!doorOn(b) || card.kind === 'requirement' || card.mark === 'dropped' || exempt(card) || redFix(b, card)) return null;
  return unbacked(b, card, { light: true });
}

// the changes on their way a card travels with, agreed or waiting for the owner's yes
function travelsWith(b, card) {
  return [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && !ch.applied && ch.cards.includes(card.id));
}

// the texts a card is read against: each agreed requirement behind it as it reads in force, or as the change it travels with leaves it
export function againstOf(b, card) {
  const travels = travelsWith(b, card);
  const out = [];
  for (const r of nearestRequirements(b, card)) {
    const part = travels.map((ch) => partOn(ch, r)).find(Boolean) ?? null;
    if (!part && unprovable(b, r)) continue;
    const text = part?.what === 'edit' && part.set ? leaves(textOf(r), part.set) : textOf(r);
    if (text.criteria.length) out.push({ req: r, text });
  }
  return out;
}

const partsOf = (card) => [
  ...(card.plain && String(card.plain).trim() ? [['plain', card.plain, 'its plain line']] : []),
  ...card.criteria.map((k, i) => [`c${i + 1}`, k.text, `criterion ${i + 1}`]),
];

function keyOf(card, against) {
  const data = { card: [card.title, card.plain ?? null, card.criteria.map((k) => k.text)], against: against.map((x) => [x.req.id, x.text.title, x.text.plain ?? null, x.text.criteria.map((k) => k.text)]) };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
}

function stateOf(card, against) {
  const reqs = against.map(({ req, text }) => [
    `Requirement ${req.no}: "${text.title}".`,
    text.plain ? `In plain words: ${cut(text.plain, 600)}` : null,
    'Its criteria:',
    ...text.criteria.map((k, i) => `${i + 1}. ${cut(k.text, 400)}`),
  ].filter(Boolean).join('\n'));
  return [
    'A software project cuts its work into cards from requirements its owner agreed. A card may promise a person using the product only what the requirement it hangs under promises: nothing added, nothing different.',
    'Judge only the behaviour a person using the product meets. A file, a test, a method, a command or a check named on the card, or how the work is built, adds nothing.',
    '',
    `The ${against.length > 1 ? 'requirements' : 'requirement'} the card hangs under:`,
    reqs.join('\n\n'),
    '',
    `The card: "${cut(card.title, 300)}".`,
  ].join('\n');
}

// how far a part is read as going beyond or against: the two together when the model gave the likeliest answers, else its pick
function outOf(a) {
  if (!a) return null;
  if (a.top?.length > 1) {
    const p = Object.fromEntries(a.top);
    const sum = a.top.reduce((x, [, v]) => x + v, 0);
    // a model whose probabilities add up to more than 1 is read by their shares
    const out = ((p.beyond ?? 0) + (p.against ?? 0)) / (sum > 1 ? sum : 1);
    return { out, how: (p.against ?? 0) > (p.beyond ?? 0) ? 'against' : 'beyond' };
  }
  const p = a.p ?? 1;
  return a.choice === 'inside' ? { out: 1 - p, how: 'beyond' } : { out: p, how: a.choice };
}

function partsBeyond(b, card, e) {
  const at = threshold(b);
  const out = [];
  for (const [id, text, name] of partsOf(card)) {
    const r = outOf(e.answers?.[id]);
    if (r && r.out >= at) out.push({ id, text, name, how: r.how, p: Math.round(r.out * 100) / 100 });
  }
  return out;
}

// the newest reading of a card for its texts as they stand, from the record alone: null when nothing is read, { e: null } when nothing is kept for these texts
export function withinReading(b, card) {
  if (!inGate(b, card)) return null;
  const read = () => {
    const against = againstOf(b, card);
    if (!against.length || !partsOf(card).length) return null;
    const key = keyOf(card, against);
    const e = b.siftsOn(card.id).filter((x) => x.task === 'within' && x.key === key).at(-1) ?? null;
    return { key, against, e, failed: e?.failed ?? null, beyond: e && !e.failed ? partsBeyond(b, card, e) : [] };
  };
  // a card as the door would stand it (a defect put under the criterion it breaks) is read as it is, not kept for the card on the record
  return b.cards.get(card.id) === card ? b.m(`within:${card.id}`, read) : read();
}

// a card read as beyond or against its requirement for its texts as they stand: what holds it out of work
export function withinHold(b, card) {
  const r = withinReading(b, card);
  return r?.e && !r.failed && r.beyond.length ? { kind: 'beyond', parts: r.beyond, reqs: r.against.map((x) => x.req), e: r.e } : null;
}

// a card that waits for a reading of its texts as they stand: none kept, or the last one got no answer
export const needsReading = (b, card) => {
  const r = withinReading(b, card);
  return !!r && (!r.e || !!r.failed);
};

// reads the card when no answer is kept for its texts as they stand: one call; what holds it, or null
export function checkWithin(ctx, card) {
  const b = ctx.board();
  const r = withinReading(b, card);
  if (!r) return null;
  if (r.e && !r.failed) return r.beyond.length ? { kind: 'beyond', parts: r.beyond, reqs: r.against.map((x) => x.req), e: r.e } : null;
  const parts = partsOf(card);
  const questions = Object.fromEntries(parts.map(([id, text, name]) => [id, {
    type: 'choice',
    instructions: `Take ${name} of the card: "${cut(text, 600)}". Does it promise a person using the product anything the criteria of the ${r.against.length > 1 ? 'requirements' : 'requirement'} above do not say, or something they contradict?`,
    criteria: CHOICES,
  }]));
  const e = ask(ctx, { task: 'within', on: card.id, state: stateOf(card, r.against), questions, extra: { key: r.key, reqs: r.against.map((x) => x.req.id) } });
  if (e.failed) return { kind: 'unread', failed: e.failed, e, asked: true };
  const beyond = partsBeyond(ctx.board(), card, e);
  return beyond.length ? { kind: 'beyond', parts: beyond, reqs: r.against.map((x) => x.req), e, asked: true } : null;
}

export const withinReqsText = (b, card) => reqsText(againstOf(b, card).map((x) => x.req));

const reqsText = (reqs) => (reqs.length > 1 ? `requirements ${reqs.map((r) => r.no).join(' and ')}` : `requirement ${reqs[0]?.no ?? '?'}`);

export function partsText(hold) {
  return hold.parts.map((x) => `${x.name} ("${cut(x.text, 100)}") ${x.how === 'against' ? 'against' : 'beyond'} ${reqsText(hold.reqs)} (${x.p.toFixed(2)})`).join('; ');
}

export function withinText(b, card, hold) {
  const what = card.kind === 'defect' ? `defect ${card.no}` : card.kind === 'idea' ? `idea ${card.no}` : `card ${card.no}`;
  if (hold.kind === 'unread') return `${what} waits for the decision model to read it against ${reqsText(againstOf(b, card).map((x) => x.req))}, and it gave no answer: ${hold.failed}; it is asked again at the next accept, dispatch or round`;
  return `${what} promises what ${reqsText(hold.reqs)} does not, as the decision model reads it at or above ${threshold(b)} (sift.beyond): ${partsText(hold)}; work enters only within what its requirement promises`;
}

// the ways to mend a card read as beyond its requirement: an edit that keeps it within, which asks again, or the change of the requirement it needs, which the owner's yes agrees
export function withinMend(ctx, card, hold) {
  const n = card.no;
  if (hold.kind === 'unread') return [`ask again: ${ctx.cmd(`dispatch ${n}`)}, or the engine asks at its next round; ${ctx.cmd('set sift.timeout <seconds> --words "<the owner\'s exact words>"')} gives the model longer`];
  const req = hold.reqs[0]?.no ?? '<requirement>';
  const first = hold.parts[0];
  return [
    'two ways to mend it:',
    `  1. ${namesOnly(ctx.board(), card) ? `name the criteria of ${reqsText(hold.reqs)} it brings the code to, so it reads as they do: ${ctx.cmd(`edit ${n} --under ${req}.<n>`)}` : `edit the card so it promises only what ${reqsText(hold.reqs)} says, which asks the decision model again: ${first?.id === 'plain' ? ctx.cmd(`edit ${n} --plain "…"`) : ctx.cmd(`edit ${n} --replace-c "<each criterion as it should read>"`)}`}`,
    `  2. bring the change to the requirement it needs with it, which the owner's yes agrees with the card: ${ctx.cmd(`edit ${req} --add-c "<criterion>" --with ${n}`)}`,
  ];
}

// a reading for show: the newest one kept for the card, and whether it is of its texts as they stand
export function withinLines(b, card) {
  const r = withinReading(b, card);
  if (!r?.e) return [];
  if (r.failed) return [`read against ${reqsText(r.against.map((x) => x.req))} by the decision model: no answer (${r.failed}); it is asked again at the next accept, dispatch or round`];
  if (!r.beyond.length) return [`read against ${reqsText(r.against.map((x) => x.req))} by the decision model: within it, no part beyond or against at ${threshold(b)} or more`];
  return [`read against ${reqsText(r.against.map((x) => x.req))} by the decision model: ${plural(r.beyond.length, 'part')} beyond or against at ${threshold(b)} or more, held out of work until an edit fits it: ${partsText({ parts: r.beyond, reqs: r.against.map((x) => x.req) })}`];
}

// the release reads every card of its tag that went into work, not released yet, the same way: one call for each card with no answer kept for its texts;
// once the model gives no answer, the cards still to read are named unread with that reason
export function readAtGate(ctx, inScope) {
  const out = { beyond: [], unread: [], failed: null };
  const ids = [...ctx.board().cards.values()].filter((c) => inScope(c) && c.accepted && !c.released && inGate(ctx.board(), c)).sort((x, y) => Number(x.no) - Number(y.no)).map((c) => c.id);
  for (const id of ids) {
    const b = ctx.board();
    const c = b.cards.get(id);
    if (out.failed && needsReading(b, c)) {
      out.unread.push(c);
      continue;
    }
    const hold = checkWithin(ctx, c);
    if (hold?.kind === 'beyond') out.beyond.push({ card: c, hold });
    else if (hold?.kind === 'unread') {
      out.unread.push(c);
      out.failed ??= hold.failed;
    }
  }
  return out;
}

export function gateLines(b, read) {
  const out = [];
  if (read.beyond.length) out.push(`beyond its requirement as the decision model reads it at ${threshold(b)} or more (sift.beyond), holding nothing: ${read.beyond.map((x) => `${x.card.no} (${partsText(x.hold)})`).join(' · ')}`);
  if (read.unread.length) out.push(`not read against its requirement, holding nothing: ${read.unread.map((c) => c.no).join(' ')}, the decision model gave no answer${read.failed ? ` (${read.failed})` : ''}; the next gate asks again`);
  return out;
}
