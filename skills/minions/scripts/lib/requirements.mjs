import path from 'node:path';
import fs from 'node:fs';
import { NEXT } from './store.mjs';
import { parseLabel } from './ids.mjs';
import { Refusal, UsageError, localDay, plural, cut } from './util.mjs';
import { criterionText } from './input.mjs';
import { tagArg, sortTags } from './tags.mjs';
import { byRank, isProposal } from './state.mjs';
import { breaksText, breaksJson } from './breaks.mjs';
import { proposeChange, waitsAsProposal, replayArgv, touchOf, touchLines, countsText, inChange, addPart } from './changes.mjs';
import { linesText, copyOf } from './sources.mjs';
import { proposalSay } from './foryou.mjs';
import { git } from './git.mjs';
import { standingCommits, keptCommits } from './traces.mjs';
import { deliveryJson } from './cmd-board.mjs';
import { cmdExport, cmdImport } from './reqfiles.mjs';
import { orderedOf, unreasoned, NO_REASON } from './ordered.mjs';
import { firstDay, doorOn, workedUnbacked, isMatter } from './door.mjs';
import { cutForm } from './bring.mjs';
import { notMetText, itemsText } from './outcomes.mjs';

const NONE = 'nothing is recorded';

export function cmdPrune(ctx) {
  const a = ctx.args;
  const [first, ...rest] = a.pos;
  if (first === 'lift') return lift(ctx, rest);
  if (first === 'drop' && parseLabel(rest[0])?.kind === 'pruning') return dropProposal(ctx, rest);
  if (!first && a.has('group')) return putInForce(ctx, groupPrunings(ctx, a.get('group')), a.get('group'));
  if (parseLabel(first)?.kind === 'pruning') return putInForce(ctx, pruningsNamed(ctx, [first, ...rest]), null);
  if (!first) throw new UsageError('prune needs the branch it cuts and what is out', `${ctx.m} prune <card or tag> "<what is out>" [--branch] --why "…" [--until <a date, a card, a tag or words>]`);
  const what = rest.join(' ').trim();
  if (!what) throw new UsageError(`prune needs what is out, in words: a situation under ${first}, or with --branch the whole of it`, ctx.retry('"<what is out>"'));
  const why = String(a.get('why') ?? '').trim();
  if (!why) throw new Refusal(`a pruning keeps its reason, so that whoever meets it later knows why the branch is out: give --why; ${NONE}`, ctx.retry('--why "…"', { drop: ['why'] }));
  const on = branchOf(ctx, first);
  const until = a.has('until') ? untilOf(ctx, a.get('until')) : undefined;
  const whole = a.bool('branch');
  const group = a.has('group') ? groupName(ctx, a.get('group')) : undefined;
  if (a.has('in')) {
    if (group) throw new UsageError('a pruning that is a part of a change comes into force with it, not with a group', ctx.retry('', { drop: ['group'] }));
    const ch = inChange(ctx);
    addPart(ctx, ch, (prev) => ({ what: 'prune', pruning: prev[0].id }), [{ do: 'prune', no: NEXT, on, what, why, until, branch: whole || undefined, change: ch.id }]);
    return;
  }
  if (!ctx.isOwner) {
    const [e] = ctx.append([{ do: 'prune', no: NEXT, on, what, why, until, branch: whole || undefined, group, proposed: true }]);
    const b = ctx.board();
    const p = b.prunings.get(e.id);
    ctx.out(`X${p.no} proposed: ${whole ? `${branchText(b, p.on)} is out, and everything under it: ${what}` : `${what} is out of ${branchText(b, p.on)}, which stays agreed and at work`} · why: ${why}${p.until ? ` · ${untilWords(b, p.until)}` : ''}`);
    ctx.out(`it prunes nothing until the owner's words put it in force: ${ctx.cmd(`prune X${p.no} --words "…"`)}; or drop it: ${ctx.cmd(`prune drop X${p.no} --why "…" --words "…"`)}`);
    ctx.out(reachLine(b, p));
    return;
  }
  const [e] = ctx.append([{ do: 'prune', no: NEXT, on, what, why, until, branch: whole || undefined, group }]);
  const b = ctx.board();
  const p = b.prunings.get(e.id);
  ctx.out(`X${p.no} recorded: ${whole ? `${branchText(b, p.on)} is out, and everything under it: ${what}` : `${what} is out of ${branchText(b, p.on)}, which stays agreed and at work`} · why: ${why}${p.until ? ` · ${untilWords(b, p.until)}` : ''}`);
  ctx.out(reachLine(b, p));
  closeStanding(ctx, p);
}

function closeStanding(ctx, p) {
  const b = ctx.board();
  if (!p.branch) return;
  const standing = [...b.cards.values()].filter((c) => isProposal(c) && !c.mark && b.prunesCard(p, c)).sort((x, y) => x.no - y.no);
  if (!standing.length) return;
  ctx.append(standing.map((c) => ({ do: 'prune.knock', pruning: p.id, card: c.id, title: c.title, plain: c.plain ?? undefined, why: c.why ?? undefined, kind: 'requirement', from: c.from ?? undefined, beyond: c.beyond || undefined, argues: c.argues ?? undefined, standing: true })));
  ctx.out(`closed under X${p.no}, each counted there: ${standing.map((c) => `proposal ${c.no} (${cut(c.title, 60)})`).join(' · ')}`);
}

function groupName(ctx, raw) {
  const name = String(raw ?? '').trim();
  if (!name || /\s/.test(name)) throw new UsageError(`--group takes one name without spaces, such as paper-invoices; ${NONE}`, ctx.retry('--group <name>', { drop: ['group'] }));
  return name;
}

function groupPrunings(ctx, raw) {
  const name = groupName(ctx, raw);
  const all = [...ctx.board().prunings.values()].filter((p) => p.group === name).sort((x, y) => x.n - y.n);
  if (!all.length) throw new Refusal(`no pruning is in the group ${name}; ${NONE}`, ctx.cmd('list prunings'));
  const waiting = all.filter((p) => p.proposed && !p.dropped && !p.lifted && !p.change);
  if (!waiting.length) throw new Refusal(`every pruning of the group ${name} (${all.map((p) => `X${p.no}`).join(' ')}) is in force, dropped or lifted already: none waits for your words; ${NONE}`, ctx.cmd('list prunings'));
  return waiting;
}

function pruningsNamed(ctx, labels) {
  const out = [];
  const raws = labels.flatMap((x) => String(x).split(/[\s,]+/)).filter(Boolean);
  for (const raw of raws) {
    if (parseLabel(raw)?.kind !== 'pruning') throw new UsageError(`prune ${labels[0]} takes only the owner's words and more prunings: ${raw} is no pruning`, ctx.cmd(`prune ${labels[0]} --words "…"`));
  }
  for (const raw of raws) {
    const p = ctx.resolve(raw, ['pruning']);
    if (p.lifted) throw new Refusal(`X${p.no} is lifted already, by ${p.lifted.by} on ${localDay(p.lifted.at)}; ${NONE}`, ctx.cmd(`show X${p.no}`));
    if (p.dropped) throw new Refusal(`X${p.no} is dropped: it holds nothing and cannot be put in force; ${NONE}`, ctx.cmd(`show X${p.no}`));
    if (!p.proposed) throw new Refusal(`X${p.no} is in force already; ${NONE}`, ctx.cmd(`show X${p.no}`));
    if (p.change) throw new Refusal(`X${p.no} is a part of C${ctx.board().changes.get(p.change)?.no}: it comes into force with that change, in the write that brings it in, and never alone; ${NONE}`, ctx.cmd(`show C${ctx.board().changes.get(p.change)?.no}`));
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

// One sentence of the owner puts a whole set of proposed prunings in force: one act in the record, naming every pruning it covered.
function putInForce(ctx, list, group) {
  ctx.requireOwner('prune', list.length > 1 ? `putting ${list.map((p) => `X${p.no}`).join(' ')} in force` : `putting X${list[0].no} in force`);
  ctx.append([list.length > 1 || group ? { do: 'prune.accept', prunings: list.map((p) => p.id), group: group ?? undefined } : { do: 'prune.accept', pruning: list[0].id }]);
  const b = ctx.board();
  if (list.length > 1 || group) ctx.out(`in force as one act of yours, ${plural(list.length, 'pruning')}${group ? ` of the group ${group}` : ''}: ${list.map((p) => `X${p.no}`).join(' ')}`);
  for (const p of list) {
    const q = b.prunings.get(p.id);
    ctx.out(`X${q.no} in force: ${q.branch ? `${branchText(b, q.on)} is out, and everything under it: ${q.what}` : `${q.what} is out of ${branchText(b, q.on)}, which stays agreed and at work`}`);
    ctx.out(reachLine(b, q));
    closeStanding(ctx, q);
  }
}

function dropProposal(ctx, rest) {
  if (rest.length > 1) throw new UsageError('prune drop takes one proposal', ctx.cmd('prune drop <X> --why "…" --words "…"'));
  const p = ctx.resolve(rest[0], ['pruning']);
  const why = String(ctx.args.get('why') ?? '').trim();
  if (!why) throw new Refusal(`dropping X${p.no} keeps its reason, so that whoever meets it later knows why it never held: give --why; ${NONE}`, ctx.retry('--why "…" --words "…"', { drop: ['why'] }));
  if (p.dropped) throw new Refusal(`X${p.no} is dropped already, by ${p.dropped.by} on ${localDay(p.dropped.at)}; ${NONE}`, ctx.cmd(`show X${p.no}`));
  if (p.lifted) throw new Refusal(`X${p.no} is lifted, not a proposal: there is nothing to drop; ${NONE}`, ctx.cmd(`show X${p.no}`));
  if (!p.proposed) throw new Refusal(`X${p.no} is in force, not a proposal: only the owner's words lift it (${ctx.cmd(`prune lift X${p.no} --words "…"`)}); ${NONE}`, ctx.cmd(`show X${p.no}`));
  ctx.requireConsole(`dropping X${p.no}, proposed by ${p.by},`);
  ctx.append([{ do: 'prune.drop', pruning: p.id, why }]);
  ctx.out(`X${p.no} dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now`);
}

export function proposalTitle(b, p) {
  return `prune "${cut(p.what, 80)}" out of ${branchText(b, p.on)}`;
}

export function proposalWait(ctx, p) {
  const b = ctx.board();
  const name = `X${p.no}`;
  const t = touchOf(b, { what: 'prune', on: p.on });
  const onCard = b.cards.get(p.on);
  return {
    kind: 'change', item: name, label: name, name, say: proposalSay(name), title: proposalTitle(b, p), why: p.why ?? null, default: null, options: [], since: p.at, holds: 0, exhibits: [], ref: p.id, cards: [], by: p.by, card: null,
    reaches: [...(onCard ? [onCard.no] : []), ...t.requirements.map((c) => c.no)], touches: touchLines(b, t),
    line: `${name} · proposed prune: ${cut(p.what, 80)} · touches ${countsText(t)}`,
    cmd: `${ctx.m} prune ${name} --words "…"`, partLines: [`or drop it: ${ctx.m} prune drop ${name} --why "…" --words "…"`],
  };
}

const decidedBy = (p) => (p.accepted ? { by: p.accepted.by, words: p.accepted.words, at: p.accepted.at } : { by: p.by, words: p.words ?? null, at: p.at });

function lift(ctx, rest) {
  const label = rest[0];
  if (!label) throw new UsageError('prune lift needs the pruning', `${ctx.m} prune lift <X> --why "…" --words "…"`);
  const p = ctx.resolve(label, ['pruning']);
  if (p.proposed) throw new Refusal(`X${p.no} is a proposal and not in force, so there is nothing to lift; ${NONE}`, ctx.cmd(`prune drop X${p.no} --why "…" --words "…"`));
  if (p.dropped) throw new Refusal(`X${p.no} is dropped: there is nothing to lift; ${NONE}`, ctx.cmd(`show X${p.no}`));
  if (!p.lifted && waitsAsProposal(ctx, { what: 'lift', on: p.id })) {
    proposeChange(ctx, { what: 'lift', on: p.id, argv: replayArgv(ctx), summary: `lift X${p.no}, so that "${cut(p.what, 80)}" is no longer out of ${branchText(ctx.board(), p.on)}` });
    return;
  }
  ctx.requireOwner('lift', `lifting X${p.no}`);
  const b = ctx.board();
  if (p.lifted) throw new Refusal(`X${p.no} is lifted already, by ${p.lifted.by} on ${localDay(p.lifted.at)}; ${NONE}`, ctx.cmd(`show X${p.no}`));
  const why = String(ctx.args.get('why') ?? '').trim() || undefined;
  ctx.append([{ do: 'prune.lift', pruning: p.id, why }]);
  ctx.out(`X${p.no} lifted: ${p.what} is no longer out of ${branchText(b, p.on)}`);
}

function branchOf(ctx, raw) {
  const b = ctx.board();
  const p = parseLabel(raw);
  if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
    const card = ctx.resolve(raw, ['card']);
    if (card.mark === 'dropped') throw new Refusal(`card ${card.no} is dropped: nothing hangs under it to prune; ${NONE}`, ctx.cmd(`show ${card.no}`));
    return card.id;
  }
  if (p) throw new Refusal(`${raw} is no card or tag: a pruning hangs on a requirement, a card or a tag; ${NONE}`, ctx.cmd('requirements'));
  const tag = tagArg(ctx, raw.replace(/^tag:/, ''));
  if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag} on the board: a pruning hangs on a requirement, a card or a tag; ${NONE}`, ctx.cmd('list tags'));
  return `tag:${tag}`;
}

function untilOf(ctx, raw) {
  const b = ctx.board();
  const text = String(raw ?? '').trim();
  if (!text) throw new Refusal(`--until names a date, a card, a tag or words; ${NONE}`, ctx.retry('--until <YYYY-MM-DD, a card, a tag or words>', { drop: ['until'] }));
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const at = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== text) throw new Refusal(`--until ${text} is no date of the calendar; ${NONE}`, ctx.retry('--until <YYYY-MM-DD>', { drop: ['until'] }));
    if (text <= localDay()) throw new Refusal(`--until ${text}: a pruning ends at the start of its date, so this one would never hold; give a later date than ${localDay()}; ${NONE}`, ctx.retry('--until <YYYY-MM-DD>', { drop: ['until'] }));
    return `date:${text}`;
  }
  const p = parseLabel(text);
  if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) return ctx.resolve(text, ['card']).id;
  if (!/\s/.test(text)) {
    let tag = null;
    try {
      tag = tagArg(ctx, text.replace(/^tag:/, ''));
    } catch {
      tag = null;
    }
    if (tag && b.seriesTags().includes(tag)) return `tag:${tag}`;
  }
  return `words:${text}`;
}

export function branchText(b, on) {
  if (on.startsWith('tag:')) return `tag ${on.slice(4)}`;
  const c = b.cards.get(on);
  return c ? `${c.kind === 'requirement' ? 'requirement' : 'card'} ${c.no} (${cut(c.title, 60)})` : 'a card no longer on the board';
}

export function untilWords(b, until) {
  if (until.startsWith('date:')) return `until ${until.slice(5)}`;
  if (until.startsWith('tag:')) return `until the tag ${until.slice(4)} closes`;
  if (until.startsWith('words:')) return `until "${until.slice(6)}" (only shown: nothing ends it but the owner's words)`;
  return `until card ${b.cards.get(until)?.no ?? '?'} is done`;
}

function untilJson(b, until) {
  if (!until) return null;
  if (until.startsWith('date:')) return { day: until.slice(5) };
  if (until.startsWith('tag:')) return { tag: until.slice(4) };
  if (until.startsWith('words:')) return { words: until.slice(6) };
  return { card: b.cards.get(until)?.no ?? null };
}

function reachLine(b, p) {
  const cards = b.prunedCards(p);
  if (p.proposed) return cards.length ? `would reach ${plural(cards.length, 'card')} once it is in force: ${cards.map((c) => c.no).join(' ')}` : 'would reach no card yet, once it is in force';
  const later = p.branch ? 'it holds for what is filed under it later' : 'its sentence goes into the briefs of what is filed under it later';
  if (!cards.length) return `reaches no card yet: ${later}`;
  const nos = cards.map((c) => c.no).join(' ');
  return p.branch ? `reaches ${plural(cards.length, 'card')}, each held until it is lifted or ends: ${nos}` : `reaches ${plural(cards.length, 'card')}, which stay at work with this sentence in their briefs: ${nos}`;
}

export const pruningKind = (p) => (p.branch ? 'branch' : 'situation');

function stateText(b, p) {
  if (p.lifted) return `lifted by ${p.lifted.by}${p.lifted.words ? ` ("${p.lifted.words}")` : ''} on ${localDay(p.lifted.at)}${p.lifted.why ? `: ${p.lifted.why}` : ''}`;
  if (p.dropped) return `dropped by ${p.dropped.by}${p.dropped.withdrawn ? ' (withdrawn by its proposer)' : ''}${p.dropped.words ? ` ("${p.dropped.words}")` : ''} on ${localDay(p.dropped.at)}${p.dropped.why ? `: ${p.dropped.why}` : ''}`;
  if (p.proposed && p.change) return `a part of C${b.changes.get(p.change)?.no}: it prunes nothing until that change comes into force, and then holds with all its parts`;
  if (p.proposed) return 'waits for the owner\'s words: it prunes nothing until he puts it in force';
  return b.pruningInForce(p) ? `in force${p.accepted?.change ? `, with C${b.changes.get(p.accepted.change)?.no}` : ''}` : 'ended';
}

export function pruningJson(b, p) {
  const d = decidedBy(p);
  return {
    label: `X${p.no}`, kind: pruningKind(p), what: p.what, why: p.why, on: p.on.startsWith('tag:') ? { tag: p.on.slice(4) } : { card: b.cards.get(p.on)?.no ?? null },
    by: d.by, words: d.words ?? null, day: localDay(d.at), at: d.at, until: untilJson(b, p.until), inForce: b.pruningInForce(p), group: p.group ?? null,
    proposed: !!p.proposed, proposal: p.proposal ? { by: p.proposal.by, day: localDay(p.proposal.at) } : null,
    dropped: p.dropped ? { by: p.dropped.by, why: p.dropped.why, words: p.dropped.words ?? null, withdrawn: p.dropped.withdrawn, day: localDay(p.dropped.at) } : null,
    lifted: p.lifted ? { by: p.lifted.by, words: p.lifted.words, why: p.lifted.why, day: localDay(p.lifted.at) } : null,
    reaches: b.prunedCards(p).map((c) => c.no),
    knocks: p.knocks.length,
    closed: p.knocks.map((k) => knockJson(b, k)),
  };
}

function knockFrom(b, k) {
  const src = k.from ? b.entity(k.from) : null;
  return src ? b.label(src) : null;
}

function knockJson(b, k) {
  return { title: k.title, plain: k.plain, why: k.why, kind: k.kind, from: knockFrom(b, k), proposal: k.card ? (b.cards.get(k.card)?.no ?? null) : null, named: k.named, ...(breaksJson(b, k) ?? {}), by: k.by, day: localDay(k.at), at: k.at };
}

function knockText(b, k) {
  const from = knockFrom(b, k);
  const what = breaksText(b, k);
  return `${localDay(k.at)} · ${k.card ? `proposal ${b.cards.get(k.card)?.no ?? '?'}` : 'finding'}${from ? ` from ${from}` : ''}: ${cut(k.title, 80)}${what ? ` · ${what}` : ''}${k.named ? ' · named the pruning itself' : ''}`;
}

function knockedLine(p) {
  return p.knocks.length ? `knocked on ${p.knocks.length === 1 ? 'once' : `${p.knocks.length} times`}: each finding closed under it is kept below` : 'knocked on by no finding yet';
}

const groupMembers = (b, name) => [...b.prunings.values()].filter((x) => x.group === name).sort((x, y) => x.n - y.n);

export function pruningLines(ctx, p) {
  const b = ctx.board();
  const d = decidedBy(p);
  const out = [`X${p.no} · ${p.dropped ? 'dropped' : p.proposed ? 'proposed' : 'pruned'} ${p.branch ? 'branch' : 'situation'}: ${p.what}`];
  out.push(p.branch ? `on: ${branchText(b, p.on)}, and everything under it: all of it is out` : `on: ${branchText(b, p.on)}, and everything under it: only this situation is out, the branch stays agreed and at work`);
  if (p.cuts?.length > 1) for (const c of p.cuts) out.push(`why, for ${c.what}: ${c.why}`);
  else out.push(`why: ${p.why}`);
  if (p.proposal) out.push(`proposed by ${p.proposal.by} on ${localDay(p.proposal.at)}`);
  if (!p.proposed && (p.accepted || !p.proposal)) out.push(`by ${d.by}${d.words ? ` ("${d.words}")` : ''} on ${localDay(d.at)}`);
  if (p.group) out.push(`group: ${p.group} (${groupMembers(b, p.group).map((x) => `X${x.no}`).join(' ')})${p.proposed ? `; the owner's words put the whole group in force: ${ctx.cmd(`prune --group ${p.group} --words "…"`)}` : ''}`);
  if (p.until) out.push(untilWords(b, p.until));
  for (const q of p.quotes ?? []) out.push(`quotes: ${q.ref}, ${linesText(q.lines)} ${copyOf(q)}`);
  out.push(stateText(b, p));
  if (p.proposed) {
    out.push(reachLine(b, p));
    out.push(`only the owner's words put it in force: ${ctx.cmd(`prune X${p.no} --words "…"`)}; or drop it: ${ctx.cmd(`prune drop X${p.no} --why "…" --words "…"`)}`);
  } else if (!p.lifted && !p.dropped) {
    out.push(reachLine(b, p));
    out.push(`only the owner's words lift it: ${ctx.m} prune lift X${p.no} --words "…"`);
  }
  out.push(knockedLine(p));
  for (const k of p.knocks) out.push(`  ${knockText(b, k)}`);
  return out;
}

export function pruningRow(b, p) {
  return { line: `X${p.no} · ${p.branch ? 'branch' : 'situation'} · ${branchText(b, p.on)} · ${cut(p.what, 80)} · ${stateText(b, p)} · knocked on ${p.knocks.length}`, json: pruningJson(b, p) };
}

export function stageText(b, c) {
  const stage = b.requirementStage(c);
  if (!stage) return null;
  return stage === 'pruned' ? `pruned by ${b.prunedBy(c).map((p) => `X${p.no}`).join(' ')}` : stage;
}

export function hangsText(b, c) {
  const parent = b.requirementParent(c);
  if (!parent) return 'the top of the tree';
  if (parent.kind === 'requirement') return parent.cards.map((r) => `requirement ${r.no} (${cut(r.title, 60)})`).join(', ');
  return parent.tags.map((t) => `tag ${t}`).join(', ');
}

// The tree: tags hold the requirements tagged with them, a requirement holds what came from it, and a pruning stands on the branch it cuts.
export function cmdRequirements(ctx) {
  if (ctx.args.pos[0] === 'export') return cmdExport(ctx);
  if (ctx.args.pos[0] === 'import') return cmdImport(ctx);
  if (ctx.args.bool('dry')) throw new UsageError('--dry goes with requirements import <folder>', `${ctx.m} requirements import <folder> --dry`);
  if (ctx.args.bool('undelivered')) return undelivered(ctx);
  if (ctx.args.bool('unreasoned')) return unreasonedList(ctx);
  if (ctx.args.bool('first-day')) return firstDayList(ctx);
  if (ctx.args.bool('demote')) return demote(ctx);
  const b = ctx.board();
  const raw = ctx.args.pos[0];
  const live = (c) => c.mark !== 'dropped';
  const reqs = [...b.cards.values()].filter((c) => c.kind === 'requirement' && live(c)).sort(byRank);
  const prunesOn = (on) => [...b.prunings.values()].filter((p) => p.on === on && b.pruningInForce(p));
  // a matter stands outside the tree, and the product work that came from one hangs where the matter came from
  const below = (c, past = new Set()) => b.ledTo(c).filter(live).flatMap((x) => (!isMatter(x) ? [x] : past.has(x.id) ? [] : below(x, past.add(x.id))));
  const seen = new Set();
  const cardNode = (c) => {
    const again = seen.has(c.id);
    seen.add(c.id);
    const node = { card: c.no, title: c.title, kind: c.kind, stage: b.requirementStage(c), column: b.column(c), pruned: b.prunedBy(c).map((p) => `X${p.no}`), prunings: prunesOn(c.id).map((p) => pruningJson(b, p)), delivery: c.kind === 'requirement' ? deliveryJson(b.requirementState(c)) : null, ...measuresOf(b, c), children: [] };
    if (again) return { ...node, again: true };
    node.children = below(c).map(cardNode);
    return node;
  };
  const directly = (tag) => reqs.filter((r) => !b.requirementsOf(r).length && r.tags.includes(tag));
  const holds = (tag) => [...b.tagSubtree(tag)].some((t) => directly(t).length || prunesOn(`tag:${t}`).length);
  const tagNode = (tag) => ({ tag, prunings: prunesOn(`tag:${tag}`).map((p) => pruningJson(b, p)), children: [...b.tagChildren(tag).filter(holds).map(tagNode), ...directly(tag).map(cardNode)] });
  let roots;
  let own = null;
  if (!raw) {
    const tops = sortTags(b.seriesTags().filter((t) => !b.tagParent(t) && holds(t)));
    roots = [...tops.map(tagNode), ...reqs.filter((r) => !b.requirementParent(r)).map(cardNode)];
    own = [...b.cards.values()].filter((c) => live(c) && c.kind !== 'requirement' && b.boundaryOf(c).own).length;
  } else {
    const p = parseLabel(raw);
    if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
      const c = ctx.resolve(raw, ['card']);
      const bound = b.boundaryOf(c);
      if (bound.own) {
        const json = { card: c.no, own: true, stage: b.requirementStage(c), pruned: b.prunedBy(c).map((x) => `X${x.no}`), criteria: c.criteria.map((x) => criterionText(x)) };
        if (ctx.json) return json;
        ctx.out(`card ${c.no} came from no requirement: it is its own requirement (${stageText(b, c)}), and its criteria are its boundary${c.criteria.length ? ':' : '; it has none yet'}`);
        c.criteria.forEach((x, i) => ctx.out(`  ${i + 1}. ${criterionText(x)}`));
        return;
      }
      if (c.kind !== 'requirement') {
        if (ctx.json) return { card: c.no, own: false, under: bound.requirements.map((r) => r.no) };
        ctx.out(`card ${c.no} hangs under ${bound.requirements.map((r) => `requirement ${r.no} (${cut(r.title, 60)})`).join(', ')}: ${ctx.m} requirements ${bound.requirements[0].no}`);
        return;
      }
      roots = [cardNode(c)];
    } else {
      const tag = tagArg(ctx, raw.replace(/^tag:/, ''));
      if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag} on the board`, ctx.cmd('list tags'));
      roots = [tagNode(tag)];
    }
  }
  const agreed = raw ? null : agreedCounts(b);
  const unbacked = raw || !doorOn(b) ? null : workedUnbacked(b);
  const waiting = waitingByBranch(b, underArg(ctx, b).under);
  if (ctx.json) return { tree: roots, own, ...(agreed ? { agreed } : {}), ...(unbacked ? { worked_unbacked: unbacked.map((c) => c.no) } : {}), waiting: waitingJson(waiting) };
  const lines = [];
  const walk = (n, depth) => {
    const pad = '  '.repeat(depth);
    if (n.tag) lines.push(`${pad}tag ${n.tag}`);
    else lines.push(`${pad}${n.card} · ${cut(n.title, 80)} · ${n.kind === 'requirement' ? `requirement, ${n.pruned.length ? `pruned by ${n.pruned.join(' ')}` : n.delivery?.notMet ? 'in force, not met' : n.stage === 'proposed' ? WAITS : n.stage}${deliveredWords(n.delivery)}${testsWords(n.delivery)}${itemsWords(n.items)}` : n.pruned.length ? `${n.column}, pruned by ${n.pruned.join(' ')}` : n.column}${n.again ? ' (shown above)' : ''}`);
    for (const p of n.prunings) lines.push(`${pad}  ${p.label} pruned ${p.kind}: ${cut(p.what, 80)} (why: ${cut(p.why, 80)})${p.knocks ? ` · knocked on ${p.knocks}` : ''}`);
    for (const c of n.children) walk(c, depth + 1);
  };
  roots.forEach((n) => walk(n, 0));
  if (!lines.length) lines.push('no requirements and no prunings on the board');
  if (own) lines.push(`${plural(own, 'card')} came from no requirement: each is its own requirement, its criteria its boundary`);
  if (agreed && (agreed.intake.requirements || agreed.intake.criteria || agreed.session)) lines.push(`agreed by the owner's words: ${plural(agreed.words, 'requirement')} · brought by the intake in his place: ${plural(agreed.intake.requirements, 'requirement')} and ${plural(agreed.intake.criteria, 'criterion', 'criteria')} · written by the session from what the product does: ${plural(agreed.session, 'requirement')}`);
  if (unbacked) lines.push(`worked with no requirement behind them: ${plural(unbacked.length, 'card')}${unbacked.length ? ` (${cut(unbacked.map((c) => c.no).join(' '), 200)})` : ''}`);
  lines.push(...waitingLines(ctx, waiting));
  lines.forEach((l) => ctx.out(l));
}

const WAITS = 'proposed, waits for the owner';

// the branch a requirement stands in: the requirement right under the top of its line, or itself at the top
function branchHead(b, r) {
  const line = [r];
  const seen = new Set([r.id]);
  for (let up = r; ;) {
    const parent = b.requirementsOf(up).filter((x) => x.mark !== 'dropped' && !seen.has(x.id)).sort((x, y) => Number(x.no) - Number(y.no))[0];
    if (!parent) break;
    seen.add(parent.id);
    line.unshift(parent);
    up = parent;
  }
  return line[1] ?? line[0];
}

// every proposed requirement, grouped by its branch, so the owner agrees a branch's requirements in one answer
export function waitingByBranch(b, under = () => true) {
  const groups = new Map();
  const reqs = [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.mark !== 'dropped' && b.requirementStage(c) === 'proposed' && b.column(c) === 'ideas' && under(c));
  for (const r of reqs.sort((x, y) => Number(x.no) - Number(y.no))) {
    const head = branchHead(b, r);
    if (!groups.has(head.id)) groups.set(head.id, { branch: head, requirements: [] });
    groups.get(head.id).requirements.push(r);
  }
  return [...groups.values()].sort((x, y) => Number(x.branch.no) - Number(y.branch.no));
}

export function waitingJson(groups) {
  return groups.map((g) => ({ branch: g.branch.no, title: g.branch.title, requirements: g.requirements.map((r) => r.no) }));
}

export function waitingCount(groups) {
  return groups.reduce((n, g) => n + g.requirements.length, 0);
}

export function waitingLines(ctx, groups) {
  if (!groups.length) return [];
  const out = [`waiting for the owner's yes: ${plural(waitingCount(groups), 'proposed requirement')} in ${plural(groups.length, 'branch', 'branches')}; one answer agrees a branch's requirements`];
  for (const g of groups) {
    const nos = g.requirements.map((r) => r.no).join(' ');
    out.push(`  branch ${g.branch.no} (${cut(g.branch.title, 60)}): ${nos}     → ${ctx.cmd(`accept ${nos} --words "<his exact words>"`)}`);
  }
  return out;
}

// Takes back every agreement of a requirement that carried no owner's words: each stays where it hangs, with its children, tests and cards, as proposed.
function demote(ctx) {
  const b = ctx.board();
  const { under, where } = underArg(ctx, b);
  ctx.requireConsole('turning requirements agreed without the owner\'s words back to proposed');
  const turned = [...b.cards.values()]
    .filter((c) => c.kind === 'requirement' && c.mark !== 'dropped' && c.accepted && !ownersYes(c) && ['agreed', 'delivered', 'stale'].includes(b.requirementStage(c)) && under(c))
    .sort((x, y) => Number(x.no) - Number(y.no));
  if (!turned.length) {
    if (ctx.json) return { turned: [], waiting: waitingJson(waitingByBranch(b, under)) };
    ctx.out(`every agreed requirement${where} carries the owner's words; nothing is recorded`);
    return;
  }
  const was = new Map(turned.map((r) => [r.id, { stage: b.requirementStage(r), by: r.accepted.by, rule: r.accepted.rule }]));
  ctx.append([{ do: 'card.demote', cards: turned.map((r) => r.id) }]);
  const nb = ctx.board();
  const waiting = waitingByBranch(nb, under);
  if (ctx.json) return { turned: turned.map((r) => ({ card: r.no, title: r.title, was: was.get(r.id).stage, agreed_by: was.get(r.id).by })), waiting: waitingJson(waiting) };
  ctx.out(`turned to proposed${where}: ${plural(turned.length, 'requirement')} agreed without the owner's words; each keeps its place, children, tests and cards`);
  for (const r of turned) {
    const w = was.get(r.id);
    ctx.out(`${r.no} · ${cut(r.title, 80)} · was ${w.stage}, agreed by ${w.by}${w.rule === 'session' ? ' (the session)' : ''} · under ${hangsText(nb, nb.cards.get(r.id))}`);
  }
  waitingLines(ctx, waiting).forEach((l) => ctx.out(l));
}

// an agreement the owner's own words gave: his accept, or his yes on the change that brought it
export function ownersYes(c) {
  return c.accepted?.by === 'owner' && !c.accepted.told;
}

// who agreed the requirements in force: the owner's words, the intake bringing a missing text in his place with its write-up, or the session writing what the product already does
export function agreedCounts(b) {
  const out = { words: 0, intake: { requirements: 0, criteria: 0 }, session: 0 };
  for (const c of b.cards.values()) {
    if (c.kind !== 'requirement' || c.mark === 'dropped' || !c.accepted) continue;
    if (c.accepted.told) out.intake.requirements++;
    else if (c.accepted.by === 'owner') out.words++;
    else if (c.accepted.rule === 'session') out.session++;
  }
  for (const ch of b.changes.values()) if (ch.applied?.told) out.intake.criteria += ch.applied.added;
  return out;
}

function deliveredWords(d) {
  if (d?.notMet) return `: ${notMetText(d.notMet)}`;
  if (!d?.delivered) return '';
  const at = (m) => `${m.day}${m.commit ? ` at ${m.commit.slice(0, 7)}` : ''}`;
  return ` on ${at(d.delivered)}`;
}

// how many items of its scope each measured criterion holds for
function measuresOf(b, c) {
  const items = c.kind === 'requirement' ? b.criteriaMet(c).filter((x) => x.items).map((x) => ({ criterion: x.index + 1, ...x.items })) : [];
  return items.length ? { items } : {};
}

const itemsWords = (items) => (items ?? []).map((x) => ` · [run] ${x.criterion}: ${itemsText(x)}`).join('');

function testsWords(d) {
  const untested = (d?.tests ?? []).filter((x) => !x.tests.length && !x.named);
  if (!untested.length) return '';
  const nos = (xs) => xs.map((x) => `[run] ${x.criterion}`).join(', ');
  const suite = untested.filter((x) => x.wholeSuiteOnly);
  return ` · no test of its own: ${nos(untested)}${suite.length ? ` (proven by the whole suite only: ${nos(suite)})` : ''}`;
}

// The places of a requirement: the files changed by the commits of the cards that delivered it. A commit belongs to each card the record says it serves; only for a landing that kept no commits does it belong to each card whose number starts its subject or one of its "; " parts. When git cannot read a commit, `unread` says why.
export function placesOf(ctx, r, { subjects = true } = {}) {
  const b = ctx.board();
  const p = placesWith(b, deliverersOf(b).get(r.id) ?? [], logsOf(ctx, new Map(), null, subjects));
  return { files: p.files, cards: p.cards, ...(p.unread ? { unread: p.unread, unreadCards: p.unreadCards } : {}) };
}

// every file of a repository that a requirement has among its places, with the requirements that have it; `unread` on the map says why some could not be read
export function placesByFile(ctx, repo = null, at = null, { subjects = true } = {}) {
  const b = ctx.board();
  const logs = logsOf(ctx, at ? new Map([[repo ?? null, at]]) : new Map(), null, subjects);
  const out = new Map();
  out.unread = null;
  for (const [id, delivered] of deliverersOf(b)) {
    const r = b.cards.get(id);
    if (!r || r.kind !== 'requirement' || !r.accepted || r.mark) continue;
    const own = delivered.filter((c) => (c.repo ?? null) === (repo ?? null));
    if (!own.length) continue;
    const places = placesWith(b, own, logs);
    out.unread ??= places.unread;
    for (const f of places.files) {
      if (!out.has(f)) out.set(f, new Set());
      out.get(f).add(id);
    }
  }
  return out;
}

// the places of any cards: their files, or why git could not read them
export function cardPlaces(ctx, { subjects = true } = {}) {
  const logs = logsOf(ctx, new Map(), null, subjects);
  return (cards) => placesWith(ctx.board(), cards, logs);
}

function deliverersOf(b) {
  const out = new Map();
  for (const c of b.cards.values()) {
    if (c.kind === 'requirement' || isMatter(c) || c.mark === 'dropped' || !b.isDone(c)) continue;
    for (const id of b.lineage(c)) {
      if (id === c.id) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(c);
    }
  }
  return out;
}

function logsOf(ctx, at = new Map(), landing = null, subjects = true) {
  const b = ctx.board();
  const kept = new Map();
  return (repo) => {
    const key = repo ?? null;
    if (!kept.has(key)) {
      const dir = ctx.repoDir(key, { quiet: true });
      kept.set(key, filesByCard(b, key, dir, at.get(key) ?? b.branchOf(key), landing, subjects));
    }
    return kept.get(key);
  };
}

function placesWith(b, delivered, logs) {
  const files = new Set();
  const cards = [];
  const unreadCards = [];
  let unread = null;
  for (const repo of new Set(delivered.map((c) => c.repo ?? null))) {
    const { byNo, lost } = logs(repo);
    for (const c of delivered) {
      if ((c.repo ?? null) !== repo) continue;
      const why = lost(Number(c.no));
      if (why) {
        unread ??= why;
        unreadCards.push(c.no);
      }
      if (!byNo.has(Number(c.no))) continue;
      cards.push(c.no);
      for (const f of byNo.get(Number(c.no))) files.add(f);
    }
  }
  const byNumber = (x, y) => x - y;
  return { files: [...files].sort(), cards: cards.sort(byNumber), unread, unreadCards: unreadCards.sort(byNumber) };
}

// the files of each card's commits: those the record keeps for the batches that landed, and the one landing now; for the cards of a landing that kept none, those whose subject starts with their number
function filesByCard(b, repo, dir, branch, landing, subjects = true) {
  const shas = new Map();
  const bySubject = new Set();
  for (const x of b.batches.values()) {
    if ((x.repo ?? null) !== (repo ?? null)) continue;
    if (x.id !== landing?.id && (!x.landed?.commit || x.reverted)) continue;
    if (!keptCommits(x)) b.cardsOf(x.cards).forEach((c) => bySubject.add(Number(c.no)));
    for (const [sha, ids] of standingCommits(x)) {
      for (const id of ids) {
        const c = b.cards.get(id);
        if (!c) continue;
        if (!shas.has(Number(c.no))) shas.set(Number(c.no), new Set());
        shas.get(Number(c.no)).add(sha);
      }
    }
  }
  const cut = shas.size || bySubject.size ? shallowCommits(dir) : new Set();
  const numbered = subjects && bySubject.size ? filesByNumber(dir, repo, branch, cut) : null;
  const byNo = new Map([...(numbered?.byNo ?? [])].filter(([no]) => bySubject.has(no)));
  const { files, why } = filesOfCommits(dir, repo, [...new Set([...shas.values()].flatMap((x) => [...x]))], cut);
  for (const [no, set] of shas) {
    const read = [...set].filter((sha) => files.has(sha));
    if (read.length) byNo.set(no, new Set([...(byNo.get(no) ?? []), ...read.flatMap((sha) => files.get(sha))]));
  }
  const lost = (no) => {
    if ([...(shas.get(no) ?? [])].some((sha) => !files.has(sha))) return why;
    if (!numbered || !bySubject.has(no)) return null;
    return numbered.why ?? (numbered.cut.has(no) ? shallowText(numbered.cut.get(no)) : null);
  };
  return { byNo, lost };
}

const noCheckout = (repo) => `there is no checkout of ${repo ?? 'the repository'} on this machine`;
const shallowText = (sha) => `the clone is shallow and does not hold the parent of ${sha}`;
const saidBy = (r) => (r.err || r.out).split('\n')[0];

// git shows a commit at the edge of a shallow clone as one that adds the whole tree
function shallowCommits(dir) {
  const r = dir ? git(dir, ['rev-parse', '--is-shallow-repository', '--git-path', 'shallow'], { allowFail: true }) : null;
  const [shallow, file] = r?.ok ? r.out.trim().split('\n') : [];
  return new Set(shallow === 'true' ? fs.readFileSync(path.resolve(dir, file), 'utf8').split('\n').filter(Boolean) : []);
}

// the files each commit changes, for those git can read, and why it could not read the rest
function filesOfCommits(dir, repo, all, cut) {
  const files = new Map();
  if (!dir) return { files, why: noCheckout(repo) };
  let why = null;
  const log = (some, flags) => git(dir, ['log', '--no-walk=unsorted', ...flags, '--format=%x1e%H', '--name-only', ...some, '--'], { allowFail: true });
  for (let i = 0; i < all.length; i += 400) {
    const some = all.slice(i, i + 400);
    let r = log(some, []);
    if (!r.ok) {
      why ??= saidBy(r);
      r = log(some, ['--ignore-missing']);
    }
    if (!r.ok) continue;
    for (const rec of r.out.split('\x1e').slice(1)) {
      const [sha, ...names] = rec.split('\n');
      if (cut.has(sha.trim())) why ??= shallowText(sha.trim());
      else files.set(sha.trim(), names.filter(Boolean));
    }
  }
  return { files, why };
}

function filesByNumber(dir, repo, branch, cut) {
  const out = { byNo: new Map(), cut: new Map(), why: null };
  if (!dir) return { ...out, why: noCheckout(repo) };
  const r = git(dir, ['log', '--no-merges', '-E', '--grep=(^|; )[0-9]+:', '--format=%x1e%H%x00%s', '--name-only', branch, '--'], { allowFail: true });
  if (!r.ok) return { ...out, why: saidBy(r) };
  for (const rec of r.out.split('\x1e').slice(1)) {
    const [head, ...names] = rec.split('\n');
    const [sha, subject] = head.split('\0');
    for (const [, digits] of subject.matchAll(/(?:^|; )(\d+):/g)) {
      const no = Number(digits);
      if (cut.has(sha)) {
        out.cut.set(no, sha);
        continue;
      }
      const set = out.byNo.get(no) ?? new Set();
      for (const f of names) if (f) set.add(f);
      out.byNo.set(no, set);
    }
  }
  return out;
}

// What is agreed and not delivered: the requirements the session proposes cards for. A card that is its own requirement is work already, so it is not listed.
function underArg(ctx, b) {
  const raw = ctx.args.pos[0];
  let under = () => true;
  let where = '';
  if (raw) {
    const p = parseLabel(raw);
    if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
      const c = ctx.resolve(raw, ['card']);
      under = (r) => b.lineage(r).has(c.id);
      where = ` under ${branchText(b, c.id)}`;
    } else {
      const tag = tagArg(ctx, raw.replace(/^tag:/, ''));
      if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag} on the board`, ctx.cmd('list tags'));
      under = (r) => b.hangsUnderTag(r, tag);
      where = ` under tag ${tag}`;
    }
  }
  return { under, where };
}

function undelivered(ctx) {
  const b = ctx.board();
  const { under, where } = underArg(ctx, b);
  const reqs = [...b.cards.values()]
    .filter((c) => c.kind === 'requirement' && c.mark !== 'dropped' && ['agreed', 'stale'].includes(b.requirementStage(c)) && under(c))
    .sort(byRank);
  const rows = reqs.map((r) => {
    const st = b.requirementState(r);
    return { r, st, cut: st.cut.map((c) => ({ card: c.no, column: b.column(c) })) };
  });
  if (ctx.json) {
    return { undelivered: rows.map(({ r, st, cut: cards }) => ({ card: r.no, title: r.title, stage: b.requirementStage(r), under: hangsText(b, r), cut: cards, done: st.done.length })) };
  }
  if (!rows.length) {
    ctx.out(`every agreed requirement${where} is delivered`);
    return;
  }
  ctx.out(`agreed and not delivered${where}: ${plural(rows.length, 'requirement')}`);
  for (const { r, st, cut: cards } of rows) {
    const above = b.staleAbove(r);
    const stage = b.requirementStage(r) !== 'stale' ? '' : b.staleQuotes(r).length ? ' · stale: its source changed' : ` · stale: agreed under the earlier text of ${above.map((x) => `requirement ${x.no}`).join(', ')}`;
    const cutText = !cards.length ? 'no card cut from it yet' : `${plural(cards.length, 'card')} cut, ${st.done.length} done: ${cards.map((c) => `${c.card} (${c.column})`).join(' ')}`;
    ctx.out(`${r.no} · ${cut(r.title, 80)} · under ${hangsText(b, r)}${stage} · ${cutText}`);
  }
  ctx.out(`the session proposes the cards for what is missing (${ctx.m} ${cutForm(b)} …), and a card starts on the owner's word`);
}

// The requirements agreed before the rule that work stands under a requirement took hold: those the tool saw proven are in force, the others wait for the lead,
// who goes through them a branch at a time; the branch named, or the first one, is shown whole.
function firstDayList(ctx) {
  const b = ctx.board();
  const day = firstDay(b);
  if (!day) throw new Refusal('the rule that work stands under a requirement has not started on this board: it starts with the engine\'s first round under it', ctx.cmd('engine on --words "…"'));
  const { under, where } = underArg(ctx, b);
  const branches = day.listed.map((x) => ({ ...x, rows: x.rows.filter((y) => under(y.r)) })).filter((x) => x.rows.length);
  const row = (y) => ({ card: y.r.no, title: y.r.title, why: y.why });
  if (ctx.json) return { since: { at: day.start.at, commit: day.start.commit }, in_force: day.inForce.filter((y) => under(y.r)).map((y) => y.r.no), listed: branches.map((x) => ({ branch: x.branch?.no ?? null, title: x.branch?.title ?? null, requirements: x.rows.map(row) })) };
  const count = branches.reduce((n, x) => n + x.rows.length, 0);
  ctx.out(`agreed before the rule took hold on ${String(day.start.at).slice(0, 10)}${where}: ${plural(day.inForce.filter((y) => under(y.r)).length, 'requirement')} in force, ${plural(count, 'other')} for the lead${branches.length ? ` in ${plural(branches.length, 'branch', 'branches')}` : ''}; the owner is asked nothing`);
  if (!branches.length) return;
  const [first, ...rest] = branches;
  ctx.out(`${first.branch ? `branch ${first.branch.no} (${cut(first.branch.title, 60)})` : 'outside the tree'}: ${plural(first.rows.length, 'requirement')}`);
  for (const y of first.rows) ctx.out(`${y.r.no} · ${cut(y.r.title, 80)} · ${y.why.join('; ')}`);
  if (rest.length) ctx.out(`then: ${rest.slice(0, 12).map((x) => `${x.branch ? x.branch.no : 'outside the tree'} (${x.rows.length})`).join(' · ')}${rest.length > 12 ? ' …' : ''}`);
  ctx.out(`for each, the product does it (name its tests: ${ctx.m} probe <requirement> --test "<test name>" --criterion <n>), or the work is cut (${ctx.m} ${cutForm(b)} …)`);
}

// Agreed with nothing behind the yes in the record: no source line, no sentence of his and no question he answered. The lead writes each reason from the record of
// the day it was agreed; the owner is asked nothing.
function unreasonedList(ctx) {
  const b = ctx.board();
  const { under, where } = underArg(ctx, b);
  const rows = unreasoned(b).filter(under).sort(byRank).map((r) => ({ r, o: orderedOf(b, r) }));
  if (ctx.json) return { unreasoned: rows.map(({ r, o }) => ({ card: r.no, title: r.title, under: hangsText(b, r), agreed: { by: o.agreed.by, day: o.agreed.day }, words: o.reason.words ?? null })) };
  if (!rows.length) {
    ctx.out(`every agreed requirement${where} shows what ordered it`);
    return;
  }
  ctx.out(`${NO_REASON}${where}: ${plural(rows.length, 'requirement')}, for the lead; the owner is asked nothing`);
  for (const { r, o } of rows) ctx.out(`${r.no} · ${cut(r.title, 80)} · under ${hangsText(b, r)} · agreed by ${o.agreed.by}${o.agreed.day ? ` on ${o.agreed.day}` : ''}${o.reason.words ? ` with "${cut(o.reason.words, 60)}"` : ''}`);
  ctx.out(`the lead reads the record of the day each was agreed: a source line it came from is quoted (${ctx.m} quote <requirement> <system>:<key>#<lines>)`);
}
