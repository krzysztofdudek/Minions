export const KINDS = {
  card: { do: 'card.add', prefix: '', map: 'cards', name: 'card' },
  batch: { do: 'batch.open', prefix: 'B', map: 'batches', name: 'batch' },
  run: { do: 'run', prefix: 'R', map: 'runs', name: 'run' },
  probe: { do: 'probe.add', prefix: 'P', map: 'probes', name: 'probe' },
  review: { do: 'review.open', prefix: 'V', map: 'reviews', name: 'review' },
  decision: { do: 'decision', prefix: 'D', map: 'decisions', name: 'decision' },
  question: { do: 'question', prefix: 'Q', map: 'questions', name: 'question' },
  agent: { do: 'agent.start', prefix: 'A', map: 'agents', name: 'agent' },
  lead: { do: 'lead.open', prefix: 'L', map: 'leads', name: 'lead call' },
  duty: { do: 'duty', prefix: 'O', map: 'duties', name: 'duty' },
};

export const KIND_BY_DO = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [v.do, k]));
export const KIND_BY_PREFIX = Object.fromEntries(Object.entries(KINDS).filter(([, v]) => v.prefix).map(([k, v]) => [v.prefix, k]));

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

export function compareEvents(a, b) {
  if (a.n !== b.n) return a.n - b.n;
  const [wa, sa] = splitId(a.id);
  const [wb, sb] = splitId(b.id);
  if (wa !== wb) return wa < wb ? -1 : 1;
  return sa - sb;
}

export function splitId(id) {
  const i = String(id).lastIndexOf('.');
  return [String(id).slice(0, i), Number(String(id).slice(i + 1))];
}

export function maxNumbers(events) {
  const kindOf = new Map();
  const noOf = new Map();
  for (const e of events) {
    const k = KIND_BY_DO[e.do];
    if (k && e.no != null) {
      kindOf.set(e.id, k);
      noOf.set(e.id, e.no);
    } else if (e.do === 'renumber' && noOf.has(e.target)) noOf.set(e.target, e.no);
  }
  const max = {};
  for (const [id, no] of noOf) {
    const k = kindOf.get(id);
    max[k] = Math.max(max[k] ?? 0, no);
  }
  return max;
}
