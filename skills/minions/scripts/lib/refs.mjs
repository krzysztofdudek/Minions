import { compareNos } from './ids.mjs';
import { Refusal, UsageError, cut } from './util.mjs';

const SYSTEM = /^[A-Za-z][A-Za-z0-9._-]*$/;

export function parseRef(raw) {
  const s = String(raw ?? '').trim();
  const i = s.indexOf(':');
  if (i < 0) return null;
  const system = s.slice(0, i).trim();
  const key = s.slice(i + 1).trim();
  if (!SYSTEM.test(system) || !key) return null;
  return { system: system.toLowerCase(), key, ref: `${system.toLowerCase()}:${key}` };
}

export const refSystem = (ref) => String(ref).slice(0, String(ref).indexOf(':'));

export function refProblem(raw) {
  if (raw == null || typeof raw === 'object') return 'a reference is one string, <system>:<key>';
  const s = String(raw).trim();
  const i = s.indexOf(':');
  if (i < 0) return `${s ? `"${cut(s, 60)}" ` : ''}has no system: write <system>:<key>, such as jira:ABC-12`;
  if (!s.slice(i + 1).trim()) return `"${cut(s, 60)}" has no key: write <system>:<key>, such as jira:ABC-12`;
  if (!s.slice(0, i).trim()) return `"${cut(s, 60)}" has no system: write <system>:<key>, such as jira:ABC-12`;
  if (!SYSTEM.test(s.slice(0, i).trim())) return `"${cut(s, 60)}": a system is one word of letters, digits, dots, dashes or underscores that starts with a letter`;
  return null;
}

export function refsOf(list, refuse) {
  const raw = [list ?? []].flat().filter((r) => r !== '' && r != null);
  const out = [];
  for (const r of raw) {
    const problem = refProblem(r);
    if (problem) refuse(problem);
    const { ref } = parseRef(r);
    if (!out.includes(ref)) out.push(ref);
  }
  return out;
}

export function refsArg(ctx, list) {
  return refsOf(list, (problem) => {
    throw new Refusal(`a reference is refused: ${problem}; nothing is recorded`, ctx.retry());
  });
}

export function oneRef(ctx, raw, usage) {
  if (raw == null || raw === '') throw new UsageError(`${usage.split(' <')[0]} needs a reference, such as jira:ABC-12`, ctx.cmd(usage));
  return refsArg(ctx, [raw])[0];
}

export function refsEdit(ctx, card, { add, unref }) {
  const held = card.refs ?? [];
  if (add.some((r) => r === '' || r == null) && held.length) {
    throw new Refusal(`card ${card.no} holds ${held.join(' ')}: --ref "" would take ${held.length > 1 ? 'them' : 'it'} off without a word, so nothing is recorded`,
      `do: take one off with ${ctx.cmd(`edit ${card.no} --unref <system>:<key>`)}, or give the whole list under ${ctx.cmd(`edit ${card.no} --replace-ref <system>:<key>`)} (repeat the flag for each reference; --replace-ref "" takes them all off)`);
  }
  let refs = [...held];
  for (const raw of unref) {
    const ref = oneRef(ctx, raw, 'edit --unref <system>:<key>');
    if (!refs.includes(ref)) throw new Refusal(`card ${card.no} does not hold ${ref}: nothing is recorded`, ctx.cmd(`show ${card.no}`));
    refs = refs.filter((r) => r !== ref);
  }
  for (const ref of refsArg(ctx, add)) if (!refs.includes(ref)) refs.push(ref);
  const same = refs.length === held.length && refs.every((r, i) => r === held[i]);
  return same ? null : refs;
}

const COLUMNS = ['ideas', 'considering', 'ready', 'owner', 'doing', 'checking', 'done', 'agreed', 'delivered', 'parked', 'dropped'];

export function refStand(b, cards) {
  const live = cards.filter((c) => b.column(c) !== 'dropped');
  if (!cards.length) return 'no card carries it';
  if (!live.length) return 'all dropped';
  if (!live.some((c) => c.accepted)) return 'nothing accepted';
  if (live.every((c) => b.isDone(c))) return 'all done';
  return 'in work';
}

export function refColumns(b, cards) {
  const columns = Object.fromEntries(COLUMNS.filter((k) => !['agreed', 'delivered', 'owner'].includes(k)).map((k) => [k, 0]));
  for (const c of cards) columns[b.column(c)] = (columns[b.column(c)] ?? 0) + 1;
  return columns;
}

export const columnsText = (columns) => COLUMNS.filter((k) => columns[k]).map((k) => `${columns[k]} ${k}`).join(' · ');

export function cardsWithRef(b, ref) {
  return [...b.cards.values()].filter((c) => (c.refs ?? []).includes(ref)).sort(compareNos);
}

export function refSummary(b, ref) {
  const cards = cardsWithRef(b, ref);
  const columns = refColumns(b, cards);
  const stand = refStand(b, cards);
  const counts = columnsText(columns);
  return { ref, system: refSystem(ref), key: ref.slice(refSystem(ref).length + 1), stand, columns, cards, line: `${ref} · ${stand}${counts ? ` · ${cards.length} card${cards.length > 1 ? 's' : ''}: ${counts}` : ''}` };
}

export function allRefs(b) {
  return [...new Set([...b.cards.values()].flatMap((c) => c.refs ?? []))].sort();
}

export function showRef(ctx, raw) {
  const ref = oneRef(ctx, raw, 'show ref <system>:<key>');
  const b = ctx.board();
  const s = refSummary(b, ref);
  const card = (c) => ({ no: c.no, title: c.title, column: b.column(c), kind: c.kind, class: c.class, refs: c.refs });
  if (ctx.json) return { ref, system: s.system, key: s.key, stand: s.stand, columns: s.columns, cards: s.cards.map(card) };
  ctx.out(s.line);
  for (const col of COLUMNS) {
    const here = s.cards.filter((c) => b.column(c) === col);
    if (!here.length) continue;
    ctx.out(`${col}:`);
    for (const c of here) ctx.out(`  ${c.no} · ${c.title}`);
  }
}

export function refRows(b) {
  return allRefs(b).map((ref) => {
    const s = refSummary(b, ref);
    return { line: s.line, json: { ref, system: s.system, key: s.key, stand: s.stand, columns: s.columns, cards: s.cards.map((c) => c.no) } };
  });
}

export function filedForRefs(ctx, raws) {
  const b = ctx.board();
  const refs = refsArg(ctx, raws);
  const out = refs.map((ref) => ({ ref, cards: cardsWithRef(b, ref).map((c) => ({ no: c.no, title: c.title, column: b.column(c) })) }));
  if (ctx.json) return { refs: out };
  for (const r of out) {
    if (!r.cards.length) ctx.out(`${r.ref}: none filed`);
    else ctx.out(`${r.ref}: filed as ${r.cards.map((c) => `${c.no} (${c.column}) "${cut(c.title, 70)}"`).join(', ')}`);
  }
}

export function refuseRepeats(ctx, inputs, titleKey) {
  const b = ctx.board();
  const cards = [...b.cards.values()].sort(compareNos);
  const listed = [];
  for (const inp of inputs) {
    if (!inp.once || !inp.refs?.length || !inp.title || !String(inp.title).trim()) continue;
    const key = titleKey(inp.title);
    const card = cards.find((c) => titleKey(c.title) === key && (c.refs ?? []).some((r) => inp.refs.includes(r)));
    if (card) {
      const shared = card.refs.filter((r) => inp.refs.includes(r));
      throw new Refusal(`card ${card.no} (${b.column(card)}) carries ${shared.join(' ')} with this title already: "${cut(card.title, 80)}"; nothing is filed`, ctx.cmd(`show ${card.no}`));
    }
    const twin = listed.find((x) => x.key === key && x.refs.some((r) => inp.refs.includes(r)));
    if (twin) throw new Refusal(`the list holds the title "${cut(String(inp.title).trim(), 80)}" with ${twin.refs.filter((r) => inp.refs.includes(r)).join(' ')} twice; nothing is filed`, 'do: leave one of the two in the list');
    listed.push({ key, refs: inp.refs });
  }
}
