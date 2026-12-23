import { changesProduct, isMatter, matterNames, resultAfter } from './door.mjs';
import { unprovable } from './tree.mjs';
import { leafText } from './state.mjs';
import { namedOutcomes, namedVerdict, coversNames } from './outcomes.mjs';
import { cut, hasWords, Refusal, UsageError, runName } from './util.mjs';
import { checkMissing } from './input.mjs';
import { SHOWS_HOW } from './breaks.mjs';

// What a card that changes the product is filed and edited with: the criteria of requirements it brings the code to, and for a defect what shows it broken.

const NONE = 'nothing is recorded';
const TEXT_NAMES = { title: 'a title', why: 'a why', plain: 'a plain line', criteria: 'criteria', doc: 'a document' };
const TEXT_FLAGS = { title: 'title', why: 'why', plain: 'plain', c: 'criteria', 'add-c': 'criteria', 'replace-c': 'criteria', doc: 'doc' };

const listed = (keys) => {
  const names = [...new Set(keys)].map((k) => TEXT_NAMES[k]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
};

export const given = (v) => (Array.isArray(v) ? v.some((x) => given(x)) : v != null && (typeof v === 'object' || String(v).trim() !== ''));
const textOfInput = (inp) => Object.keys(TEXT_NAMES).filter((k) => given(inp[k]));
const textFlags = (args) => Object.keys(TEXT_FLAGS).filter((f) => args.has(f)).map((f) => TEXT_FLAGS[f]);

const HOLDS_NONE = 'a card that changes the product holds no text of its own: it names the criteria of a requirement it brings the code to, and reads as they do';

function waysToName(ctx) {
  return [
    `name what it brings the code to in place of the text: ${ctx.cmd('add --under <requirement>.<n>')}`,
    `for a defect also the failing test, or a command that shows it: ${ctx.cmd('add --kind defect --under <requirement>.<n> --test "<test name>"')}`,
    `when no requirement says it yet, propose one: ${ctx.cmd('add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…"')}`,
    'what does not change the product is a matter and keeps its own words: --for owner, or --result show|record',
  ].join('; ');
}

const MOST_CRITERIA = 2;

// --under <requirement>.<n>, one or more; a requirement alone waits for the criteria a change the card travels with brings to it
export function leavesNamed(ctx, value, { card = null, where = '', fix = () => ctx.retry('--under <requirement>.<n>', { drop: ['under'] }), onItsWay = null } = {}) {
  const b = ctx.board();
  const tokens = [value].flat().flatMap((t) => String(t ?? '').split(/[\s,]+/)).filter(Boolean);
  if (!tokens.length) throw new UsageError(`${where}--under names the criteria of a requirement the card brings the code to: <requirement>.<n>, such as 12.3`, fix());
  const out = new Map();
  for (const t of tokens) {
    const m = /^#?(\d+)(?:\.(\d+))?$/.exec(t);
    if (!m) throw new UsageError(`${where}--under names the criteria of a requirement the card brings the code to: <requirement>.<n>, such as 12.3, got ${t}`, fix());
    const req = b.find('card', Number(m[1]));
    if (!req || req.kind !== 'requirement') throw new Refusal(`${where}there is no requirement ${m[1]}: --under names a requirement and its criteria; ${NONE}`, ctx.cmd('requirements'));
    if (req.mark === 'dropped') throw new Refusal(`${where}requirement ${req.no} is ${req.retired ? 'retired' : 'dropped'}: it promises nothing to bring the code to; ${NONE}`, ctx.cmd(`show ${req.no}`));
    const ns = out.get(req.id) ?? [];
    out.set(req.id, ns);
    if (m[2] == null) continue;
    const n = Number(m[2]);
    const { criteria } = leafText(b, card ?? { id: null }, req).text;
    if (n < 1 || n > criteria.length) {
      const coming = b.onItsWay(req).find((w) => (w.part.set?.criteria ?? []).length >= n);
      throw new Refusal(`${where}requirement ${req.no} has ${criteria.length ? `criteria 1 to ${criteria.length}` : 'no criterion of its own'}, got ${n}${coming ? `: C${coming.ch.no}, on its way, brings one of that number, and a card names it once it travels with C${coming.ch.no}` : ''}; ${NONE}`,
        coming ? onItsWay?.() ?? `do: ${card ? '' : `file the card with --under ${req.no}, then `}put the card into that change: ${ctx.cmd(`edit ${req.no} --with ${card ? card.no : '<card>'}`)}` : ctx.cmd(`show ${req.no}`));
    }
    if (!ns.includes(n)) ns.push(n);
  }
  const named = [...out].map(([ref, criteria]) => ({ ref, criteria: criteria.sort((x, y) => x - y) }));
  const reads = b.readsAs({ id: card?.id ?? null, kind: 'task', redTest: null, about: [] }, named);
  const leaves = reads.brings.flatMap((x) => x.points.filter((p) => p.n != null).map((p) => `${b.cards.get(x.ref).no}.${p.n}`));
  if (leaves.length > MOST_CRITERIA) {
    const parts = [];
    for (let i = 0; i < leaves.length; i += MOST_CRITERIA) parts.push(leaves.slice(i, i + MOST_CRITERIA).join(' and '));
    throw new Refusal(`${where}a card names at most two criteria, and this one would name ${leaves.length}. Split it by criteria, into one card for ${parts.join(', one for ')}; ${NONE}`, fix());
  }
  return named;
}

// the check whose runs say how the test went: the one the criterion asks for, else the landing check, else the first that reads each test's outcome
export function checkOfTest(b, criteria) {
  const reads = (name) => (name && b.config.check(name)?.outcomes ? name : null);
  const asked = criteria.map((c) => reads(c?.check)).find(Boolean);
  return asked ?? reads(b.config.landCheck()) ?? b.config.checks().find((c) => c.outcomes)?.name ?? null;
}

function failingTest(ctx, name, brings, { repo = null, where = '' } = {}) {
  const b = ctx.board();
  const test = typeof name === 'string' ? name.trim() : '';
  if (!hasWords(test)) throw new UsageError(`${where}--test names one failing test, as the run of its check lists it`, ctx.retry('--test "<test name>"', { drop: ['test'] }));
  const lists = (name) => b.runsOfCheck(name).some((r) => b.outcomeRun(r, name) && b.onTarget(r) && namedOutcomes(r, [test])[0].outcome !== 'missing');
  const measure = measured(b, brings).map((x) => x.req.named[x.n - 1].check).find(lists);
  const check = measure ?? checkOfTest(b, brings.flatMap((x) => x.criteria.map((n) => b.cards.get(x.ref).criteria[n - 1])));
  const run = check ? b.runsOfCheck(check).filter((r) => b.outcomeRun(r, check) && coversNames(r, [test]) && b.onTarget(r) && b.sameRepo(r.repo, repo)).pop() : null;
  if (run && namedVerdict(namedOutcomes(run, [test])) === 'green') throw new Refusal(`${where}the test "${cut(test, 100)}" passes on ${b.branchOf(repo)} (${runName(run)}): it shows nothing broken; ${NONE}`, ctx.cmd(run.no == null ? 'runs' : `show R${run.no}`));
  sayUnshown(ctx, test, check, { repo, where });
  return { test, check };
}

const NAMES_OFFERED = 3;

const pairs = (text) => new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, i) => text.slice(i, i + 2)));

// how alike two names read, from 0 to 1: the pairs of letters they share
function likeness(a, c) {
  const x = pairs(a.toLowerCase());
  const y = pairs(c.toLowerCase());
  return x.size + y.size ? (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size) : 0;
}

// a result nothing has given yet is taken, since a fix can bring its test; a renamed or mistyped name reads the same, so the answer says which names the run does hold
function sayUnshown(ctx, test, check, { repo, where }) {
  const b = ctx.board();
  const runs = check ? b.runsOfCheck(check).filter((r) => b.outcomeRun(r, check)) : [...b.runs.values()].filter((r) => r.tests?.length);
  const last = runs.filter((r) => b.onTarget(r) && b.sameRepo(r.repo, repo) && (!r.asked || r.asked.includes(test))).pop();
  if (last && namedOutcomes(last, [test])[0].outcome !== 'missing') return;
  const names = [...new Set((last?.tests ?? []).map((t) => t.name))];
  const score = new Map(names.map((n) => [n, Math.max(likeness(test, n), likeness(test, n.split(' > ').at(-1)))]));
  const near = names.sort((x, y) => score.get(y) - score.get(x)).slice(0, NAMES_OFFERED);
  const found = last ? `${runName(last)}, the last run of ${last.check} on ${b.branchOf(repo)}, does not list it` : `no run on ${b.branchOf(repo)} lists a result yet`;
  ctx.after.push(`${where}no run has shown the test "${cut(test, 100)}" yet: ${found}${near.length ? `; the likeliest of its results: ${near.map((n) => `"${cut(n, 100)}"`).join(', ')}` : ''}`);
}

// the criteria a card names that one check measures over every item of a scope
const SHOWING = ['test', 'cmd', 'seen'];

// what shows a criterion broken in a finding of a report or a verdict
export function shownBy(ctx, raw, brings, { repo, where, refuse }) {
  const b = ctx.board();
  const keys = SHOWING.filter((k) => given(raw[k]));
  if (!keys.length) refuse(`names nothing that shows it broken: give it ${SHOWS_HOW}`);
  if (keys.length > 1) refuse(`gives ${keys.map((k) => `"${k}"`).join(' and ')}: give it ${SHOWS_HOW}`);
  const [key] = keys;
  const value = raw[key];
  if (typeof value !== 'string' || !hasWords(value)) refuse(`gives "${key}", which is not one string with words: give it ${SHOWS_HOW}`);
  if (key === 'seen' && brings.some((x) => x.criteria.some((n) => b.cards.get(x.ref).criteria[n - 1].by === 'run'))) refuse('gives "seen" on a criterion no person judges: only a [see] or [owner] criterion takes what was seen, so give "test" or "cmd"');
  return {
    redTest: key === 'test' ? failingTest(ctx, value, brings, { repo, where }) : null,
    cmd: key === 'cmd' ? value.trim() : null,
    seen: key === 'seen' ? value.trim() : null,
  };
}

const measured = (b, brings) => brings.flatMap((x) => x.criteria.map((n) => ({ req: b.cards.get(x.ref), n }))).filter((x) => x.req?.named?.[x.n - 1]?.every);

// --about "<item>", one or more: the items of a measured criterion's scope the card brings the code to, by the names its check gives them; the card is done once those pass
function itemsNamed(ctx, value, brings, { where = '', fix } = {}) {
  const items = [...new Set([value].flat().map((x) => (typeof x === 'string' ? x.trim() : '')))];
  if (items.length === 1 && items[0] === 'none') return [];
  if (!items.length || !items.every(hasWords)) throw new UsageError(`${where}--about names an item of the scope a criterion holds over, as its check lists it`, fix());
  const over = measured(ctx.board(), brings);
  if (!over.length) throw new Refusal(`${where}--about names items of a scope, and no criterion this card names is measured over one; ${NONE}`, `do: leave the items out, or first say which check measures the criterion: ${ctx.cmd('probe <requirement> --every --check <check> --criterion <n>')}`);
  if (over.length > 1) throw new Refusal(`${where}--about says which items of one scope the card is about, and it names ${over.length} criteria measured over one (${over.map((x) => `${x.req.no}.${x.n}`).join(', ')}): give each a card of its own; ${NONE}`, fix());
  return items;
}

export function brokenAt(b, brings) {
  const at = brings.find((x) => x.criteria.length) ?? brings[0];
  const req = b.cards.get(at.ref);
  const n = at.criteria[0] ?? null;
  return { ref: req.id, ...(n ? { criterion: n } : {}), quote: n ? req.criteria[n - 1].text : req.title };
}

// why nothing in force is agreed on a requirement, or null
export const notAgreed = (b, req) => unprovable(b, req) ?? (b.onItsWay(req).some((w) => w.part.what === 'new') ? 'is on its way, with no text in force yet' : null);

// what a defect names is what it breaks; his agreement of that criterion lets in the one the session that leads the board files
function brokenBy(ctx, brings) {
  const b = ctx.board();
  const breaks = brokenAt(b, brings);
  if (!breaks.criterion) return { breaks, under: null };
  const req = b.cards.get(breaks.ref);
  const n = breaks.criterion;
  const why = notAgreed(b, req);
  const agent = ctx.agentHere();
  return { breaks, under: { req, n, agreed: !why && !agent && ctx.isSession, why: why ? `requirement ${req.no} ${why}` : agent ? `${agent}, an agent of this board, filed it` : !ctx.isSession ? 'it was not filed by the session that leads the board' : null } };
}

function remarkForm(ctx, inp, where, list) {
  const fix = list ? `do: give that card another form, then ${ctx.retry()}` : ctx.retry();
  if (inp.kind === 'requirement') {
    const missing = checkMissing(inp.criteria, ctx.board().config.landCheck(), { probeCounts: false, field: 'criteria' });
    if (missing) throw new Refusal(`${where}a proposed requirement ${missing}; ${NONE}`, fix);
    inp.beyond = true;
    return;
  }
  if (isMatter(inp) || !given(inp.under)) throw new Refusal(`${where}a remark on this board files a defect on the criterion it shows unmet, a proposed requirement or a question, and this card names no criterion of a requirement; ${NONE}`, fix);
  if (inp.kind == null) inp.kind = 'defect';
  else if (inp.kind !== 'defect') throw new Refusal(`${where}a remark that shows a criterion unmet is a defect, so its kind is defect or left out, got ${inp.kind}; ${NONE}`, fix);
}

// Every card of an add that changes the product names what it brings the code to, and holds no text. A board that traces no work has no requirement to name,
// so a card there keeps its own words; what does not change the product keeps them on every board.
export function takeBrings(ctx, inputs, { list = false } = {}) {
  const b = ctx.board();
  inputs.forEach((inp, i) => {
    const where = list ? `card ${i + 1} of the list: ` : '';
    const names = given(inp.under);
    const inList = (what) => () => `do: give that card ${what}, then ${ctx.retry()}`;
    if (inp.remark && changesProduct(b)) remarkForm(ctx, inp, where, list);
    if (inp.kind === 'requirement' || isMatter(inp)) {
      if (!names && [inp.about ?? []].flat().length) throw new Refusal(`${where}--about names items of a scope, for a card that changes the product, and this one is ${isMatter(inp) ? 'a matter' : 'a requirement'}; ${NONE}`, list ? inList('no "about"')() : ctx.retry('', { drop: ['about'] }));
      if (inp.kind !== 'requirement' && names) throw new Refusal(`${matterNames(list ? `card ${i + 1} of the list` : 'this card', leavesNamed(ctx, inp.under, { where }).map((x) => b.cards.get(x.ref)))}; ${NONE}`, list ? `do: leave "under" out of that card, then ${ctx.retry()}` : ctx.retry('', { drop: ['under'] }));
      if (names) throw new Refusal(`${where}a requirement hangs under another by --from: --under names what a card brings the code to; ${NONE}`, list ? `do: leave "under" out of that card, then ${ctx.retry()}` : ctx.retry('', { drop: ['under'] }));
      if (given(inp.test)) throw new Refusal(`${where}--test names the failing test of a defect; ${NONE}`, list ? `do: leave "test" out of that card, then ${ctx.retry()}` : ctx.retry('', { drop: ['test'] }));
      return;
    }
    const text = textOfInput(inp);
    const about = [inp.about ?? []].flat().length > 0;
    if (!names && about) throw new Refusal(`${where}--about goes with --under, the criterion whose items it names; ${NONE}`, list ? inList('"under": ["<requirement>.<n>"]')() : ctx.retry('--under <requirement>.<n>'));
    if (!names) {
      if (!changesProduct(b)) {
        if (given(inp.test)) throw new Refusal(`${where}--test goes with --under, the criterion the failing test shows broken; ${NONE}`, list ? inList('"under": ["<requirement>.<n>"]')() : ctx.retry('--under <requirement>.<n>'));
        return;
      }
      throw new Refusal(`${where}${HOLDS_NONE}${text.length ? `; this one gives ${listed(text)} and names none` : '; this one names none'}; ${NONE}`, `do: ${waysToName(ctx)}`);
    }
    if (text.length) throw new Refusal(`${where}${HOLDS_NONE}; this one gives ${listed(text)} beside what it names; ${NONE}`, `do: leave the text out; ${waysToName(ctx)}`);
    inp.brings = leavesNamed(ctx, inp.under, { where, ...(list ? { fix: inList('"under": ["<requirement>.<n>"]') } : {}) });
    if (about) inp.about = itemsNamed(ctx, inp.about, inp.brings, { where, fix: list ? inList('"about": ["<item>"]') : () => ctx.retry('--about "<item>"', { drop: ['about'] }) });
    const defect = inp.kind === 'defect';
    if (defect && !given(inp.test) && !given(inp.probe) && !given(inp.seen)) throw new Refusal(`${where}a defect names the requirement it breaks and what shows it broken: the failing test, or a command that exits 1 while the fault is there; ${NONE}`, list ? inList('"test": "<test name>" or "probe": "<command>"')() : ctx.retry('--test "<test name>"'));
    if (!defect && given(inp.seen)) throw new Refusal(`${where}--seen says what was seen of a defect: give --kind defect, or leave it out; ${NONE}`, list ? inList('"kind": "defect"')() : ctx.retry('--kind defect', { drop: ['kind'] }));
    if (!defect && given(inp.test)) throw new Refusal(`${where}--test names the failing test of a defect: give --kind defect, or leave it out; ${NONE}`, list ? inList('"kind": "defect"')() : ctx.retry('--kind defect', { drop: ['kind'] }));
    if (defect) {
      if (given(inp.seen)) {
        const refuse = (what) => {
          throw new Refusal(`${where}a defect ${what}; ${NONE}`, list ? inList('one of "test", "probe" or "seen"')() : ctx.retry('', { drop: ['seen'] }));
        };
        inp.seen = shownBy(ctx, { test: inp.test, cmd: inp.probe, seen: inp.seen }, inp.brings, { repo: inp.repo, where, refuse }).seen;
      }
      if (given(inp.test)) inp.redTest = failingTest(ctx, inp.test, inp.brings, { repo: inp.repo, where });
      Object.assign(inp, brokenBy(ctx, inp.brings));
    } else inp.under = { agreed: ctx.isSession && !ctx.agentHere() };
    inp.title = b.readsAs({ kind: inp.kind ?? 'task', redTest: inp.redTest ?? null, about: inp.about ?? [] }, inp.brings).title;
  });
}

// what an edit takes: a card that changes the product gets no text, and on an older one naming requirements takes the text off it
export function refuseCardText(ctx, card) {
  const a = ctx.args;
  const text = textFlags(a);
  if (!text.length) return;
  const named = card.brings || a.has('under');
  if (!named) {
    const after = (flag, field) => (a.has(flag) ? a.get(flag) : card[field]);
    const next = { kind: after('kind', 'kind'), for: after('for', 'for'), result: after('result', 'result') };
    if (!changesProduct(ctx.board()) || next.kind === 'requirement' || isMatter({ ...next, result: resultAfter(card, next) })) return;
  }
  const no = (card.brings ?? []).map((x) => ctx.board().cards.get(x.ref)?.no).find(Boolean) ?? '<requirement>';
  const holds = card.brings ? 'holds no text of its own' : named ? 'would hold no text of its own' : 'changes the product, so it holds no text of its own';
  throw new Refusal(`card ${card.no} ${holds}: it reads as the criteria it names, so it takes no ${[...new Set(text)].map((k) => TEXT_NAMES[k].replace(/^an? /, '')).join(', ')}; ${NONE}`,
    `do: name ${card.brings ? 'other criteria' : 'what it brings the code to'} (${ctx.cmd(`edit ${card.no} --under <requirement>.<n>`)}), or change what the requirement says (${ctx.cmd(`edit ${no} --replace-c "<each criterion as it should read>" --with ${card.no}`)})`);
}

// whether a card takes its words from what it names, so that the move that shapes it names criteria
export const namesOnly = (b, card) => !!card.brings || (changesProduct(b) && card.kind !== 'requirement' && !isMatter(card));

export function bringsEdit(ctx, card, set) {
  const b = ctx.board();
  const a = ctx.args;
  const kind = set.kind ?? card.kind;
  const no = `card ${card.no}`;
  if (a.has('under')) {
    if (card.kind === 'requirement' || isMatter({ ...card, ...set })) throw new Refusal(`${no} is ${card.kind === 'requirement' ? 'a requirement' : 'a matter, which does not change the product'}: only a card that changes it names what it brings the code to; ${NONE}`, ctx.cmd(`show ${card.no}`));
    if (card.landed || card.done) throw new Refusal(`${no} ${card.landed ? 'has landed' : 'is done'}: what it brought the code to stands; ${NONE}`, ctx.cmd(`show ${card.no}`));
    set.brings = leavesNamed(ctx, a.all('under'), { card });
    const refs = set.brings.map((x) => x.ref);
    const was = (card.brings ?? []).map((x) => x.ref);
    set.from_cards = [...new Set([...(set.from_cards ?? card.from_cards).filter((id) => !was.includes(id) || refs.includes(id)), ...refs])];
  }
  const names = set.brings ?? (card.brings ? asNamed(card.brings) : null);
  if (names && (kind === 'requirement' || isMatter({ ...card, ...set }))) throw new Refusal(`${no} brings the code to a requirement and holds no text: ${kind === 'requirement' ? 'a requirement' : 'a matter'} has words of its own, so file it as one and drop this card; ${NONE}`, ctx.cmd(kind === 'requirement' ? 'add "<what the product will promise>" --kind requirement --from <branch> --c "<criterion>" --plain "…"' : 'add "<title>" --result show --plain "…"'));
  if (a.has('about')) {
    if (!names) throw new Refusal(`--about names items of the scope a criterion holds over, and ${no} names no criterion; ${NONE}`, ctx.cmd(`edit ${card.no} --under <requirement>.<n> --about "<item>"`));
    if (card.landed || card.done) throw new Refusal(`${no} ${card.landed ? 'has landed' : 'is done'}: the items it brought the code to stand; ${NONE}`, ctx.cmd(`show ${card.no}`));
    set.about = itemsNamed(ctx, a.all('about'), names, { fix: () => ctx.retry('--about "<item>"', { drop: ['about'] }) });
  } else if (set.brings && card.about.length && JSON.stringify(measured(b, set.brings).map((x) => [x.req.id, x.n])) !== JSON.stringify(measured(b, asNamed(card.brings ?? [])).map((x) => [x.req.id, x.n]))) set.about = [];
  if (a.has('test')) {
    if (!names || kind !== 'defect') throw new Refusal(`--test names the failing test of a defect that names the criterion it breaks, and ${no} is none; ${NONE}`, ctx.cmd(`edit ${card.no} --kind defect --under <requirement>.<n> --test "<test name>"`));
    set.red_test = failingTest(ctx, a.get('test'), names, { repo: card.repo });
  }
  if (!names || kind !== 'defect') return;
  if (set.brings) set.breaks = brokenAt(b, set.brings);
  if (!set.red_test && !card.redTest && !card.seen && !a.has('probe') && !card.probes.some((id) => !b.probes.get(id)?.retired)) throw new Refusal(`a defect names the requirement it breaks and what shows it broken, and ${no} has neither a failing test nor a command; ${NONE}`, ctx.retry('--test "<test name>"'));
}

// what a card names, as a record writes it
export const asNamed = (brings) => brings.map((x) => ({ ref: x.ref, criteria: x.whole ? [] : x.points.filter((p) => p.n != null).map((p) => p.n) }));

// what a card that comes to travel with a change of the requirement names too
export const namesToo = (card, ref) => (card.brings && !card.brings.some((x) => x.ref === ref) ? { brings: [...asNamed(card.brings), { ref, criteria: [] }] } : {});

export function bringsJson(b, card) {
  return asNamed(card.brings).map((x) => ({ requirement: b.cards.get(x.ref)?.no ?? null, criteria: x.criteria })).filter((x) => x.requirement != null);
}

export function bringsText(b, card) {
  const at = asNamed(card.brings).map((x, i) => {
    const ns = x.criteria.length ? x.criteria : card.brings[i].points.map((p) => p.n);
    return `${ns.length ? `${ns.length > 1 ? 'criteria' : 'criterion'} ${ns.join(', ')} of ` : ''}requirement ${b.cards.get(x.ref)?.no ?? '?'}${ns.length ? '' : ', with no criterion named'}`;
  });
  return `brings the code to ${at.join('; ')}${card.about.length ? ` · for the items ${card.about.map((x) => `"${x}"`).join(', ')} of its scope, and done once those pass` : ''}${card.redTest ? ` · shown broken by the test "${cut(card.redTest.test, 200)}"` : ''}${card.seen ? ` · seen broken: "${cut(card.seen, 300)}"` : ''}`;
}

// what a card that names no criterion in force yet waits for
export function unnamedLine(ctx, card) {
  const b = ctx.board();
  if (!card.brings || card.criteria.length) return null;
  const req = card.brings.map((x) => b.cards.get(x.ref)).find(Boolean);
  if (!req) return null;
  return `card ${card.no} names no criterion of ${card.brings.length === 1 ? `requirement ${req.no}` : 'its requirements'} yet: name one (${ctx.cmd(`edit ${card.no} --under ${req.no}.<n>`)}), or bring the one it builds with it (${ctx.cmd(`edit ${req.no} --add-c "<criterion>" --with ${card.no}`)})`;
}

// the add that files work for a requirement, in the form this board takes
export const cutForm = (b, no = '<requirement>', title = '<title>') => (changesProduct(b) ? `add --under ${no}.<n>` : `add "${title}" --from ${no}`);

export const shapeCmd = (ctx, card) => ctx.cmd(namesOnly(ctx.board(), card) ? `edit ${card.no} --under <requirement>.<n>` : `edit ${card.no} --c "<criterion>"`);
