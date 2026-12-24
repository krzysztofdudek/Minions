export const KINDS = {
  card: { do: 'card.add', prefix: '', map: 'cards', name: 'card' },
  batch: { do: 'batch.open', prefix: 'B', map: 'batches', name: 'batch' },
  run: { do: 'run', prefix: 'R', map: 'runs', name: 'run' },
  probe: { do: 'probe.add', prefix: 'P', map: 'probes', name: 'probe' },
  review: { do: 'review.open', prefix: 'V', map: 'reviews', name: 'review' },
  decision: { do: 'decision', prefix: 'D', map: 'decisions', name: 'decision' },
  question: { do: 'question', prefix: 'Q', map: 'questions', name: 'question' },
  agent: { do: 'agent.start', prefix: 'A', map: 'agents', name: 'agent' },
  duty: { do: 'duty', prefix: 'O', map: 'duties', name: 'duty' },
  pruning: { do: 'prune', prefix: 'X', map: 'prunings', name: 'pruning' },
  change: { do: 'change', prefix: 'C', map: 'changes', name: 'change' },
};

export const KIND_BY_DO = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [v.do, k]));
const KIND_BY_PREFIX = Object.fromEntries(Object.entries(KINDS).filter(([, v]) => v.prefix).map(([k, v]) => [v.prefix, k]));

export function label(kind, no) {
  return `${KINDS[kind].prefix}${no}`;
}

export function parseLabel(text) {
  const t = String(text).trim().replace(/^#/, '');
  let m = t.match(/^(\d+)$/);
  if (m) return { kind: 'card', no: Number(m[1]) };
  m = t.match(/^([A-Za-z])(\d+)$/);
  if (m && KIND_BY_PREFIX[m[1].toUpperCase()]) return { kind: KIND_BY_PREFIX[m[1].toUpperCase()], no: Number(m[2]) };
  return null;
}

// A sentence for every machine of a board: the number of a batch, a run, a review or an agent names something else on another one, or nothing.
const ONE_MACHINE = ['batch', 'run', 'review', 'agent'].map((kind) => [KINDS[kind].name, KINDS[kind].prefix]);
export const forEveryMachine = (text) => ONE_MACHINE.reduce((said, [name, prefix]) => said
  .replace(new RegExp(`\\b(${name}(?:es|s)?) ${prefix}\\d+\\b`, 'g'), '$1')
  .replace(new RegExp(`(?<![\\w-])${prefix}\\d+\\b`, 'g'), `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`), text);

export const compareNos = (a, b) => a.no - b.no;

export function splitId(id) {
  const i = String(id).lastIndexOf('.');
  return [String(id).slice(0, i), Number(String(id).slice(i + 1))];
}
