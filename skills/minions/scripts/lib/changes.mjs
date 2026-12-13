import { NEXT } from './store.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { criterionText } from './input.mjs';
import { agreedText, OWN_TESTS } from './state.mjs';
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

export function proposeChange(ctx, { what, on, set, base, argv, rules, scope, owner, summary }) {
  const b = ctx.board();
  const t = touchOf(b, { what, on, rules, scope });
  const [e] = ctx.append([{ do: 'change', no: NEXT, what, on, set, base, argv, summary, touched: touchJson(b, t).counts, ...(rules?.length ? { rules } : {}), ...(scope?.length ? { scope } : {}), ...(owner ? { owner: true } : {}) }]);
  const nb = ctx.board();
  const ch = nb.changes.get(e.id);
  ctx.out(`C${ch.no} proposed: ${summary}. Nothing of it holds until it is applied: the earlier text holds meanwhile`);
  touchLines(nb, t).forEach((l) => ctx.out(l));
  ctx.out(`C${ch.no} touches ${countsText(t)}`);
  candidateLines(nb, candidatesOf(nb, ch)).forEach((l) => ctx.out(l));
  siftChange(ctx, ch, ch.what === 'edit' ? ['It would read:', ...editDiff(nb, ch)] : []).forEach((l) => ctx.out(l));
  ctx.out(nextLine(ctx, ch));
  return ch;
}

export function waitsAsProposal(ctx, ch) {
  if (ctx.isOwner || ctx.applying) return null;
  const t = touchOf(ctx.board(), ch);
  return t.under ? t : null;
}

function stateText(ch) {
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
  const out = [`C${ch.no} · a change above: ${ch.summary}`];
  out.push(`by ${ch.by}${ch.words ? ` ("${ch.words}")` : ''} on ${localDay(ch.at)}`);
  out.push(stateText(ch));
  if (ch.what === 'edit') {
    const diff = editDiff(b, ch);
    if (diff.length) out.push('it would read:', ...diff.slice(0, 40).map((l) => `  ${l}`));
  }
  if (!ch.applied && !ch.dropped) {
    const t = touchOf(b, ch);
    out.push(...touchLines(b, t), `C${ch.no} touches ${countsText(t)}`, ...candidateLines(b, candidatesOf(b, ch)), nextLine(ctx, ch));
  } else if (ch.touched) out.push(`when proposed it touched ${countsText({ requirements: { length: ch.touched.requirements }, inWork: { length: ch.touched.inWork }, checks: { length: ch.touched.checks }, other: ch.touched.other ?? 0 })}`);
  out.push(...siftedLines(b, ch.id));
  return out;
}

export function changeJson(b, ch) {
  const open = !ch.applied && !ch.dropped;
  return {
    label: `C${ch.no}`, what: ch.what, summary: ch.summary, by: ch.by, day: localDay(ch.at), at: ch.at,
    on: ch.what === 'lift' ? b.label(ch.on) : ch.on?.startsWith?.('tag:') ? { tag: ch.on.slice(4) } : ch.on ? { card: b.cards.get(ch.on)?.no ?? null } : null,
    rules: (ch.rules ?? []).map((id) => b.label(id)),
    state: ch.applied ? 'applied' : ch.dropped ? 'dropped' : 'proposed',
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
  const t = !ch.applied && !ch.dropped ? `touches ${countsText(touchOf(b, ch))}` : ch.applied ? 'applied' : 'dropped';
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
  if (!ctx.isOwner && (why == null || !hasWords(why))) throw new UsageError(`dropping ${label} needs --why`, ctx.retry('--why "…"', { drop: ['why'] }));
  if (!ctx.isOwner && !ctx.isSession && ctx.who.by !== ch.by) throw new Refusal(`${label} was proposed by ${ch.by}: it, the session or the owner drops it; ${NONE}`, ctx.cmd(`show ${label}`));
  ctx.append([{ do: 'change.drop', change: ch.id, why: why ?? undefined }]);
  ctx.out(`${label} dropped: the earlier text holds`);
}

export function cmdChange(ctx) {
  const [verb, label, ...rest] = ctx.args.pos;
  const b = ctx.board();
  if (!verb || verb === 'list') {
    const list = ctx.args.bool('all') ? [...b.changes.values()].sort((x, y) => x.no - y.no) : b.pendingChanges();
    const rows = list.map((ch) => changeRow(b, ch));
    if (ctx.json) return rows.map((r) => r.json);
    if (!rows.length) ctx.out(ctx.args.bool('all') ? 'no change above was ever proposed' : 'no change above waits');
    rows.forEach((r) => ctx.out(r.line));
    return;
  }
  if (!['apply', 'drop'].includes(verb)) throw new UsageError(`change takes apply or drop, got ${verb}`, `${ctx.m} change apply <C> --words "…"   or   ${ctx.m} change drop <C> --why "…"`);
  if (!label || rest.length) throw new UsageError(`change ${verb} needs one change`, `${ctx.m} change ${verb} <C>`);
  const ch = ctx.resolve(label, ['change']);
  if (ch.applied || ch.dropped) throw new Refusal(`C${ch.no} is ${ch.applied ? 'applied' : 'dropped'} already: ${stateText(ch)}`, ctx.cmd(`show C${ch.no}`));
  if (verb === 'apply') return cmdApply(ctx, ch);
  return cmdDrop(ctx, ch);
}
