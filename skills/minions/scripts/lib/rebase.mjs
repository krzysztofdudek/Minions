// The text of a requirement a change is written on and the text it leaves: its title, plain line, criteria and document.
const SCALARS = ['title', 'plain', 'doc'];
const TEXT_KEYS = [...SCALARS, 'criteria'];

export const sameCriterion = (x, y) => x.text === y.text && (x.by ?? null) === (y.by ?? null) && (x.check ?? null) === (y.check ?? null);
// a value that whoever holds it replaces and nobody changes, through and through
export function fixed(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const inner of Object.values(value)) fixed(inner);
  return Object.freeze(value);
}

const criterionKey = (x) => `${x.by ?? ''}|${x.check ?? ''}|${x.text}`;

export function textOf(card) {
  return fixed({ title: card.title ?? null, plain: card.plain ?? null, criteria: [...(card.criteria ?? [])], doc: card.doc ?? null });
}

// the text a change leaves: the text it was written on with what it sets
export function leaves(base, set) {
  const out = { ...base };
  for (const k of TEXT_KEYS) if (set && k in set) out[k] = k === 'criteria' ? [...(set.criteria ?? [])] : set[k] ?? null;
  return fixed(out);
}

export function sameText(x, y) {
  if (!x || !y) return false;
  if (SCALARS.some((k) => (x[k] ?? null) !== (y[k] ?? null))) return false;
  const a = x.criteria ?? [];
  const b = y.criteria ?? [];
  return a.length === b.length && a.every((c, i) => sameCriterion(c, b[i]));
}

// the stretches of one list of criteria another replaces, each as [i, j) of the first with what stands there in the second
function stretches(from, to) {
  const n = from.length;
  const m = to.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = sameCriterion(from[i], to[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let cur = null;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && sameCriterion(from[i], to[j])) {
      if (cur) out.push(cur);
      cur = null;
      i++;
      j++;
    } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) {
      cur ??= { i, j: i, items: [] };
      cur.items.push(to[j]);
      j++;
    } else {
      cur ??= { i, j: i, items: [] };
      i++;
      cur.j = i;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// what a change alters of the text it is written on: the parts it changes and the criteria it takes away or rewrites
export function alters(base, set) {
  const keys = SCALARS.filter((k) => set && k in set && (set[k] ?? null) !== (base[k] ?? null));
  const hunks = set && 'criteria' in set ? stretches(base.criteria ?? [], set.criteria ?? []) : [];
  const gone = hunks.flatMap((h) => Array.from({ length: h.j - h.i }, (_, k) => h.i + k));
  return { keys, hunks, gone, criteria: gone.map((i) => base.criteria[i]) };
}

// Two changes meet where both change the same part of the text, or both take away or rewrite the same criterion; adding criteria meets nothing.
// Each is read against the text it was written on, so two changes written on different texts are compared by what their criteria say.
export function meets(baseA, setA, baseB, setB) {
  const a = alters(baseA, setA);
  const b = alters(baseB, setB);
  const keys = a.keys.filter((k) => b.keys.includes(k));
  const theirs = new Set(b.criteria.map(criterionKey));
  const criteria = a.criteria.filter((c) => theirs.has(criterionKey(c)));
  return keys.length || criteria.length ? { keys, criteria } : null;
}

const sameHunk = (x, y) => x.i === y.i && x.j === y.j && x.items.length === y.items.length && x.items.every((c, k) => sameCriterion(c, y.items[k]));

// Lays a change written on one text onto another: clean when the two do not change the same part or the same criterion. What the change set
// and did not alter takes the new text's value, so a rewrite never turns back what came into force since.
export function rebase(oldBase, set, newBase) {
  const ours = alters(oldBase, set);
  const theirs = alters(oldBase, newBase);
  const out = {};
  let clean = true;
  for (const k of SCALARS) {
    if (!(k in set)) continue;
    if (!ours.keys.includes(k)) out[k] = newBase[k] ?? null;
    else {
      if (theirs.keys.includes(k) && (set[k] ?? null) !== (newBase[k] ?? null)) clean = false;
      out[k] = set[k] ?? null;
    }
  }
  if ('criteria' in set) {
    const merged = ours.hunks.length ? weave(oldBase.criteria ?? [], ours.hunks, theirs.hunks) : [...(newBase.criteria ?? [])];
    if (merged) out.criteria = merged;
    else clean = false;
  }
  return { clean, set: clean ? out : null };
}

function weave(base, ours, theirs) {
  const mine = ours.filter((h) => !theirs.some((g) => sameHunk(h, g)));
  for (const h of mine) for (const g of theirs) if (h.i < h.j && g.i < g.j && h.i < g.j && g.i < h.j) return null;
  // an addition inside a stretch the other rewrites goes after that stretch
  const place = (h, others) => {
    if (h.i !== h.j) return h;
    const inside = others.find((g) => g.i < h.i && h.i < g.j);
    return inside ? { ...h, i: inside.j, j: inside.j } : h;
  };
  const all = [...theirs.map((h) => ({ ...place(h, mine), side: 0 })), ...mine.map((h) => ({ ...place(h, theirs), side: 1 }))]
    .sort((x, y) => x.i - y.i || (x.i === x.j ? 0 : 1) - (y.i === y.j ? 0 : 1) || x.side - y.side);
  const out = [];
  let pos = 0;
  for (const h of all) {
    if (h.i < pos) return null;
    out.push(...base.slice(pos, h.i), ...h.items);
    pos = h.j;
  }
  out.push(...base.slice(pos));
  return out;
}

export const sameWords = (x, y) => x.text === y.text && (x.by ?? null) === (y.by ?? null);

// How the criteria of one list stand in another that replaces it: from[j] is where the j-th one stood before with the same words, or null;
// took[j] says, for one with new words, where those stood whose place it took
export function standing(was, now) {
  const from = now.map(() => null);
  const kept = new Set();
  const keep = (j, i) => {
    from[j] = i;
    kept.add(i);
  };
  now.forEach((c, j) => { if (was[j] && sameWords(was[j], c)) keep(j, j); });
  now.forEach((c, j) => {
    const i = from[j] == null ? was.findIndex((x, k) => !kept.has(k) && sameWords(x, c)) : -1;
    if (i >= 0) keep(j, i);
  });
  const took = now.map(() => []);
  const share = (gone, fresh) => gone.forEach((i, k) => { if (fresh.length) took[fresh[Math.min(k, fresh.length - 1)]].push(i); });
  const isGone = (i) => !kept.has(i) && !took.some((list) => list.includes(i));
  let shift = 0;
  for (const h of stretches(was, now)) {
    const at = h.i + shift;
    share(was.map((_, i) => i).filter((i) => i >= h.i && i < h.j && isGone(i)), h.items.map((_, k) => at + k).filter((j) => from[j] == null));
    shift += h.items.length - (h.j - h.i);
  }
  share(was.map((_, i) => i).filter(isGone), now.map((_, j) => j).filter((j) => from[j] == null && !took[j].length));
  return { from, took };
}
