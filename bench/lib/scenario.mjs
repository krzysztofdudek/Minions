export const DEFAULTS = {
  seed: 7,
  tasks: 188,
  packages: 56,
  rework: 0.3,
  judgement: 0.2,
  routine: 0.2,
  critical: 0.1,
  wip: 3,
};

export const PACKETS = {
  design: { min: 8, max: 10, weight: 0.45, jarlKind: 'gap', minionsKind: 'task', label: 'design' },
  review: { min: 6, max: 8, weight: 0.35, jarlKind: 'bug', minionsKind: 'defect', label: 'review' },
  usability: { min: 20, max: 28, weight: 0.2, jarlKind: 'bug', minionsKind: 'defect', label: 'usability test' },
};

const VERBS = ['Show', 'Keep', 'Sort', 'Group', 'Hide', 'Save', 'Mark', 'Rename', 'Filter', 'Export', 'Undo', 'Pin', 'Count', 'Warn about', 'Explain', 'Highlight', 'Fold', 'Repeat', 'Share', 'Restore'];
const THINGS = ['the trip list', 'the draft plan', 'a shared note', 'the weekly view', 'the price label', 'the search box', 'the photo strip', 'the packing list', 'the route card', 'the budget line', 'the reminder', 'the guest list', 'the map pin', 'the empty state', 'the settings page', 'the offline banner', 'the day planner', 'the ticket stub', 'the meal list', 'the weather card'];
const WHEN = ['after a reload', 'on a narrow screen', 'for a new user', 'when the list is empty', 'in the dark theme', 'by date', 'with the keyboard', 'while offline', 'after an undo', 'in a long trip', 'with two travellers', 'at midnight'];
const REASONS = {
  design: 'the design asks for it',
  review: 'the review of the last change found it',
  usability: 'a person in the usability test stumbled here',
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];
const between = (r, min, max) => min + Math.floor(r() * (max - min + 1));

function chooseType(r) {
  let x = r();
  for (const [name, p] of Object.entries(PACKETS)) {
    if (x < p.weight) return name;
    x -= p.weight;
  }
  return 'design';
}

function apportion(total, sizes) {
  const sum = sizes.reduce((s, x) => s + x, 0);
  const exact = sizes.map((s) => (s * total) / sum);
  const out = exact.map((x, i) => Math.min(sizes[i], Math.max(1, Math.floor(x))));
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length * 4; k++) {
    const i = order[k % order.length][1];
    if (out[i] < sizes[i]) {
      out[i]++;
      left--;
    }
  }
  return out;
}

export function makeScenario(options = {}) {
  const p = { ...DEFAULTS, ...options };
  if (p.packages > p.tasks) throw new Error('more packages than tasks');
  const r = rng(p.seed);
  const packets = [];
  let filed = 0;
  while (filed < p.tasks) {
    const type = chooseType(r);
    const size = Math.min(between(r, PACKETS[type].min, PACKETS[type].max), p.tasks - filed);
    packets.push({ no: packets.length + 1, type, size, tasks: [], packages: [] });
    filed += size;
  }
  const counts = apportion(p.packages, packets.map((x) => x.size));
  const tasks = [];
  const packages = [];
  packets.forEach((packet, pi) => {
    const n = counts[pi];
    const base = Math.floor(packet.size / n);
    let extra = packet.size % n;
    for (let k = 0; k < n; k++) {
      const size = base + (extra-- > 0 ? 1 : 0);
      const pkg = { no: packages.length + 1, packet: packet.no, tasks: [] };
      for (let j = 0; j < size; j++) {
        const id = tasks.length + 1;
        const thing = pick(r, THINGS);
        const when = pick(r, WHEN);
        const roll = r();
        const cls = roll < p.routine ? 'routine' : roll < p.routine + p.critical ? 'critical' : 'standard';
        const task = {
          id,
          package: pkg.no,
          packet: packet.no,
          type: packet.type,
          title: `${pick(r, VERBS)} ${thing} ${when}`,
          why: `${REASONS[packet.type]} (${PACKETS[packet.type].label} ${packet.no})`,
          test: `a test shows ${thing} ${when}`,
          judgement: r() < p.judgement ? `the wording of ${thing} reads clearly to a traveller` : null,
          cls,
          file: `src/p${pkg.no}/t${id}.txt`,
        };
        tasks.push(task);
        pkg.tasks.push(task);
        packet.tasks.push(task);
      }
      pkg.cls = pkg.tasks.some((t) => t.cls === 'critical') ? 'critical' : pkg.tasks.some((t) => t.cls === 'standard') ? 'standard' : 'routine';
      pkg.judgement = pkg.tasks.some((t) => t.judgement);
      packages.push(pkg);
      packet.packages.push(pkg);
    }
  });
  const reworkCount = Math.round(p.rework * packages.length);
  const order = packages.map((x) => [r(), x.no]).sort((a, b) => a[0] - b[0]).slice(0, reworkCount).map((x) => x[1]);
  for (const pkg of packages) pkg.rework = order.includes(pkg.no);
  const mid = Math.floor(packages.length / 2);
  const middle = [...packages].filter((x) => x.tasks.length === 3 || x.tasks.length === 4).sort((a, b) => Math.abs(a.no - mid) - Math.abs(b.no - mid) || a.no - b.no)[0] ?? packages[mid];
  return { params: p, packets, packages, tasks, middle: middle.no };
}

export function describe(s) {
  const by = (f) => s.tasks.reduce((m, t) => ((m[f(t)] = (m[f(t)] ?? 0) + 1), m), {});
  return {
    packets: s.packets.length,
    packetsByType: s.packets.reduce((m, x) => ((m[x.type] = (m[x.type] ?? 0) + 1), m), {}),
    tasks: s.tasks.length,
    packages: s.packages.length,
    tasksPerPackage: { min: Math.min(...s.packages.map((x) => x.tasks.length)), max: Math.max(...s.packages.map((x) => x.tasks.length)) },
    tasksByClass: by((t) => t.cls),
    tasksWithJudgement: s.tasks.filter((t) => t.judgement).length,
    packagesByClass: s.packages.reduce((m, x) => ((m[x.cls] = (m[x.cls] ?? 0) + 1), m), {}),
    reworkPackages: s.packages.filter((x) => x.rework).map((x) => x.no),
    middlePackage: s.middle,
  };
}
