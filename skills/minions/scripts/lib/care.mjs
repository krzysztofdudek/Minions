import { spawnSync } from 'node:child_process';
import { Refusal, cut, plural } from './util.mjs';

export const GATES = ['green', 'red', 'pending'];

function refuseNoPr(ctx, batch) {
  const b = ctx.board();
  if (!b.deliversPr()) throw new Refusal('this board lands its work itself (deliver local): there is no pull request to look after', ctx.cmd(`show B${batch.no}`));
  if (!b.prWaits(batch)) throw new Refusal(`B${batch.no} is ${batch.state}${batch.state === 'reported' ? ' and not green at its reported tip' : ''}: only a batch that waits for its pull request is looked after`, ctx.cmd(`show B${batch.no}`));
}

export function ageText(at, nowMs = Date.now()) {
  const mins = Math.max(0, Math.round((nowMs - Date.parse(at)) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 120) return `${plural(mins, 'minute')} ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${plural(hours, 'hour')} ago` : `${plural(Math.round(hours / 24), 'day')} ago`;
}

export function lookWho(look, nowMs = Date.now()) {
  return `${look.tool ? 'seen by the tool (pr.status)' : `said by ${look.by}`} ${ageText(look.at, nowMs)}`;
}

export function lookText(b, look, nowMs = Date.now()) {
  if (!look) return 'not looked at yet';
  const remarks = look.remarks.length ? plural(look.remarks.length, 'remark') : 'no remark';
  return `${lookWho(look, nowMs)}: gates ${look.gates} · ${remarks} · ${look.mergeable ? 'can be merged' : 'cannot be merged yet'}`;
}

export function mergeByText(b, repo) {
  return b.config.mergeBy(repo ?? null) === 'worker' ? 'its worker merges it' : 'the owner merges it';
}

export function mergeByKey(repo) {
  return repo ? `merge.by.${repo}` : 'merge.by';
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
  const r = spawnSync(cmd, { cwd: dir, env, shell: b.config.get('shell') || true, encoding: 'utf8', timeout: 120000, windowsHide: true });
  const said = cut(String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0] ?? '', 200);
  if (r.status !== 0) throw new Refusal(`pr.status ended with ${r.status ?? 'no exit code'} on ${batch.pr.url}${said ? `: ${said}` : ''}; nothing is recorded`, 'do: ask the owner to look at the command in pr.status');
  const o = parseStatus(r.stdout);
  const gates = o?.gates;
  const remarks = Array.isArray(o?.remarks) ? o.remarks.map(String) : null;
  if (!o || !GATES.includes(gates) || !remarks || typeof o.mergeable !== 'boolean') {
    throw new Refusal(`pr.status answered something the tool does not read on ${batch.pr.url}: it prints one JSON object {"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}; nothing is recorded`, 'do: ask the owner to look at the command in pr.status');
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

export function lookDue(b, batch, nowMs = Date.now()) {
  if (!b.config.get('pr.status') || !batch.pr || !b.prWaits(batch)) return false;
  const look = [...batch.looks].reverse().find((l) => l.tool);
  const wake = batch.wakes[batch.wakes.length - 1];
  if (!look) return true;
  if (wake && wake.n > look.n) return true;
  return older(look.at, b.config.get('pr.visit'), nowMs);
}

export function visitWhy(b, batch, nowMs = Date.now()) {
  if (!b.prWaits(batch)) return null;
  const last = lastVisit(b, batch);
  const sinceN = last?.n ?? 0;
  const joined = b.joinedUnreported(batch);
  if (joined.length && batch.joined.some((j) => j.n > sinceN)) return `card${joined.length > 1 ? 's' : ''} ${b.cardsOf(joined).map((c) => c.no).join(' ')} joined it`;
  if (batch.wakes.some((w) => w.n > sinceN)) return 'a platform woke it';
  if (last && !older(last.at, b.config.get('pr.visit'), nowMs)) return null;
  if (!batch.pr) return 'its pull request is not open yet';
  if (joined.length) return `card${joined.length > 1 ? 's' : ''} ${b.cardsOf(joined).map((c) => c.no).join(' ')} joined it`;
  const look = b.lastLook(batch);
  if (b.config.get('pr.status')) {
    const seen = [...batch.looks].reverse().find((l) => l.tool);
    if (!seen || seen.n < sinceN) return null;
    if (seen.gates === 'red') return 'a gate is red';
    if (seen.remarks.some((u) => !b.remarkFiled(u))) return 'a remark is not filed yet';
    if (seen.mergeable && seen.gates === 'green' && !b.ownerMerges(batch) && !b.standsOn(batch)) return 'it can be merged';
    return null;
  }
  if (b.mergeWaitsOnOwner(batch)) return null;
  return look ? `the last look was ${ageText(look.at, nowMs)}` : 'nobody has looked at it yet';
}
