import { readJson, writeJson } from './util.mjs';
import { clockMs, clockNow } from './clock.mjs';

const file = (ctx) => ctx.local('engine.round.json');
const longest = (ctx) => ctx.board().config.get('engine.gap') * 60 * 1000;

export function beginRound(ctx, nowMs = clockMs()) {
  const r = readJson(file(ctx), null);
  const most = longest(ctx);
  const gap = most && r && nowMs - Date.parse(r.at) > most ? { from: r.at, to: new Date(nowMs).toISOString() } : r?.gap ?? null;
  writeJson(file(ctx), { at: new Date(nowMs).toISOString(), busy: process.pid, gap });
}

// busy: a landing still runs beside the engine's rounds
export function endRound(ctx, busy = false) {
  const r = readJson(file(ctx), null);
  writeJson(file(ctx), { at: clockNow().toISOString(), busy: busy ? process.pid : null, gap: r?.gap ?? null });
}

// what ends soon after the engine is back was cut by the same sleep or outage
export function gapEndedAcross(ctx, endMs) {
  const gap = readJson(file(ctx), null)?.gap;
  if (!gap) return null;
  return endMs >= Date.parse(gap.from) && endMs <= Date.parse(gap.to) + longest(ctx) ? gap : null;
}

export function gapDuring(ctx, startMs, endMs) {
  const r = readJson(file(ctx), null);
  const most = longest(ctx);
  if (!r || !most) return false;
  if (r.gap && Date.parse(r.gap.from) < endMs && Date.parse(r.gap.to) > startMs) return true;
  // the check can end before the engine's first round after the sleep has written the gap down
  return ctx.board().engine.on && !r.busy && Date.parse(r.at) >= startMs - most && endMs - Date.parse(r.at) > most;
}
