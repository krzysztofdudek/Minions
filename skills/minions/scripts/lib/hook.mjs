import fs from 'node:fs';
import { locateRoot, isRecord } from './root.mjs';
import { digest, consoleRules, openTagRules } from './views.mjs';
import { Ctx } from './context.mjs';
import { awaitsFirstSync } from './store.mjs';
import { parseArgs } from './args.mjs';
import { kindsTable } from './kinds.mjs';
import { stopIntents } from './live.mjs';

const ENVELOPES = {
  claude: (t) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: t } }),
  codex: (t) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: t } }),
  copilot: (t) => ({ additionalContext: t }),
  cursor: (t) => ({ additional_context: t }),
  antigravity: (t) => ({ injectSteps: [{ systemMessage: { systemMessage: t } }] }),
};

const NOTHING = { antigravity: '{}\n' };

function workspaceOf(platform, input, cwd) {
  if (platform === 'antigravity') return input.cwd || input.workspacePaths?.[0] || null;
  return input.cwd ?? input.workspace_roots?.[0] ?? cwd;
}

const LIMIT = 6000;

export const OUTSIDE_PART = 'A session that is not the console';

const BRIEF_ONLY = 'If you were raised with a worker, reviewer or lead brief, follow only that brief.';

function callerName(ctx) {
  const named = String(ctx.env.MINIONS_BY ?? '').replace(/\s+/g, ' ').trim();
  return named || ctx.batchHere()?.worker;
}

export function isConsole(ctx) {
  const name = callerName(ctx);
  return !name || ['lead', 'console', 'owner'].includes(name);
}

function callerLine(ctx, b) {
  if (isConsole(ctx)) return `You are this board's console: you shape it with the owner and, when the engine is off, you may drive it. ${BRIEF_ONLY}`;
  const name = callerName(ctx);
  const crew = [...b.batches.values()].some((x) => !x.here && x.workers.includes(name)) || [...b.reviews.values()].some((r) => r.reviewer === name);
  if (crew) return `You are not this board's console: you work on it as ${name}. Follow only your brief.`;
  return `You are not this board's console: this session is ${name}. Before you touch the board, read the part "${OUTSIDE_PART}" of the minions skill (docs/guide.md has it too). The moves below are the console's: make none of them. ${BRIEF_ONLY}`;
}

export function sessionContext(ctx) {
  const b = ctx.board();
  const lines = [];
  lines.push(
    `Minions board at ${ctx.root}. This is the state from the record, not a summary: act on it.`,
    callerLine(ctx, b),
    `Goal: ${b.goal ?? ''}`,
  );
  const series = [...b.series.values()].filter((s) => s.declared && !b.tagInClosedBranch(s.tag));
  if (series.length) lines.push(`Tags: ${series.map((s) => { const p = b.seriesProgress(s.tag); return `${s.tag} ${p.done}/${p.total}`; }).join(' · ')}`);
  const d = digest(ctx, { withRules: false });
  const { boundaries, rules } = consoleRules(b);
  const tags = openTagRules(b).map(({ tag, count }) => `- tag ${tag}: ${count === 1 ? '1 rule' : `${count} rules`} (${ctx.m} rules tag:${tag})`);
  const section = (title, list, kept, more = `${ctx.m} list decisions`) => {
    if (!list.length) return [];
    const left = list.length - kept;
    return [title, ...list.slice(0, kept), ...(left ? [`… ${left} more: ${more}`] : [])];
  };
  const kinds = isConsole(ctx) ? kindsTable() : [];
  const text = (kept) => [
    ...lines,
    ...section('Boundaries:', boundaries, kept.boundaries),
    ...d.lines.slice(d.lines.findIndex((l) => l.startsWith('cards:'))),
    ...section('rules for you:', rules, kept.rules),
    ...section('rules on open tags:', tags, kept.tags, `${ctx.m} list tags`),
    ...kinds,
    ...(isConsole(ctx) ? [`Stopping the board's agents: ${stopIntents()}.`] : []),
    'Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal, the intake or a protection without the owner\'s words.',
    `The tool: ${ctx.m}`,
  ].join('\n');
  const kept = { boundaries: boundaries.length, rules: rules.length, tags: tags.length };
  const fits = () => text(kept).length <= LIMIT;
  while (!fits() && kept.tags) kept.tags--;
  while (!fits() && kept.rules) kept.rules--;
  while (!fits() && kept.boundaries) kept.boundaries--;
  const out = text(kept);
  return out.length > LIMIT ? out.slice(0, LIMIT - 1) + '…' : out;
}

export async function cmdHook(ctx) {
  ctx.quiet = true;
  ctx.exitCode = 0;
  const a = ctx.args;
  const platform = a.get('platform') ?? 'claude';
  let out = NOTHING[platform] ?? '';
  try {
    const env = ENVELOPES[platform];
    if (a.pos[0] !== 'session-start' || !env) return;
    let input = {};
    try {
      input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    } catch {}
    const cwd = workspaceOf(platform, input, ctx.cwd);
    if (!cwd) return;
    const found = locateRoot({ cwd, env: {}, flagRoot: null });
    if (!found || !isRecord(found.root)) return;
    const hctx = new Ctx({ args: parseArgs([]), cwd, env: ctx.env, stdin: () => '', command: 'hook' });
    hctx.root = found.root;
    const text = awaitsFirstSync(found.root) ? `Minions board at ${found.root}. This clone has not synced its record yet: run ${hctx.m} sync, then ${hctx.m} next.` : sessionContext(hctx);
    out = JSON.stringify(env(text)) + '\n';
  } catch {
  } finally {
    if (out) process.stdout.write(out);
  }
}
