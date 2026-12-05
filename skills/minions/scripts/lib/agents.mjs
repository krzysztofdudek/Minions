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

export function chooseAgent(b, role, cards) {
  const difficulty = difficultyFor(role, cards);
  const line = `agents.${role}.${difficulty}`;
  if (b.config.has(line)) {
    const { entry } = parseEntry(b.config.get(line));
    if (entry) return { ...entry, from: line };
  }
  const old = `models.${role}.${highest(CLASS_ORDER, cards.map((c) => c.class), 'routine')}`;
  if (b.config.has(old)) return { model: String(b.config.get(old)), provider: null, options: {}, from: old };
  return { model: null, provider: null, options: {}, from: null };
}

export function choiceText(c) {
  return [
    c.model ?? 'your choice',
    c.provider ? `provider=${c.provider}` : null,
    ...Object.entries(c.options).map(([k, v]) => `${k}=${v}`),
    `from ${c.from}`,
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
