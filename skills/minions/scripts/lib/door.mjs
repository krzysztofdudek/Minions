import path from 'node:path';
import { unprovable } from './tree.mjs';
import { agreedRequirement, changeAgreed, changedSinceAgreed, byRank, partOn, changeParts } from './state.mjs';
import { revParse } from './git.mjs';
import { readJson, Refusal } from './util.mjs';

// A card that changes the product goes to work only when the requirements it names are agreed and in force, or are agreed with the change it travels with.
// The door is read from the record each time, never stamped on a card.

const EXEMPT_RESULTS = new Set(['show', 'record']);

// his own task and work whose result is shown or recorded land nothing in the product
export const exempt = (card) => card.for === 'owner' || EXEMPT_RESULTS.has(card.result);

// A matter: work that does not change the product, for the owner or for an agent. It has words of its own, names no requirement and stands outside the tree and the release note.
export const isMatter = (card) => card.kind !== 'requirement' && exempt(card);

export const MATTER_PLACE = 'none, it is a matter: work that does not change the product stands outside the tree';

// an agent's matter that says nothing of when it is done: the session that leads the board closes it
export const bareMatter = (card) => isMatter(card) && card.for !== 'owner' && !card.criteria.length;

// a task handed back to the agents is a matter: nothing of it lands in the product
export const resultAfter = (was, next) => (was.for === 'owner' && next.for !== 'owner' && next.result !== 'show' ? 'record' : next.result);

// A board changes a product when its product setting names one; nothing else decides it, the state of its tracing neither.
export const holdsMatters = (b) => !b.product;
export const changesProduct = (b) => !holdsMatters(b);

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
  if (card.kind === 'idea' || card.beyond || card.argues) return null;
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
function bringsFirstCriteria(b, card, r, { words = false } = {}) {
  if (r.criteria.length) return false;
  return [...b.travelling].map((id) => b.changes.get(id)).some((ch) => {
    if (!ch || ch.dropped || ch.applied || ch.inForce || ch.readAgain?.length || !ch.cards.includes(card.id) || (!words && !changeAgreed(b, ch))) return false;
    const part = partOn(ch, r);
    return part?.what === 'edit' && Array.isArray(part.set?.criteria) && part.set.criteria.length > 0;
  });
}

// A card names the criteria it brings the code to. One with words of its own, from before every card did, names the requirement it breaks or hangs under by a link, a link `home` made only places it in the tree.
function namedRequirements(b, card) {
  if (card.brings) return b.cardsOf([...new Set(card.brings.map((x) => x.ref))]);
  // a finding may name the criterion of a card, which is a criterion of the requirement that card brings the code to
  const broken = b.cards.get(card.breaks?.ref)?.brings?.map((x) => x.ref) ?? [card.breaks?.ref];
  const ids = [...broken, ...card.from_cards.filter((id) => !card.linked?.[id]?.home)].filter(Boolean);
  return b.cardsOf([...new Set(ids)]).filter((c) => c.kind === 'requirement');
}

// why a requirement holds no work, or null. light reads no column or stage of it: those read the cards under it, so a card's own column cannot ask them
function notInForce(b, r, { laid = false, light = false } = {}) {
  if (changedSinceAgreed(r)) return 'changed since it was agreed';
  if (!light) return unprovable(b, r, { laid });
  if (r.mark === 'dropped') return 'is retired: it was dropped';
  if (r.mark === 'deferred' || b.seriesParked(r)) return 'is put away';
  if (!r.accepted) return 'is proposed, not agreed';
  if (b.prunedBy(r).length) return 'is pruned';
  if (b.staleQuotes(r).length || b.staleAbove(r).length) return 'is stale';
  return !laid && !r.criteria.length ? 'has no criteria of its own' : null;
}

// Why the door holds a card, or null when it lets it pass or does not ask. A card that names criteria passes when every requirement it names is in force, one with
// words of its own when one of those it names is. kind: argues (it says a text is wrong), unagreed (its change waits for his yes), none.
export function unbacked(b, card, { words = false, light = false } = {}) {
  if (card.kind === 'requirement' || exempt(card) || card.redFiled) return null;
  // a finding that argues with a text stands under the requirement it argues with: his words take it in from there, as any card under one
  if (card.argues && !words) return { kind: 'argues' };
  const open = unagreedChanges(b, card);
  if (open.length && !words) return { kind: 'unagreed', changes: open, reqs: nearestRequirements(b, card) };
  // his words agree the changes on their way, and with them only the requirements those bring new: every other one the card names is asked as always
  const brought = new Set(open.flatMap((ch) => changeParts(ch).filter((x) => x.what === 'new').map((x) => x.on)));
  const reqs = namedRequirements(b, card);
  // one named without a criterion beside a requirement the change brings only places the card: it is asked every thing but criteria of its own
  const places = (r) => brought.size > 0 && !criteriaNamed(card.brings?.filter((x) => x.ref === r.id)).length;
  const bad = reqs.filter((r) => !(brought.has(r.id) && !r.mark && !b.prunedBy(r).length) && notInForce(b, r, { laid: places(r) || bringsFirstCriteria(b, card, r, { words }), light }));
  // a card with words of its own that names nothing stands on the change it travels with alone
  // an idea becomes a task as it is taken in, so a place under a requirement is no answer for one: it names criteria, or travels with a change
  const bare = card.kind === 'idea' && !card.brings && !open.length;
  const passes = !bare && (reqs.length ? (card.brings ? !bad.length : bad.length < reqs.length) : !card.brings && open.length);
  return passes ? null : { kind: 'none', reqs: bad, some: !bare && bad.length < reqs.length, bare: bare && !bad.length, light };
}

// who can take a card of Ideas in, and the step that does it: every place that says it asks here
export function ideaStep(b, card) {
  const n = card.no;
  const owner = { lead: false, args: `accept ${n} --words "…"` };
  if (isMatter(card)) return matterRule(b, card) ? { lead: true, args: `accept ${n}` } : owner;
  const take = { lead: true, args: `accept ${n} --note "…"` };
  if (card.finding) return owner;
  if (!b.aboutCommissioned(card)) return owner;
  const why = changesProduct(b) ? unbacked(b, card) : null;
  if (!why) return take;
  if (why.kind === 'unagreed') return owner;
  return { lead: true, held: true, args: `edit ${n} --under <requirement>.<n>` };
}

// no requirement in force behind a card in work's way: what dispatch and the engine hold a card for
export function doorHold(b, card) {
  if (!changesProduct(b) || card.mark === 'dropped') return null;
  return unbacked(b, card, { light: true });
}

export const HELD = 'no agreed requirement behind it';

// the cards worked with nothing behind them on a board that changes a product: in work now, or landed or closed since the rule took hold; none of them is held for it
export function workedUnbacked(b) {
  if (!changesProduct(b)) return [];
  const from = b.doorStart?.n ?? 0;
  const worked = (c) => b.inOpenBatch(c) || !!c.carried || (c.landed ?? c.done)?.n > from;
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !exempt(c) && worked(c) && unbacked(b, c, { light: true })).sort(byRank);
}

// each requirement the door found not in force, with why
export const reasons = (b, why) => (why.reqs ?? []).map((r) => `requirement ${r.no} ${notInForce(b, r, { light: why.light }) ?? ''}`.trim());

export function unbackedText(b, card, why) {
  const what = card.kind === 'defect' ? `defect ${card.no}` : card.kind === 'idea' ? `idea ${card.no}` : `card ${card.no}`;
  if (why.kind === 'argues') return `${what} says a text is wrong: that is a proposed change to the text, not work`;
  if (why.kind === 'unagreed') return `${what} builds ${why.changes.map((ch) => `C${ch.no}`).join(' ')}, which ${why.changes.length > 1 ? 'wait' : 'waits'} for the owner's yes: only his words agree a change, and the same words take the card in`;
  if (why.bare) return `${what} has words of its own: work that changes the product reads as the criteria it names, so it enters Ready once it names them`;
  const bad = reasons(b, why);
  if (why.some) return `${what} names ${bad.join(' and ')}: it enters Ready only when every requirement it names is agreed and in force`;
  return `${what} has no agreed requirement behind it${bad.length ? ` (${bad.join('; ')})` : ''}: work enters Ready only under a requirement it builds or keeps`;
}

// the first requirement a card can stand under, for a command to show with a real number
function firstProvable(b) {
  return [...b.cards.values()].filter((c) => c.kind === 'requirement').sort((x, y) => Number(x.no) - Number(y.no)).find((r) => !notInForce(b, r)) ?? null;
}

// the ways to mend: for a defect its three doors, for a task or an idea the three ways to put a requirement behind it
export function mendLines(ctx, card, why) {
  const b = ctx.board();
  const n = card.no;
  const near = firstProvable(b)?.no ?? '<requirement>';
  const out = [];
  if (why.kind === 'unagreed') {
    const ch = why.changes[0];
    if (card.accepted) {
      out.push(`the card is taken in already, so the owner's yes agrees what it builds: ${ctx.cmd(ch.what === 'new' ? `accept ${b.cards.get(ch.on)?.no} --words "<his exact words>"` : `change agree C${ch.no} --words "<his exact words>"`)}`);
      return out;
    }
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
    out.push(`  1. it breaks a criterion of a text in force: ${ctx.cmd(`edit ${n} --under ${near}.<criterion>`)}`);
    out.push(`  2. nothing written covers it, and a person using the product would plausibly meet it: the lead brings the missing criterion with it, which the owner's yes agrees with the card (${ctx.cmd(`edit ${near} --add-c "<criterion>" --with ${n}`)}), or the missing requirement (${ctx.cmd(`add "<title>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with ${n}`)}); otherwise it stays a proposal: no work and no question`);
    out.push(`  3. it says the text is wrong: that is a proposed change to the text, which waits for the owner, and no work: ${ctx.cmd(`edit ${near} --replace-c "<each criterion as it should read>"`)}`);
    return out;
  }
  out.push('three ways to mend it:');
  out.push(`  1. name the criteria it brings the code to: ${ctx.cmd(`edit ${n} --under ${near}.<criterion>`)}`);
  out.push(`  2. bring the change to a requirement with it, which the same yes of the owner agrees: ${ctx.cmd(`edit ${near} --add-c "<criterion>" --with ${n}`)}`);
  out.push(`  3. bring a new requirement with it, which the same yes agrees: ${ctx.cmd(`add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…" --with ${n}`)}`);
  return out;
}

// what init and next say of it, in one line each
export function productLine(ctx, at = '') {
  const b = ctx.board();
  if (!changesProduct(b)) return NO_PRODUCT;
  const head = `this board changes the product ${b.product}${at}`;
  if ([...b.cards.values()].some((c) => !c.mark && agreedRequirement(c))) return head;
  return `${head}, and no requirement of it is agreed yet: file the first with ${ctx.cmd('add "<what the product does>" --kind requirement --c "<criterion>" --plain "…"')}`;
}

// The first start of the engine under this rule on a board that changes a product: the moment from which it holds, and the target's tip then.
// Commits no card brought count as not integrated only after it, and the requirements agreed before it are read once more for what is in force.
export function markDoorStart(ctx) {
  const b = ctx.board();
  if (b.doorStart || !changesProduct(b)) return null;
  const dir = ctx.repoDir(b.product, { quiet: true });
  const branch = b.branchOf(b.product);
  const commit = dir && branch ? revParse(dir, `refs/heads/${branch}`) : null;
  ctx.append([{ do: 'door.start', commit: commit ?? undefined, by: 'engine' }]);
  return `the rule that work stands under an agreed requirement holds from now${commit ? ` (${branch} at ${commit.slice(0, 7)})` : ''}: cards in work finish as they are`;
}
