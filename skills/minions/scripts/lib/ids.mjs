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
  pruning: { do: 'prune', prefix: 'X', map: 'prunings', name: 'pruning' },
  change: { do: 'change', prefix: 'C', map: 'changes', name: 'change' },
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
  const bare = kindAlias(t);
  const shown = /^[A-Za-z]/.test(t) ? kindAlias(t.slice(1)) : null;
  if (shown && shown.letter === t[0].toUpperCase()) return { kind: shown.kind, no: shown.no, alias: true, ...(bare && bare.kind === shown.kind ? { alt: bare.no } : {}) };
  if (bare) return { kind: bare.kind, no: bare.no, alias: true };
  return null;
}

const ALIAS_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+$/i;
const KIND_ALIAS_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-([a-z])\d+$/i;

function kindAlias(t) {
  const m = t.match(KIND_ALIAS_RE);
  const kind = m ? KIND_BY_PREFIX[m[1].toUpperCase()] : null;
  return kind ? { kind, no: t.toLowerCase(), letter: m[1].toUpperCase() } : null;
}

export function aliasStem(prefix, kind) {
  return `${prefix}-${KINDS[kind].prefix.toLowerCase()}`;
}

export function aliasPrefix(machine) {
  const slug = String(machine ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return /^[a-z]/.test(slug) ? slug : `m${slug ? '-' + slug : ''}`;
}

export const LABEL_BLOCK = 1000;

export function labelBlock(events, writer, machine) {
  const prefix = aliasPrefix(machine);
  const order = [];
  for (const e of events) {
    if (e.do !== 'clone' || !e.machine || aliasPrefix(e.machine) !== prefix) continue;
    const w = splitId(e.id)[0];
    if (!order.includes(w)) order.push(w);
  }
  const k = order.indexOf(writer);
  return k < 0 ? order.length : k;
}

export function aliasSeq(alias, stem) {
  return typeof alias === 'string' && alias.startsWith(stem) && /^\d+$/.test(alias.slice(stem.length)) ? Number(alias.slice(stem.length)) : 0;
}

export function compareNos(a, b) {
  const [x, y] = [a.no, b.no];
  const nx = typeof x === 'number';
  const ny = typeof y === 'number';
  if (nx && ny) return x - y;
  if (nx !== ny) return nx ? -1 : 1;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
}

export const newNumbering = () => ({ init: null, shared: false, numberer: null, pending: null });

export function keepNumbering(k, e) {
  if (e.do === 'init') {
    k.init = e;
    k.shared = e.mode === 'shared';
    k.numberer = { writer: splitId(e.id)[0], machine: e.machine ?? null };
    k.pending = null;
  } else if (!k.numberer) return;
  else if (e.do === 'share') k.shared = true;
  else if (e.do === 'engine' && e.machine) {
    const writer = splitId(e.id)[0];
    if (writer === k.numberer.writer) {
      k.numberer = { writer, machine: e.machine };
      k.pending = null;
    } else k.pending = { writer, machine: e.machine, engine: e.id };
  } else if (e.do === 'numbers.take' && ['owner', 'lead', 'console'].includes(e.by)) {
    k.numberer = { writer: splitId(e.id)[0], machine: e.machine ?? null };
    k.pending = null;
  } else if (e.do === 'numbers.hand' && k.pending && e.engine === k.pending.engine && splitId(e.id)[0] === k.numberer.writer) {
    k.numberer = { writer: k.pending.writer, machine: k.pending.machine };
    k.pending = null;
  }
}

export const numberingOf = (k) => (k.init && k.shared ? { ...k.numberer, pending: k.pending } : null);

export function numberingWriter(events) {
  const k = newNumbering();
  for (const e of events) keepNumbering(k, e);
  return numberingOf(k);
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
