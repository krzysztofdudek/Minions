import { spawnSync } from './spawns.mjs';
import { Refusal, cut, plural } from './util.mjs';
import { clockMs } from './clock.mjs';
import { expandTemplates } from './ready.mjs';

const GATES = ['green', 'red', 'pending'];

function refuseNoPr(ctx, batch) {
  const b = ctx.board();
  if (!b.deliversPr(batch.repo ?? null)) throw new Refusal(`this board lands its work itself (deliver ${b.config.deliverOf(batch.repo ?? null)}): there is no pull request to look after`, ctx.cmd(`show B${batch.no}`));
  if (!b.prWaits(batch)) throw new Refusal(`B${batch.no} is ${batch.state}${batch.state === 'reported' ? ' and not green at its reported tip' : ''}: only a batch that waits for its pull request is looked after`, ctx.cmd(`show B${batch.no}`));
}

export function ageText(at, nowMs = clockMs()) {
  const mins = Math.max(0, Math.round((nowMs - Date.parse(at)) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 120) return `${plural(mins, 'minute')} ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${plural(hours, 'hour')} ago` : `${plural(Math.round(hours / 24), 'day')} ago`;
}

export function lookWho(look, nowMs = clockMs()) {
  return `${lookParts(look).who} ${ageText(look.at, nowMs)}`;
}

export function lookParts(look) {
  const remarks = look.remarks.length ? plural(look.remarks.length, 'remark') : 'no remark';
  return { who: look.tool ? 'seen by the tool (pr.status)' : `said by ${look.by}`, at: look.at, rest: `gates ${look.gates} · ${remarks} · ${look.mergeable ? 'can be merged' : 'cannot be merged yet'}` };
}

export function lookText(b, look, nowMs = clockMs()) {
  if (!look) return 'not looked at yet';
  return `${lookWho(look, nowMs)}: ${lookParts(look).rest}`;
}

export function mergeByText(b, repo) {
  return b.config.mergeBy(repo ?? null) === 'worker' ? 'its worker merges it' : 'the owner merges it';
}

export function mergeByKey(b, repo) {
  return b.config.mergeByKey(repo ?? null);
}

export function recordSeen(ctx, batch, { gates, remarks = [], mergeable, note }) {
  refuseNoPr(ctx, batch);
  if (!batch.pr) throw new Refusal(`B${batch.no} has no pull request recorded: open it, then record it first`, ctx.cmd(`pr B${batch.no} <address>`));
  if (!GATES.includes(gates)) throw new Refusal(`--gates is green, red or pending, got ${gates ?? 'nothing'}`, ctx.retry());
  if (!['yes', 'no'].includes(mergeable)) throw new Refusal(`--mergeable is yes or no: does the forge let it be merged now, got ${mergeable ?? 'nothing'}`, ctx.retry());
  const bad = remarks.find((r) => !r || /\s/.test(r));
  if (bad != null) throw new Refusal('a remark is named by its address: one word, no spaces', ctx.retry());
  ctx.append([{ do: 'pr.seen', batch: batch.id, gates, remarks, mergeable: mergeable === 'yes', note: note ?? undefined }]);
  return seenLines(ctx, batch);
}

function seenLines(ctx, batch) {
  const b = ctx.board();
  const x = b.batches.get(batch.id);
  const look = b.lastLook(x);
  const lines = [`B${x.no} ${x.pr.url}: ${lookText(b, look)}`];
  const open = b.unfiledRemarks(x);
  if (open.length) lines.push(`${plural(open.length, 'remark')} not filed yet: ${open.join(' ')}`);
  if (look.mergeable && look.gates === 'green' && !open.length) {
    lines.push(b.ownerMerges(x) ? `it waits for the owner's merge: ${mergeByText(b, x.repo)}` : `${mergeByText(b, x.repo)}: merge it by the forge's own merge, then ${ctx.cmd(`land B${x.no}`)}`);
  }
  return lines;
}

function parseStatus(text) {
  const t = String(text ?? '').trim();
  const tries = [t, ...t.split('\n').reverse().map((l) => l.trim()).filter((l) => l.startsWith('{'))];
  for (const s of tries) {
    try {
      const o = JSON.parse(s);
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch {}
  }
  return null;
}

export function lookPr(ctx, batch, { repoDir } = {}) {
  refuseNoPr(ctx, batch);
  const b = ctx.board();
  const cmd = b.config.get('pr.status');
  if (!cmd) throw new Refusal('the board names no command that answers a pull request\'s state (pr.status): a visit looks with its own means', ctx.cmd('set pr.status "<command>" --words "<the owner\'s exact words>"'));
  if (!batch.pr) throw new Refusal(`B${batch.no} has no pull request recorded yet`, ctx.cmd(`pr B${batch.no} <address>`));
  const dir = repoDir ?? ctx.repoDir(batch.repo ?? null, { quiet: true }) ?? ctx.root;
  const env = { ...process.env, ...ctx.env, MINIONS_PR_URL: batch.pr.url, MINIONS_PR_BRANCH: batch.branch ?? '', MINIONS_PR_BASE: batch.pr.base ?? b.branchOf(batch.repo ?? null) ?? '' };
  const r = spawnSync(expandTemplates(cmd), { cwd: dir, env, shell: b.config.get('shell') || true, encoding: 'utf8', timeout: 120000, windowsHide: true });
  const said = cut(String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0] ?? '', 200);
  const blind = (what) => {
    ctx.append([{ do: 'pr.blind', batch: batch.id, said: what }]);
    return new Refusal(`pr.status ${what} on ${batch.pr.url}; no look is recorded, and visits look after it every pr.visit minutes until pr.status answers`, 'do: ask the owner to look at the command in pr.status');
  };
  if (r.status !== 0) throw blind(`ended with ${r.status ?? 'no exit code'}${said ? `: ${said}` : ''}`);
  const o = parseStatus(r.stdout);
  const gates = o?.gates;
  const remarks = Array.isArray(o?.remarks) ? o.remarks.map(String) : null;
  if (!o || !GATES.includes(gates) || !remarks || typeof o.mergeable !== 'boolean') {
    throw blind('answered something the tool does not read: it prints one JSON object {"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}');
  }
  ctx.append([{ do: 'pr.seen', batch: batch.id, gates, remarks, mergeable: o.mergeable, tool: true }]);
  return seenLines(ctx, batch);
}

export function wakePr(ctx, batch, why) {
  refuseNoPr(ctx, batch);
  ctx.append([{ do: 'pr.wake', batch: batch.id, why: why ?? undefined }]);
  return [`B${batch.no} woken${why ? `: ${why}` : ''}: ${ctx.board().engine.on ? 'the engine looks at its pull request at its next round' : 'the engine is off: a session looks after it'}`];
}

function lastVisit(b, batch) {
  return [...b.agents.values()].filter((a) => a.ref === batch.id && a.role === 'visit').sort((x, y) => x.n - y.n).pop() ?? null;
}

function older(at, mins, nowMs) {
  return !at || nowMs - Date.parse(at) >= mins * 60000;
}

function toolLook(batch) {
  return [...batch.looks].reverse().find((l) => l.tool) ?? null;
}

export function blindSince(b, batch) {
  if (!b.config.get('pr.status') || !batch.blind) return null;
  const seen = toolLook(batch);
  return !seen || batch.blind.n > seen.n ? batch.blind : null;
}

export function blindText(blind, nowMs = clockMs()) {
  return `the tool cannot look: pr.status ${blind.said} (first ${ageText(blind.since, nowMs)}, last ${ageText(blind.at, nowMs)}); visits look after it every pr.visit minutes until it answers`;
}

export function lookDue(b, batch, nowMs = clockMs()) {
  if (!b.config.get('pr.status') || !batch.pr || !b.prWaits(batch)) return false;
  const seen = toolLook(batch);
  const tried = [seen, blindSince(b, batch)].filter(Boolean).sort((x, y) => x.n - y.n).pop();
  const wake = batch.wakes[batch.wakes.length - 1];
  if (!tried) return true;
  if (wake && wake.n > tried.n) return true;
  return older(tried.at, b.config.get('pr.visit'), nowMs);
}

function sameLook(x, y) {
  return x.gates === y.gates && x.mergeable === y.mergeable && [...x.remarks].sort().join(' ') === [...y.remarks].sort().join(' ');
}

export function waitsOnPerson(b, batch) {
  if (!batch.pr || (b.config.get('pr.status') && !blindSince(b, batch)) || b.joinedUnreported(batch).length) return null;
  const report = batch.reports[batch.reports.length - 1]?.n ?? 0;
  const looks = batch.looks.filter((l) => l.n > report);
  const look = looks[looks.length - 1];
  if (!look || look.gates === 'red' || look.mergeable || look.remarks.some((u) => !b.remarkFiled(u))) return null;
  let same = 0;
  for (let i = looks.length - 2; i >= 0 && sameLook(looks[i], look); i--) same++;
  return { look, same };
}

export function visitPeriod(b, batch) {
  const base = b.config.get('pr.visit');
  const w = waitsOnPerson(b, batch);
  if (!w || !w.same) return base;
  return Math.max(base, Math.min(base * 2 ** w.same, b.config.get('pr.visit.max')));
}

function lookWhy(b, batch, seen) {
  if (seen.gates === 'red') return 'a gate is red';
  if (seen.remarks.some((u) => !b.remarkFiled(u))) return 'a remark is not filed yet';
  if (seen.mergeable && seen.gates === 'green' && !b.ownerMerges(batch) && !b.standsOn(batch) && !b.batchHold(batch)) return 'it can be merged';
  return null;
}

// a status the last visit met brings no agent while every look since finds it the same: a change of it, or his answer to the question of this pull request, does
function standsAsMet(b, batch, last) {
  if (!last) return false;
  const met = [...batch.looks].reverse().find((l) => l.tool && l.n < last.n);
  const since = batch.looks.filter((l) => l.tool && l.n > last.n);
  if (!met || !since.length || !since.every((l) => sameLook(met, l))) return false;
  return ![...b.questions.values()].some((q) => q.remark?.batch === batch.id && q.answer && q.answer.n > last.n);
}

// a pull request its last visit left as it found it, with a red gate, a remark or a merge still to do: no visit comes, so it waits by name for whoever leads the board
export function leftAsMet(b, batch) {
  if (!b.config.get('pr.status') || !batch.pr || blindSince(b, batch) || !b.prWaits(batch)) return null;
  const last = lastVisit(b, batch);
  const seen = toolLook(batch);
  if (!last || !seen || !standsAsMet(b, batch, last)) return null;
  const why = lookWhy(b, batch, seen);
  return why ? { why, since: last.at, seen } : null;
}

// without pr.status a pull request is visited by the clock once only: after its first visit or look, a card joining it or a wake brings the next
function clockEnded(b, batch) {
  return !!batch.pr && !b.config.get('pr.status') && !!(lastVisit(b, batch) || b.lastLook(batch));
}

export function clockSilent(b, batch, nowMs = clockMs()) {
  return clockEnded(b, batch) && visitWhy(b, batch, nowMs) === null;
}

export function visitWhy(b, batch, nowMs = clockMs()) {
  if (!b.prWaits(batch)) return null;
  const last = lastVisit(b, batch);
  const sinceN = last?.n ?? 0;
  const joined = b.joinedUnreported(batch);
  if (joined.length && batch.joined.some((j) => j.n > sinceN)) return `card${joined.length > 1 ? 's' : ''} ${b.cardsOf(joined).map((c) => c.no).join(' ')} joined it`;
  if (batch.wakes.some((w) => w.n > sinceN)) return 'a platform woke it';
  const status = b.config.get('pr.status') && !blindSince(b, batch) && batch.pr;
  // a blind pr.status keeps the period its blindText promises
  if (clockEnded(b, batch) || (last && !status && !older(last.at, visitPeriod(b, batch), nowMs))) return null;
  if (!batch.pr) return 'its pull request is not open yet';
  if (joined.length) return `card${joined.length > 1 ? 's' : ''} ${b.cardsOf(joined).map((c) => c.no).join(' ')} joined it`;
  const look = b.lastLook(batch);
  if (status) {
    const seen = toolLook(batch);
    if (!seen || seen.n < sinceN) return null;
    if (standsAsMet(b, batch, last)) return null;
    return lookWhy(b, batch, seen);
  }
  if (b.mergeWaitsOnOwner(batch)) return null;
  return look ? `the last look was ${ageText(look.at, nowMs)}` : 'nobody has looked at it yet';
}
