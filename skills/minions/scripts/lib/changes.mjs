import { NEXT } from './store.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { criterionText, parseCards } from './input.mjs';
import { agreedText, OWN_TESTS, changeCards, changeAgreed, changeParts, partOn } from './state.mjs';
import { Refusal, UsageError, hasWords, cut, plural, localDay, lineDiff } from './util.mjs';
import * as B from './cmd-board.mjs';
import * as R from './requirements.mjs';
import { siftChange, siftedLines, siftedJson } from './sift.mjs';
import { candidatesOf, candidateLines, candidatesJson } from './candidates.mjs';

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

export function touchJson(b, t) {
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

export function keepable(ch) {
  return !ch.owner && ch.what !== 'prune' && ch.what !== 'lift';
}

function nextLine(ctx, ch) {
  const label = `C${ch.no}`;
  const his = ctx.cmd(`change apply ${label} --words "<his exact words>"`);
  const drop = ctx.cmd(`change drop ${label} --why "…"`);
  if (!keepable(ch)) return `next: it is the owner's: one question to him with what it touches, applied on his yes: ${his}; or ${drop}`;
  return `next: if it alters nothing the owner gets, the session applies it: ${ctx.cmd(`change apply ${label} --note "<why it alters nothing he gets>"`)}; any other change is one question to him with what it touches, applied on his yes: ${his}; or ${drop}`;
}

const PART = { title: 'title', plain: 'plain line', criteria: 'criteria', doc: 'document', why: 'why' };

export function partsText(keys) {
  const named = keys.map((k) => PART[k] ?? k);
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
}

export function proposeChange(ctx, { what, on, set, base, argv, rules, scope, owner, summary, cards, also = [] }) {
  const b = ctx.board();
  const t = touchOf(b, { what, on, rules, scope });
  const [e] = ctx.append([{ do: 'change', no: NEXT, what, on, set, base, argv, summary, touched: touchJson(b, t).counts, ...(rules?.length ? { rules } : {}), ...(scope?.length ? { scope } : {}), ...(owner ? { owner: true } : {}), ...(cards?.length ? { cards } : {}) }, ...also]);
  const nb = ctx.board();
  const ch = nb.changes.get(e.id);
  if (ch.travels) ctx.out(`C${ch.no} filed: ${summary}, ${travelsWith(nb, ch)}. ${FORCE_TEXT}; the earlier text holds meanwhile, and it is what reviewers, proofs and findings read`);
  else ctx.out(`C${ch.no} proposed: ${summary}. Nothing of it holds until it is applied: the earlier text holds meanwhile`);
  touchLines(nb, t).forEach((l) => ctx.out(l));
  ctx.out(`C${ch.no} touches ${countsText(t)}`);
  candidateLines(nb, candidatesOf(nb, ch)).forEach((l) => ctx.out(l));
  siftChange(ctx, ch, ch.what === 'edit' ? ['It would read:', ...editDiff(nb, ch)] : []).forEach((l) => ctx.out(l));
  ctx.out(ch.travels ? travelNext(ctx, nb, ch) : nextLine(ctx, ch));
  return ch;
}

// A change that travels with cards is agreed by the owner's yes and comes into force by itself, in the write after which its cutting is finished and its last card is in.
export const FORCE_TEXT = 'It comes into force by itself, in the write after which cutting it is finished and every card of it has landed';

const nosOf = (cards) => cards.map((c) => c.no).join(' ');

export function travelsWith(b, ch) {
  const { live } = changeCards(b, ch);
  return `travelling with card${live.length === 1 ? '' : 's'} ${nosOf(live) || '(none left)'}`;
}

// how far a change that travels with cards is: k of n landed, cutting, the owner's yes
export function travelState(b, ch) {
  const { live, landed } = changeCards(b, ch);
  const agreed = changeAgreed(b, ch);
  const req = b.cards.get(ch.on);
  if (ch.dropped) return `dropped by ${ch.dropped.by}${ch.dropped.words ? ` ("${ch.dropped.words}")` : ''} on ${localDay(ch.dropped.at)}${ch.dropped.why ? `: ${ch.dropped.why}` : ''}: the earlier text holds`;
  if (ch.inForce) return `in force since ${localDay(ch.inForce.at)}: ${forceText(b, ch)}, and it is proven as a requirement is delivered`;
  const parts = [`${landed.length} of ${live.length} card${live.length === 1 ? '' : 's'} landed${landed.length < live.length ? ` (waits for ${nosOf(live.filter((c) => !landed.includes(c)))})` : ''}`];
  parts.push(ch.cut ? 'cutting finished' : 'cutting not finished');
  if (!agreed) parts.push(ch.what === 'new' ? `waits for the owner's yes on requirement ${req?.no}` : "waits for the owner's yes");
  if (ch.settle?.way === 'revert') parts.push(`the owner dropped card ${ch.settle.cards.map((id) => b.cards.get(id)?.no).join(' ')} and chose to revert what landed: it never comes into force, and it drops once its landed parts are reverted`);
  return `on its way: ${parts.join(', ')}`;
}

// what a change in force did: one requirement reads its text, or each of its parts holds
export function forceText(b, ch) {
  const parts = changeParts(ch);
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
    const olds = d.replaces.map((id) => `D${b.decisions.get(id)?.no}`).join(' ');
    if (d.overturns) return `${olds} ends${d.text.startsWith(`${olds} no longer holds`) ? '' : `, with D${d.no} in its place: "${cut(d.text, 80)}"`}`;
    return olds ? `${olds} is replaced by D${d.no}: "${cut(d.text, 80)}"` : `D${d.no} holds: "${cut(d.text, 80)}"`;
  }
  if (p.what === 'narrow') return `D${b.decisions.get(p.decision)?.no} is narrowed to ${(p.scope ?? []).join(' ')}`;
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
  if (changeAgreed(b, ch)) ctx.requireOwner(`adding a part to ${label}, which he agreed: his words agree the part too`);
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
  if (p.what === 'rule' || p.what === 'narrow') ctx.out(`until then ${ruleNow(b, p)} holds as written for every other card; the workers of cards ${changeCards(b, now).live.map((c) => c.no).join(' ')} are told the rule as it will be`);
  ctx.out(travelNext(ctx, b, now));
  return p;
}

function ruleNow(b, p) {
  const d = b.decisions.get(p.decision);
  if (p.what === 'narrow') return `D${d?.no}, with the reach it has now,`;
  return d?.replaces.length ? d.replaces.map((id) => `D${b.decisions.get(id)?.no}`).join(' ') : 'no rule of it';
}

// the cards still to land under a requirement a change retires: each needs a place under a requirement that carries it on
export function openUnder(b, ch, req) {
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !c.landed && !c.done && c.from_cards.includes(req.id) && !ch.cards.includes(c.id)).sort((x, y) => x.no - y.no);
}

export function unplaced(b, ch, p) {
  const req = b.cards.get(p.on);
  if (!req || (p.into ?? []).length === 1) return [];
  return openUnder(b, ch, req).filter((c) => !p.place?.[c.id]);
}

function unplacedRefusal(ctx, b, ch, p, cards) {
  const req = b.cards.get(p.on);
  const to = (p.into ?? []).map((id) => reqNo(b, id));
  const what = to.length ? `a split of requirement ${req.no} into requirement ${to.join(' ')}` : `retiring requirement ${req.no}`;
  const fix = to.length ? ctx.cmd(`retire ${req.no} --in C${ch.no} ${to.map((n) => `--into ${n}`).join(' ')} ${cards.map((c) => `--place ${c.no}:<${to.join(' or ')}>`).join(' ')}`) : ctx.cmd(`retire ${req.no} --in C${ch.no} --into <the requirement that carries it on> ${cards.map((c) => `--place ${c.no}:<requirement>`).join(' ')}`);
  return new Refusal(`${what} would leave card${cards.length > 1 ? 's' : ''} ${cards.map((c) => c.no).join(' ')}, still to land, under a requirement that promises nothing: each is placed under the requirement that carries its work on; ${NONE}`, `do: ${fix}; or drop ${cards.length > 1 ? 'them' : 'it'}`);
}

// which tests named on the criteria of a retired requirement go with them, and which stay with it
function testLines(b, ch, req, into) {
  const out = [];
  req.criteria.forEach((c, k) => {
    const named = [...req.probes.map((id) => b.probes.get(id)).filter((x) => x && !x.retired && x.criterion === k).map((x) => `P${x.no}`), ...(req.named?.[k]?.tests ?? [])];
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

function travelNext(ctx, b, ch) {
  const label = `C${ch.no}`;
  if (changeAgreed(b, ch)) return `agreed by the owner: on its way; ${ctx.m} show ${label} says how far it is`;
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

function stateText(ch, b = null) {
  if (ch.travels && b) return travelState(b, ch);
  if (ch.applied) return `applied by ${ch.applied.by}${ch.applied.words ? ` ("${ch.applied.words}")` : ''}${ch.applied.keeps ? `, as altering nothing the owner gets: ${ch.applied.note}` : ''} on ${localDay(ch.applied.at)}`;
  if (ch.dropped) return `dropped by ${ch.dropped.by}${ch.dropped.words ? ` ("${ch.dropped.words}")` : ''} on ${localDay(ch.dropped.at)}${ch.dropped.why ? `: ${ch.dropped.why}` : ''}: the earlier text holds`;
  return 'proposed: it waits, and the earlier text holds';
}

function editDiff(b, ch) {
  const card = b.cards.get(ch.on);
  if (!card || !ch.set) return [];
  const after = { ...card, ...ch.set, criteria: ch.set.criteria ?? card.criteria };
  return lineDiff(ch.base ?? agreedText(card), agreedText(after));
}

export function changeLines(ctx, ch) {
  const b = ctx.board();
  const out = [`C${ch.no} · a change ${ch.travels ? `that travels with cards: ${ch.summary}, ${travelsWith(b, ch)}` : `above: ${ch.summary}`}`];
  out.push(`by ${ch.by}${ch.words ? ` ("${ch.words}")` : ''} on ${localDay(ch.at)}`);
  out.push(stateText(ch, b));
  const parts = changeParts(ch);
  if (parts.length > 1) out.push(`its ${parts.length} parts, which turn together in the write that brings it into force:`, ...parts.map((p, i) => `  ${i + 1}. ${partText(b, p)}`));
  if (ch.travels) {
    const agreed = changeAgreed(b, ch);
    if (agreed) out.push(`agreed by ${agreed.by}${agreed.words ? ` ("${agreed.words}")` : ''}${agreed.at ? ` on ${localDay(agreed.at)}` : ''}`);
    if (!ch.inForce && !ch.dropped) out.push(`${FORCE_TEXT}; until then the earlier text holds`);
    for (const o of ch.outs) out.push(`in force from ${localDay(o.at)}, out of force on ${localDay(o.out.at)}: B${b.batches.get(o.out.batch)?.no} that brought a card of it was reverted`);
  }
  if (ch.what === 'edit') {
    const diff = editDiff(b, ch);
    if (diff.length) out.push('it would read:', ...diff.slice(0, 40).map((l) => `  ${l}`));
  }
  if (!ch.applied && !ch.dropped && !ch.inForce) {
    const t = touchOf(b, ch);
    out.push(...touchLines(b, t), `C${ch.no} touches ${countsText(t)}`, ...candidateLines(b, candidatesOf(b, ch)), ch.travels ? travelNext(ctx, b, ch) : nextLine(ctx, ch));
  } else if (ch.touched) out.push(`when proposed it touched ${countsText({ requirements: { length: ch.touched.requirements }, inWork: { length: ch.touched.inWork }, checks: { length: ch.touched.checks }, other: ch.touched.other ?? 0 })}`);
  out.push(...siftedLines(b, ch.id));
  return out;
}

function travelJson(b, ch) {
  const { live, landed } = changeCards(b, ch);
  const agreed = changeAgreed(b, ch);
  return {
    cards: live.map((c) => c.no), landed: landed.map((c) => c.no), cut: ch.cut ? { by: ch.cut.by, note: ch.cut.note, at: ch.cut.at } : null,
    agreed: agreed ? { by: agreed.by, words: agreed.words ?? null, at: agreed.at ?? null } : null,
    inForce: ch.inForce ? { at: ch.inForce.at, by: ch.inForce.by } : null,
    outs: ch.outs.map((o) => ({ in: o.at, out: o.out.at, batch: `B${b.batches.get(o.out.batch)?.no}` })),
    settle: ch.settle ? { way: ch.settle.way, cards: ch.settle.cards.map((id) => b.cards.get(id)?.no), by: ch.settle.by, words: ch.settle.words } : null,
  };
}

export function changeJson(b, ch) {
  const open = !ch.applied && !ch.dropped && !ch.inForce;
  return {
    label: `C${ch.no}`, what: ch.what, summary: ch.summary, by: ch.by, day: localDay(ch.at), at: ch.at,
    on: ch.what === 'lift' ? b.label(ch.on) : ch.on?.startsWith?.('tag:') ? { tag: ch.on.slice(4) } : ch.on ? { card: b.cards.get(ch.on)?.no ?? null } : null,
    rules: (ch.rules ?? []).map((id) => b.label(id)),
    state: ch.applied ? 'applied' : ch.dropped ? 'dropped' : ch.inForce ? 'in force' : ch.travels && changeAgreed(b, ch) ? 'on its way' : 'proposed',
    ...(ch.travels ? { travels: travelJson(b, ch), parts: changeParts(ch).map((p) => ({ what: p.what, ...(p.on ? { requirement: b.cards.get(p.on)?.no ?? null } : {}), ...(p.into ? { into: p.into.map((id) => b.cards.get(id)?.no ?? null) } : {}), ...(p.decision ? { rule: b.label(p.decision) } : {}), ...(p.pruning ? { pruning: b.label(p.pruning) } : {}), text: partText(b, p) })) } : {}),
    applied: ch.applied, dropped: ch.dropped,
    owner: !keepable(ch),
    diff: ch.what === 'edit' ? editDiff(b, ch) : null,
    touches: open ? touchJson(b, touchOf(b, ch)) : null,
    candidates: open ? candidatesJson(b, candidatesOf(b, ch)) : null,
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
  narrow: { run: (x) => B.cmdNarrow(x), booleans: ['back'] },
};

function replay(ctx, ch, keeps) {
  const [command, ...rest] = ch.argv;
  const how = REPLAY[command];
  if (!how) throw new Refusal(`C${ch.no} holds a command the tool does not replay (${command}); ${NONE}`, ctx.cmd(`change drop C${ch.no} --why "…"`));
  const w = ctx.isOwner ? ['--words', ctx.who.words, ...(ctx.who.via && ctx.who.via !== 'lead' ? ['--by', ctx.who.via] : [])] : ctx.args.has('by') ? ['--by', ctx.args.get('by')] : [];
  const sub = new Ctx({ args: parseArgs([...rest, ...w], new Set(how.booleans)), cwd: ctx.cwd, env: ctx.env, stdin: () => '', command });
  sub.root = ctx.root;
  sub.applying = { change: ch.id, keeps };
  how.run(sub);
  ctx.invalidate();
  return sub.lines;
}

function applyEdit(ctx, ch, keeps) {
  const b = ctx.board();
  const card = b.cards.get(ch.on);
  if (!card || !live(card)) throw new Refusal(`the requirement C${ch.no} changes is no longer on the board; ${NONE}`, ctx.cmd(`change drop C${ch.no} --why "…"`));
  if (ch.base != null && agreedText(card) !== ch.base) throw new Refusal(`requirement ${card.no} changed since C${ch.no} was proposed: applied now, it would undo that change without a word; ${NONE}`, `do: drop it and propose the change again on the text as it reads now: ${ctx.cmd(`change drop C${ch.no} --why "requirement ${card.no} changed since"`)}`);
  const staleBefore = new Set(below(b, card).filter((c) => b.suspended(c)).map((c) => c.id));
  const carriedBelow = b.dropsCarriedCriteria(card, ch.set);
  ctx.append([{ do: 'card.edit', card: card.id, set: ch.set, change: ch.id, tests: OWN_TESTS, ...(keeps ? { keeps: true } : {}), ...(carriedBelow ? { carriedBelow: true } : {}) }]);
  const follow = 'title' in ch.set ? B.followTitle(ctx, card.title, card.id) : null;
  const nb = ctx.board();
  const now = nb.cards.get(card.id);
  const lines = [`${card.no} edited: ${Object.keys(ch.set).join(', ')} · ${B.cardLine(ctx, now)}`, ...(follow ? [follow] : []), `the change touches ${countsText(touchOf(nb, ch))}`];
  const stale = below(nb, now).filter((c) => nb.suspended(c) && !staleBefore.has(c.id));
  if (stale.length) lines.push(staleLine(ctx, now, stale));
  return lines;
}

export function staleLine(ctx, above, stale) {
  return `stale now, agreed under the earlier text of requirement ${above.no}: ${stale.map((c) => c.no).join(' ')}; each is suspended (no card is built toward it, no reviewer enforces it) until it is agreed again (${ctx.cmd(`accept ${stale[0].no} --words "…"`)}), rewritten or pruned`;
}

function cmdApply(ctx, ch) {
  const label = `C${ch.no}`;
  if (ch.travels) {
    const b = ctx.board();
    throw new Refusal(`${label} travels with cards and is never applied: ${FORCE_TEXT.replace(/^It/, 'it')}; ${travelState(b, ch)}; ${NONE}`, changeAgreed(b, ch) ? ctx.cmd(`show ${label}`) : travelNext(ctx, b, ch).replace(/^next: /, 'do: '));
  }
  const note = ctx.args.get('note');
  let keeps = false;
  if (!ctx.isOwner) {
    if (!ctx.isSession) {
      const who = ctx.agentHere() ?? ctx.who.by;
      throw new Refusal(`${who} proposes changes and never applies one: ${label} holds once the owner says yes, or once the session applies it as altering nothing he gets; ${NONE}`, ctx.cmd(`show ${label}`));
    }
    if (!keepable(ch)) throw new Refusal(`${label} is the owner's: it ${{ prune: 'prunes a branch', lift: 'lifts a pruning', edit: 'changes what only his words change on an accepted card', rule: 'changes a rule only his words change' }[ch.what]}, which alters what he gets; ${NONE}`, `do: ask him one question with what it touches, and apply it on his yes: ${ctx.cmd(`change apply ${label} --words "<his exact words>"`)}`);
    if (note == null || !hasWords(note)) throw new UsageError(`the session applies ${label} only when it alters nothing the owner gets: say why in --note; any other change is one question to him`, ctx.retry('--note "<why it alters nothing he gets>"', { drop: ['note'] }));
    keeps = true;
  }
  const lines = ch.what === 'edit' ? applyEdit(ctx, ch, keeps) : replay(ctx, ch, keeps);
  ctx.append([{ do: 'change.apply', change: ch.id, ...(keeps ? { keeps: true, note } : {}) }]);
  ctx.out(`${label} applied${keeps ? ', as altering nothing the owner gets: nothing under it turns stale' : ''}`);
  lines.filter((l) => !l.startsWith('read as:')).forEach((l) => ctx.out(l));
}

function cmdDrop(ctx, ch) {
  const label = `C${ch.no}`;
  const why = ctx.args.get('why');
  if (ch.travels) {
    const b = ctx.board();
    const { live, landed } = changeCards(b, ch);
    if (landed.length) throw new Refusal(`${label} is partly in the product: ${landed.length} of ${live.length} of its cards landed (${nosOf(landed)}), so dropping it would leave work no promise describes; ${NONE}`, `do: the owner chooses one of two ways as he drops its cards still open (${nosOf(live.filter((c) => !landed.includes(c))) || 'none'}): narrow the promise to what landed, or revert what landed: ${ctx.cmd(`drop ${live.find((c) => !landed.includes(c))?.no ?? '<card>'} --why "…" --words "<his exact words>" --narrow --replace-c "<each criterion as it reads with what landed>"`)}, or ${ctx.cmd(`drop ${live.find((c) => !landed.includes(c))?.no ?? '<card>'} --why "…" --words "<his exact words>" --revert`)}`);
    if (changeAgreed(b, ch)) ctx.requireOwner(`dropping ${label}, which he agreed`);
  }
  if (!ctx.isOwner && (why == null || !hasWords(why))) throw new UsageError(`dropping ${label} needs --why`, ctx.retry('--why "…"', { drop: ['why'] }));
  if (!ctx.isOwner && !ctx.isSession && ctx.who.by !== ch.by) throw new Refusal(`${label} was proposed by ${ch.by}: it, the session or the owner drops it; ${NONE}`, ctx.cmd(`show ${label}`));
  ctx.append([{ do: 'change.drop', change: ch.id, why: why ?? undefined }]);
  ctx.out(`${label} dropped: the earlier text holds`);
}

function cmdAgree(ctx, ch) {
  const label = `C${ch.no}`;
  const b = ctx.board();
  if (!ch.travels) throw new Refusal(`${label} travels with no card: it is applied, not agreed`, ctx.cmd(`change apply ${label} --words "<his exact words>"`));
  if (ch.what === 'new') throw new Refusal(`${label} brings requirement ${b.cards.get(ch.on)?.no}: the owner's yes on that requirement agrees it with its cards; ${NONE}`, ctx.cmd(`accept ${b.cards.get(ch.on)?.no} --words "<his exact words>"`));
  if (changeAgreed(b, ch)) throw new Refusal(`${label} is agreed already: ${travelState(b, ch)}`, ctx.cmd(`show ${label}`));
  ctx.requireOwner(`agreeing ${label}, a change to what a requirement promises`);
  for (const p of ch.parts ?? []) {
    const left = p.what === 'retire' ? unplaced(b, ch, p) : [];
    if (left.length) throw unplacedRefusal(ctx, b, ch, p, left);
  }
  ctx.append([{ do: 'change.agree', change: ch.id }]);
  const nb = ctx.board();
  const now = nb.changes.get(ch.id);
  const parts = changeParts(now);
  ctx.out(`${label} agreed${parts.length > 1 ? `, all ${parts.length} of its parts with one yes` : ''}: ${now.inForce ? `in force now: ${forceText(nb, now)}` : `${travelState(nb, now)}; ${FORCE_TEXT.replace(/^It/, 'it')}`}`);
  if (parts.length > 1 && !now.inForce) parts.forEach((p, i) => ctx.out(`  ${i + 1}. ${partText(nb, p)}`));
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
  if (!['apply', 'drop', 'agree'].includes(verb)) throw new UsageError(`change takes apply, agree or drop, got ${verb}`, `${ctx.m} change apply <C> --words "…"   or   ${ctx.m} change agree <C> --words "…"   or   ${ctx.m} change drop <C> --why "…"`);
  if (!label || rest.length) throw new UsageError(`change ${verb} needs one change`, `${ctx.m} change ${verb} <C>`);
  const ch = ctx.resolve(label, ['change']);
  if (ch.applied || ch.dropped || ch.inForce) throw new Refusal(`C${ch.no} is ${ch.applied ? 'applied' : ch.dropped ? 'dropped' : 'in force'} already: ${stateText(ch, b)}`, ctx.cmd(`show C${ch.no}`));
  if (verb === 'apply') return cmdApply(ctx, ch);
  if (verb === 'agree') return cmdAgree(ctx, ch);
  return cmdDrop(ctx, ch);
}
