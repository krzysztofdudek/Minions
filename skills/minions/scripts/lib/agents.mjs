export const DIFFICULTIES = ['mechanical', 'ordinary', 'hard', 'hardest'];
const CLASS_ORDER = ['routine', 'standard', 'critical'];

function highest(order, values, none) {
  let best = null;
  for (const v of values) if (best == null || order.indexOf(v) > order.indexOf(best)) best = v;
  return best ?? none;
}

export function difficultyFor(role, cards) {
  const top = highest(DIFFICULTIES, cards.map((c) => c.difficulty ?? 'ordinary'), 'ordinary');
  if (role !== 'reviewer') return top;
  return DIFFICULTIES[Math.min(DIFFICULTIES.indexOf(top) + 1, DIFFICULTIES.length - 1)];
}

export function parseEntry(text) {
  const entry = { model: null, provider: null, options: {} };
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const eq = word.indexOf('=');
    const name = eq < 0 ? 'model' : word.slice(0, eq);
    const value = eq < 0 ? word : word.slice(eq + 1);
    if (!name || !value) return { error: `${word} is not name=value` };
    if (name === 'model' || name === 'provider') {
      if (entry[name]) return { error: `it names two ${name}s` };
      entry[name] = value;
    } else entry.options[name] = value;
  }
  return { entry };
}

export const PICK_ROLES = ['worker', 'reviewer'];
const PICK_HOW = '"<model> [provider=<p>] effort=<level>, because <one line of why>"';

export function parsePick(text, data) {
  const [head, ...rest] = String(text ?? '').split(/,\s*because\s+/);
  const why = rest.join(', because ').trim();
  const { entry, error } = parseEntry(head);
  if (error) return { error: `${error}; a pick is ${PICK_HOW}` };
  if (!entry.model) return { error: `it names no model; a pick is ${PICK_HOW}` };
  if (!entry.options.effort) return { error: `it names no effort; a pick is ${PICK_HOW}` };
  if (!why) return { error: `it says no why; a pick is ${PICK_HOW}` };
  return { pick: { ...entry, why, data } };
}

export function pickEntryText(p) {
  return [p.model, p.provider ? `provider=${p.provider}` : null, ...Object.entries(p.options ?? {}).map(([k, v]) => `${k}=${v}`)].filter(Boolean).join(' ');
}

export function pickText(p) {
  return `${pickEntryText(p)}, because ${p.why}, from the model data of ${p.data ?? 'an unknown day'}`;
}

export function pickKey(card, role = 'worker') {
  const p = card.pick?.[role];
  return p ? pickEntryText(p) : '';
}

function pickOf(role, cards) {
  if (!PICK_ROLES.includes(role)) return null;
  const picked = cards.filter((c) => c.no != null && c.pick?.[role]);
  if (!picked.length) return null;
  const card = picked.reduce((best, c) => (DIFFICULTIES.indexOf(c.difficulty ?? 'ordinary') > DIFFICULTIES.indexOf(best.difficulty ?? 'ordinary') ? c : best));
  const p = card.pick[role];
  return { model: p.model, provider: p.provider ?? null, options: { ...(p.options ?? {}) }, from: `card ${card.no}`, why: p.why, data: p.data ?? null };
}

export function chooseAgent(b, role, cards) {
  const own = pickOf(role, cards);
  if (own) return own;
  const unpicked = PICK_ROLES.includes(role) && cards.some((c) => c.no != null) ? `no card has a ${role} pick` : null;
  const difficulty = difficultyFor(role, cards);
  const line = `agents.${role}.${difficulty}`;
  if (b.config.has(line)) {
    const { entry } = parseEntry(b.config.get(line));
    if (entry) return { ...entry, from: line, unpicked };
  }
  const old = `models.${role}.${highest(CLASS_ORDER, cards.map((c) => c.class), 'routine')}`;
  if (b.config.has(old)) return { model: String(b.config.get(old)), provider: null, options: {}, from: old, unpicked };
  return { model: null, provider: null, options: {}, from: null, unpicked };
}

export function choiceText(c) {
  const from = c.why != null ? `from ${c.from}, picked from the model data of ${c.data ?? 'an unknown day'} because ${c.why}`
    : `from ${c.from}${c.unpicked ? `, as ${c.unpicked}` : ''}`;
  return [
    c.model ?? 'your choice',
    c.provider ? `provider=${c.provider}` : null,
    ...Object.entries(c.options).map(([k, v]) => `${k}=${v}`),
    from,
  ].filter(Boolean).join(' · ');
}

export function unplaced(tmpl, c) {
  const has = (name) => new RegExp(`\\{${name}(:[^{}]*)?\\}`).test(tmpl);
  const out = [];
  if (c.model && !has('model')) out.push('model');
  if (c.provider && !has('provider')) out.push('provider');
  for (const k of Object.keys(c.options)) if (!has('options') && !(k === 'effort' && has('effort'))) out.push(k);
  return out;
}
