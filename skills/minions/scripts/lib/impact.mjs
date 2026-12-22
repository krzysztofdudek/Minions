import { git } from './git.mjs';
import { unreadText } from './history.mjs';
import { parseLabel } from './ids.mjs';
import { Refusal, UsageError, plural, cut } from './util.mjs';
import { changeParts, changeCards, changeAgreed } from './state.mjs';
import { servesOf } from './traces.mjs';
import { nearestRequirements } from './door.mjs';
import { placesReader } from './places.mjs';
import { partText, touchOf } from './changes.mjs';
import { linesOf, linesLines, namesLines } from './lines.mjs';

// What served a thing and what a change would touch, read from the record: the cards, their landings and the commits each landing says it brought, the tests
// named on criteria, a requirement's places; and the changes on their way, their cards, what their accounts name and the files their landed parts touched.
// Nothing is read from a commit's subject. The lines themselves are another answer (lines.mjs), given only when asked for.

const NONE = 'nothing is recorded';
const SHA = /^[0-9a-f]{7,40}$/i;

function landingsOf(b, card) {
  const out = [];
  for (const x of b.batches.values()) {
    if (!x.landed?.commit || x.reverted || !(x.active ?? x.cards ?? []).includes(card.id)) continue;
    out.push({ batch: x, commit: x.landed.commit, at: x.landed.at });
  }
  return out;
}

function namedOf(card) {
  return Object.entries(card.named ?? {}).map(([k, n]) => ({ criterion: Number(k) + 1, tests: n.every ? [`every item ${n.check} lists`] : n.tests ?? [], check: n.check ?? null }));
}

const changeName = (ch) => `C${ch.no}`;

function partsOf(ch) {
  return ch.travels ? changeParts(ch) : [{ what: ch.what, on: ch.on, set: ch.set ?? null, primary: true }];
}

function changeState(b, ch) {
  if (ch.dropped) return 'dropped';
  if (ch.inForce || ch.applied) return 'in force';
  if (ch.travels) return changeAgreed(b, ch) ? 'agreed, on its way' : 'proposed';
  return 'proposed';
}

function labelOf(b, id) {
  const c = b.cards.get(id);
  if (c) return `${c.kind === 'requirement' ? 'requirement' : 'card'} ${c.no}`;
  const d = b.decisions.get(id);
  if (d) return `D${d.no}`;
  const ch = b.changes.get(id);
  if (ch) return changeName(ch);
  return id;
}

// one change on its way: what it alters, its cards and how far they went, what its account names, and the files its landed parts touched
function changeHalf(ctx, ch, read) {
  const b = ctx.board();
  const { live, landed } = ch.travels ? changeCards(b, ch) : { live: [], landed: [] };
  const own = read.ofCards(landed);
  const touch = touchOf(b, ch);
  return {
    change: changeName(ch), state: changeState(b, ch), summary: ch.summary ?? '',
    parts: partsOf(ch).map((p) => { try { return partText(b, p); } catch { return p.what; } }),
    cards: live.map((c) => ({ card: c.no, column: b.column(c), landed: landed.includes(c) })),
    account: Object.entries(ch.account ?? {}).map(([id, a]) => ({ on: labelOf(b, id), answer: a.answer, why: a.why ?? null })),
    reaches: touch.requirements.map((c) => c.no),
    files: own.files,
    ...(own.unread ? { unread: own.unread } : {}),
    ...(own.doubt ? { doubt: own.doubt } : {}),
  };
}

function changesBuiltBy(b, card) {
  return [...b.changes.values()].filter((ch) => !ch.dropped && !ch.inForce && (ch.cards ?? []).includes(card.id));
}

function changesOn(b, r) {
  const out = new Set(b.onItsWay(r).map((w) => w.ch));
  for (const ch of b.changes.values()) {
    if (ch.dropped || ch.inForce || ch.applied) continue;
    if (partsOf(ch).some((p) => p.on === r.id) || (ch.account ?? {})[r.id]) out.add(ch);
  }
  return [...out].sort((x, y) => x.no - y.no);
}

function asItIs(ctx, cards, read, { named = [], places = null, unread = null, doubt = null } = {}) {
  const b = ctx.board();
  const landings = [];
  for (const c of cards) for (const l of landingsOf(b, c)) {
    if (!landings.some((x) => x.batch === `B${l.batch.no}`)) landings.push({ batch: `B${l.batch.no}`, commit: l.commit, at: l.at, cards: [] });
    landings.find((x) => x.batch === `B${l.batch.no}`).cards.push(c.no);
  }
  const own = read.ofCards(cards);
  const why = unread ?? own.unread;
  return {
    done: cards.filter((c) => b.isDone(c)).map((c) => c.no).sort((x, y) => x - y),
    landings,
    commits: own.commits,
    tests: named,
    places: places ?? own.files,
    ...(why ? { unread: why } : {}),
    ...(doubt ?? own.doubt ? { doubt: doubt ?? own.doubt } : {}),
  };
}

function ofRequirement(ctx, r, read) {
  const b = ctx.board();
  return { what: { kind: 'requirement', no: r.no, title: r.title }, served: [], asItIs: asItIs(ctx, read.deliverers(r), read, { named: namedOf(r) }), onItsWay: changesOn(b, r).map((ch) => changeHalf(ctx, ch, read)) };
}

function ofCard(ctx, c, read) {
  const b = ctx.board();
  if (c.kind === 'requirement') return ofRequirement(ctx, c, read);
  const reqs = new Map();
  for (const l of landingsOf(b, c)) for (const x of l.batch.landed.served?.[c.id]?.requirements ?? []) reqs.set(x.requirement, x);
  if (!reqs.size) for (const r of nearestRequirements(b, c)) reqs.set(r.id, { requirement: r.id });
  const tests = [...namedOf(c), ...landingsOf(b, c).flatMap((l) => (l.batch.landed.served?.[c.id]?.tests ?? []).map((t) => ({ on: labelOf(b, t.card), criterion: t.criterion + 1, tests: t.tests })))];
  return {
    what: { kind: 'card', no: c.no, title: c.title },
    served: [...reqs.values()].map((x) => ({ requirement: b.cards.get(x.requirement)?.no ?? null, text: x.text ?? null, tense: x.tense ?? null })).filter((x) => x.requirement != null),
    asItIs: asItIs(ctx, [c], read, { named: tests }),
    onItsWay: changesBuiltBy(b, c).map((ch) => changeHalf(ctx, ch, read)),
  };
}

function ofCommit(ctx, sha, repo, read) {
  const b = ctx.board();
  const cards = new Map();
  for (const x of b.batches.values()) {
    if ((x.repo ?? null) !== (repo ?? null)) continue;
    const hit = (s) => s && (s === sha || s.startsWith(sha) || sha.startsWith(s));
    for (const [s, ids] of servesOf(x)) if (hit(s)) for (const id of ids) cards.set(id, x);
    if (hit(x.landed?.commit)) for (const id of x.active ?? x.cards ?? []) cards.set(id, x);
  }
  if (!cards.size) throw new Refusal(`no landing in the record says it brought the commit ${sha}: a commit is traced by what a batch's report and its landing recorded, never by its subject; ${NONE}`, ctx.cmd('impact <requirement, card, commit, change or file>'));
  const list = [...cards.keys()].map((id) => b.cards.get(id)).filter(Boolean);
  const reqs = new Map();
  for (const c of list) {
    const served = landingsOf(b, c).flatMap((l) => l.batch.landed.served?.[c.id]?.requirements ?? []);
    for (const x of served.length ? served : nearestRequirements(b, c).map((r) => ({ requirement: r.id }))) reqs.set(x.requirement, x);
  }
  return {
    what: { kind: 'commit', commit: sha },
    cards: list.map((c) => ({ card: c.no, title: c.title, batch: `B${cards.get(c.id).no}` })),
    served: [...reqs.values()].map((x) => ({ requirement: b.cards.get(x.requirement)?.no ?? null, text: x.text ?? null, tense: x.tense ?? null })).filter((x) => x.requirement != null),
    asItIs: asItIs(ctx, list, read, { named: list.flatMap(namedOf) }),
    onItsWay: [...new Set(list.flatMap((c) => changesBuiltBy(b, c)))].map((ch) => changeHalf(ctx, ch, read)),
  };
}

function ofFile(ctx, file, repo, read) {
  const b = ctx.board();
  const byFile = read.byFile(repo);
  const held = [...(byFile.get(file) ?? [])].map((id) => b.cards.get(id)).filter(Boolean).sort((x, y) => x.no - y.no);
  const cards = [];
  for (const r of held) for (const c of read.deliverers(r)) if (!cards.includes(c) && read.ofCards([c]).files.includes(file)) cards.push(c);
  const onWay = new Set(held.flatMap((r) => changesOn(b, r)));
  const unreadWay = [];
  for (const id of b.travelling) {
    const ch = b.changes.get(id);
    if (!ch || ch.dropped || ch.inForce || onWay.has(ch)) continue;
    const half = changeHalf(ctx, ch, read);
    if (half.files.includes(file)) onWay.add(ch);
    else if (half.unread) unreadWay.push({ change: half.change, unread: half.unread });
  }
  const tree = read.history(repo).tree();
  return {
    what: { kind: 'file', file, exists: tree.why ? null : tree.files.includes(file), ...(tree.why ? { unread: tree.why } : {}) },
    served: held.map((r) => ({ requirement: r.no, title: r.title })),
    asItIs: asItIs(ctx, cards, read, { named: held.flatMap((r) => namedOf(r).map((x) => ({ on: `requirement ${r.no}`, ...x }))), places: [file], unread: byFile.unread, doubt: byFile.doubt }),
    onItsWay: [...onWay].sort((x, y) => x.no - y.no).map((ch) => changeHalf(ctx, ch, read)),
    ...(unreadWay.length ? { unreadOnItsWay: unreadWay } : {}),
  };
}

// a change, also one not agreed yet: what stands today where it reaches, and all of it as it would come
function ofChange(ctx, ch, read) {
  const b = ctx.board();
  const reached = [...new Set([...partsOf(ch).map((p) => b.cards.get(p.on)).filter((c) => c?.kind === 'requirement'), ...touchOf(b, ch).requirements])];
  const cards = [...new Set(reached.flatMap((r) => read.deliverers(r)))];
  return {
    what: { kind: 'change', change: changeName(ch), state: changeState(b, ch), summary: ch.summary ?? '' },
    served: reached.map((r) => ({ requirement: r.no, title: r.title })),
    asItIs: asItIs(ctx, cards, read, { named: reached.flatMap((r) => namedOf(r).map((x) => ({ on: `requirement ${r.no}`, ...x }))) }),
    onItsWay: [changeHalf(ctx, ch, read)],
  };
}

// what the argument names: a card or requirement by number, a change by C<n>, then a commit of the repository the record holds, then a file
export function impactOf(ctx, raw, { repo = null } = {}) {
  const b = ctx.board();
  const read = placesReader(ctx, { subjects: false });
  const text = String(raw ?? '').trim();
  if (!text) throw new UsageError('impact needs what it answers for: a requirement, a card, a commit, a change or a file', `${ctx.m} impact <requirement | card | commit | C<n> | file>`);
  if (text.startsWith('file:')) return ofFile(ctx, text.slice(5), repo, read);
  if (text.startsWith('commit:')) return ofCommit(ctx, resolveSha(ctx, text.slice(7), repo), repo, read);
  const p = parseLabel(text);
  if (p && SHA.test(text) && !onBoard(ctx, text, p.kind)) {
    const sha = resolveSha(ctx, text, repo, true);
    if (sha) return ofCommit(ctx, sha, repo, read);
  }
  if (p?.kind === 'change') return ofChange(ctx, ctx.resolve(text, ['change']), read);
  if (p?.kind === 'card' && (!p.alias || b.find('card', p.no))) return ofCard(ctx, ctx.resolve(text, ['card']), read);
  if (p && p.kind !== 'card') throw new Refusal(`${text} is no requirement, card, commit, change or file: impact answers for those; ${NONE}`, ctx.cmd('impact <requirement | card | commit | C<n> | file>'));
  if (SHA.test(text)) {
    const sha = resolveSha(ctx, text, repo, true);
    if (sha) return ofCommit(ctx, sha, repo, read);
  }
  return ofFile(ctx, text.replace(/^\.\//, ''), repo, read);
}

// a commit's short name can read as a number, or as a letter and a number: it is a commit when no such thing is on the board
function onBoard(ctx, text, kind) {
  try { return !!ctx.resolve(text, [kind]); } catch { return false; }
}

function resolveSha(ctx, raw, repo, quiet = false) {
  const dir = ctx.repoDir(repo ?? null, { quiet: true });
  const r = dir ? git(dir, ['rev-parse', '--verify', '-q', `${raw}^{commit}`], { allowFail: true }) : null;
  if (r?.ok && r.out.trim()) return r.out.trim();
  if (quiet) return null;
  if (SHA.test(raw)) return raw.toLowerCase();
  throw new Refusal(`${raw} is no commit of the repository; ${NONE}`, ctx.cmd('impact <requirement | card | commit | C<n> | file>'));
}

const list = (xs, n = 12) => (xs.length > n ? `${xs.slice(0, n).join(' ')} and ${xs.length - n} more` : xs.join(' '));

function whatLine(w) {
  if (w.kind === 'requirement') return `requirement ${w.no} · ${cut(w.title, 80)}`;
  if (w.kind === 'card') return `card ${w.no} · ${cut(w.title, 80)}`;
  if (w.kind === 'commit') return `commit ${w.commit.slice(0, 7)}`;
  if (w.kind === 'change') return `${w.change} · ${w.state} · ${cut(w.summary, 80)}`;
  return `file ${w.file}${w.unread ? ` (git could not read whether the target holds it: ${w.unread})` : w.exists ? '' : ' (not on the target now)'}`;
}

export function impactLines(x) {
  const out = [whatLine(x.what)];
  if (x.cards) out.push(`brought by: ${x.cards.map((c) => `card ${c.card} (${x.what.kind === 'commit' ? `${c.batch}, ` : ''}${cut(c.title, 50)})`).join(' · ')}`);
  if (x.served.length) out.push(`${x.what.kind === 'file' ? 'requirements that have it among their places' : x.what.kind === 'change' ? 'requirements it reaches' : 'requirements it served'}: ${x.served.map((s) => `${s.requirement}${s.text ? ` (text v${s.text}${s.tense ? `, ${s.tense === 'builds' ? 'builds a change on its way' : 'restores a text in force'}` : ''})` : s.title ? ` (${cut(s.title, 50)})` : ''}`).join(' · ')}`);
  if (x.what.kind === 'file' && x.asItIs.unread) out.push(`${x.served.length ? 'others may have it too' : 'requirements that have it among their places'}: ${unreadText(x.asItIs.unread)}`);
  else if (x.what.kind === 'file' && x.asItIs.doubt) out.push(`${x.served.length ? 'others may have it too' : 'requirements that have it among their places: none seen, but one may have it'}: ${x.asItIs.doubt}`);
  else if (x.what.kind === 'file' && !x.served.length) out.push('requirements that have it among their places: none');
  const a = x.asItIs;
  out.push('as it is:');
  // the cards of a file are found by what their commits changed
  const partly = x.what.kind === 'file' && !!a.unread;
  const none = partly ? 'unread' : 'none';
  const more = partly ? ', and others may be unread' : '';
  out.push(`  cards done: ${a.done.length ? `${list(a.done)}${more}` : none}`);
  out.push(`  landings: ${a.landings.length ? a.landings.map((l) => `${l.batch} at ${String(l.commit).slice(0, 7)} (cards ${l.cards.join(' ')})`).join(' · ') + more : none}`);
  out.push(`  commits: ${a.commits.length ? list(a.commits.map((s) => s.slice(0, 7))) + more : none}`);
  out.push(`  named tests: ${a.tests.length ? a.tests.map((t) => `${t.on ? `${t.on} ` : ''}[run] ${t.criterion}: ${t.tests.map((n) => `"${cut(n, 60)}"`).join(', ') || 'none'}`).join(' · ') : 'none'}`);
  if (a.unread) out.push(`  places: ${unreadText(a.unread)}`);
  if (a.places.length || !a.unread) out.push(`  ${a.unread ? 'places git could read' : 'places'}: ${a.places.length ? list(a.places, 20) : a.doubt ? unreadText(a.doubt) : 'none'}`);
  if (a.places.length && a.doubt && x.what.kind !== 'file') out.push(`  places may be incomplete: ${a.doubt}`);
  const way = x.unreadOnItsWay ?? [];
  const unreadWay = way.length ? `the files the landed parts of ${way.map((w) => w.change).join(' ')} touched are ${unreadText(way[0].unread)}` : '';
  out.push(`on its way: ${x.onItsWay.length ? `${plural(x.onItsWay.length, 'change')}${unreadWay ? `; ${unreadWay}` : ''}` : unreadWay || 'nothing'}`);
  for (const ch of x.onItsWay) {
    out.push(`  ${ch.change} · ${ch.state}${ch.summary ? ` · ${cut(ch.summary, 80)}` : ''}`);
    if (ch.parts.length) out.push(`    alters: ${ch.parts.join('; ')}`);
    out.push(`    cards: ${ch.cards.length ? ch.cards.map((c) => `${c.card} (${c.landed ? 'landed' : c.column})`).join(' · ') : 'none yet'}`);
    out.push(`    its account names: ${ch.account.length ? ch.account.map((y) => `${y.on} ${y.answer}${y.why ? ` (${cut(y.why, 50)})` : ''}`).join(' · ') : 'nothing'}`);
    if (ch.unread) out.push(`    files its landed parts touched: ${unreadText(ch.unread)}`);
    if (ch.files.length || !ch.unread) out.push(`    ${ch.unread ? 'files git could read' : 'files its landed parts touched'}: ${ch.files.length ? list(ch.files, 20) : ch.doubt ? unreadText(ch.doubt) : 'none'}`);
    if (ch.files.length && ch.doubt) out.push(`    files may be incomplete: ${ch.doubt}`);
  }
  return out;
}

export function cmdImpact(ctx) {
  const raw = ctx.args.pos.join(' ');
  const byLine = ctx.args.bool('lines') || namesLines(raw);
  const x = (byLine ? linesOf : impactOf)(ctx, raw, { repo: ctx.args.get('repo') ?? null });
  const show = (v) => {
    if (ctx.json) return v;
    (byLine ? linesLines : impactLines)(v).forEach((l) => ctx.out(l));
  };
  return typeof x.then === 'function' ? x.then(show) : show(x);
}
