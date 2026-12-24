import { NEXT } from './store.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { criterionText, parseCards, parseCriteria } from './input.mjs';
import { agreedText, OWN_TESTS, changeCards, changeAgreed, changeParts, changeWaits, partOn, partBase, readsAgain, readAgainText } from './state.mjs';
import { textOf, leaves, sameText, sameWords, meets } from './rebase.mjs';
import { Refusal, UsageError, hasWords, cut, plural, localDay, lineDiff } from './util.mjs';
import { namedOn } from './ending.mjs';
import * as B from './cmd-board.mjs';
import * as R from './requirements.mjs';
import { changeMark } from './agreed.mjs';
import { changeInWay } from './yes.mjs';
import { siftChange, siftedLines, siftedJson } from './sift.mjs';
import { candidatesOf, candidateLines, candidatesJson } from './candidates.mjs';
import { ANSWERS, accountOf, unanswered, candidateName, answerText, accountLines, accountJson } from './account.mjs';

const SHOWN = 20;
const live = (c) => c.mark !== 'dropped';
const NONE = 'nothing is recorded';

function below(b, card) {
  const out = [];
  const seen = new Set([card.id]);
  for (let level = b.ledTo(card); level.length;) {
    const next = [];
    for (const c of level) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (live(c)) out.push(c);
      next.push(...b.ledTo(c));
    }
    level = next;
  }
  return out;
}

// A rule hangs in the tree on the tags and cards of its scope; one without them hangs on roles or areas, outside the tree.
function ruleGround(b, scopes) {
  const tags = new Set();
  const cards = new Set();
  for (const s of scopes) {
    if (s.startsWith('tag:')) tags.add(s.slice(4));
    else if (s.startsWith('card:') && b.cards.get(s.slice(5))) cards.add(s.slice(5));
  }
  return { tags: [...tags], cards: [...cards] };
}

function reached(b, ch) {
  const all = [...b.cards.values()].filter(live);
  if (ch.what === 'edit') {
    const card = b.cards.get(ch.on);
    const under = card ? below(b, card) : [];
    return { reached: under, under };
  }
  if (ch.what === 'prune' || ch.what === 'lift') {
    const p = ch.what === 'lift' ? b.prunings.get(ch.on) : { on: ch.on };
    const hit = p ? all.filter((c) => b.reachesCard(p, c)) : [];
    return { reached: hit, under: hit.filter((c) => c.id !== p?.on) };
  }
  const scopes = [...(ch.rules ?? []).flatMap((id) => b.decisions.get(id)?.scope ?? []), ...(ch.scope ?? [])];
  const g = ruleGround(b, scopes);
  const hit = all.filter((c) => g.tags.some((t) => b.hangsUnderTag(c, t)) || g.cards.some((id) => b.lineage(c).has(id)));
  return { reached: hit, under: hit.some((c) => c.kind === 'requirement') ? hit : [] };
}

function checksOf(b, c) {
  return [
    ...c.criteria.filter((x) => x.by === 'run').map((x) => ({ card: c.no, text: criterionText(x) })),
    ...b.liveProbes(c).map((p) => ({ card: c.no, text: `P${p.no}`, probe: `P${p.no}` })),
  ];
}

export function touchOf(b, ch) {
  const { reached: hit, under } = reached(b, ch);
  const requirements = (ch.what === 'edit' ? under : hit).filter((c) => c.kind === 'requirement').sort((x, y) => x.no - y.no);
  const inWork = hit.filter((c) => b.inOpenBatch(c)).sort((x, y) => x.no - y.no);
  const other = under.filter((c) => c.kind !== 'requirement' && !b.inOpenBatch(c)).length;
  return { under: under.length, requirements, inWork, checks: inWork.flatMap((c) => checksOf(b, c)), other };
}

export function countsText(t) {
  return `${plural(t.requirements.length, 'requirement')}, ${plural(t.inWork.length, 'card in work', 'cards in work')} and ${plural(t.checks.length, 'check')}${t.other ? `; ${plural(t.other, 'other card hangs', 'other cards hang')} under it` : ''}`;
}

function some(list, line) {
  if (!list.length) return 'none';
  return `${list.slice(0, SHOWN).map(line).join(' · ')}${list.length > SHOWN ? ` · and ${list.length - SHOWN} more` : ''}`;
}

export function touchLines(b, t) {
  return [
    `requirements under it: ${some(t.requirements, (c) => `${c.no} (${b.requirementStage(c) ?? b.column(c)})`)}`,
    `cards in work under it: ${some(t.inWork, (c) => `${c.no} (B${b.batchOf(c).no})`)}`,
    `checks of those cards: ${some(t.checks, (x) => (x.probe ? `${x.probe} of card ${x.card}` : `card ${x.card}: ${cut(x.text, 80)}`))}`,
  ];
}

function touchJson(b, t) {
  return {
    requirements: t.requirements.map((c) => ({ card: c.no, stage: b.requirementStage(c) ?? b.column(c) })),
    inWork: t.inWork.map((c) => ({ card: c.no, batch: `B${b.batchOf(c).no}` })),
    checks: t.checks,
    counts: { requirements: t.requirements.length, inWork: t.inWork.length, checks: t.checks.length, other: t.other },
    line: countsText(t),
  };
}

// The command and its arguments, to replay when the change is applied; who makes the call is given again then.
const GLOBAL = new Set(['root', 'record', 'by', 'words', 'json', 'help', 'version']);

export function replayArgv(ctx) {
  const out = [ctx.command, ...ctx.args.pos];
  for (const [k, vs] of Object.entries(ctx.args.flags)) {
    if (GLOBAL.has(k)) continue;
    for (const v of vs) out.push(v === true ? `--${k}` : `--${k}=${v}`);
  }
  return out;
}

function nextLine(ctx, ch) {
  const label = `C${ch.no}`;
  const his = ctx.cmd(`change apply ${label} --words "<his exact words>"`);
  const drop = ctx.cmd(`change drop ${label} --why "…"`);
  return unanswered(ctx.board(), ch).length ? accountNext(ctx, label) : `next: it is the owner's: one question to him with what it touches, applied on his yes: ${his}; or ${drop}`;
}

// taken before a write that moves a requirement's text: the changes on their way to be read again, each by the requirement and the write that marked it
export function readingAgainKeys(b) {
  const marks = new Set();
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    for (const x of ch?.readAgain ?? []) marks.add(`${ch.id}:${x.on}:${x.n}`);
  }
  return { marks };
}

// A change marked to be read again holds its cards not started, by itself; the workers of its cards in work are told in this write, and sent back.
export function tellReadAgain(ctx, before) {
  const b = ctx.board();
  const events = [];
  const lines = [];
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.inForce) continue;
    const fresh = (ch.readAgain ?? []).filter((x) => !before.marks.has(`${ch.id}:${x.on}:${x.n}`));
    if (!fresh.length) continue;
    const { live } = changeCards(b, ch);
    const held = live.filter((c) => !c.landed && !c.done && !b.inOpenBatch(c));
    const working = live.filter((c) => b.inOpenBatch(c));
    const req = b.cards.get(fresh[0].on);
    lines.push(`C${ch.no} is to be read again: ${readAgainText(ch)}; it does not come into force until it is written again${held.length ? `, and its cards not started are held (${nosOf(held)})` : ''}${working.length ? `; the workers of cards ${nosOf(working)} are told, and their batches go back to them` : ''}; write it again on the text it stands on: ${ctx.cmd(`edit ${req?.no} --replace-c "<each criterion as it will read>" --in C${ch.no}`)}, or drop it: ${ctx.cmd(`change drop C${ch.no} --why "…"`)}`);
    for (const c of working) events.push({ do: 'batch.fail', batch: b.batchOf(c).id, kind: 'readagain', card: c.id, detail: `C${ch.no}, which card ${c.no} builds, is to be read again: ${readAgainText(ch)}` });
  }
  if (events.length) ctx.append(events);
  return [...lines, ...ctx.backLines.splice(0)];
}

// a part to be read again is written anew on the text in force, or with --onto on the text a change before it leaves
export function rewritePart(ctx, ch, req, set) {
  const b = ctx.board();
  const label = `C${ch.no}`;
  if (!ctx.isOwner && !ctx.isSession && ctx.who.by !== ch.by) throw new Refusal(`${label} was filed by ${ch.by}: it, the session or the owner writes it again; ${NONE}`, ctx.cmd(`show ${label}`));
  const { base, after } = writtenOn(ctx, req);
  if (after?.id === ch.id || (after && standsOn(b, req, after, ch))) throw new Refusal(`${label} cannot be written onto its own text, or onto a change written onto it; ${NONE}`, ctx.retry('', { drop: ['onto'] }));
  const onto = ontoSet(ctx, set, base);
  if (sameText(leaves(base, onto), base)) throw new Refusal(`the text changes nothing of requirement ${req.no}${after ? ` as C${after.no} leaves it` : ''}: ${label} would change nothing, so drop it instead; ${NONE}`, ctx.cmd(`change drop ${label} --why "…"`));
  refuseMeeting(ctx, req, base, onto, after, ch);
  const agreed = changeAgreed(b, ch);
  const before = readingAgainKeys(b);
  ctx.append([{ do: 'change.rewrite', change: ch.id, on: req.id, set: onto, base: agreedText(base), baseParts: base, ...(after ? { after: after.id } : {}) }]);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  ctx.out(`${label} written again on ${after ? `the text C${after.no} leaves` : 'the text in force'} of requirement ${req.no}: ${now.readAgain?.length ? `it is still to be read again: ${readAgainText(now)}` : 'it is no longer to be read again, and its cards are no longer held'}`);
  if (agreed && !changeAgreed(nb, now)) ctx.out(`its text changed after the owner agreed it: it waits for his yes again: ${ctx.cmd(`change agree ${label} --words "<his exact words>"`)}`);
  rewriteLines(nb, now, 'rewrite').forEach((l) => ctx.out(l));
  tellReadAgain(ctx, before).forEach((l) => ctx.out(l));
}

const PART = { title: 'title', plain: 'plain line', criteria: 'criteria', doc: 'document', why: 'why' };

export function partsText(keys) {
  const named = keys.map((k) => PART[k] ?? k);
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
}

const whose = (x) => `by ${x.by === 'owner' ? 'the owner' : x.by}${x.words ? ` ("${x.words}")` : ''}`;

export function replacedText(b, old) {
  const heir = b.heirOf(old);
  if (heir === old) return `D${old.no} is not in force: no rule holds in its place`;
  if (!b.endsWithNothing(heir) && !b.decisionInForce(heir)) return `D${old.no} is no longer in force: nothing holds in its place, since D${heir.no}, which replaced it, ${whose(heir)}, has run out`;
  if (b.endsWithNothing(heir)) return `D${old.no} is no longer in force: nothing holds in its place, since D${heir.no} ended it, ${whose(heir)}`;
  return `D${old.no} is no longer in force: D${heir.no} holds now in its place: "${heir.text}", ${whose(heir)}`;
}

// what holds in the place of a rule that ended, also of one that has gone from the board
function noLonger(b, id) {
  const { on, thing } = namedOn(b, id);
  return replacedText(on, thing);
}

// A rule is replaced once: the first yes holds. `held` asks for a rule in force, which a yes to an earlier proposal or to a part needs;
// without it a rule that ran out by its own tag, card or date may still be written again.
export function refuseReplaced(ctx, olds, { held = false, change = null, yes = true, drop = null } = {}) {
  const b = ctx.board();
  for (const old of olds) {
    if (old.ended || (held && !(b.decisions.has(old.id) && b.decisionInForce(old)))) {
      throw new Refusal(`${noLonger(b, `D${old.no}`)}; ${NONE}`, drop ? `do: drop it, and propose again on the rule that holds now if it should still change: ${ctx.cmd(`change drop C${drop.no} --why "D${old.no} has ended since"`)}` : ctx.cmd('list decisions'));
    }
    const claim = yes ? b.claimOn(old.id, change) : null;
    if (claim) throw new Refusal(`D${old.no} holds as written until C${claim.ch.no} comes into force, and then D${claim.rule.no} takes its place: "${claim.rule.text}", by the yes to C${claim.ch.no} already given ${whose(claim.yes)}; ${NONE}`, ctx.cmd(`show C${claim.ch.no}`));
  }
}

const rulesOfParts = (b, ch) => changeParts(ch).filter((p) => p.what === 'rule').flatMap((p) => b.decisions.get(p.decision)?.replaces ?? []).map((id) => namedOn(b, id).thing);

// a part that replaces or ends a rule: one change does that to a rule once, and on a change already agreed it is a yes like any other
export function refuseReplacedInPart(ctx, ch, olds) {
  const b = ctx.board();
  refuseReplaced(ctx, olds, { held: true, change: ch.id, yes: !!(ch.held || changeAgreed(b, ch)) });
  for (const old of olds) {
    if (rulesOfParts(b, ch).some((x) => x?.id === old.id)) throw new Refusal(`C${ch.no} replaces or ends D${old.no} already, and a rule is replaced once; ${NONE}`, ctx.cmd(`show C${ch.no}`));
  }
}

// one yes that agrees several changes at once takes no two of them that replace the same rule: the first two that do, with the rule, or null
export function twiceReplaced(b, changes) {
  const taken = new Map();
  for (const ch of changes) {
    for (const old of rulesOfParts(b, ch)) {
      const first = taken.get(old.id);
      if (first && first !== ch) return { first, ch, old };
      taken.set(old.id, ch);
    }
  }
  return null;
}

export function refuseSameRule(ctx, changes) {
  const twice = twiceReplaced(ctx.board(), changes);
  if (!twice) return;
  const { first, ch, old } = twice;
  throw new Refusal(`C${first.no} and C${ch.no} both replace or end D${old.no}, and a rule is replaced once: agree one and drop the other; ${NONE}`, ctx.cmd(`show C${first.no}`));
}

const addsWords = (base, set) => leaves(base, set).criteria.some((c) => !base.criteria.some((x) => sameWords(x, c)));

export function proposeChange(ctx, { what, on, set, base, baseParts, after, argv, rules, scope, summary, cards, also = [] }) {
  const b = ctx.board();
  const t = touchOf(b, { what, on, rules, scope });
  // a change that adds and rewords no criterion comes into force with his yes, so his words wait until its account is read
  const quiet = !!cards?.length && ctx.isOwner && what === 'edit' && !addsWords(baseParts, set);
  const [e] = ctx.append([{ do: 'change', no: NEXT, what, on, set, base, ...(quiet ? { held: true } : {}), ...(baseParts ? { baseParts } : {}), ...(after ? { after } : {}), argv, summary, touched: touchJson(b, t).counts, ...(rules?.length ? { rules } : {}), ...(scope?.length ? { scope } : {}), ...(cards?.length ? { cards } : {}) }, ...also]);
  const nb = ctx.board();
  const ch = nb.changes.get(e.id);
  if (ch.travels) ctx.out(`C${ch.no} filed: ${summary}, ${travelsWith(nb, ch)}. ${forceRule(nb, ch)}; the earlier text holds meanwhile, and it is what reviewers, proofs and findings read`);
  else ctx.out(`C${ch.no} proposed: ${summary}. Nothing of it holds until it is applied: the earlier text holds meanwhile`);
  touchLines(nb, t).forEach((l) => ctx.out(l));
  ctx.out(`C${ch.no} touches ${countsText(t)}`);
  candidateLines(nb, candidatesOf(nb, ch)).forEach((l) => ctx.out(l));
  siftChange(ctx, ch, ch.what === 'edit' ? ['It would read:', ...editDiff(nb, ch)] : []).forEach((l) => ctx.out(l));
  accountLines(ctx, ctx.board(), ch).forEach((l) => ctx.out(l));
  holdIfOpen(ctx, ch.id).forEach((l) => ctx.out(l));
  const now = ctx.board().changes.get(ch.id);
  if (now.travels && !now.inForce) lackNext(ctx, ctx.board(), now).forEach((l) => ctx.out(l));
  ctx.out(now.travels ? travelNext(ctx, ctx.board(), now) : nextLine(ctx, now));
  return now;
}

const nameList = (left) => `${left.slice(0, SHOWN).map(candidateName).join(', ')}${left.length > SHOWN ? ` and ${left.length - SHOWN} more` : ''}`;

// A change filed with the owner's words while its account is open is not agreed: his words are kept, and agree it in the write that answers the last candidate.
export function holdIfOpen(ctx, id) {
  const b = ctx.board();
  const ch = b.changes.get(id);
  if (!ch?.travels || (!ch.held && !changeAgreed(b, ch))) return [];
  const left = unanswered(b, ch);
  if (!left.length) return settleHeld(ctx, id);
  if (!ch.held) ctx.append([{ do: 'change.hold', change: ch.id }]);
  return [`C${ch.no} is not agreed yet: its account leaves ${plural(left.length, 'candidate')} unanswered (${nameList(left)}); the owner's words it was filed with are kept, and they agree it in the write that answers the last one`];
}

function settleHeld(ctx, id) {
  const b = ctx.board();
  const ch = b.changes.get(id);
  if (!ch?.held || unanswered(b, ch).length) return [];
  ctx.append([{ do: 'change.agree', change: ch.id, held: true }]);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  const lines = [`C${ch.no} agreed by the owner's words it was filed with${ch.held.words ? ` ("${ch.held.words}")` : ''}: its account answers every candidate; ${now.inForce ? `in force now: ${forceText(nb, now)}` : travelState(nb, now)}`];
  if (now.inForce) lines.push(...rewriteLines(nb, now, 'force'));
  return lines;
}

const DOES = { changed: 'changes', narrowed: 'narrows', retired: 'retires' };

// another change, proposed or on its way, that does to a candidate what an account says by hand happens to it
function doneBy(b, ch, x, as) {
  const others = [...b.changes.values()].filter((y) => y.id !== ch.id && !y.applied && !y.dropped && !y.inForce);
  for (const y of others) {
    const parts = y.travels ? changeParts(y) : [{ what: y.what, on: y.on, set: y.set }];
    if (x.kind === 'requirement' && parts.some((p) => p.on === x.ref.id && (as === 'retired' ? p.what === 'retire' : p.what === 'edit'))) return y;
    if (x.kind === 'rule') {
      if (!y.travels && y.what === 'rule' && (y.rules ?? []).includes(x.ref.id)) return y;
      if (parts.some((p) => p.what === 'rule' && b.decisions.get(p.decision)?.replaces?.includes(x.ref.id))) return y;
    }
  }
  return null;
}

function cmdAccount(ctx, ch, names) {
  const label = `C${ch.no}`;
  const as = ctx.args.get('as');
  if (!ANSWERS.includes(as)) throw new UsageError(`--as says what happens to each candidate: ${ANSWERS.join(', ')}`, ctx.retry('--as untouched', { drop: ['as'] }));
  const why = ctx.args.get('why');
  if (as === 'untouched' && (why == null || !hasWords(why))) throw new UsageError('a candidate answered untouched says why: --why "…"; one reason may answer a group', ctx.retry('--why "<why the change leaves it as it is>"', { drop: ['why'] }));
  if (!names.length) throw new UsageError(`change account ${label} names the candidates it answers: requirement numbers, D<n> or C<n>`, `${ctx.m} change account ${label} <requirement, D<n> or C<n>>… --as ${as} --why "…"`);
  if (!ctx.isOwner && !ctx.isSession && ctx.who.by !== 'lead' && ctx.who.by !== ch.by) throw new Refusal(`${label} was drafted by ${ch.by}: its account is written by it, the session, the lead or the owner; ${NONE}`, ctx.cmd(`show ${label}`));
  const b = ctx.board();
  const all = accountOf(b, ch);
  const picked = [];
  for (const raw of names) {
    const t = String(raw).trim();
    const ref = /^[CD]\d+$/i.test(t) ? b.find(t[0].toUpperCase() === 'C' ? 'change' : 'decision', Number(t.slice(1))) : /^\d+$/.test(t) ? b.find('card', Number(t)) : null;
    const x = ref ? all.find((y) => y.id === ref.id) : null;
    if (!x) throw new Refusal(`${t} is no candidate of ${label}: its account answers what its lookups and the decision model name${all.length ? ` (${nameList(all)})` : ', and they name nothing'}; ${NONE}`, ctx.cmd(`show ${label}`));
    if (x.answer && x.answer.from !== 'hand') throw new Refusal(`${candidateName(x)} is answered by ${label} itself: ${answerText(x.answer)}; ${NONE}`, ctx.cmd(`show ${label}`));
    if (as !== 'untouched' && x.kind === 'change') throw new Refusal(`${candidateName(x)} is a change on its way: ${label} answers it untouched with why, or is written onto the text it leaves (--onto ${candidateName(x)}); ${NONE}`, ctx.cmd(`show ${label}`));
    picked.push(x);
  }
  let through = null;
  if (as !== 'untouched') {
    for (const x of picked) {
      const y = doneBy(b, ch, x, as);
      if (!y) throw new Refusal(`nothing ${DOES[as]} ${candidateName(x)}: ${label} answers it ${as} once a change does, as a part of ${label} (${x.kind === 'requirement' ? (as === 'retired' ? `retire ${x.ref.no} --in ${label}` : `edit ${x.ref.no} … --in ${label}`) : `decide … --replaces D${x.ref.no} --in ${label}`}) or as a change of its own; otherwise it is untouched, with why; ${NONE}`, ctx.cmd(`show ${label}`));
      through = through ?? y;
    }
  }
  ctx.append([{ do: 'change.account', change: ch.id, on: picked.map((x) => x.id), answer: as, ...(why != null && hasWords(why) ? { why } : through ? { why: `C${through.no} ${DOES[as]} it` } : {}) }]);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  ctx.out(`${label}'s account: ${picked.map(candidateName).join(', ')} ${as}${why != null && hasWords(why) ? `: ${why}` : through ? `, by C${through.no}` : ''}`);
  const left = unanswered(nb, now);
  ctx.out(left.length ? `${plural(left.length, 'candidate')} still unanswered: ${nameList(left)}` : `${label}'s account answers every candidate${now.held || changeAgreed(nb, now) || now.applied ? '' : `: ${now.travels ? travelNext(ctx, nb, now).replace(/^next: /, '') : nextLine(ctx, now).replace(/^next: /, '')}`}`);
  settleHeld(ctx, ch.id).forEach((l) => ctx.out(l));
}

function openAccount(ctx, ch, verb) {
  const b = ctx.board();
  const left = unanswered(b, b.changes.get(ch.id) ?? ch);
  if (!left.length) return;
  const label = `C${ch.no}`;
  throw new Refusal(`${label} cannot be ${verb} while its account leaves ${plural(left.length, 'candidate')} unanswered: ${nameList(left)}; each is answered changed, narrowed, retired, or untouched with why, and one reason may answer a group; ${NONE}`,
    `do: write its account, then ask him with it: ${ctx.cmd(`change account ${label} ${left.slice(0, 3).map((x) => (x.kind === 'requirement' ? x.ref.no : candidateName(x))).join(' ')} --as untouched --why "…"`)}`);
}

// a requirement a change brings: agreeing it agrees the change, so its account must answer every candidate first
export function refuseOpenNew(ctx, cards) {
  const b = ctx.board();
  for (const c of cards) {
    const ch = [...b.travelling].map((id) => b.changes.get(id)).find((x) => x && x.what === 'new' && x.on === c.id && !x.dropped && !x.inForce);
    if (!ch || c.accepted) continue;
    refuseInWay(ctx, ch);
    openAccount(ctx, ch, `agreed by accepting requirement ${c.no}, which it brings,`);
  }
}

// when a change that travels with cards comes into force: it is agreed by the owner's yes, and no hand marks the moment
export function forceRule(b, ch) {
  if (!waitsOf(b, ch).fresh.length) return "It adds and rewords no criterion, so it comes into force with the owner's yes";
  return 'It comes into force by itself, in the write that lands the last card that names a criterion it adds or rewords, once each of them is named by a landed card or met on the target already';
}

const forceRuleIn = (b, ch) => forceRule(b, ch).replace(/^It/, 'it');

const waitsOf = (b, ch) => b.m(`waits:${ch.id}`, () => changeWaits(b, ch));

const LACKS = 3;

// the criteria a change adds or rewords that no card names and nothing on the target meets yet
export function lackText(b, ch) {
  const { lacking } = waitsOf(b, ch);
  if (!lacking.length) return '';
  const named = lacking.slice(0, LACKS).map((x) => `"${cut(x.c.text, 60)}" of requirement ${x.req.no}`);
  return `no card names ${lacking.length > 1 ? 'the criteria' : 'the criterion'} ${named.join(', ')}${lacking.length > LACKS ? ` and ${lacking.length - LACKS} more` : ''}, and nothing proves ${lacking.length > 1 ? 'them' : 'it'} on the target yet`;
}

// the moves that give a change what it lacks
function lackNext(ctx, b, ch) {
  const x = waitsOf(b, ch).lacking[0];
  if (!x) return [];
  const n = (x.part.what === 'new' ? x.req.criteria : leaves(partBase(x.req, x.part) ?? textOf(x.req), x.part.set).criteria).indexOf(x.c) + 1;
  const test = x.c.by === 'run' ? `, or name the tests that prove it already: ${ctx.cmd(`probe ${x.req.no} --test "<test name>" --criterion ${n}${x.part.what === 'new' ? '' : ` --in C${ch.no}`}`)}` : '';
  return [`no card names criterion ${n} of requirement ${x.req.no} as it will read: name it on a card of C${ch.no}: ${ctx.cmd(`edit <card> --under ${x.req.no}.${n}`)} (another card joins first: ${ctx.cmd(`edit ${x.req.no} --with <card>`)})${test}`];
}

const nosOf = (cards) => cards.map((c) => c.no).join(' ');

// --onto C<n>: the change on its way whose text a new change of the same requirement is written on; without it, the text in force
export function writtenOn(ctx, req) {
  const b = ctx.board();
  if (!ctx.args.has('onto')) return { base: textOf(req), after: null };
  const raw = ctx.args.get('onto');
  if (raw == null || raw === true || !/^C\d+$/i.test(String(raw).trim())) throw new UsageError('--onto names the change on its way whose text this one is written on: C<n>', ctx.retry('--onto C<n>', { drop: ['onto'] }));
  const ch = ctx.resolve(String(raw).trim(), ['change']);
  const label = `C${ch.no}`;
  const p = ch.travels && !ch.dropped && !ch.inForce && !ch.applied ? partOn(ch, req) : null;
  if (p?.what !== 'edit') throw new Refusal(`${label} is no change on its way to the text of requirement ${req.no}: a change is written onto the text another leaves only on the same requirement, while that one is on its way; ${NONE}`, ctx.cmd(`show ${req.no}`));
  if (readsAgain(ch, req.id)) throw new Refusal(`${label} is to be read again (${readAgainText(ch)}): nothing is written onto its text until it is written again; ${NONE}`, ctx.cmd(`show ${label}`));
  const base = partBase(req, p);
  if (!base) throw new Refusal(`${label} was filed before the tool kept the text it is written on, and requirement ${req.no} has changed since: write this change on the text in force once ${label} comes into force or drops; ${NONE}`, ctx.cmd(`show ${label}`));
  return { base: leaves(base, p.set), after: ch };
}

// what --add-c adds is added to the text the change is written on
export function ontoSet(ctx, set, base) {
  const a = ctx.args;
  if (!a.has('onto') || !a.has('add-c') || a.has('replace-c') || a.has('c')) return set;
  const b = ctx.board();
  const added = parseCriteria(ctx, a.all('add-c'), b.config.landCheck()).filter((c) => !base.criteria.some((old) => old.text === c.text && old.by === c.by && (old.check ?? null) === (c.check ?? null)));
  const out = { ...set };
  if (added.length) out.criteria = [...base.criteria, ...added];
  else delete out.criteria;
  return out;
}

const PART_NAMES = { title: 'the title', plain: 'the plain line', doc: 'the document' };

function meetText(m) {
  return [...m.keys.map((k) => PART_NAMES[k]), ...m.criteria.map((c) => `the criterion "${cut(criterionText(c), 60)}"`)].join(' and ') || 'the whole requirement';
}

// whether a change on its way is written, through the changes between, onto the text another leaves
function standsOn(b, req, ch, other) {
  const seen = new Set();
  for (let id = partOn(ch, req)?.after; id && !seen.has(id); id = partOn(b.changes.get(id), req)?.after) {
    if (id === other.id) return true;
    seen.add(id);
  }
  return false;
}

// the change on its way a part is written onto, through the changes between, ending at one in force or at the text in force
function standsOnText(b, req, p) {
  const x = p.after ? b.changes.get(p.after) : null;
  if (!x) return 'the text in force';
  return x.inForce ? `the text in force, which C${x.no} brought` : `the text C${x.no} leaves`;
}

// A change of a requirement may not meet a change on its way to it, at the same part or criterion, unless it is written onto the text that one
// leaves: then it comes into force after it. Changes that meet nothing pass each other and come into force in either order.
export function refuseMeeting(ctx, req, base, set, after, self = null) {
  const b = ctx.board();
  const chain = new Set();
  for (let x = after; x && !chain.has(x.id);) {
    chain.add(x.id);
    const next = partOn(x, req)?.after;
    x = next ? b.changes.get(next) : null;
  }
  const met = [];
  for (const w of b.onItsWay(req)) {
    if (w.ch.id === self?.id || chain.has(w.ch.id) || (self && standsOn(b, req, w.ch, self))) continue;
    if (w.part.what === 'retire') {
      met.push({ ch: w.ch, text: 'the whole requirement, which it retires' });
      continue;
    }
    if (w.part.what !== 'edit') continue;
    const wb = partBase(req, w.part);
    const m = wb ? meets(base, set, wb, w.part.set ?? {}) : { keys: [], criteria: [] };
    if (m) met.push({ ch: w.ch, text: meetText(m) });
  }
  if (!met.length) return;
  const last = met.at(-1);
  const retire = met.find((x) => x.text.endsWith('which it retires'));
  const others = met.slice(0, -1).map((x) => `C${x.ch.no}`);
  if (retire) throw new Refusal(`C${retire.ch.no} is on its way to requirement ${req.no} and retires it: a change of its text waits until that one comes into force or drops; ${NONE}`, ctx.cmd(`show C${retire.ch.no}`));
  throw new Refusal(`C${last.ch.no} is on its way to requirement ${req.no} and changes ${last.text} too${others.length ? `, and so ${others.length > 1 ? 'do' : 'does'} ${others.join(' ')}` : ''}: a change on the same criterion is written onto the text C${last.ch.no} will leave, and comes into force after it; ${NONE}`,
    `do: ${ctx.retry(`--onto C${last.ch.no}`, { drop: ['onto'] })}; ${ctx.cmd(`show C${last.ch.no}`)} gives the text it leaves`);
}

export function travelsWith(b, ch) {
  const { live } = changeCards(b, ch);
  return `travelling with card${live.length === 1 ? '' : 's'} ${nosOf(live) || '(none left)'}`;
}

// how far a change that travels with cards is: k of n landed, the criteria no card names, the owner's yes
export function travelState(b, ch) {
  const { live, landed } = changeCards(b, ch);
  const agreed = changeAgreed(b, ch);
  const req = b.cards.get(ch.on);
  if (ch.dropped) return `dropped by ${ch.dropped.by}${ch.dropped.words ? ` ("${ch.dropped.words}")` : ''} on ${localDay(ch.dropped.at)}${ch.dropped.why ? `: ${ch.dropped.why}` : ''}: the earlier text holds`;
  if (ch.inForce) return `in force since ${localDay(ch.inForce.at)}: ${forceText(b, ch)}, and it is proven as a requirement is delivered`;
  const { open } = waitsOf(b, ch);
  const parts = [`${landed.length} of ${live.length} card${live.length === 1 ? '' : 's'} landed${open.length ? ` (waits for ${nosOf(open)})` : ''}`];
  const lacks = lackText(b, ch);
  if (lacks) parts.push(lacks);
  if (ch.held) parts.push(`waits for its account: the owner's words it was filed with agree it once every candidate is answered`);
  else if (!agreed && !ch.readAgain?.length && changeInWay(b, ch)) parts.push(`cannot be agreed: ${changeInWay(b, ch).why}`);
  else if (!agreed) parts.push(ch.what === 'new' ? `waits for the owner's yes on requirement ${req?.no}` : "waits for the owner's yes");
  const first = waitsFor(b, ch);
  if (first.length) parts.push(`comes into force after ${first.map((x) => `C${x.no}`).join(' ')}`);
  if (ch.readAgain?.length) parts.push('to be read again: it does not come into force until it is written again');
  if (ch.settle?.way === 'revert') parts.push(`the owner dropped card ${ch.settle.cards.map((id) => b.cards.get(id)?.no).join(' ')} and chose to revert what landed: it never comes into force, and it drops once its landed parts are reverted`);
  return `on its way: ${parts.join(', ')}`;
}

// the changes on their way a change is written onto, which come into force before it
function waitsFor(b, ch) {
  return [...new Set(changeParts(ch).filter((p) => p.what === 'edit' && p.after).map((p) => b.changes.get(p.after)))].filter((x) => x && !x.dropped && !x.applied && !x.inForce);
}

const REWRITTEN = { force: (x) => `C${x} came into force first`, drop: (x) => `C${x}, which it was written onto, was dropped`, revert: (x) => `C${x} was taken out of force`, rewrite: (x) => `C${x}, which it is written onto, was written again`, edit: () => 'the text in force was edited', apply: (x) => `C${x} was applied to the text in force`, hand: () => 'it was written again by hand' };

// how a change stands to the others on their way to the same requirements: what it is written onto, what is written onto it, how it was rewritten
function orderLines(ctx, b, ch) {
  const out = [];
  for (const p of changeParts(ch).filter((x) => x.what === 'edit')) {
    const req = b.cards.get(p.on);
    if (!req) continue;
    const prev = p.after ? b.changes.get(p.after) : null;
    if (prev && !prev.dropped) out.push(prev.inForce ? `written onto the text of requirement ${req.no} that C${prev.no} brought into force: if C${prev.no} is taken out of force, it is rewritten on the text in force when that is clean, and otherwise it is to be read again` : `written onto the text of requirement ${req.no} that C${prev.no} leaves: it comes into force after C${prev.no}; if C${prev.no} is dropped or taken out of force, it is rewritten on the text in force when that is clean, and otherwise it is to be read again`);
    const later = b.onItsWay(req).filter((w) => w.ch.id !== ch.id && w.part.what === 'edit' && w.part.after === ch.id);
    if (later.length && !ch.inForce && !ch.dropped) out.push(`written onto the text of requirement ${req.no} it leaves: ${later.map((w) => `C${w.ch.no}`).join(' ')}, which come${later.length === 1 ? 's' : ''} into force after it`);
  }
  for (const r of ch.rewrites) {
    const req = b.cards.get(r.on);
    const byNo = r.cause === 'hand' ? null : b.changes.get(r.by)?.no;
    const was = r.was.baseParts ? leaves(r.was.baseParts, r.was.set) : null;
    const now = r.baseParts ? leaves(r.baseParts, r.set) : null;
    out.push(`rewritten on ${localDay(r.at)} on the text of requirement ${req?.no} it then stood on, as ${(REWRITTEN[r.cause] ?? REWRITTEN.edit)(byNo)}${r.cause === 'hand' ? ` (by ${r.by})` : ''}`);
    if (was && now) out.push(...lineDiff(agreedText(was), agreedText(now)).slice(0, 20).map((l) => `  ${l}`));
  }
  if (ch.readAgain?.length && !ch.dropped && !ch.inForce) {
    const req = b.cards.get(ch.readAgain[0].on);
    out.push(`to be read again: ${readAgainText(ch)}; it does not come into force, its cards not started are held, and the workers of those in work were told; write it again on the text it stands on: ${ctx.cmd(`edit ${req?.no} --replace-c "<each criterion as it will read>" --in C${ch.no}`)} (with --onto C<n> onto a change before it), or ${ctx.cmd(`change drop C${ch.no} --why "…"`)}`);
  }
  return out;
}

// what a change in force did: one requirement reads its text, or each of its parts holds
export function forceText(b, ch) {
  const parts = changeParts(b.wholeOf(ch));
  if (parts.length === 1) return `requirement ${b.cards.get(ch.on)?.no} reads its text`;
  return `all ${parts.length} of its parts hold: ${parts.map((p) => partText(b, p)).join('; ')}`;
}

const reqNo = (b, id) => b.cards.get(id)?.no ?? '?';

// one part of a change, in words
export function partText(b, p) {
  if (p.what === 'new') return `requirement ${reqNo(b, p.on)} is new`;
  if (p.what === 'edit') return `the ${partsText(Object.keys(p.set ?? {}))} of requirement ${reqNo(b, p.on)} change${p.narrows ? ', narrowed' : ''}`;
  if (p.what === 'retire') return `requirement ${reqNo(b, p.on)} is retired${p.into?.length ? `, replaced by requirement ${p.into.map((id) => reqNo(b, id)).join(' ')}` : ''}`;
  if (p.what === 'rule') {
    const d = b.decisions.get(p.decision);
    if (!d) return 'a rule no longer on the board';
    const olds = d.replaces.map((id) => b.label(id)).join(' ');
    if (d.overturns) return `${olds} ends${d.text.startsWith(`${olds} no longer holds`) ? '' : `, with D${d.no} in its place: "${cut(d.text, 80)}"`}`;
    return olds ? `${olds} is replaced by D${d.no}: "${cut(d.text, 80)}"` : `D${d.no} holds: "${cut(d.text, 80)}"`;
  }
  if (p.what === 'prune') {
    const x = b.prunings.get(p.pruning);
    return x ? `X${x.no} prunes: ${cut(x.what, 80)}` : 'a pruning no longer on the board';
  }
  return p.what;
}

// --in C<n>: the change on its way a part joins; a change he agreed takes a part only with his words, which agree it too
export function inChange(ctx) {
  const raw = ctx.args.get('in');
  if (raw == null || raw === true || !/^C\d+$/i.test(String(raw).trim())) throw new UsageError('--in names the change the part joins: C<n>', ctx.retry('--in C<n>', { drop: ['in'] }));
  const ch = ctx.resolve(String(raw).trim(), ['change']);
  const b = ctx.board();
  const label = `C${ch.no}`;
  if (!ch.travels) throw new Refusal(`${label} travels with no card: only a change that travels with cards takes parts; ${NONE}`, ctx.cmd(`show ${label}`));
  if (ch.dropped || ch.inForce || ch.applied) throw new Refusal(`${label} is ${ch.inForce ? 'in force' : 'dropped'} already: a part joins a change still on its way; ${NONE}`, ctx.cmd(`show ${label}`));
  if (changeAgreed(b, ch)) ctx.requireOwner('promise', `adding a part to ${label}, which he agreed: his words agree the part too`);
  return ch;
}

// a part joins the change in one write with whatever it brings (a rule, a pruning, a new requirement)
export function addPart(ctx, ch, part, before = []) {
  const items = [...before, (prev) => ({ do: 'change.part', change: ch.id, part: typeof part === 'function' ? part(prev) : part })];
  ctx.append(items);
  return partLines(ctx, ch.id);
}

export function partLines(ctx, id) {
  const b = ctx.board();
  const now = b.changes.get(id);
  const p = now.parts.at(-1);
  ctx.out(`C${now.no} takes a part: ${partText(b, p)}; it holds nothing until C${now.no} comes into force, and then all ${changeParts(now).length} of its parts turn in that one write`);
  if (p.what === 'rule') ctx.out(`until then ${ruleNow(b, p)} holds as written for every other card; the workers of cards ${changeCards(b, now).live.map((c) => c.no).join(' ')} are told the rule as it will be`);
  const held = settleHeld(ctx, id);
  held.forEach((l) => ctx.out(l));
  if (!held.length) ctx.out(travelNext(ctx, ctx.board(), ctx.board().changes.get(id)));
  return p;
}

function ruleNow(b, p) {
  const d = b.decisions.get(p.decision);
  return d?.replaces.length ? d.replaces.map((id) => b.label(id)).join(' ') : 'no rule of it';
}

// the cards still to land under a requirement a change retires: each needs a place under a requirement that carries it on
function openUnder(b, ch, req) {
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !c.landed && !c.done && c.from_cards.includes(req.id) && !ch.cards.includes(c.id)).sort((x, y) => x.no - y.no);
}

export function unplaced(b, ch, p) {
  const req = b.cards.get(p.on);
  if (!req || (p.into ?? []).length === 1) return [];
  return openUnder(b, ch, req).filter((c) => !p.place?.[c.id]);
}

// why cards still to land stand in the way of a part that retires their requirement, and the command that places them
export function placing(b, ch, p, cards) {
  const req = b.cards.get(p.on);
  const to = (p.into ?? []).map((id) => reqNo(b, id));
  const what = to.length ? `a split of requirement ${req.no} into requirement ${to.join(' ')}` : `retiring requirement ${req.no}`;
  const into = to.length ? to.map((n) => `--into ${n}`).join(' ') : '--into <the requirement that carries it on>';
  return {
    why: `${what} would leave card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')}, still to land, under a requirement that promises nothing`,
    args: `retire ${req.no} --in C${ch.no} ${into} ${cards.map((c) => `--place ${c.no}:<${to.length ? to.join(' or ') : 'requirement'}>`).join(' ')}`,
  };
}

function unplacedRefusal(ctx, b, ch, p, cards) {
  const { why, args } = placing(b, ch, p, cards);
  return new Refusal(`${why}: each is placed under the requirement that carries its work on; ${NONE}`, `do: ${ctx.cmd(args)}; or drop ${cards.length > 1 ? 'them' : 'it'}`);
}

// which tests named on the criteria of a retired requirement go with them, and which stay with it
function testLines(b, ch, req, into) {
  const out = [];
  req.criteria.forEach((c, k) => {
    const named = [...req.probes.map((id) => b.probes.get(id)).filter((x) => x && !x.retired && x.criterion === k).map((x) => `P${x.no}`), ...(req.named?.[k]?.every ? [`every item ${req.named[k].check} lists`] : req.named?.[k]?.tests ?? [])];
    if (!named.length) return;
    const to = into.map((s) => ({ s, j: s.criteria.findIndex((x) => x.text === c.text && x.by === c.by) })).find((x) => x.j >= 0);
    out.push(to ? `the tests of criterion ${k + 1} of requirement ${req.no} (${named.join(', ')}) go with it to criterion ${to.j + 1} of requirement ${to.s.no} when C${ch.no} comes into force` : `the tests of criterion ${k + 1} of requirement ${req.no} (${named.join(', ')}) stay with it: no requirement it is replaced by carries that criterion word for word`);
  });
  return out;
}

// the requirement a part retires stays in the record, and points at the change that retired it and at what replaced it
export function cmdRetire(ctx) {
  const a = ctx.args;
  if (a.pos.length !== 1) throw new UsageError('retire takes one requirement', `${ctx.m} retire <requirement> --in C<n> [--into <requirement>]… [--place <card>:<requirement>]…`);
  if (!a.has('in')) throw new UsageError('a requirement is retired by a change that travels with cards, as one of its parts: give --in C<n>', ctx.retry('--in C<n>'));
  const b = ctx.board();
  const req = parseCards(ctx, a.pos, { what: 'requirement' })[0];
  if (req.kind !== 'requirement') throw new Refusal(`card ${req.no} is no requirement: only a requirement is retired; ${NONE}`, ctx.cmd(`drop ${req.no} --why "…"`));
  if (req.mark === 'dropped') throw new Refusal(`requirement ${req.no} is ${req.retired ? 'retired' : 'dropped'} already; ${NONE}`, ctx.cmd(`show ${req.no}`));
  if (!req.accepted) throw new Refusal(`requirement ${req.no} is not agreed: it promises nothing yet, so there is nothing to retire; drop it instead; ${NONE}`, ctx.cmd(`drop ${req.no} --why "…"`));
  const ch = inChange(ctx);
  const own = partOn(ch, req);
  if (own && own.what !== 'retire') throw new Refusal(`C${ch.no} ${own.primary ? 'is filed on' : 'changes'} requirement ${req.no} already (${partText(b, own)}): a change has one part on a requirement; ${NONE}`, ctx.cmd(`show C${ch.no}`));
  const other = b.onItsWay(req).find((w) => w.ch.id !== ch.id);
  if (other) throw new Refusal(`C${other.ch.no} is on its way to requirement ${req.no} already (${cut(other.ch.summary, 80)}): it waits until that one comes into force or drops; ${NONE}`, ctx.cmd(`show C${other.ch.no}`));
  const into = a.has('into') ? parseCards(ctx, a.all('into'), { what: 'requirements that replace it' }) : (own?.into ?? []).map((id) => b.cards.get(id)).filter(Boolean);
  for (const s of into) {
    const part = partOn(ch, s);
    if (s.id === req.id) throw new Refusal(`requirement ${req.no} cannot replace itself; ${NONE}`, ctx.retry('', { drop: ['into'] }));
    if (s.kind !== 'requirement' || s.mark === 'dropped') throw new Refusal(`card ${s.no} is no requirement in the tree: a retired requirement is replaced by a requirement; ${NONE}`, ctx.cmd(`show ${s.no}`));
    if (part?.what === 'retire') throw new Refusal(`requirement ${s.no} is retired by C${ch.no} too: it replaces nothing; ${NONE}`, ctx.cmd(`show C${ch.no}`));
    if (!s.accepted && part?.what !== 'new') throw new Refusal(`requirement ${s.no} is not agreed, and C${ch.no} does not bring it: file it as a part of the change first (${ctx.m} add "<title>" --kind requirement --plain "…" --c "<criterion>" --in C${ch.no}); ${NONE}`, ctx.cmd(`show ${s.no}`));
  }
  const place = {};
  for (const raw of a.all('place')) {
    const m = String(raw).match(/^\s*(\S+?)\s*:\s*(\S+)\s*$/);
    if (!m) throw new UsageError(`--place takes <card>:<requirement>, got ${raw}`, ctx.retry('--place <card>:<requirement>', { drop: ['place'] }));
    const [c] = parseCards(ctx, [m[1]], { what: 'card' });
    const [to] = parseCards(ctx, [m[2]], { what: 'requirement' });
    if (!into.some((s) => s.id === to.id)) throw new Refusal(`--place puts card ${c.no} under requirement ${to.no}, which is not one that replaces requirement ${req.no}: give it with --into; ${NONE}`, ctx.retry(`--into ${to.no}`));
    if (!openUnder(b, ch, req).some((x) => x.id === c.id)) throw new Refusal(`card ${c.no} is no card still to land under requirement ${req.no}: only those are placed; ${NONE}`, ctx.cmd(`show ${c.no}`));
    place[c.id] = to.id;
  }
  const part = { what: 'retire', on: req.id, into: into.map((s) => s.id), place: { ...(own?.place ?? {}), ...place } };
  const left = unplaced(b, ch, part);
  if (left.length) throw unplacedRefusal(ctx, b, ch, part, left);
  const later = into.length === 1 ? openUnder(b, ch, req) : [];
  addPart(ctx, ch, part);
  if (later.length) ctx.out(`card${later.length > 1 ? 's' : ''} ${later.map((c) => c.no).join(' ')}, still to land under requirement ${req.no}, go under requirement ${into[0].no} when C${ch.no} comes into force`);
  testLines(ctx.board(), ch, req, into).forEach((l) => ctx.out(l));
}

function accountNext(ctx, label) {
  return `next: answer every candidate of its account: ${ctx.cmd(`change account ${label} <requirement, D<n> or C<n>>… --as untouched --why "…"`)}`;
}

function travelNext(ctx, b, ch) {
  const label = `C${ch.no}`;
  if (ch.held) return accountNext(ctx, label);
  if (ch.inForce) return `${label} is in force: ${forceText(b, ch)}`;
  if (changeAgreed(b, ch)) return `agreed by the owner: on its way; ${ctx.m} show ${label} says how far it is`;
  if (unanswered(b, ch).length) return accountNext(ctx, label);
  if (ch.what === 'new') return `next: the owner's yes on requirement ${b.cards.get(ch.on)?.no} agrees it with its cards: ${ctx.cmd(`accept ${b.cards.get(ch.on)?.no} --words "<his exact words>"`)}; or ${ctx.cmd(`change drop ${label} --why "…"`)}`;
  return `next: one question to the owner with what it changes; his yes agrees it: ${ctx.cmd(`change agree ${label} --words "<his exact words>"`)}; or ${ctx.cmd(`change drop ${label} --why "…"`)}`;
}

// the cards a change is on its way with, by the card: a card may build one change at a time
export function changesOfCard(b, card) {
  return [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && ch.cards.includes(card.id));
}

export function waitsAsProposal(ctx, ch) {
  if (ctx.isOwner || ctx.applying) return null;
  const t = touchOf(ctx.board(), ch);
  return t.under ? t : null;
}

function stateText(ch, b) {
  if (ch.travels && b) return travelState(b, ch);
  const inWay = b && !ch.applied && !ch.dropped ? changeInWay(b, ch) : null;
  if (inWay && !b.overtaken(ch)) return `cannot be applied: ${inWay.why}${inWay.step ? `; ${inWay.step}` : ''}`;
  if (inWay) return `cannot be applied: ${ch.rules.filter((id) => !b.ruleStands(id)).map((id) => noLonger(b, id)).join('; ')}. Drop it`;
  if (ch.applied) return `applied by ${ch.applied.by}${ch.applied.words ? ` ("${ch.applied.words}")` : ''} on ${localDay(ch.applied.at)}`;
  if (ch.dropped) return `dropped by ${ch.dropped.by}${ch.dropped.words ? ` ("${ch.dropped.words}")` : ''} on ${localDay(ch.dropped.at)}${ch.dropped.why ? `: ${ch.dropped.why}` : ''}: the earlier text holds`;
  return 'proposed: it waits, and the earlier text holds';
}

function editDiff(b, ch) {
  const card = b.cards.get(ch.on);
  if (!card || !ch.set) return [];
  const from = ch.baseParts ?? (ch.base == null ? textOf(card) : null);
  if (!from) return lineDiff(ch.base, agreedText({ ...card, ...ch.set, criteria: ch.set.criteria ?? card.criteria }));
  return lineDiff(agreedText(from), agreedText(leaves(from, ch.set)));
}

export function changeLines(ctx, ch) {
  const b = ctx.board();
  const out = [`C${ch.no} · a change ${ch.travels ? `that travels with cards: ${ch.summary}, ${travelsWith(b, ch)}` : `above: ${ch.summary}`}`];
  out.push(`by ${ch.by}${ch.words ? ` ("${ch.words}")` : ''} on ${localDay(ch.at)}`);
  out.push(stateText(ch, b));
  if (ch.travels) out.push(...orderLines(ctx, b, ch));
  const parts = changeParts(ch);
  if (parts.length > 1) out.push(`its ${parts.length} parts, which turn together in the write that brings it into force:`, ...parts.map((p, i) => `  ${i + 1}. ${partText(b, p)}`));
  if (ch.travels) {
    const agreed = changeAgreed(b, ch);
    if (agreed) out.push(`agreed by ${agreed.by}${agreed.words ? ` ("${agreed.words}")` : ''}${agreed.at ? ` on ${localDay(agreed.at)}` : ''}`);
    if (!ch.inForce && !ch.dropped) out.push(`${forceRule(b, ch)}; until then the earlier text holds`, ...lackNext(ctx, b, ch));
    for (const o of ch.outs) out.push(`in force from ${localDay(o.at)}, out of force on ${localDay(o.out.at)}: B${b.batches.get(o.out.batch)?.no} that brought a card of it was reverted`);
  }
  if (ch.what === 'edit') {
    const diff = editDiff(b, ch);
    if (diff.length) out.push('it would read:', ...diff.slice(0, 40).map((l) => `  ${l}`));
  }
  if (!ch.applied && !ch.dropped && !ch.inForce) {
    const t = touchOf(b, ch);
    out.push(...touchLines(b, t), `C${ch.no} touches ${countsText(t)}`, ...candidateLines(b, candidatesOf(b, ch)), ...accountLines(ctx, b, ch), ch.travels ? travelNext(ctx, b, ch) : nextLine(ctx, ch));
  } else {
    if (ch.touched) out.push(`when proposed it touched ${countsText({ requirements: { length: ch.touched.requirements }, inWork: { length: ch.touched.inWork }, checks: { length: ch.touched.checks }, other: ch.touched.other ?? 0 })}`);
    if (Object.keys(ch.account ?? {}).length) out.push(...accountLines(ctx, b, ch));
  }
  out.push(...siftedLines(b, ch.id));
  return out;
}

function travelJson(b, ch) {
  const { live, landed } = changeCards(b, ch);
  const agreed = changeAgreed(b, ch);
  return {
    cards: live.map((c) => c.no), landed: landed.map((c) => c.no),
    lacks: ch.inForce || ch.dropped ? [] : waitsOf(b, ch).lacking.map((x) => ({ requirement: x.req.no, criterion: criterionText(x.c) })),
    agreed: agreed ? { by: agreed.by, words: agreed.words ?? null, at: agreed.at ?? null } : null,
    inForce: ch.inForce ? { at: ch.inForce.at, by: ch.inForce.by } : null,
    outs: ch.outs.map((o) => ({ in: o.at, out: o.out.at, batch: `B${b.batches.get(o.out.batch)?.no}` })),
    settle: ch.settle ? { way: ch.settle.way, cards: ch.settle.cards.map((id) => b.cards.get(id)?.no), by: ch.settle.by, words: ch.settle.words } : null,
    after: waitsFor(b, ch).map((x) => `C${x.no}`),
    rewrites: ch.rewrites.map((r) => ({ requirement: b.cards.get(r.on)?.no ?? null, cause: r.cause, by: r.cause === 'hand' ? r.by : r.by ? `C${b.changes.get(r.by)?.no}` : null, at: r.at })),
    readAgain: (ch.readAgain ?? []).map((x) => ({ requirement: x.onNo, cause: x.cause, by: x.byNo ? `C${x.byNo}` : null, at: x.at })),
  };
}

export function changeJson(b, ch) {
  const open = !ch.applied && !ch.dropped && !ch.inForce;
  return {
    label: `C${ch.no}`, what: ch.what, summary: ch.summary, by: ch.by, day: localDay(ch.at), at: ch.at,
    on: ch.what === 'lift' ? b.label(ch.on) : ch.on?.startsWith?.('tag:') ? { tag: ch.on.slice(4) } : ch.on ? { card: b.cards.get(ch.on)?.no ?? null } : null,
    rules: (ch.rules ?? []).map((id) => b.label(id)),
    state: ch.applied ? 'applied' : ch.dropped ? 'dropped' : ch.inForce ? 'in force' : ch.travels && changeAgreed(b, ch) ? 'on its way' : 'proposed',
    ...(ch.travels ? { travels: travelJson(b, ch), parts: changeParts(ch).map((p) => ({ what: p.what, ...(p.on ? { requirement: b.cards.get(p.on)?.no ?? null } : {}), ...(p.after ? { onto: `C${b.changes.get(p.after)?.no}` } : {}), ...(p.into ? { into: p.into.map((id) => b.cards.get(id)?.no ?? null) } : {}), ...(p.decision ? { rule: b.label(p.decision) } : {}), ...(p.pruning ? { pruning: b.label(p.pruning) } : {}), text: partText(b, p) })) } : {}),
    applied: ch.applied, dropped: ch.dropped,
    diff: ch.what === 'edit' ? editDiff(b, ch) : null,
    touches: open ? touchJson(b, touchOf(b, ch)) : null,
    candidates: open ? candidatesJson(b, candidatesOf(b, ch)) : null,
    account: accountJson(b, ch),
    held: ch.held ? { words: ch.held.words ?? null, at: ch.held.at } : null,
    touched: ch.touched ?? null,
    ...(b.siftsOn(ch.id).length ? { sifted: siftedJson(b, ch.id) } : {}),
  };
}

export function changeRow(b, ch) {
  const t = ch.travels ? `${travelsWith(b, ch)} · ${travelState(b, ch)}` : !ch.applied && !ch.dropped ? `touches ${countsText(touchOf(b, ch))}` : ch.applied ? 'applied' : 'dropped';
  return { line: `C${ch.no} · ${cut(ch.summary, 100)} · ${t}`, json: changeJson(b, ch) };
}

const REPLAY = {
  prune: { run: (x) => R.cmdPrune(x), booleans: ['branch'] },
  decide: { run: (x) => B.cmdDecide(x), booleans: ['boundary'] },
  overturn: { run: (x) => B.cmdOverturn(x), booleans: [] },
};

// his yes in the chat may name the text he read, by the mark the list shows with it
function refuseOtherText(ctx, ch) {
  const read = ctx.args.get('read');
  if (read === undefined || String(read).trim() === changeMark(ctx.board(), ch)) return;
  throw new Refusal(`C${ch.no} does not read as he read it; ${NONE}`, `do: show it to him as it reads now (${ctx.cmd('owner')}) and record his yes to that`);
}

function replay(ctx, ch) {
  const [command, ...rest] = ch.argv;
  const how = REPLAY[command];
  if (!how) throw new Refusal(`C${ch.no} holds a command the tool does not replay (${command}); ${NONE}`, ctx.cmd(`change drop C${ch.no} --why "…"`));
  const w = ctx.isOwner ? ['--words', ctx.who.words, ...(ctx.who.via && ctx.who.via !== 'lead' ? ['--by', ctx.who.via] : [])] : ctx.args.has('by') ? ['--by', ctx.args.get('by')] : [];
  const sub = new Ctx({ args: parseArgs([...rest, ...w], new Set(how.booleans)), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command });
  sub.root = ctx.root;
  sub.draft = ctx.draft;
  sub.applying = { change: ch.id };
  how.run(sub);
  ctx.invalidate();
  return sub.lines;
}

function applyEdit(ctx, ch) {
  const b = ctx.board();
  const card = b.cards.get(ch.on);
  const staleBefore = new Set(below(b, card).filter((c) => b.suspended(c)).map((c) => c.id));
  const carriedBelow = b.dropsCarriedCriteria(card, ch.set);
  const untouched = untouchedUnder(b, b.changes.get(ch.id) ?? ch, card);
  ctx.append([{ do: 'card.edit', card: card.id, set: ch.set, change: ch.id, tests: OWN_TESTS, ...(carriedBelow ? { carriedBelow: true } : {}), ...(untouched.length ? { untouched } : {}) }]);
  const follow = 'title' in ch.set ? B.followTitle(ctx, card.title, card.id) : null;
  const nb = ctx.board();
  const now = nb.cards.get(card.id);
  const lines = [`${card.no} edited: ${Object.keys(ch.set).join(', ')} · ${B.cardLine(ctx, now)}`, ...(follow ? [follow] : []), `the change touches ${countsText(touchOf(nb, ch))}`];
  const stale = below(nb, now).filter((c) => nb.suspended(c) && !staleBefore.has(c.id));
  if (stale.length) lines.push(staleLine(ctx, now, stale));
  if (untouched.length) lines.push(`answered in its account, so not stale: ${untouched.map((id) => nb.cards.get(id)?.no).join(' ')}`);
  return lines;
}

// the requirements under a changed text the account of a change answers: somebody said what happens to each, so they keep their agreement
function untouchedUnder(b, ch, req) {
  const under = new Set(below(b, req).filter((c) => c.kind === 'requirement').map((c) => c.id));
  return Object.keys(ch.account ?? {}).filter((id) => under.has(id));
}

// what a write did to the changes on their way: each rewritten on a new text, said once
export function rewriteLines(b, cause, kind) {
  const out = [];
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.inForce) continue;
    for (const r of ch.rewrites.filter((x) => x.by === cause.id && x.cause === kind && x.n === ch.rewrites.at(-1).n)) {
      const req = b.cards.get(r.on);
      out.push(`C${ch.no} rewritten on ${standsOnText(b, req, partOn(ch, req) ?? {})} of requirement ${req?.no}, as ${REWRITTEN[kind](cause.no)}: it changes what it changed before, and nothing else`);
    }
  }
  return out;
}

export function staleLine(ctx, above, stale) {
  return `stale now, agreed under the earlier text of requirement ${above.no}: ${stale.map((c) => c.no).join(' ')}; each is suspended (no card is built toward it, no reviewer enforces it) until it is agreed again (${ctx.cmd(`accept ${stale[0].no} --words "…"`)}), rewritten or pruned`;
}

function cmdApply(ctx, ch) {
  const label = `C${ch.no}`;
  if (ch.travels) {
    const b = ctx.board();
    throw new Refusal(`${label} travels with cards and is never applied: ${forceRuleIn(b, ch)}; ${travelState(b, ch)}; ${NONE}`, changeAgreed(b, ch) ? ctx.cmd(`show ${label}`) : travelNext(ctx, b, ch).replace(/^next: /, 'do: '));
  }
  if (!ctx.isOwner) {
    if (!ctx.isSession) {
      const who = ctx.agentHere() ?? ctx.who.by;
      throw new Refusal(`${who} proposes changes and never applies one: ${label} holds once the owner says yes; ${NONE}`, ctx.cmd(`show ${label}`));
    }
    throw new Refusal(`${label} is the owner's: it ${{ prune: 'prunes a branch', lift: 'lifts a pruning', edit: 'changes the text of an agreed requirement', rule: 'changes a rule, which only his words change' }[ch.what]}; ${NONE}`, `do: ask him one question with what it touches, and apply it on his yes: ${ctx.cmd(`change apply ${label} --words "<his exact words>"`)}`);
  }
  refuseInWay(ctx, ch);
  openAccount(ctx, ch, 'applied');
  const before = readingAgainKeys(ctx.board());
  const lines = ch.what === 'edit' ? applyEdit(ctx, ch) : replay(ctx, ch);
  ctx.append([{ do: 'change.apply', change: ch.id }]);
  ctx.out(`${label} applied`);
  // the replay of a change of a rule opens with the line that names what it recorded, and the answer to applying it ends with that line
  const [recorded, ...said] = ch.what === 'rule' ? lines : [null, ...lines];
  [...said.filter((l) => ch.what === 'rule' || !l.startsWith('read as:')), ...tellReadAgain(ctx, before), ...(recorded ? [recorded] : [])].forEach((l) => ctx.out(l));
}

function cmdDrop(ctx, ch) {
  const label = `C${ch.no}`;
  const why = ctx.args.get('why');
  if (ch.travels) {
    const b = ctx.board();
    const { live, landed } = changeCards(b, ch);
    if (landed.length) throw new Refusal(`${label} is partly in the product: ${landed.length} of ${live.length} of its cards landed (${nosOf(landed)}), so dropping it would leave work no promise describes; ${NONE}`, `do: the owner chooses one of two ways as he drops its cards still open (${nosOf(live.filter((c) => !landed.includes(c))) || 'none'}): narrow the promise to what landed, or revert what landed: ${ctx.cmd(`drop ${live.find((c) => !landed.includes(c))?.no ?? '<card>'} --why "…" --words "<his exact words>" --narrow --replace-c "<each criterion as it reads with what landed>"`)}, or ${ctx.cmd(`drop ${live.find((c) => !landed.includes(c))?.no ?? '<card>'} --why "…" --words "<his exact words>" --revert`)}`);
  }
  if (!ctx.isOwner && (why == null || !hasWords(why))) throw new UsageError(`dropping ${label} needs --why`, ctx.retry('--why "…"', { drop: ['why'] }));
  const before = readingAgainKeys(ctx.board());
  ctx.append([{ do: 'change.drop', change: ch.id, why: why ?? undefined }]);
  ctx.out(`${label} dropped: the earlier text holds`);
  rewriteLines(ctx.board(), ch, 'drop').forEach((l) => ctx.out(l));
  tellReadAgain(ctx, before).forEach((l) => ctx.out(l));
}

// what the owner's yes on a change that travels with cards needs first: every candidate of its account answered, and every requirement it retires placed
export function readyToAgree(ctx, ch) {
  refuseInWay(ctx, ch);
  openAccount(ctx, ch, 'agreed');
}

// his yes is taken only while it can do what it says: his list offers it by the same answer (yes.mjs)
function refuseInWay(ctx, ch) {
  const inWay = changeInWay(ctx.board(), ch);
  if (!inWay) return;
  if (inWay.rules) refuseReplaced(ctx, inWay.rules.map((id) => namedOn(ctx.board(), id).thing), { held: true, change: ch.id, drop: ch.travels ? null : ch });
  const move = ctx.cmd(inWay.args);
  throw new Refusal(`${inWay.why}${inWay.more ?? ''}; ${NONE}`, inWay.step ? `do: ${inWay.step}: ${move}` : move);
}

function cmdAgree(ctx, ch) {
  const label = `C${ch.no}`;
  const b = ctx.board();
  if (!ch.travels) throw new Refusal(`${label} travels with no card: it is applied, not agreed`, ctx.cmd(`change apply ${label} --words "<his exact words>"`));
  if (ch.what === 'new') throw new Refusal(`${label} brings requirement ${b.cards.get(ch.on)?.no}: the owner's yes on that requirement agrees it with its cards; ${NONE}`, ctx.cmd(`accept ${b.cards.get(ch.on)?.no} --words "<his exact words>"`));
  if (ch.held) throw new Refusal(`${label} is agreed by the owner's words it was filed with once its account answers every candidate: ${unanswered(b, ch).length} still unanswered`, ctx.cmd(`show ${label}`));
  if (changeAgreed(b, ch)) throw new Refusal(`${label} is agreed already: ${travelState(b, ch)}`, ctx.cmd(`show ${label}`));
  ctx.requireOwner('promise', `agreeing ${label}, a change to what a requirement promises`);
  readyToAgree(ctx, ch);
  ctx.append([{ do: 'change.agree', change: ch.id }]);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  const parts = changeParts(now);
  ctx.out(`${label} agreed${parts.length > 1 ? `, all ${parts.length} of its parts with one yes` : ''}: ${now.inForce ? `in force now: ${forceText(nb, now)}` : `${travelState(nb, now)}; ${forceRuleIn(nb, now)}`}`);
  if (parts.length > 1 && !now.inForce) parts.forEach((p, i) => ctx.out(`  ${i + 1}. ${partText(nb, p)}`));
  if (now.inForce) rewriteLines(nb, now, 'force').forEach((l) => ctx.out(l));
}

const SHOW_WHY = { edit: 'its text changes', new: 'is new', retire: 'is retired', prune: 'is pruned', lift: 'its pruning is lifted' };
const showName = (c) => `${c.kind === 'requirement' ? 'requirement' : 'card'} ${c.no} · ${c.title}`;

// A change in force has already changed the text in force, so it is read against the text it stood on.
function cmdShow(ctx, ch) {
  const b = ctx.board();
  const label = `C${ch.no}`;
  const done = !!(ch.applied || ch.inForce);
  const parts = ch.travels ? changeParts(ch) : [{ what: ch.what, on: ch.on, set: ch.set, base: ch.base, baseParts: ch.baseParts ?? null, after: ch.after ?? null }];
  const texts = [];
  const others = [];
  for (const p of parts) {
    const req = b.cards.get(p.on);
    if (req && p.what === 'new') texts.push({ req, lines: lineDiff('', agreedText(req)) });
    else if (req && p.what === 'edit' && p.set) {
      const from = partBase(req, p) ?? textOf(req);
      texts.push({ req, lines: lineDiff(agreedText(done ? from : textOf(req)), agreedText(leaves(from, p.set))) });
    } else if (ch.travels) others.push(partText(b, p));
  }
  const touched = new Map();
  const mark = (c, why) => {
    if (c && live(c) && !touched.has(c.id)) touched.set(c.id, { card: c, why });
  };
  for (const p of parts) mark(b.cards.get(p.on), SHOW_WHY[p.what] ?? 'is in the change');
  for (const c of changeCards(b, ch).live) mark(c, 'builds it');
  const reaches = [touchOf(b, ch), ...(ch.parts ?? []).filter((p) => p.on || p.decision).map((p) => touchOf(b, { what: p.what, on: p.on, rules: p.decision ? [p.decision] : [], scope: p.scope ?? [] }))];
  for (const t of reaches) {
    t.requirements.forEach((c) => mark(c, 'a requirement under it'));
    t.inWork.forEach((c) => mark(c, `in work in B${b.batchOf(c).no}`));
  }
  const under = [...new Set(parts.filter((p) => p.what === 'edit' && b.cards.get(p.on)).map((p) => p.on))].map((id) => ({
    req: b.cards.get(id),
    cards: below(b, b.cards.get(id)).sort((x, y) => x.no - y.no).map((c) => ({ card: c, why: touched.get(c.id)?.why ?? null })),
  }));
  const state = ch.travels ? travelState(b, ch) : stateText(ch, b);
  const lines = [
    `${label} · a change ${ch.travels ? `that travels with cards: ${ch.summary}, ${travelsWith(b, ch)}` : `above: ${ch.summary}`}`,
    `the words it came from: ${ch.words ? `"${ch.words}"` : 'none'}, filed by ${ch.by} on ${localDay(ch.at)}`,
    state,
  ];
  if (!texts.length) lines.push('it changes the text of no requirement');
  else lines.push(done ? 'the text it changed, against the text it stood on:' : 'the proposed text against the text in force:');
  for (const t of texts) {
    lines.push(`  ${showName(t.req)}`);
    if (t.lines.length) lines.push(...t.lines.map((l) => `    ${l}`));
    else lines.push('    the same as the text it is compared with');
  }
  if (others.length) lines.push('its other parts:', ...others.map((o) => `  ${o}`));
  lines.push(touched.size ? 'the cards it touches:' : 'it touches no card', ...[...touched.values()].map(({ card, why }) => `  ${showName(card)}: ${why}`));
  for (const u of under) {
    lines.push(u.cards.length ? `the cards under ${showName(u.req)}, and whether ${label} touches each:` : `no card hangs under ${showName(u.req)}`);
    lines.push(...u.cards.map(({ card, why }) => `  ${showName(card)}: ${label} ${why ? `touches it (${why})` : 'does not touch it'}`));
  }
  if (ctx.json) return {
    label, summary: ch.summary, words: ch.words ?? null, by: ch.by, day: localDay(ch.at), state,
    texts: texts.map((t) => ({ requirement: t.req.no, title: t.req.title, lines: t.lines })),
    others,
    touches: [...touched.values()].map(({ card, why }) => ({ card: card.no, kind: card.kind, title: card.title, why })),
    under: under.map((u) => ({ requirement: u.req.no, title: u.req.title, cards: u.cards.map(({ card, why }) => ({ card: card.no, kind: card.kind, title: card.title, touched: why != null, why })) })),
  };
  lines.forEach((l) => ctx.out(l));
}

export function cmdChange(ctx) {
  const [verb, label, ...rest] = ctx.args.pos;
  const b = ctx.board();
  if (!verb || verb === 'list') {
    const list = ctx.args.bool('all') ? [...b.changes.values()].sort((x, y) => x.no - y.no) : [...new Set([...b.pendingChanges(), ...[...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce)])].sort((x, y) => x.no - y.no);
    const rows = list.map((ch) => changeRow(b, ch));
    if (ctx.json) return rows.map((r) => r.json);
    if (!rows.length) ctx.out(ctx.args.bool('all') ? 'no change above was ever proposed' : 'no change above waits');
    rows.forEach((r) => ctx.out(r.line));
    return;
  }
  if (!['show', 'apply', 'drop', 'agree', 'account'].includes(verb)) throw new UsageError(`change takes show, apply, agree, account or drop, got ${verb}`, `${ctx.m} change show <C>   or   ${ctx.m} change apply <C> --words "…"   or   ${ctx.m} change agree <C> --words "…"   or   ${ctx.m} change account <C> <requirement, D<n> or C<n>>… --as untouched --why "…"   or   ${ctx.m} change drop <C> --why "…"`);
  if (!label || (rest.length && verb !== 'account')) throw new UsageError(`change ${verb} needs one change`, `${ctx.m} change ${verb} <C>`);
  const ch = ctx.resolve(label, ['change']);
  if (verb === 'show') return cmdShow(ctx, ch);
  if (ch.applied || ch.dropped || ch.inForce) throw new Refusal(`C${ch.no} is ${ch.applied ? 'applied' : ch.dropped ? 'dropped' : 'in force'} already: ${stateText(ch, b)}`, ctx.cmd(`show C${ch.no}`));
  if (verb === 'account') return cmdAccount(ctx, ch, rest);
  if (verb !== 'drop') refuseOtherText(ctx, ch);
  if (verb === 'apply') return cmdApply(ctx, ch);
  if (verb === 'agree') return cmdAgree(ctx, ch);
  return cmdDrop(ctx, ch);
}
