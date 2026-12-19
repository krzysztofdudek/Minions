import fs from 'node:fs';
import { spawn } from './spawns.mjs';
import { locateRoot, isRecord } from './root.mjs';
import { digest, consoleRules, openTagRules } from './views.mjs';
import { Ctx, SCRIPT } from './context.mjs';
import { awaitsFirstSync } from './store.mjs';
import { parseArgs } from './args.mjs';
import { kindsTable } from './kinds.mjs';
import { stopIntents } from './live.mjs';
import { realMs } from './clock.mjs';
import { pageKey, recordMark, codeStamp, readPage, upToDate, keepPage, staleNote, building, takeBuild } from './startpage.mjs';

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

const BRIEF_ONLY = 'If you were raised with a worker or reviewer brief, follow only that brief.';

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

// the platform waits for the session start; the page is printed by two seconds after the process began
const READY_BY_MS = 1500;
const POLL_MS = 20;
// a record this small folds in a fraction of a second, so its page is made in the session start itself
const INLINE_BYTES = 1 << 20;

function hookCtx(root, cwd, env) {
  const hctx = new Ctx({ args: parseArgs([]), cwd, env, stdin: () => '', command: 'hook' });
  hctx.root = root;
  return hctx;
}

function pageText(hctx) {
  return awaitsFirstSync(hctx.root) ? `Minions board at ${hctx.root}. This clone has not synced its record yet: run ${hctx.m} sync, then ${hctx.m} next.` : sessionContext(hctx);
}

function startBuild(root, cwd, env, key) {
  const child = spawn(process.execPath, [SCRIPT, '_start-page', key, root], { cwd, env, detached: true, stdio: 'ignore', windowsHide: true });
  const ended = { done: false };
  child.on('error', () => (ended.done = true));
  child.on('exit', () => (ended.done = true));
  child.unref();
  return ended;
}

async function startPage(root, cwd, env) {
  const key = pageKey(env, cwd);
  const code = codeStamp();
  const mark = recordMark(root);
  if (mark.reduce((sum, m) => sum + m.size, 0) < INLINE_BYTES) return pageText(hookCtx(root, cwd, env));
  const kept = readPage(root, key);
  if (upToDate(kept, mark, code)) return kept.text;
  const own = building(root, key) ? null : startBuild(root, cwd, env, key);
  const end = realMs() + READY_BY_MS - process.uptime() * 1000;
  for (;;) {
    const ended = own?.done;
    const page = readPage(root, key);
    if (upToDate(page, mark, code)) return page.text;
    if (ended || realMs() >= end) break;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  const last = readPage(root, key) ?? kept;
  const tool = hookCtx(root, cwd, env).m;
  if (last) return `${staleNote(root, last, code, tool)}\n${last.text}`;
  return `Minions board at ${root}. Its page was not ready in time and is being made for the next start: ${tool} next prints the board as it stands now.`;
}

// the process the session start leaves behind to make the page: it ends once the page is kept
export async function startPageMain([key, root]) {
  if (!key || !root) return 2;
  const release = takeBuild(root, key);
  if (!release) return 0;
  try {
    const mark = recordMark(root);
    const code = codeStamp();
    keepPage(root, key, { text: pageText(hookCtx(root, process.cwd(), process.env)), mark, code });
  } catch {
  } finally {
    release();
  }
  return 0;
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
    out = JSON.stringify(env(await startPage(found.root, cwd, ctx.env))) + '\n';
  } catch {
  } finally {
    if (out) process.stdout.write(out);
  }
}
