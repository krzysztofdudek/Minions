import fs from 'node:fs';
import path from 'node:path';
import { spawn } from './spawns.mjs';
import { locateRoot, isRecord } from './root.mjs';
import { digest, consoleRules, openTagRules, movesText, movesEntryLines } from './views.mjs';
import { tagProgressText } from './tags.mjs';
import { groupMoves } from './moves.mjs';
import { Ctx, SCRIPT } from './context.mjs';
import { awaitsFirstSync, localDir } from './store.mjs';
import { markOf, sizeOf } from './record/door.mjs';
import { BACKGROUND } from './sync.mjs';
import { parseArgs } from './args.mjs';
import { stopIntents } from './live.mjs';
import { realMs } from './clock.mjs';
import { pageKey, codeStamp, readPage, upToDate, keepPage, staleNote, building, takeBuild } from './startpage.mjs';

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

const CLOSING = 'Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal or a protection without the owner\'s words.';
const NOTHING_LEFT = `Nothing else is left to drop: the lines that stay pass ${LIMIT} characters.`;
const amount = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const OUTSIDE_PART = 'A session that is not the console';

const BRIEF_ONLY = 'If you were raised with a worker or reviewer brief, that brief is your task, and the general rules of the person you run for hold beside it.';

function callerName(ctx) {
  const named = String(ctx.env.MINIONS_BY ?? '').replace(/\s+/g, ' ').trim();
  return named || ctx.batchHere()?.worker;
}

function isConsole(ctx) {
  const name = callerName(ctx);
  return !name || ['lead', 'console', 'owner'].includes(name);
}

function callerLine(ctx, b) {
  if (isConsole(ctx)) return `You are this board's console: you shape it with the owner and, when the engine is off, you may drive it. ${BRIEF_ONLY}`;
  const name = callerName(ctx);
  const crew = [...b.batches.values()].some((x) => !x.here && x.workers.includes(name)) || [...b.reviews.values()].some((r) => r.reviewer === name);
  if (crew) return `You are not this board's console: you work on it as ${name}. Your brief is your task, and the general rules of the person you run for hold beside it.`;
  return `You are not this board's console: this session is ${name}. Before you touch the board, read the part "${OUTSIDE_PART}" of the minions skill (docs/guide.md has it too). The moves below are the console's: make none of them. ${BRIEF_ONLY}`;
}

// The first line holds the tool's full command and the board's line; the caller's line comes second, and the lines after it say the short name.
function toolLine(ctx) {
  return ctx.m === 'minions' ? 'The tool: minions.' : `The tool: ${ctx.m}. \`minions\` in the lines below stands for it.`;
}

function shortNamed(ctx, make) {
  const long = ctx.m;
  ctx.m = 'minions';
  try {
    return make();
  } finally {
    ctx.m = long;
  }
}

function sessionBody(ctx, limit) {
  const b = ctx.board();
  const lines = [
    `Minions board at ${ctx.root}. This is the state from the record, not a summary: act on it.`,
    callerLine(ctx, b),
    `Goal: ${b.goal ?? ''}`,
  ];
  const series = [...b.series.values()].filter((s) => s.declared && !b.tagInClosedBranch(s.tag));
  if (series.length) lines.push(`Tags: ${series.map((s) => tagProgressText(b, s)).join(' · ')}`);
  const d = digest(ctx, { withRules: false });
  const { boundaries, rules } = consoleRules(b);
  const tags = openTagRules(b).map(({ tag, count }) => `- tag ${tag}: ${count === 1 ? '1 rule' : `${count} rules`} (${ctx.m} rules tag:${tag})`);
  const section = (title, list) => (list.length ? [title, ...list] : []);
  const held = Object.values(b.rulesOfRole('lead')).flat().length;
  const page = (moves, work, before, closing) => [
    ...lines,
    ...d.parts.loop,
    ...(isConsole(ctx) ? [`Stopping the board's agents: ${stopIntents()}.`] : []),
    ...(held ? [`Rules that reach you: ${held}. All of them, whole: ${ctx.m} rules lead`] : []),
    ...section('Boundaries:', boundaries),
    ...section('rules for you:', rules),
    ...section('rules on open tags:', tags),
    ...d.parts.owner,
    ...work,
    ...moves,
    ...before,
    closing,
  ].join('\n');
  const whole = page(d.parts.moves, d.parts.work, [], CLOSING);
  if (whole.length <= limit) return whole;
  // with the engine off, that nobody gets the watch's events goes up among the lines that are never cut
  const up = !b.engine.on && d.moves[0]?.thread ? d.moves[0] : null;
  if (up) d.parts.loop.push(`${up.text} → ${up.cmd}`);
  const moves = up ? d.moves.slice(1) : d.moves;
  // the moves are grouped first and the groups go first, from the last up, then the lines of work in progress; no boundary, rule or tag line is ever left out
  const entries = groupMoves(ctx, moves);
  const covered = (k) => entries.slice(0, k).reduce((n, x) => n + x.count, 0);
  const shownMoves = (k) => (!moves.length ? movesText(ctx, []) : !k ? [] : movesEntryLines(entries.slice(0, k), moves.length));
  const cut = (k, j, nothingLeft) => {
    const movesOut = moves.length - covered(k);
    const workOut = d.parts.work.length - j;
    const leftOut = movesOut || workOut
      ? [`Left out to fit ${LIMIT} characters: ${[movesOut && amount(movesOut, 'move', 'moves'), workOut && amount(workOut, 'line of work in progress', 'lines of work in progress')].filter(Boolean).join(' and ')}.`]
      : [];
    return page(shownMoves(k), d.parts.work.slice(0, j), nothingLeft ? [...leftOut, NOTHING_LEFT] : leftOut, `${CLOSING} ${ctx.m} next prints the page whole.`);
  };
  let k = Math.min(9, entries.length);
  let j = d.parts.work.length;
  while (cut(k, j, false).length > limit && k > 0) k--;
  while (cut(k, j, false).length > limit && j > 0) j--;
  return cut(k, j, cut(k, j, false).length > limit);
}

function bodyLimit(ctx) {
  return LIMIT - toolLine(ctx).length - 1;
}

export function sessionContext(ctx) {
  const limit = bodyLimit(ctx);
  return `${toolLine(ctx)} ${shortNamed(ctx, () => sessionBody(ctx, limit))}`;
}

// the platform waits for the session start; the page is printed by two seconds after the process began
const READY_BY_MS = 1500;
const POLL_MS = 20;
// a board this small is read in a fraction of a second, so its page is made in the session start itself
const INLINE_SIZE = 1 << 20;

function hookCtx(root, cwd, env) {
  const hctx = new Ctx({ args: parseArgs([]), cwd, env, stdin: () => '', command: 'hook' });
  hctx.root = root;
  return hctx;
}

function pageBody(hctx) {
  const limit = bodyLimit(hctx);
  return shortNamed(hctx, () => (awaitsFirstSync(hctx.root) ? `Minions board at ${hctx.root}. This clone has not synced its record yet: run ${hctx.m} sync, then ${hctx.m} next.` : sessionBody(hctx, limit)));
}

function startBuild(root, cwd, env, key) {
  const child = spawn(process.execPath, [SCRIPT, '_start-page', key, root], { cwd, env, detached: true, stdio: 'ignore', windowsHide: true });
  const ended = { done: false };
  child.on('error', () => (ended.done = true));
  child.on('exit', () => (ended.done = true));
  child.unref();
  return ended;
}

async function startPage(root, cwd, env, fresh) {
  const whole = (text) => (fresh(), head + text);
  const hctx = hookCtx(root, cwd, env);
  const head = `${toolLine(hctx)} `;
  const key = pageKey(env, cwd);
  const code = codeStamp();
  const mark = markOf(root);
  if (sizeOf(root) < INLINE_SIZE) return whole(pageBody(hctx));
  const kept = readPage(root, key);
  if (upToDate(root, kept, mark, code)) return whole(kept.text);
  const own = building(root, key) ? null : startBuild(root, cwd, env, key);
  const end = realMs() + READY_BY_MS - process.uptime() * 1000;
  for (;;) {
    const ended = own?.done;
    const page = readPage(root, key);
    if (upToDate(root, page, mark, code)) return whole(page.text);
    if (ended || realMs() >= end) break;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  const last = readPage(root, key) ?? kept;
  if (last) return `${head}${last.text}\n${staleNote(root, last, code, 'minions')}`;
  return `${head}Minions board at ${root}. Its page was not ready in time and is being made for the next start: minions next prints the board as it stands now.`;
}

// the process the session start leaves behind to make the page: it ends once the page is kept
export async function startPageMain([key, root]) {
  if (!key || !root) return 2;
  const release = takeBuild(root, key);
  if (!release) return 0;
  try {
    const mark = markOf(root);
    const code = codeStamp();
    keepPage(root, key, { text: pageBody(hookCtx(root, process.cwd(), process.env)), mark, code });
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
    if (!['session-start', 'summary'].includes(a.pos[0]) || !env) return;
    let input = {};
    try {
      input = JSON.parse(ctx.stdin() || '{}');
    } catch {}
    const cwd = workspaceOf(platform, input, ctx.cwd);
    if (!cwd) return;
    const found = locateRoot({ cwd, env: {}, flagRoot: null });
    if (!found || !isRecord(found.root)) return;
    if (a.pos[0] === 'summary') return markSummary(found.root, cwd, ctx.env);
    const page = await startPage(found.root, cwd, ctx.env, () => clearSummary(found.root, cwd, ctx.env, input.source));
    out = JSON.stringify(env(page)) + '\n';
  } catch {
  } finally {
    if (out) process.stdout.write(out);
  }
}

const summaryMark = (root) => localDir(root, 'summarised');

function markSummary(root, cwd, env) {
  if (!isConsole(hookCtx(root, cwd, env))) return;
  fs.mkdirSync(path.dirname(summaryMark(root)), { recursive: true });
  fs.writeFileSync(summaryMark(root), '');
}

// a session that starts anew is another one than the summarised: the console still has to get its page
function clearSummary(root, cwd, env, source) {
  if (['startup', 'new'].includes(source) || !fs.existsSync(summaryMark(root))) return;
  if (isConsole(hookCtx(root, cwd, env))) fs.rmSync(summaryMark(root), { force: true });
}

export function pageAfterSummary(ctx) {
  const mark = summaryMark(ctx.root);
  if (!fs.existsSync(mark) || ctx.env[BACKGROUND]) return;
  const by = ctx.args.get('by');
  const hctx = hookCtx(ctx.root, ctx.cwd, ctx.env);
  if ((by && !['lead', 'console', 'owner'].includes(by)) || !isConsole(hctx)) return;
  process.stdout.write(`${toolLine(hctx)} ${pageBody(hctx)}\n\n`);
  fs.rmSync(mark, { force: true });
}
