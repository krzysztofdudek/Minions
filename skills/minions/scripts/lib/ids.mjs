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
  if (ALIAS_RE.test(t)) return { kind: 'card', no: t.toLowerCase(), alias: true };
  m = t.match(/^([A-Za-z])(\d+)$/);
  if (m && KIND_BY_PREFIX[m[1].toUpperCase()]) return { kind: KIND_BY_PREFIX[m[1].toUpperCase()], no: Number(m[2]) };
  return null;
}

const ALIAS_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+$/i;

export function aliasPrefix(machine) {
  const slug = String(machine ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return /^[a-z]/.test(slug) ? slug : `m${slug ? '-' + slug : ''}`;
}

export function aliasSeq(alias, prefix) {
  return typeof alias === 'string' && alias.startsWith(prefix + '-') && /^\d+$/.test(alias.slice(prefix.length + 1)) ? Number(alias.slice(prefix.length + 1)) : 0;
}

export function compareNos(a, b) {
  const [x, y] = [a.no, b.no];
  const nx = typeof x === 'number';
  const ny = typeof y === 'number';
  if (nx && ny) return x - y;
  if (nx !== ny) return nx ? -1 : 1;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
}

export function numberingWriter(events) {
  let init = null;
  let numberer = null;
  let pending = null;
  for (const e of events) {
    if (e.do === 'init') {
      init = e;
      numberer = { writer: splitId(e.id)[0], machine: e.machine ?? null };
      pending = null;
    } else if (!numberer) continue;
    else if (e.do === 'engine' && e.machine) {
      const writer = splitId(e.id)[0];
      if (writer === numberer.writer) {
        numberer = { writer, machine: e.machine };
        pending = null;
      } else pending = { writer, machine: e.machine, engine: e.id };
    } else if (e.do === 'numbers.take' && e.by === 'owner') {
      numberer = { writer: splitId(e.id)[0], machine: e.machine ?? null };
      pending = null;
    } else if (e.do === 'numbers.hand' && pending && e.engine === pending.engine && splitId(e.id)[0] === numberer.writer) {
      numberer = { writer: pending.writer, machine: pending.machine };
      pending = null;
    }
  }
  if (!init || init.mode !== 'shared') return null;
  return { ...numberer, pending };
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
  const max = {};
  const seen = (k, no) => {
    if (k && typeof no === 'number') max[k] = Math.max(max[k] ?? 0, no);
  };
  for (const e of events) {
    const k = KIND_BY_DO[e.do];
    if (k) {
      kindOf.set(e.id, k);
      seen(k, e.no);
    } else if (e.do === 'renumber' || e.do === 'number') seen(kindOf.get(e.target), e.no);
  }
  return max;
}
