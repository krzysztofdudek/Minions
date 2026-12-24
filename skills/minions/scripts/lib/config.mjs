import { OUTPUTS } from './agentlog.mjs';
import { parseEntry } from './agents.mjs';
import { canonTag, tagProblem } from './tags.mjs';
import { OLDER_PRESET_TABLES, OLDER_PRESET_WORDS, RETIRED } from './presets.mjs';
import { outcomesProblem, TESTS_MARK } from './outcomes.mjs';

const PRESETS = {
  fast: { routine: 'none', standard: 'none', critical: 'before' },
  balanced: { routine: 'none', standard: 'checkpoint', critical: 'before' },
  strict: { routine: 'checkpoint', standard: 'before', critical: 'before' },
};

const ORDERS = {
  mode: ['fast', 'balanced', 'strict'],
  review: ['none', 'checkpoint', 'before'],
};

export const FIXED = {
  mode: { def: 'balanced', values: ORDERS.mode },
  'review.routine': { values: ORDERS.review },
  'review.standard': { values: ORDERS.review },
  'review.critical': { values: ORDERS.review },
  'review.clears': { def: false, type: 'bool' },
  target: { def: null },
  product: { def: null, type: 'repo' },
  'land.check': {},
  'probes.container': { def: true, type: 'bool' },
  'land.auto': { def: true, type: 'bool' },
  'land.size': { def: 1048576, type: 'int' },
  'protect.paths': { type: 'globs' },
  'protect.skips': { type: 'markers' },
  'land.join': { def: 'merge', values: ['merge', 'squash', 'ff'] },
  branches: { def: '{name}', type: 'branches' },
  deliver: { def: 'local', values: ['local', 'pr'] },
  'deliver.remote': { def: 'origin' },
  'log.days': { def: 14, type: 'int', min: 1 },
  'sync.timeout': { def: 300, type: 'int' },
  'push.branch': { type: 'branch' },
  'pr.depth': { def: 2, type: 'int' },
  'pr.open': { def: 3, type: 'int' },
  'pr.visit': { def: 30, type: 'int' },
  'pr.visit.max': { def: 240, type: 'int' },
  'pr.status': { def: null },
  'push.ci': { def: null, type: 'command' },
  'merge.by': { def: 'owner', values: ['owner', 'worker'] },
  'checkpoint.cards': { def: null, type: 'int' },
  'checkpoint.lines': { def: null, type: 'int' },
  'checkpoint.look': { def: null, type: 'int' },
  'checkpoint.check': {},
  rounds: { def: 2, type: 'int' },
  attempts: { def: 3, type: 'int' },
  takeovers: { def: 2, type: 'int' },
  'batch.max': { def: 8, type: 'int' },
  wip: { def: 3, type: 'int' },
  stale: { def: 30, type: 'int' },
  'wait.limit': { def: 30, type: 'int' },
  'agent.silent': { def: 60, type: 'int' },
  'lead.silent': { def: 60, type: 'int', min: 1 },
  worktrees: { def: '{repo}.minions/{name}' },
  'dispatch.bring': { def: false, type: 'bool' },
  shell: { def: null },
  'budget.agents.day': { type: 'num' },
  'credit.pause': { def: 30, type: 'int' },
  'remote.pause': { def: 5, type: 'int' },
  'remote.timeout': { def: 60, type: 'int' },
  'engine.gap': { def: 5, type: 'int' },
  'engine.tags': { def: null, type: 'tags' },
  'sift.cmd': { def: null, type: 'command' },
  'sift.timeout': { def: 120, type: 'int', min: 1 },
  'surface.cmd': { def: null, type: 'command' },
  description: { def: null, type: 'path' },
};

const ADDRESS = /[a-z][a-z0-9+.-]*:\/\/|\blocalhost:\d|\b\d{1,3}(?:\.\d{1,3}){3}\b/i;
const KEY = /\b(?:sk|pk|rk|ghp|gho|ghs|xox[abprs])[-_][A-Za-z0-9_-]{8,}|\bbearer\s+[^\s'"$]+|\b(?:api[-_]?key|token|secret|password|passwd)\s*[=:]\s*['"]?[^\s'"$]+|(?:^|[\s'"=:])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}(?=$|[\s'"])/i;

export const REPO_NAME = /^[A-Za-z0-9_.-]+$/;
const BRANCH = /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/;

export const PATTERNS = [
  [/^merge\.by\.[A-Za-z0-9_.-]+$/, { def: 'owner', values: ['owner', 'worker'] }],
  [/^target\.[A-Za-z0-9_.-]+$/, { def: null }],
  [/^deliver\.[A-Za-z0-9_.-]+$/, { values: ['local', 'pr'] }],
  [/^push\.branch\.[A-Za-z0-9_.-]+$/, { type: 'branch' }],
  [/^land\.join\.[A-Za-z0-9_.-]+$/, { values: ['merge', 'squash', 'ff'] }],
  [/^branches\.[A-Za-z0-9_.-]+$/, { type: 'branches' }],
  [/^checks\.[A-Za-z0-9_-]+\.cmd$/, {}],
  [/^checks\.[A-Za-z0-9_-]+\.heavy$/, { def: false, type: 'bool' }],
  [/^checks\.[A-Za-z0-9_-]+\.exclusive$/, { def: false, type: 'bool' }],
  [/^checks\.[A-Za-z0-9_-]+\.queues$/, { def: false, type: 'bool' }],
  [/^checks\.[A-Za-z0-9_-]+\.ci$/, { def: false, type: 'bool' }],
  [/^checks\.[A-Za-z0-9_-]+\.retries$/, { def: 0, type: 'int' }],
  [/^checks\.[A-Za-z0-9_-]+\.timeout$/, { def: 1800, type: 'int' }],
  [/^checks\.[A-Za-z0-9_-]+\.when$/, { type: 'when' }],
  [/^checks\.[A-Za-z0-9_-]+\.outcomes$/, { type: 'outcomes' }],
  [/^checks\.[A-Za-z0-9_-]+\.only$/, { type: 'only' }],
  [/^models\.(worker|reviewer)\.(routine|standard|critical)$/, {}],
  [/^agents\.(worker|reviewer)\.(mechanical|ordinary|hard|hardest)$/, { entry: true }],
  [/^runner\.(worker|reviewer)\.cmd$/, {}],
  [/^runner\.(worker|reviewer)\.output$/, { def: 'text', values: OUTPUTS }],
  [/^runner\.(worker|reviewer)\.timeout$/, { def: 7200, type: 'int' }],
  [/^runner\.(worker|reviewer)\.session$/, { def: 'local', values: ['local', 'remote'] }],
  [/^runner\.(worker|reviewer)\.limit$/, {}],
  [/^runner\.(worker|reviewer)\.stop$/, {}],
];

function whenValue(raw) {
  const t = String(raw).trim().toLowerCase();
  if (t === 'landing' || t === 'release') return t;
  const n = Number(t.replace(/^every\s+/, ''));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

export function whenText(when) {
  if (when === 'landing') return 'before a landing';
  if (when === 'release') return 'before a release';
  return when === 1 ? 'after every landing' : `every ${when} landings`;
}

export function keySpec(key) {
  if (FIXED[key]) return FIXED[key];
  for (const [re, spec] of PATTERNS) if (re.test(key)) return spec;
  return null;
}

// settings the tool no longer has, each with the plain reason it is refused: T3 runners report no usage, so a limit on it would never act
const RETIRED_SETTINGS = new Map([
  ['sync.push', 'sync.push is not a setting any more: the words that share a board are the leave to send it, so each act of a shared board goes to its remote as it is made'],
  ['sync.keep', 'sync.keep is not a setting any more: the record holds only what stands now, so nothing finished waits in it for a number of days'],
  ['intake', 'intake is not a setting any more: no switch decides what enters work; a card that names criteria of an agreed requirement enters Ready as it is filed, and pause holds the whole board'],
  ['budget.tokens.day', 'budget.tokens.day is not a setting any more: T3 runners report no usage, so a daily limit on tokens could never stop an agent'],
  ['budget.usd.day', 'budget.usd.day is not a setting any more: T3 runners report no usage, so a daily limit on spending could never stop an agent'],
  ['runner.worker.usage', 'runner.worker.usage is not a setting any more: T3 runners report no usage, so there is nothing to read it as'],
  ['runner.reviewer.usage', 'runner.reviewer.usage is not a setting any more: T3 runners report no usage, so there is nothing to read it as'],
  ['probes.when', 'probes.when is not a setting any more: a probe proves only its own card, and no probe stands guard after its card is done, so there is nothing left to schedule'],
  ['land.parallel', 'land.parallel is not a setting any more: the commands of a landing run one after another'],
  ['probes.recent', 'probes.recent is not a setting any more: a probe proves only its own card, and no probe stands guard after its card is done, so there is nothing left to sweep'],
  ['land.probes', 'land.probes is not a setting any more: a probe proves only its own card, and no probe stands guard after its card is done, so a landing runs only the probes of its own cards'],
  ['twins.unproven', 'twins.unproven is not a setting any more: a replacement test is always run red before the fix and green after, so no tag can let one in without that run'],
]);

// the settings of an agent that decided one thing for the lead: no such agent is raised, and the session that leads the board decides it
const LEAD_AGENT = /^(?:models|agents|runner)\.lead\./;

function retiredText(key) {
  if (RETIRED_SETTINGS.has(key)) return RETIRED_SETTINGS.get(key);
  if (LEAD_AGENT.test(key)) return `${key} is not a setting any more: no agent is raised to decide one thing for the lead; the session that leads the board decides it, sent each such matter by the watch`;
  return null;
}

export function parseValue(key, raw) {
  const retired = retiredText(key);
  if (retired) return { error: retired };
  const spec = keySpec(key);
  if (!spec) return { error: `there is no setting ${key}` };
  let v = raw;
  if (raw === 'none' && (spec.def === undefined || (spec.def === null && spec.type === 'int')) && !spec.entry && !spec.values?.includes('none')) return { value: null };
  if (spec.entry) {
    const { error } = parseEntry(raw);
    if (error) return { error: `${key} holds a model and options such as provider=<id> effort=<level>: ${error}` };
  } else if (spec.type === 'bool') {
    if (['true', 'yes', 'on', '1'].includes(String(raw).toLowerCase())) v = true;
    else if (['false', 'no', 'off', '0'].includes(String(raw).toLowerCase())) v = false;
    else return { error: `${key} is true or false` };
  } else if (spec.type === 'int' || spec.type === 'num') {
    v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || (spec.type === 'int' && !Number.isInteger(v))) return { error: `${key} is a number` };
    if (spec.min && v < spec.min) return { error: `${key} is ${spec.min} or more` };
    if (spec.max != null && v > spec.max) return { error: `${key} is a number from 0 to ${spec.max}` };
  } else if (spec.type === 'when') {
    v = whenValue(raw);
    if (v == null) return { error: `${key} is landing (before every landing), release (only before a release) or a number N (every N landings)` };
  } else if (spec.type === 'tags') {
    const list = String(raw).split(/[\s,]+/).filter(Boolean);
    if (!list.length || (list.length === 1 && list[0] === 'none')) return { value: null };
    const problem = list.map((t) => tagProblem(t)).find(Boolean);
    if (problem) return { error: `${key}: ${problem}` };
    v = [...new Set(list.map((t) => canonTag(t)))];
  } else if (spec.type === 'globs') {
    const list = String(raw).split(/[\s,]+/).filter(Boolean);
    if (!list.length) return { value: null };
    const bad = list.find((g) => g.startsWith('/') || g.endsWith('/') || g.split('/').includes('..'));
    if (bad) return { error: `${key} lists paths of the repository, from its top folder and with no slash at either end, such as tests/** or .gitlab-ci.yml: ${bad} is not one` };
    v = [...new Set(list)];
  } else if (spec.type === 'path') {
    const p = String(raw).trim();
    if (!p || p === 'none') return { value: null };
    if (p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.endsWith('/') || p.split(/[\\/]/).includes('..') || p.includes('\\')) return { error: `${key} is the path of one file of the repository, from its top folder, with forward slashes and no slash at either end, such as docs/spec.md, or none` };
    v = p;
  } else if (spec.type === 'markers') {
    const list = String(raw).split(/[\s,]+/).filter(Boolean);
    if (!list.length) return { value: null };
    v = [...new Set(list)];
  } else if (spec.type === 'command') {
    if (raw === 'none' || !String(raw).trim()) return { value: null };
    if (ADDRESS.test(raw) || KEY.test(raw)) return { error: `${key} names a command with no address and no key in it: every setting is kept in the record, which goes where the repository goes; let the command read the address and the key from its own environment` };
  } else if (spec.type === 'repo') {
    if (raw === 'none') return { value: null };
    if (!REPO_NAME.test(raw) || raw === 'remote') return { error: `${key} is the name of a repository added with repo add, such as api, or none` };
  } else if (spec.type === 'outcomes') {
    const problem = outcomesProblem(raw);
    if (problem) return { error: `${key} ${problem}` };
    v = String(raw).trim();
  } else if (spec.type === 'only') {
    if (!String(raw).includes(TESTS_MARK)) return { error: `${key} is a command that runs only the tests named to it, with ${TESTS_MARK} where their names go, such as: npx vitest run -t ${TESTS_MARK}` };
  } else if (spec.type === 'branch') {
    if (!BRANCH.test(raw) || /\.\.|\/\/|\/\.|\.lock$|[./]$/.test(raw)) return { error: `${key} is the name of a branch, such as next, or none` };
  } else if (spec.type === 'branches') {
    const filled = String(raw).split('{name}').join('work');
    if (!String(raw).includes('{name}') || !BRANCH.test(filled) || /\.\.|\/\/|\/\.|\.lock$|[./]$/.test(filled)) return { error: `${key} is how the branches the tool makes are named, with {name} where the name of the work goes, such as feature/{name}` };
  } else if (spec.values && !spec.values.includes(raw)) {
    return { error: `${key} is one of ${spec.values.join(', ')}` };
  }
  return { value: v };
}

export class Config {
  constructor(raw, history = []) {
    this.raw = raw;
    this.history = history;
    this.known = { settings: -1, values: new Map(), checks: new Map() };
  }
  // A view of a long board asks for the same few settings hundreds of thousands of times, and matching a name against every pattern each time
  // was half of its cost. Each setting written adds to the history, so what was worked out holds until the history grows.
  kept() {
    if (this.known.settings !== this.history.length) this.known = { settings: this.history.length, values: new Map(), checks: new Map() };
    return this.known;
  }
  get(key) {
    const { values } = this.kept();
    if (!values.has(key)) values.set(key, this.valueOf(key));
    return values.get(key);
  }
  valueOf(key) {
    if (key === 'land.check') return this.landCheck();
    if (/^checks\.[^.]+\.when$/.test(key)) return this.gateWhen(key.slice(7, -5));
    if (key in this.raw) return this.raw[key].value;
    if (/^review\.(routine|standard|critical)$/.test(key)) return PRESETS[this.get('mode')]?.[key.slice(7)] ?? 'none';
    const spec = keySpec(key);
    return spec?.def ?? null;
  }
  has(key) {
    return key in this.raw && this.raw[key].value != null && this.raw[key].value !== '';
  }
  checks() {
    const names = new Set();
    for (const k of Object.keys(this.raw)) {
      const m = k.match(/^checks\.([^.]+)\.cmd$/);
      if (m && this.has(k)) names.add(m[1]);
    }
    return [...names].map((name) => this.check(name));
  }
  check(name) {
    const { checks } = this.kept();
    if (!checks.has(name)) checks.set(name, Object.freeze(this.checkOf(name)));
    return checks.get(name);
  }
  checkOf(name) {
    if (!this.has(`checks.${name}.cmd`)) return null;
    return {
      name,
      cmd: this.get(`checks.${name}.cmd`),
      heavy: !!this.get(`checks.${name}.heavy`),
      exclusive: !!this.get(`checks.${name}.exclusive`),
      queues: !!this.get(`checks.${name}.queues`),
      ci: !!this.get(`checks.${name}.ci`),
      retries: this.get(`checks.${name}.retries`) ?? 0,
      timeout: this.get(`checks.${name}.timeout`) ?? 1800,
      outcomes: this.get(`checks.${name}.outcomes`) ?? null,
      only: this.get(`checks.${name}.only`) ?? null,
    };
  }
  // a board set up before each gate had its own setting: land.check named the check before a landing, the first check when unset, and every other check was left to the release
  oldLandCheck() {
    if ('land.check' in this.raw) return this.raw['land.check'].value ?? null;
    return this.checks()[0]?.name ?? null;
  }
  gateWhen(name) {
    const own = this.raw[`checks.${name}.when`]?.value;
    if (own != null) return own;
    return name === this.oldLandCheck() ? 'landing' : 'release';
  }
  landChecks() {
    return this.checks().filter((c) => this.gateWhen(c.name) === 'landing').map((c) => c.name);
  }
  landCheck() {
    return this.landChecks()[0] ?? null;
  }
  // every gate of the board: each named check
  gates() {
    return this.checks().map((c) => ({ name: c.name, when: this.gateWhen(c.name) }));
  }
  get product() {
    return this.raw.product?.value ?? null;
  }
  // a setting of one repository, by its name; what names no repository is the product's
  ofRepo(key, repo) {
    const name = repo ?? this.product;
    return name ? this.get(`${key}.${name}`) : null;
  }
  mergeByKey(repo) {
    const name = repo ?? this.product;
    return name && (name !== this.product || this.has(`merge.by.${name}`)) ? `merge.by.${name}` : 'merge.by';
  }
  mergeBy(repo) {
    return this.get(this.mergeByKey(repo)) ?? 'owner';
  }
  deliverOf(repo) {
    return this.ofRepo('deliver', repo) ?? this.get('deliver');
  }
  joinOf(repo) {
    return this.ofRepo('land.join', repo) ?? this.get('land.join') ?? 'merge';
  }
  branchesOf(repo) {
    return this.ofRepo('branches', repo) ?? this.get('branches') ?? '{name}';
  }
  pushBranchOf(repo) {
    return this.ofRepo('push.branch', repo) ?? this.get('push.branch');
  }
  deliversAnyPr() {
    return this.get('deliver') === 'pr' || Object.entries(this.raw).some(([k, e]) => /^deliver\.(?!remote$)/.test(k) && e.value === 'pr');
  }
  // his words in the last set make a line his: a line a preset named, one with no words, one with only words from OLDER_PRESET_WORDS, a default presets shipped before (RETIRED) and one an older preset wrote in its own call are replaced
  ownChoice(key) {
    return this.has(key) && !this.raw[key].preset && !!this.raw[key].words && !OLDER_PRESET_WORDS.includes(this.raw[key].words) && !RETIRED.includes(this.raw[key].value) && !this.fromPresetCall(key);
  }
  // an older version wrote its table in its own call, with the owner's words of that call and no mark: the call set the role's runner (command, usage, output, session), then the table's lines, one record after another with the same words. Such a line holds a value of its older table; a set of his with the same words gives a value no table holds, so it stays his. Nothing here reads the clock: a time window would split a long call and take a quick set for part of one
  fromPresetCall(key) {
    const line = this.raw[key];
    const [, role, difficulty] = key.split('.');
    if (!OLDER_PRESET_TABLES[difficulty]?.includes(line.value)) return false;
    const end = this.history.findLastIndex((e) => e.key === key && e.n === line.n);
    const begin = this.history.findLastIndex((e, i) => i < end && e.key === `runner.${role}.cmd`);
    if (end < 0 || begin < 0) return false;
    const call = this.history.slice(begin, end + 1);
    const runnerLines = ['usage', 'output', 'session'].every((k) => call.some((e) => e.key === `runner.${role}.${k}`));
    return runnerLines && call.length === line.n - call[0].n + 1 && call.every((e) => e.words === line.words && !e.preset);
  }
  review(cls) {
    return this.get(`review.${cls}`);
  }
  effective() {
    const old = ['checkpoint.check'].filter((k) => !(k in this.raw));
    const keys = new Set([...Object.keys(FIXED).filter((k) => !old.includes(k)), ...Object.keys(this.raw).filter((k) => !retiredText(k)), ...this.checks().map((c) => `checks.${c.name}.when`)]);
    const out = {};
    for (const k of [...keys].sort()) out[k] = this.get(k);
    return out;
  }
}

export function strictest(reqs) {
  let best = 'none';
  for (const r of reqs) if (ORDERS.review.indexOf(r) > ORDERS.review.indexOf(best)) best = r;
  return best;
}
