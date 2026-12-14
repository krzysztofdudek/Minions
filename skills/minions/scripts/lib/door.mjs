import { treeIndex } from './tree.mjs';
import { unprovable } from './homes.mjs';
import { changeAgreed, redOnTarget, byRank, isProposal, OWN_TESTS, partOn } from './state.mjs';
import { revParse } from './git.mjs';
import { namedText } from './outcomes.mjs';
import { NEXT } from './store.mjs';
import { offersOf } from './sift.mjs';
import { cut, plural, Refusal, UsageError } from './util.mjs';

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

// a requirement with no criteria in force that a change the card travels with gives its first criteria, once agreed or agreed by the owner's words of this accept: the card stands under them as the change reads
function bringsFirstCriteria(b, card, r, words) {
  if (r.criteria.length) return false;
  return [...b.travelling].map((id) => b.changes.get(id)).some((ch) => {
    if (!ch || ch.dropped || ch.applied || ch.inForce || ch.readAgain?.length || !ch.cards.includes(card.id) || !(words || changeAgreed(b, ch))) return false;
    const part = partOn(ch, r);
    return part?.what === 'edit' && Array.isArray(part.set?.criteria) && part.set.criteria.length > 0;
  });
}

// a defect names what it breaks: a criterion given at accept or in a finding, or a test or probe the tool saw red
const namesWhat = (card) => !!(card.breaks || card.redTest || card.probes?.length);

// Why a card has no agreed requirement behind it, or null when it has one or needs none. words: this act carries the owner's words, which agree
// a change or a new requirement the card travels with. kind: argues (it says a text is wrong), unagreed (its change waits for his yes),
// criterion (a defect that names nothing it breaks), none (nothing that can back work stands above it).
export function unbacked(b, card, { words = false, light = false } = {}) {
  if (card.kind === 'requirement' || exempt(card)) return null;
  if (card.argues && !words && card.accepted?.rule !== 'owner') return { kind: 'argues' };
  const open = unagreedChanges(b, card);
  if (open.length && !words) return { kind: 'unagreed', changes: open, reqs: nearestRequirements(b, card) };
  const brought = new Set(open.filter((ch) => ch.what === 'new').map((ch) => ch.on));
  const reqs = nearestRequirements(b, card);
  const backs = reqs.filter((r) => (brought.has(r.id) ? standsOnceAgreed(b, r) : light ? standsLight(b, r) : !unprovable(b, r, { laid: bringsFirstCriteria(b, card, r, words) })));
  if (!backs.length) return { kind: 'none', reqs };
  if (card.kind === 'defect' && !namesWhat(card)) return { kind: 'criterion', reqs: backs };
  return null;
}

// what unprovable reads, without the requirement's column or stage: those read the cards under it, so a card's own column cannot ask them
function standsLight(b, r) {
  if (r.mark || !r.accepted || !r.criteria.length || b.seriesParked(r)) return false;
  if (b.prunedBy(r).length || b.staleQuotes(r).length || b.staleAbove(r).length) return false;
  return treeIndex(b).at.has(r.id);
}

// a card filed for a check red on the target goes to work at once even when the record gives it nothing to stand under
export function redFix(b, card) {
  const src = card.from ? b.entity(card.from) : null;
  return src?.kind_ === 'run' && redOnTarget(b, src);
}

const fromRun = (b, card) => (card.from ? b.entity(card.from)?.kind_ === 'run' : false);

export const HELD = 'no agreed requirement behind it';

// Why the door holds a card from work, or null: an accepted task, idea or defect on a board that traces its work, with nothing that can back work above it.
// A card in work (in a batch or carried) finishes as it is, and a fix for a check red on the target goes to work at once.
export function heldByDoor(b, card) {
  if (card.kind === 'requirement' || exempt(card) || !doorOn(b)) return null;
  if (card.landed || card.done || card.carried || b.inOpenBatch(card) || redFix(b, card)) return null;
  return unbacked(b, card);
}

// a fix for a red check that landed with nothing behind it, after the rule took hold, stays in Checking until a requirement backs it
export function landedUnbacked(b, card) {
  if (!card.landed || !b.doorStart || card.landed.n < b.doorStart.n || card.kind === 'requirement' || exempt(card) || !fromRun(b, card) || !doorOn(b)) return null;
  return unbacked(b, card, { light: true });
}

// the refusal of an act that would put a card into work or close it while the door holds it: one blocker line, then the ways to mend it
export function doorStop(ctx, card, why, act) {
  return new Refusal(`card ${card.no} is blocked by: ${HELD}: ${act} is refused; nothing is recorded (${unbackedText(ctx.board(), card, why)})`, `do: ${mendLines(ctx, card, why).join('\n')}`);
}

export function refuseHeld(ctx, cards, act) {
  for (const c of cards) {
    const why = heldByDoor(ctx.board(), c);
    if (why) throw doorStop(ctx, c, why, act);
  }
}

// the accepted cards the door holds, in rank order: those in Ready wait to be backed first, those put away when they come back
export function heldCards(b) {
  if (!doorOn(b)) return { ready: [], parked: [] };
  const out = { ready: [], parked: [] };
  for (const c of b.cards.values()) {
    if (!c.accepted || c.mark === 'dropped') continue;
    const col = b.column(c);
    if (col !== 'ready' && col !== 'parked') continue;
    if (heldByDoor(b, c)) out[col].push(c);
  }
  out.ready.sort(byRank);
  out.parked.sort(byRank);
  return out;
}

// the owner's one line: how many accepted cards wait for a requirement before anyone works them
export function heldLine(b) {
  const h = heldCards(b);
  const n = h.ready.length + h.parked.length;
  if (!n) return null;
  return `${n === 1 ? '1 card waits' : `${n} cards wait`} for a requirement before anyone works ${n === 1 ? 'it' : 'them'}${h.parked.length ? ` (${h.parked.length} of them put away)` : ''}: the lead puts each under one, in rank order`;
}

// the lead's line in next: the held cards in rank order, the first with the command that backs it
export function heldNextLine(ctx) {
  const b = ctx.board();
  const h = heldCards(b);
  const all = [...h.ready, ...h.parked];
  if (!all.length) return null;
  const first = all[0];
  const near = offersOf(b, first)?.[0]?.requirement ?? nearestRequirements(b, first).find((r) => !unprovable(b, r))?.no ?? firstProvable(b)?.no ?? '<requirement>';
  const shown = all.slice(0, 12).map((c) => c.no).join(' ');
  return `held at hand-out, ${HELD}: ${plural(h.ready.length, 'card')} in Ready${h.parked.length ? `, ${h.parked.length} put away` : ''}; back them in rank order: ${shown}${all.length > 12 ? ' …' : ''}   → ${ctx.cmd(`home ${first.no} ${near}`)}`;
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

function readPlace(b, card) {
  const h = b.cards.get(card.id)?.home;
  if (!h || h.hand) return null;
  return h.req ? { req: b.cards.get(h.req)?.no ?? null } : { none: true };
}

// the decision model's offers, then the ways to mend: for a defect its three doors, for a task or an idea the three ways to put a requirement behind it
export function mendLines(ctx, card, why, { offered = true } = {}) {
  const b = ctx.board();
  const n = card.no;
  const offers = offersOf(b, card);
  const read = readPlace(b, card);
  const near = read?.none ? '<requirement>' : offers?.[0]?.requirement ?? read?.req ?? why.reqs?.find((r) => !unprovable(b, r))?.no ?? firstProvable(b)?.no ?? '<requirement>';
  const out = [];
  if (offered && offers?.length) out.push(`offered by the decision model (not proof): ${offers.map((x) => `criterion ${x.criterion} of requirement ${x.requirement}${x.title ? ` (${cut(x.title, 50)})` : ''}`).join(', ')}`);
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
  ctx.requireOwner('trace', verb === 'start' ? 'tracing the work of this board to requirements' : 'taking this board out of tracing its work');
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

// The first start of the engine under this rule on a board that traces its work: the moment from which it holds, and the target's tip then.
// Commits no card brought count as not integrated only after it, and the requirements agreed before it are read once more for what is in force.
export function markDoorStart(ctx) {
  const b = ctx.board();
  if (b.doorStart || !doorOn(b)) return null;
  const dir = ctx.repoDir(null, { quiet: true });
  const branch = b.branchOf(null);
  const commit = dir && branch ? revParse(dir, `refs/heads/${branch}`) : null;
  ctx.append([{ do: 'door.start', commit: commit ?? undefined }]);
  const nb = ctx.board();
  const day = firstDay(nb);
  const held = heldCards(nb);
  return `the rule that work stands under an agreed requirement holds from now${commit ? ` (${branch} at ${commit.slice(0, 7)})` : ''}: cards in work finish as they are; ${firstDaySummary(day)}${held.ready.length + held.parked.length ? `; ${plural(held.ready.length + held.parked.length, 'accepted card')} wait for a requirement, held at hand-out` : ''}`;
}

// A requirement agreed before the rule is in force when the tool sees its proof as show reads it: every named test green on the target after the
// moment its proof counts from, and no card cut from it open. Any other is listed for the lead, with why.
export function firstDayOf(b, r) {
  const why = [];
  const runs = r.criteria.map((c, i) => ({ c, i })).filter((x) => x.c.by === 'run');
  if (!runs.length) why.push('no [run] criterion, so the tool sees no proof of it');
  const { own } = b.requirementStateOf(r);
  for (const { i } of runs) {
    const named = b.namedTests(r, i);
    if (!named) {
      why.push(`criterion ${i + 1} names no test`);
      continue;
    }
    const item = own.items[i];
    if (item.ok) continue;
    if (item.named.verdict === 'red' && item.named.run) why.push(`the tests of criterion ${i + 1} are red at the tip (R${item.named.run.no})`);
    else why.push(namedText(item.named));
  }
  const open = b.ledTo(r).filter((c) => c.kind !== 'requirement' && c.accepted && c.mark !== 'dropped' && !isProposal(c) && !b.isDone(c) && b.column(c) !== 'parked');
  if (open.length) why.push(`${open.length === 1 ? 'card' : 'cards'} ${open.map((c) => c.no).join(' ')} cut from it ${open.length === 1 ? 'is' : 'are'} open`);
  return { inForce: !why.length, why };
}

// the requirements agreed before the rule took hold, each in force or listed for the lead, grouped by the branch right under the top
export function firstDay(b) {
  const start = b.doorStart;
  if (!start) return null;
  const idx = treeIndex(b);
  const rows = [];
  for (const r of b.cards.values()) {
    if (r.kind !== 'requirement' || !r.accepted || r.mark || !r.criteria.length) continue;
    if ((r.agreed?.n ?? r.accepted.n ?? 0) > start.n || b.prunedBy(r).length || b.column(r) === 'parked') continue;
    const at = idx.at.get(r.id);
    rows.push({ r, branch: at ? at.sub ?? at.top : null, ...firstDayOf(b, r) });
  }
  const branches = new Map();
  for (const x of rows.filter((y) => !y.inForce)) {
    const key = x.branch ?? '';
    if (!branches.has(key)) branches.set(key, []);
    branches.get(key).push(x);
  }
  const order = [...branches.entries()].map(([key, list]) => ({ branch: key ? b.cards.get(key) : null, rows: list.sort((x, y) => byRank(x.r, y.r)) }))
    .sort((x, y) => (x.branch ? Number(x.branch.no) : Infinity) - (y.branch ? Number(y.branch.no) : Infinity));
  return { start, inForce: rows.filter((x) => x.inForce), listed: order, count: rows.filter((x) => !x.inForce).length };
}

export function firstDaySummary(day) {
  if (!day) return 'the rule has not started on this board';
  return `${plural(day.inForce.length, 'requirement')} agreed before ${day.inForce.length === 1 ? 'it is' : 'it are'} in force, with every named test green at the tip and no open card; ${plural(day.count, 'other')} ${day.count === 1 ? 'is' : 'are'} listed for the lead${day.listed.length ? `, ${plural(day.listed.length, 'branch', 'branches')}, one at a time` : ''}`;
}

export function firstDayText(b, r) {
  if (!b.doorStart || r.kind !== 'requirement' || !r.accepted || r.mark || !r.criteria.length) return null;
  if ((r.agreed?.n ?? r.accepted.n ?? 0) > b.doorStart.n) return null;
  const x = firstDayOf(b, r);
  return x.inForce ? 'agreed before the rule took hold, and in force: every named test green at the tip, no open card'
    : `agreed before the rule took hold, and listed for the lead: ${x.why.join('; ')}`;
}

// the lead's line in next: the requirements agreed before the rule that the tool has not seen proven, the first branch to go through
export function firstDayNextLine(ctx) {
  const day = firstDay(ctx.board());
  if (!day?.count) return null;
  const first = day.listed[0];
  const name = first.branch ? `branch ${first.branch.no} (${cut(first.branch.title, 50)})` : 'the requirements outside the tree';
  return `agreed before the rule and not seen proven: ${plural(day.count, 'requirement')} in ${plural(day.listed.length, 'branch', 'branches')}; the lead goes through them a branch at a time, ${name} first (${first.rows.length}): name the tests and finish cutting, or cut the work   → ${ctx.cmd(`requirements --first-day${first.branch ? ` ${first.branch.no}` : ''}`)}`;
}
