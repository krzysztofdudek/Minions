import { parseLabel } from './ids.mjs';
import { unanswered } from './account.mjs';
import { changesOfCard, placing, twiceReplaced, unplaced } from './changes.mjs';
import { changesProduct, unagreedChanges, unbacked } from './door.mjs';
import { agreedText, changeAgreed, changeCards, changeParts, meetsOf, readAgainText } from './state.mjs';
import { localDay } from './util.mjs';

// Whether the owner's yes to a change or to a pruning can still do what it says. His list asks here before it offers him the yes, the act before it takes one, and
// `next` tells whoever leads the board what to do instead, so nothing is offered to him that the board then refuses. Each answer is null, or:
//   why    what stands in the way
//   more   what the refusal of the act adds to it
//   step   what is done about it, and args, the command for it after the name of the tool
//   rules  the rules that hold no longer or are taken already, which the refusal names with who changed them

const alive = (c) => !!c && c.mark !== 'dropped';
const ANEW = 'drop it and propose it again as it should read now';
const dropping = (ch, why) => `change drop C${ch.no} --why "${why}"`;

const gone = (card) => (card ? `${card.kind === 'requirement' ? 'requirement' : 'card'} ${card.no} is ${card.retired ? 'retired' : 'dropped'}` : 'the requirement it is about is no longer on the board');

// a rule that ended, or that a change he agreed already replaces once it comes into force
function heldRules(b, ids, ch) {
  const ended = ids.filter((id) => !b.ruleStands(id));
  if (ended.length) return { why: 'the rule it would change has ended since', rules: ids, step: 'drop it, and propose it again on the rule that holds now if it should still change', args: dropping(ch, 'the rule has ended since') };
  const claim = ids.map((id) => b.claimOn(id, ch.id)).find(Boolean);
  return claim ? { why: `the rule it would change is replaced by C${claim.ch.no}, which the owner agreed`, rules: ids, step: 'drop it, or let it wait until that one is dropped', args: `show C${claim.ch.no}` } : null;
}

function newRule(b, ch) {
  const [verb, ...rest] = ch.argv ?? [];
  if (verb !== 'decide') return null;
  const given = (name) => rest.filter((x) => x.startsWith(`--${name}=`)).map((x) => x.slice(name.length + 3));
  const until = given('until').at(-1) ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(until);
  const closed = [...(ch.scope ?? []).filter((s) => s.startsWith('tag:')).map((s) => s.slice(4)), ...(until && !day ? [until] : [])].map((t) => b.closedAbove(t)).find(Boolean);
  const under = given('over').flatMap((x) => x.split(/[\s,]+/)).filter(Boolean).map((x) => b.findLabel(parseLabel(x))).find((d) => !d || !b.decisionInForce(d));
  const why = closed ? `the tag ${closed} is closed, so its rule would reach nobody` : day && until <= localDay() ? `its rule would hold until ${until}, which has come` : under !== undefined ? 'a rule it would hold over has ended since' : null;
  return why ? { why, step: ANEW, args: dropping(ch, why) } : null;
}

const ABOVE = {
  edit(b, ch) {
    const card = b.cards.get(ch.on);
    if (!alive(card)) return { why: gone(card), args: dropping(ch, gone(card)) };
    if (ch.base == null || agreedText(card) === ch.base) return null;
    const by = card.agreed ?? card.accepted;
    const who = by ? `, agreed by ${by.by === 'owner' ? 'the owner' : by.by}${by.words ? ` ("${by.words}")` : ''}` : '';
    return {
      why: `requirement ${card.no} changed since C${ch.no} was proposed`, more: `: applied now, it would undo that change without a word. It holds now as "${agreedText(card).split('\n').join(' · ')}"${who}`,
      step: 'drop it and propose the change again on the text as it reads now', args: dropping(ch, `requirement ${card.no} changed since`),
    };
  },
  rule: (b, ch) => heldRules(b, ch.rules ?? [], ch) ?? newRule(b, ch),
  lift(b, ch) {
    const p = b.prunings.get(ch.on);
    const why = !p ? 'the pruning it lifts is no longer on the board' : p.lifted || p.dropped ? `X${p.no} is ${p.lifted ? 'lifted' : 'dropped'} already` : null;
    return why ? { why, args: dropping(ch, why) } : null;
  },
};

function partInWay(b, ch, p) {
  if (p.what === 'rule') return heldRules(b, b.decisions.get(p.decision)?.replaces ?? [], ch);
  const pruning = p.what === 'prune' ? b.prunings.get(p.pruning) : null;
  const inWay = pruning ? pruningInWay(b, pruning) : p.what === 'prune' || alive(b.cards.get(p.on)) ? null : { why: gone(b.cards.get(p.on)) };
  if (!inWay) return null;
  // one with work in the product is not dropped whole: he narrows it or has it reverted with its cards
  return changeCards(b, ch).landed.length ? { why: inWay.why, args: `show C${ch.no}` } : { why: inWay.why, step: 'drop it, and propose again what of it should still hold', args: dropping(ch, inWay.why) };
}

export const changeInWay = (b, ch) => b.m(`in the way:${ch.id}`, () => wayOfChange(b, ch));

function wayOfChange(b, ch) {
  if (ch.applied || ch.dropped || ch.inForce || changeAgreed(b, ch)) return null;
  if (!ch.travels) return ABOVE[ch.what]?.(b, ch) ?? null;
  const parts = changeParts(ch);
  for (const p of parts) {
    const inWay = partInWay(b, ch, p);
    if (inWay) return inWay;
  }
  const [again] = ch.readAgain ?? [];
  if (again) return { why: `it is to be read again: ${readAgainText(ch)}`, step: 'write it again on the text it stands on', args: `edit ${again.onNo} --replace-c "<each criterion as it will read>" --in C${ch.no}` };
  for (const p of parts.filter((x) => x.what === 'retire')) {
    const left = unplaced(b, ch, p);
    if (left.length) return { ...placing(b, ch, p, left), step: 'place each under the requirement that carries its work on' };
  }
  return null;
}

export function pruningInWay(b, p) {
  const tag = p.on.startsWith('tag:') ? p.on.slice(4) : null;
  const card = b.cards.get(p.on);
  const there = tag ? b.seriesTags().includes(tag) : alive(card);
  const why = !there ? (tag ? `the tag ${tag} is no longer on the board` : gone(card)) : b.pruningInForce({ ...p, proposed: null, dropped: null, lifted: null }) ? null : 'what it would last until has come';
  return why ? { why, step: there ? ANEW : null, args: `prune drop X${p.no} --why "${why}"` } : null;
}

// two changes on their way that cannot both hold as written: he chooses which gives way, so the later one stays on his list without a yes to it
export const choosesWay = (b, ch) => meetsOf(b, ch).some((x) => x.cannot);

// every change that waits for his yes, those that bring a new requirement among them
export function changesToAgree(b) {
  const brings = [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch?.what === 'new' && !ch.dropped && !ch.inForce && !changeAgreed(b, ch));
  return [...b.pendingChanges(), ...brings];
}

// the changes partly in the product that this card still builds: it is not dropped before he says what becomes of them
export function partlyIn(b, card) {
  return changesOfCard(b, card).map((ch) => ({ ch, ...changeCards(b, ch) })).filter((x) => x.landed.length && !x.landed.includes(card)).map(({ ch, live, landed }) => ({ ch, live, landed }));
}

// which answers to a card in Ideas the board takes: his yes to it agrees the changes it travels with too
export function cardTakes(b, card) {
  const brings = card.kind === 'requirement' ? [] : unagreedChanges(b, card);
  const take = !(changesProduct(b) && unbacked(b, card, { words: true })) && !brings.some((ch) => changeInWay(b, ch) || unanswered(b, ch).length) && !twiceReplaced(b, brings);
  return { take, drop: !partlyIn(b, card).length };
}
