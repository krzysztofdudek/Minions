import fs from 'node:fs';
import { locateRoot, isRecord } from './root.mjs';
import { digest, decisionLine } from './views.mjs';
import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';

const ENVELOPES = {
  claude: (t) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: t } }),
  codex: (t) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: t } }),
  copilot: (t) => ({ additionalContext: t }),
  cursor: (t) => ({ additional_context: t }),
};

export function sessionContext(ctx) {
  const b = ctx.board();
  const lines = [];
  if (ctx.m !== 'minions') {
    lines.push(`minions below is: ${ctx.m}`);
    ctx.m = 'minions';
  }
  lines.push(
    `Minions board at ${ctx.root}. This is the state from the record, not a summary: act on it.`,
    'You are this board\'s console: you shape it with the owner and, when the engine is off, you may drive it. If you were raised with a worker, reviewer or lead brief, follow only that brief.',
    `Goal: ${b.goal ?? ''}`,
  );
  const series = [...b.series.values()].filter((s) => s.declared && s.state !== 'closed');
  if (series.length) lines.push(`Series: ${series.map((s) => { const p = b.seriesProgress(s.tag); return `${s.tag} ${p.done}/${p.total}`; }).join(' · ')}`);
  const bounds = b.decisionsFor('lead', []).boundaries;
  if (bounds.length) {
    lines.push('Boundaries:');
    for (const d of bounds) lines.push(`- ${decisionLine(b, d)}`);
  }
  const d = digest(ctx);
  const i = d.lines.findIndex((l) => l.startsWith('cards:'));
  lines.push(...d.lines.slice(i));
  lines.push('Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal, the intake or a protection without the owner\'s words.');
  lines.push(`The tool: ${ctx.m}`);
  const text = lines.join('\n');
  return text.length > 6000 ? text.slice(0, 5999) + '…' : text;
}

export async function cmdHook(ctx) {
  ctx.quiet = true;
  ctx.exitCode = 0;
  try {
    const a = ctx.args;
    if (a.pos[0] !== 'session-start') return;
    const platform = a.get('platform') ?? 'claude';
    const env = ENVELOPES[platform];
    if (!env) return;
    let input = {};
    try {
      input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    } catch {}
    const cwd = input.cwd ?? input.workspace_roots?.[0] ?? ctx.cwd;
    const found = locateRoot({ cwd, env: {}, flagRoot: null });
    if (!found || !isRecord(found.root)) return;
    const hctx = new Ctx({ args: parseArgs([]), cwd, env: ctx.env, stdin: () => '', command: 'hook' });
    hctx.root = found.root;
    const text = sessionContext(hctx);
    process.stdout.write(JSON.stringify(env(text)) + '\n');
  } catch {}
}
