import { treeIndex } from './tree.mjs';
import { unprovable } from './homes.mjs';
import { changeAgreed, redOnTarget, OWN_TESTS } from './state.mjs';
import { NEXT } from './store.mjs';
import { offersOf } from './sift.mjs';
import { cut, Refusal, UsageError } from './util.mjs';

// No task or idea enters work without an agreed requirement behind it. The door is read from the record each time, never stamped on a card.

const EXEMPT_RESULTS = new Set(['show', 'record']);

// on: a board with a tree, or one whose owner started tracing; waits: a board with no tree until he answers its first item; out: one he took out
export function traceState(b) {
  if (b.trace?.state === 'out') return { state: 'out', words: b.trace.words, at: b.trace.at, by: b.trace.by };
  if (b.trace?.state === 'start') return { state: 'on', from: 'owner', words: b.trace.words, at: b.trace.at, req: b.trace.req };
  if (treeIndex(b).tops.length) return { state: 'on', from: 'tree' };
  return { state: 'waits' };
}

export const doorOn = (b) => traceState(b).state === 'on';

// his own task and work whose result is shown or recorded land nothing in the product
export const exempt = (card) => card.for === 'owner' || EXEMPT_RESULTS.has(card.result);

// the requirements a card stands under: the nearest one on each line it came from, through the cards between
export function nearestRequirements(b, card) {
  const out = [];
  const seen = new Set([card.id]);
  for (let level = b.cameFrom(card); level.length;) {
    const next = [];
    for (const c of level) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (c.kind === 'requirement') out.push(c);
      else next.push(...b.cameFrom(c));
    }
    level = next;
  }
  return out;
}

// the changes a card travels with that still wait for the owner's yes
export function unagreedChanges(b, card) {
  return [...b.travelling].map((id) => b.changes.get(id)).filter((ch) => ch && !ch.dropped && !ch.inForce && !ch.applied && ch.cards.includes(card.id) && !changeAgreed(b, ch));
}

// a new requirement a card travels with stands in the tree once the owner's yes agrees it: it has criteria of its own and hangs under an agreed requirement
function standsOnceAgreed(b, r) {
  if (r.mark || !r.criteria.length || b.holdsOthers(r)) return false;
  return b.requirementsOf(r).some((p) => p.accepted && !p.mark && (treeIndex(b).at.has(p.id) || !b.requirementsOf(p).some((x) => x.accepted && !x.mark)));
}

// a defect names what it breaks: a criterion given at accept or in a finding, or a test or probe the tool saw red
const namesWhat = (card) => !!(card.breaks || card.redTest || card.probes?.length);

// Why a card has no agreed requirement behind it, or null when it has one or needs none. words: this act carries the owner's words, which agree
// a change or a new requirement the card travels with. kind: argues (it says a text is wrong), unagreed (its change waits for his yes),
// criterion (a defect that names nothing it breaks), none (nothing that can back work stands above it).
export function unbacked(b, card, { words = false } = {}) {
  if (card.kind === 'requirement' || exempt(card)) return null;
  if (card.argues) return { kind: 'argues' };
  const open = unagreedChanges(b, card);
  if (open.length && !words) return { kind: 'unagreed', changes: open, reqs: nearestRequirements(b, card) };
  const brought = new Set(open.filter((ch) => ch.what === 'new').map((ch) => ch.on));
  const reqs = nearestRequirements(b, card);
  const backs = reqs.filter((r) => (brought.has(r.id) ? standsOnceAgreed(b, r) : !unprovable(b, r)));
  if (!backs.length) return { kind: 'none', reqs };
  if (card.kind === 'defect' && !namesWhat(card)) return { kind: 'criterion', reqs: backs };
  return null;
}

// a card filed for a check red on the target goes to work at once even when the record gives it nothing to stand under
export function redFix(b, card) {
  const src = card.from ? b.entity(card.from) : null;
  return src?.kind_ === 'run' && redOnTarget(b, src);
}

export function unbackedText(b, card, why) {
  const what = card.kind === 'defect' ? `defect ${card.no}` : card.kind === 'idea' ? `idea ${card.no}` : `card ${card.no}`;
  if (why.kind === 'argues') return `${what} says a text is wrong: that is a proposed change to the text, not work`;
  if (why.kind === 'unagreed') return `${what} builds ${why.changes.map((ch) => `C${ch.no}`).join(' ')}, which ${why.changes.length > 1 ? 'wait' : 'waits'} for the owner's yes: only his words agree a change, and the same words take the card in`;
  if (why.kind === 'criterion') return `${what} names no criterion it breaks: a defect enters work under the criterion of a text in force it breaks`;
  const near = why.reqs.map((r) => `requirement ${r.no} ${unprovable(b, r) ?? ''}`.trim());
  return `${what} has no agreed requirement behind it${near.length ? ` (${near.join('; ')})` : ''}: work enters Ready only under a requirement it builds or keeps`;
}

// the first requirement of the tree a card can stand under, for a command to show with a real number
function firstProvable(b) {
  return [...treeIndex(b).at.keys()].map((id) => b.cards.get(id)).sort((x, y) => Number(x.no) - Number(y.no)).find((r) => !unprovable(b, r)) ?? null;
}

// the decision model's offers, then the ways to mend: for a defect its three doors, for a task or an idea the three ways to put a requirement behind it
export function mendLines(ctx, card, why) {
  const b = ctx.board();
  const n = card.no;
  const offers = offersOf(b, card);
  const near = offers?.[0]?.requirement ?? why.reqs?.find((r) => !unprovable(b, r))?.no ?? firstProvable(b)?.no ?? '<requirement>';
  const out = [];
  if (offers?.length) out.push(`offered by the decision model (not proof): ${offers.map((x) => `criterion ${x.criterion} of requirement ${x.requirement}${x.title ? ` (${cut(x.title, 50)})` : ''}`).join(', ')}`);
  if (why.kind === 'unagreed') {
    const ch = why.changes[0];
    out.push(`the owner's yes agrees the card and ${ch.what === 'new' ? `requirement ${b.cards.get(ch.on)?.no}, which it brings,` : `C${ch.no}`} at once: ${ctx.cmd(`accept ${n} --words "<his exact words>"`)}`);
    return out;
  }
  if (card.kind === 'defect' || why.kind === 'argues') {
    out.push('three doors for a defect:');
    out.push(`  1. it breaks a criterion of a text in force: ${ctx.cmd(`accept ${n} --under ${near}.<criterion> ${ctx.isOwner ? '--words "<his exact words>"' : '--note "…" --line "…"'}`)}`);
    out.push(`  2. nothing written covers it, and a person using the product would plausibly meet it: the lead brings the missing criterion in a branch set to decide, with the write-up for the owner (${ctx.cmd(`edit ${near} --add-c "<criterion>"`)}, then ${ctx.cmd('change apply C<n> --note "…" --about "…" --decided "…" --means "…"')}), or the missing requirement (${ctx.cmd(`add "<title>" --kind requirement --from <branch> --c "<criterion>"`)}, then ${ctx.cmd('accept <requirement> --note "…" --about "…" --decided "…" --means "…"')}), then door 1; otherwise it stays a proposal: no work and no question`);
    out.push(`  3. it says the text is wrong: that is a proposed change to the text, which waits for the owner, and no work: ${ctx.cmd(`edit ${near} --replace-c "<each criterion as it should read>"`)}`);
    return out;
  }
  out.push('three ways to mend it:');
  out.push(`  1. put it under a requirement that already promises it: ${ctx.cmd(`home ${n} ${near}`)}`);
  out.push(`  2. bring the change to a requirement with it, which the same yes of the owner agrees: ${ctx.cmd(`edit ${near} --add-c "<criterion>" --with ${n}`)}`);
  out.push(`  3. bring a new requirement with it, which the same yes agrees: ${ctx.cmd(`add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with ${n}`)}`);
  return out;
}

// the line next and the page show while the rule does not hold on a board, or null while it does
export function traceLine(ctx) {
  const b = ctx.board();
  const t = traceState(b);
  if (t.state === 'out') return `this board is out of the rule that work stands under a requirement: the owner took it out on ${String(t.at).slice(0, 10)}${t.words ? ` ("${cut(t.words, 80)}")` : ''}, so its work is not traced to what the product promises`;
  if (t.state === 'waits' && !traceAsked(b)) return null;
  if (t.state === 'waits') return `this board's work cannot be traced: it has no requirement tree, so no card shows what the product promises it serves; nothing is held for it until the owner answers whether to start one from the goal (${ctx.cmd('trace start --words "<his exact words>"')}) or to take the board out (${ctx.cmd('trace out --words "<his exact words>"')})`;
  if (t.from === 'owner' && !treeIndex(b).tops.length) {
    const top = t.req ? b.cards.get(t.req) : null;
    return `this board traces its work since the owner started it on ${String(t.at).slice(0, 10)}, and its tree has no branch yet: write under requirement ${top?.no ?? '<the goal>'} what the product already does (${ctx.cmd(`add "<what it does>" --kind requirement --from ${top?.no ?? '<requirement>'} --c "<criterion>" --plain "…"`)}, then ${ctx.cmd('accept <requirement> --note "…"')}), and put each card under one (${ctx.cmd('home <card> <requirement>')})`;
  }
  return null;
}

// what the page says of a board the rule does not hold on yet, or of one taken out
export function traceJson(b) {
  const t = traceState(b);
  const asked = traceAsked(b);
  const text = t.state === 'out' ? `You took this board out on ${String(t.at).slice(0, 10)}: its work is not traced to what the product promises.`
    : t.state === 'waits' ? `This board has no requirement tree, so its work cannot be traced to what the product promises. ${asked ? 'It asks you whether to start one from its goal or to take the board out; until you answer, nothing is held for it.' : 'It asks you once it holds work.'}`
    : t.from === 'owner' && !treeIndex(b).tops.length ? `You started tracing this board's work on ${String(t.at).slice(0, 10)}: its tree grows from the goal as agents write what the product already does.` : null;
  return { state: t.state, from: t.from ?? null, at: t.at ?? null, asked, text };
}

// a board with no tree is asked once, when it holds work the rule would hold: an open card with nothing behind it
export function traceAsked(b) {
  if (traceState(b).state !== 'waits') return false;
  return [...b.cards.values()].some((c) => c.kind !== 'requirement' && !exempt(c) && !b.isDone(c) && !c.mark && !['parked', 'dropped'].includes(b.column(c)));
}


// trace [start|out] --words "…": the owner's answer to a board's first item; with no verb, where the board stands
export function cmdTrace(ctx) {
  const b = ctx.board();
  const verb = ctx.args.pos[0];
  const t = traceState(b);
  if (!verb) {
    const line = traceLine(ctx) ?? (t.from === 'tree' ? 'this board traces its work: it has a requirement tree, and no task or idea enters Ready without an agreed requirement behind it' : `this board traces its work since the owner started it on ${String(t.at).slice(0, 10)}`);
    if (ctx.json) return { state: t.state, from: t.from ?? null, at: t.at ?? null, words: t.words ?? null, asked: traceAsked(b) };
    ctx.out(line);
    return;
  }
  if (!['start', 'out'].includes(verb) || ctx.args.pos.length > 1) throw new UsageError(`trace takes start or out, got ${ctx.args.pos.join(' ')}`, `${ctx.m} trace start --words "…"   or   ${ctx.m} trace out --words "…"`);
  ctx.requireOwner(verb === 'start' ? 'tracing the work of this board to requirements' : 'taking this board out of tracing its work');
  if (verb === 'out') {
    if (t.state === 'out') throw new Refusal(`this board is out already, since ${String(t.at).slice(0, 10)}; nothing is recorded`, ctx.cmd('trace'));
    ctx.append([{ do: 'trace', state: 'out' }]);
    ctx.out('this board is out: its work is not traced to requirements, nothing is held for it, and it does not ask again; to trace it later: ' + ctx.cmd('trace start --words "…"'));
    return;
  }
  if (t.state === 'on') throw new Refusal(`this board traces its work already${t.from === 'tree' ? ': it has a requirement tree' : `, since ${String(t.at).slice(0, 10)}`}; nothing is recorded`, ctx.cmd('trace'));
  if (!b.goal) throw new Refusal('this board has no goal to start its tree from; nothing is recorded', ctx.cmd('goal "<goal>" --words "…"'));
  const added = ctx.append([
    { do: 'card.add', no: NEXT, title: cut(b.goal, 200), plain: b.goal, kind: 'requirement', criteria: [], rank: b.maxRank() + 1, tests: OWN_TESTS, why: 'started by the owner\'s answer to the board\'s first item: the top of its requirement tree, from its goal' },
    (prev) => ({ do: 'branch.set', on: prev[0].id, setting: 'decide' }),
    (prev) => ({ do: 'trace', state: 'start', req: prev[0].id }),
  ]);
  const top = ctx.board().cards.get(added[0].id);
  ctx.out(`this board traces its work from now: requirement ${top.no} (${cut(top.title, 60)}) is the top of its tree, agreed by his words, and its branch is set to decide, so the session writes under it what the product already does`);
  ctx.out(`no task or idea enters Ready without an agreed requirement behind it; cards in work finish as they are`);
  ctx.next(ctx.cmd(`add "<what the product does>" --kind requirement --from ${top.no} --c "<criterion>" --plain "…"`));
}
