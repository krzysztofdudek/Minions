import path from 'node:path';
import { treeIndex } from './tree.mjs';
import { unprovable } from './homes.mjs';
import { changeAgreed, redOnTarget, byRank, isProposal, OWN_TESTS, partOn } from './state.mjs';
import { revParse } from './git.mjs';
import { namedText } from './outcomes.mjs';
import { NEXT } from './store.mjs';
import { offersOf } from './sift.mjs';
import { cut, plural, readJson, Refusal, UsageError } from './util.mjs';

// No task or idea enters work without an agreed requirement behind it. The door is read from the record each time, never stamped on a card.

const EXEMPT_RESULTS = new Set(['show', 'record']);

// on: a board with a tree, or one whose owner started tracing; none: one that names no product and holds no requirement, so there is nothing to trace; waits: a board with no tree until he answers its first item; out: one he took out
function traceState(b) {
  if (b.trace?.state === 'out') return { state: 'out', words: b.trace.words, at: b.trace.at, by: b.trace.by };
  if (!b.product && !treeIndex(b).tops.length) return { state: 'none' };
  if (b.trace?.state === 'start') return { state: 'on', from: 'owner', words: b.trace.words, at: b.trace.at, req: b.trace.req };
  if (treeIndex(b).tops.length) return { state: 'on', from: 'tree' };
  return { state: 'waits' };
}

export const doorOn = (b) => traceState(b).state === 'on';

// his own task and work whose result is shown or recorded land nothing in the product
export const exempt = (card) => card.for === 'owner' || EXEMPT_RESULTS.has(card.result);

// A matter: work that does not change the product, for the owner or for an agent. It has words of its own, names no requirement and stands outside the tree and the release note.
export const isMatter = (card) => card.kind !== 'requirement' && exempt(card);

// a task handed back to the agents is a matter: nothing of it lands in the product
export const resultAfter = (was, next) => (was.for === 'owner' && next.for !== 'owner' && next.result !== 'show' ? 'record' : next.result);

// A board changes a product when its product setting names one; nothing else decides it, the state of its tracing neither.
export const holdsMatters = (b) => !b.product;

// a matter someone filed, and not one a run, a report or a verdict found, which waits on the list of findings
export function filedMatter(b, c) {
  if (c.by === 'owner' || c.kind === 'requirement') return false;
  if (c.handedBack) return true;
  if (['review', 'batch', 'run'].includes(b.entity(c.from)?.kind_)) return false;
  return holdsMatters(b) ? !c.brings : isMatter(c);
}

// the criteria a card names, of a call being filed or of a card on the board
export const criteriaNamed = (brings) => (brings ?? []).flatMap((x) => (x.points ? x.points.map((p) => p.n).filter((n) => n != null) : x.criteria).map((n) => `${x.ref}.${n}`));

export const criterionNo = (b, key) => {
  const dot = key.lastIndexOf('.');
  return `${b.cards.get(key.slice(0, dot)).no}${key.slice(dot)}`;
};

// asked by the record when a card is filed and once more when it is taken in, and kept on it: no later edit of the card changes whose it is
export function thingOf(b, card) {
  if (card.accepted) {
    if (card.kind === 'requirement') return 'requirement';
    if (card.for === 'owner') return 'task';
    const named = card.brings || Number.isInteger(card.breaks?.criterion);
    const ordered = card.accepted.by === 'owner' || card.accepted.rule === 'decision';
    return isMatter(card) || (ordered && !named) ? 'matter' : 'card';
  }
  if (card.by === 'owner') return 'word';
  if (card.for === 'owner') return 'task';
  if (card.finding) return 'finding';
  if (card.kind === 'requirement') return 'proposal';
  return isMatter(card) || (holdsMatters(b) && !card.brings) ? 'waiting matter' : 'unaccepted';
}

// what is found or filed is about a requirement only where the board has a product to promise and a tree to say it in
export const namesRequirements = (b) => !holdsMatters(b) && doorOn(b);
export const NO_PRODUCT = 'this board names no product repository, so it holds matters, work that changes no product';

// the move that names the product: the repository given, else the one the board lies in, else the only one recorded on this machine
export function nameProduct(ctx, name = null) {
  const known = Object.keys(readJson(ctx.local('repos.json'), {}));
  const around = ctx.repoAround();
  return ctx.cmd(`set product ${name || (around ? repoNameOf(around) : known.length === 1 ? known[0] : '<repository name>')}`);
}

export function repoNameOf(dir) {
  const name = path.basename(dir).replace(/[^A-Za-z0-9_.-]+/g, '-');
  return name === 'remote' ? 'remote-repo' : name;
}

// On a board that names no product a card with words of its own is filed as a matter, marked so that it stays one after a product is named.
export function filesMatters(ctx, inputs, { list = false } = {}) {
  if (!holdsMatters(ctx.board())) return;
  inputs.forEach((inp, i) => {
    const where = list ? `card ${i + 1} of the list: ` : '';
    const refuse = (what) => { throw new Refusal(`${where}${NO_PRODUCT}, and ${what}; nothing is recorded`, `do: name the product, ${nameProduct(ctx, inp.repo)}, then ${ctx.retry()}`); };
    if (inp.kind === 'requirement') refuse('a requirement is a promise of a product');
    if (inp.repo) refuse(`this card names the repository ${inp.repo}`);
    if (inp.result === 'merge') refuse('--result merge lands work in one');
    if ([inp.under ?? []].flat().length && !exempt(inp)) refuse('this card names the criteria of a requirement, a promise of a product');
    if (!exempt(inp)) inp.result = 'record';
  });
}

export function keepsMatter(ctx, card, set) {
  if (!holdsMatters(ctx.board()) || !isMatter(card)) return;
  const refuse = (what) => { throw new Refusal(`${NO_PRODUCT}, and ${what}; nothing is recorded`, `do: name the product, ${nameProduct(ctx, set.repo)}, then ${ctx.retry()}`); };
  if (set.repo) refuse(`this edit gives card ${card.no} the repository ${set.repo}`);
  if (set.kind === 'requirement') refuse(`this edit makes card ${card.no} a requirement`);
  if (isMatter({ ...card, ...set })) return;
  if ('result' in set) refuse(`this edit makes card ${card.no} work that lands in one`);
  set.result = 'record';
}

// the requirements among the cards a matter would name
export const requirementsNamed = (b, ids) => b.cardsOf([...new Set(ids)]).filter((c) => c.kind === 'requirement');

export function matterNames(what, reqs) {
  return `${what} is a matter, work that does not change the product (the owner's own task, or a result that is shown or recorded), and names requirement ${reqs.map((r) => r.no).join(' ')}: a matter names no requirement and stands outside the tree`;
}

// the rule of the owner's own words that lets a matter filed by an agent into work
export function matterRule(b, card) {
  if (card.kind === 'idea' || card.beyond || card.argues || b.config.get('intake') === 'closed') return null;
  return b.findingRule(card, card.by);
}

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

// a requirement with no criteria in force that an agreed change the card travels with gives its first criteria: the card stands under them as the change reads
function bringsFirstCriteria(b, card, r) {
  if (r.criteria.length) return false;
  return [...b.travelling].map((id) => b.changes.get(id)).some((ch) => {
    if (!ch || ch.dropped || ch.applied || ch.inForce || ch.readAgain?.length || !ch.cards.includes(card.id) || !changeAgreed(b, ch)) return false;
    const part = partOn(ch, r);
    return part?.what === 'edit' && Array.isArray(part.set?.criteria) && part.set.criteria.length > 0;
  });
}

// a defect names what it breaks or where it came from: a criterion given at accept or in a finding, a test or probe the tool saw red, or the card that caused it
const namesWhat = (card) => !!(card.breaks || card.redTest || card.probes?.length || card.caused_by?.length);

// work the owner commissioned backs what is missing from it (a card caused by it, or a task filed from it), a finding of its batch or review, and a defect in
// landed work: the console takes such a card in on his commission
function commissionBacks(b, card) {
  if (card.kind === 'idea' || card.kind === 'requirement') return false;
  if (b.cardsOf(card.caused_by ?? []).some((c) => c.accepted && c.mark !== 'dropped')) return true;
  // a defect names what it breaks or what caused it: the work it was filed from does not back it
  if (card.kind !== 'defect' && b.cardsOf(card.from_cards ?? []).some((c) => c.accepted && c.mark !== 'dropped')) return true;
  const src = card.from ? b.entity(card.from) : null;
  if (src?.kind_ === 'batch') return true;
  if (src?.kind_ === 'review' && b.cardsOf(b.reviewScope(src)).some((c) => c.accepted)) return true;
  return card.kind === 'defect' && b.landedIn(card.repo ?? null);
}

// Why a card has no agreed requirement behind it, or null when it has one or needs none: an agreed requirement it stands under backs it, and a defect is
// backed by what it names. The owner's words back no card by themselves: only the requirement or change he files with it, which his one yes agrees with
// the card. kind: argues (it says a text is wrong), unagreed (its change waits for his yes), none (nothing that can back work stands above it).
// commission: the work the owner commissioned backs what is missing from it.
export function unbacked(b, card, { words = false, light = false, commission = false } = {}) {
  if (card.kind === 'requirement' || exempt(card)) return null;
  if (card.kind === 'defect' && namesWhat(card)) return null;
  // a finding that argues with a text stands under the requirement it argues with: his words take it in from there, as any card under one
  if (card.argues && !words) return { kind: 'argues' };
  const open = unagreedChanges(b, card);
  if (open.length) return words ? null : { kind: 'unagreed', changes: open, reqs: nearestRequirements(b, card) };
  if (commission && commissionBacks(b, card)) return null;
  const reqs = nearestRequirements(b, card);
  const backs = reqs.filter((r) => {
    const laid = bringsFirstCriteria(b, card, r);
    return light ? standsLight(b, r, laid) : !unprovable(b, r, { laid });
  });
  return backs.length ? null : { kind: 'none', reqs };
}

// who can take a card of Ideas in, and the step that does it: every place that says it asks here
export function ideaStep(b, card) {
  const n = card.no;
  const owner = { lead: false, args: `accept ${n} --words "…"` };
  if (isMatter(card)) return matterRule(b, card) ? { lead: true, args: `accept ${n}` } : owner;
  const take = { lead: true, args: `accept ${n} --note "…"` };
  if (card.finding) return card.remark ? take : owner;
  if (!b.aboutCommissioned(card)) return owner;
  const why = doorOn(b) ? unbacked(b, card, { commission: true }) : null;
  if (!why) return take;
  if (why.kind === 'unagreed') return owner;
  return { lead: true, held: true, args: card.brings ? `edit ${n} --under <requirement>.<n>` : `home ${n} <requirement>` };
}

// what unprovable reads, without the requirement's column or stage: those read the cards under it, so a card's own column cannot ask them
function standsLight(b, r, laid = false) {
  if (r.mark || !r.accepted || (!laid && !r.criteria.length) || b.seriesParked(r)) return false;
  if (b.prunedBy(r).length || b.staleQuotes(r).length || b.staleAbove(r).length) return false;
  return treeIndex(b).at.has(r.id);
}

// a card filed for a check red on the target goes to work at once even when the record gives it nothing to stand under
export function redFix(b, card) {
  const src = card.from ? b.entity(card.from) : null;
  return src?.kind_ === 'run' && redOnTarget(b, src);
}

export const HELD = 'no agreed requirement behind it';

// the cards worked with nothing behind them on a board that traces its work: in work now, or landed or closed since the rule took hold; none of them is held for it
export function workedUnbacked(b) {
  if (!doorOn(b)) return [];
  const from = b.doorStart?.n ?? 0;
  const worked = (c) => b.inOpenBatch(c) || !!c.carried || (c.landed ?? c.done)?.n > from;
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !exempt(c) && worked(c) && unbacked(b, c, { light: true })).sort(byRank);
}

export function unbackedText(b, card, why) {
  const what = card.kind === 'defect' ? `defect ${card.no}` : card.kind === 'idea' ? `idea ${card.no}` : `card ${card.no}`;
  if (why.kind === 'argues') return `${what} says a text is wrong: that is a proposed change to the text, not work`;
  if (why.kind === 'unagreed') return `${what} builds ${why.changes.map((ch) => `C${ch.no}`).join(' ')}, which ${why.changes.length > 1 ? 'wait' : 'waits'} for the owner's yes: only his words agree a change, and the same words take the card in`;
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
  if (card.brings) {
    const reqs = card.brings.map((x) => b.cards.get(x.ref)).filter(Boolean);
    const open = reqs.filter((r) => !r.accepted && !r.mark);
    if (open.length) out.push(`it reads as what ${open.map((r) => `requirement ${r.no}`).join(' and ')} would promise: the owner's yes agrees ${open.length > 1 ? 'them' : 'it'} and takes the card in: ${ctx.cmd(`accept ${[...open.map((r) => r.no), n].join(' ')} --words "<his exact words>"`)}`);
    out.push(`it stands under what it names: name a criterion of an agreed requirement: ${ctx.cmd(`edit ${n} --under ${near}.<criterion>`)}`);
    return out;
  }
  if (card.kind === 'defect' || why.kind === 'argues') {
    out.push('three doors for a defect:');
    out.push(`  1. it breaks a criterion of a text in force: ${ctx.cmd(`accept ${n} --under ${near}.<criterion> ${ctx.isOwner ? '--words "<his exact words>"' : '--note "…" --line "…"'}`)}`);
    out.push(`  2. nothing written covers it, and a person using the product would plausibly meet it: the lead brings the missing criterion with it, which the owner's yes agrees with the card (${ctx.cmd(`edit ${near} --add-c "<criterion>" --with ${n}`)}), or the missing requirement (${ctx.cmd(`add "<title>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with ${n}`)}); otherwise it stays a proposal: no work and no question`);
    out.push(`  3. it says the text is wrong: that is a proposed change to the text, which waits for the owner, and no work: ${ctx.cmd(`edit ${near} --replace-c "<each criterion as it should read>"`)}`);
    return out;
  }
  out.push('three ways to mend it:');
  out.push(`  1. put it under a requirement that already promises it: ${ctx.cmd(`home ${n} ${near}`)}`);
  out.push(`  2. bring the change to a requirement with it, which the same yes of the owner agrees: ${ctx.cmd(`edit ${near} --add-c "<criterion>" --with ${n}`)}`);
  out.push(`  3. bring a new requirement with it, which the same yes agrees: ${ctx.cmd(`add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with ${n}`)}`);
  return out;
}

// the line next shows while the rule does not hold on a board, or null while it does
export function traceLine(ctx) {
  const b = ctx.board();
  const t = traceState(b);
  if (t.state === 'out') return `this board is out of the rule that work stands under a requirement: the owner took it out on ${String(t.at).slice(0, 10)}${t.words ? ` ("${cut(t.words, 80)}")` : ''}, so its work is not traced to what the product promises`;
  if (t.state === 'waits' && !traceAsked(b)) return null;
  if (t.state === 'waits') return `this board's work cannot be traced: it has no requirement tree, so no card shows what the product promises it serves; nothing is held for it until the owner answers whether to start one from the goal (${ctx.cmd('trace start --words "<his exact words>"')}) or to take the board out (${ctx.cmd('trace out --words "<his exact words>"')})`;
  if (t.from === 'owner' && !treeIndex(b).tops.length) {
    const top = t.req ? b.cards.get(t.req) : null;
    const under = top ? ` under requirement ${top.no}` : '';
    const agree = top ? ctx.cmd('accept <requirement> --note "…"') : `his words accept it: ${ctx.cmd('accept <requirement> --words "<his exact words>"')}`;
    return `this board traces its work since the owner started it on ${String(t.at).slice(0, 10)}, and its tree has no branch yet: write${under} what the product already does (${ctx.cmd(`add "<what it does>" --kind requirement${top ? ` --from ${top.no}` : ''} --c "<criterion>" --plain "…"`)}, then ${agree}), and put each card under one (${ctx.cmd('home <card> <requirement>')}); a board that builds no product is taken out of tracing with ${ctx.cmd('trace out --words "<his exact words>"')}`;
  }
  return null;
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
    const line = t.state === 'none' ? `${NO_PRODUCT}: nothing is traced here; to change a product, name its repository: ${nameProduct(ctx)}` : traceLine(ctx) ?? (t.from === 'tree' ? 'this board traces its work: it has a requirement tree, and no task or idea enters Ready without an agreed requirement behind it' : `this board traces its work since the owner started it on ${String(t.at).slice(0, 10)}`);
    if (ctx.json) return { state: t.state, from: t.from ?? null, at: t.at ?? null, words: t.words ?? null, asked: traceAsked(b) };
    ctx.out(line);
    return;
  }
  if (!['start', 'out'].includes(verb) || ctx.args.pos.length > 1) throw new UsageError(`trace takes start or out, got ${ctx.args.pos.join(' ')}`, `${ctx.m} trace start --words "…"   or   ${ctx.m} trace out --words "…"`);
  ctx.requireOwner('trace', verb === 'start' ? 'tracing the work of this board to requirements' : 'taking this board out of tracing its work');
  if (verb === 'out') {
    if (t.state === 'out') throw new Refusal(`this board is out already, since ${String(t.at).slice(0, 10)}; nothing is recorded`, ctx.cmd('trace'));
    ctx.append([{ do: 'trace', state: 'out' }]);
    ctx.out('this board is out: its work is not traced to requirements, nothing is held for it, and it does not ask again; to trace it later: ' + (holdsMatters(b) ? `${nameProduct(ctx)}, then ` : '') + ctx.cmd('trace start --words "…"'));
    return;
  }
  if (holdsMatters(b)) throw new Refusal(`${NO_PRODUCT}, and a requirement is a promise of a product; nothing is recorded`, `do: name the product, ${nameProduct(ctx)}, then ${ctx.retry()}`);
  if (t.state === 'on') throw new Refusal(`this board traces its work already${t.from === 'tree' ? ': it has a requirement tree' : `, since ${String(t.at).slice(0, 10)}`}; nothing is recorded`, ctx.cmd('trace'));
  if (!b.goal) throw new Refusal('this board has no goal to start its tree from; nothing is recorded', ctx.cmd('goal "<goal>" --words "…"'));
  const added = ctx.append([
    { do: 'card.add', no: NEXT, title: cut(b.goal, 200), plain: b.goal, kind: 'requirement', criteria: [], rank: b.maxRank() + 1, tests: OWN_TESTS, why: 'started by the owner\'s answer to the board\'s first item: the top of its requirement tree, from its goal' },
    (prev) => ({ do: 'trace', state: 'start', req: prev[0].id }),
  ]);
  const top = ctx.board().cards.get(added[0].id);
  ctx.out(`this board traces its work from now: requirement ${top.no} (${cut(top.title, 60)}) is the top of its tree, agreed by his words; the session proposes under it what the product already does, and his yes agrees each`);
  ctx.out(`no task or idea enters Ready without an agreed requirement behind it; cards in work finish as they are`);
  ctx.next(ctx.cmd(`add "<what the product does>" --kind requirement --from ${top.no} --c "<criterion>" --plain "…"`));
}

// The first start of the engine under this rule on a board that traces its work: the moment from which it holds, and the target's tip then.
// Commits no card brought count as not integrated only after it, and the requirements agreed before it are read once more for what is in force.
export function markDoorStart(ctx) {
  const b = ctx.board();
  if (b.doorStart || !doorOn(b)) return null;
  const dir = ctx.repoDir(b.product, { quiet: true });
  const branch = b.branchOf(b.product);
  const commit = dir && branch ? revParse(dir, `refs/heads/${branch}`) : null;
  ctx.append([{ do: 'door.start', commit: commit ?? undefined }]);
  const nb = ctx.board();
  const day = firstDay(nb);
  return `the rule that work stands under an agreed requirement holds from now${commit ? ` (${branch} at ${commit.slice(0, 7)})` : ''}: cards in work finish as they are; ${firstDaySummary(day)}`;
}

// A requirement agreed before the rule is in force when the tool sees its proof as show reads it: every named test green on the target after the
// moment its proof counts from, and no card cut from it open. Any other is listed for the lead, with why.
function firstDayOf(b, r) {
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

function firstDaySummary(day) {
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
