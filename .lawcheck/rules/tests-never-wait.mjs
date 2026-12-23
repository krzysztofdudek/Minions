import { child, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const TIMERS = /^(setTimeout|setInterval|Atomics)$/;
const PAUSES = /(^|\.)(sleep|sleepSync|usleep|delay|AbortSignal\.timeout)$/;
const SHELL_PAUSE = /(^|[;&|`\n]\s*|\b(?:exec|then|do)\s+)sleep\s+[\d.]/;
const INSTEAD = 'wait for an event, move the clock, or let a stand-in wait for the test\'s go';

// The old test files and the helpers that waited for time when the rule was put on them. The list may only shrink: a file leaves it when it no longer
// waits, and no file joins it.
const WAITING = new Set([
  'Git record kit.mjs',
  'Record process.mjs',
  'agent-file.test.mjs',
  'agentlog.test.mjs',
  'base-image-pull.test.mjs',
  'bring.test.mjs',
  'cleanup-ended-agents.test.mjs',
  'credit.test.mjs',
  'day-memory.test.mjs',
  'ends-with-its-starter.test.mjs',
  'engine-agents-next.test.mjs',
  'engine-kit.mjs',
  'engine-lock.test.mjs',
  'engine.test.mjs',
  'env-removal.test.mjs',
  'helpers.mjs',
  'holds-kept.test.mjs',
  'hub-door.test.mjs',
  'hub-drive.test.mjs',
  'hub-restart-lock.test.mjs',
  'lawcheck-law.test.mjs',
  'one-hop.test.mjs',
  'owner-acts.test.mjs',
  'owner-wait.test.mjs',
  'pr-care-kept.test.mjs',
  'probe-box.test.mjs',
  'remote.test.mjs',
  'review2-code-kept.test.mjs',
  'rules.test.mjs',
  'settle.test.mjs',
  'stop-other-machine.test.mjs',
  'stop-reused-number.test.mjs',
  'store.test.mjs',
  'sync-hub.test.mjs',
  'sync-labels.test.mjs',
  'sync.test.mjs',
  't3-workflow-checkouts.test.mjs',
  't3-workflow-runs.test.mjs',
  't3-workflow-stop.test.mjs',
  't3-workflow.test.mjs',
  'timeout.test.mjs',
  'trial.test.mjs',
  'use-keeper.test.mjs',
  'use.test.mjs',
].map((name) => `skills/minions/scripts/tests/${name}`));

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const found = new Map();
  const flag = (node, what) => found.set(node.line, { line: node.line, message: `${what} waits for time; ${INSTEAD}` });
  for (const source of sourcesOf(root, text)) if (source.name && /^(node:)?timers(\/promises)?$/.test(source.name)) flag(source, source.name);
  for (const { node } of walk(root)) {
    if (['identifier', 'property_identifier'].includes(node.type) && TIMERS.test(text(node))) flag(node, text(node));
    if (node.type === 'call_expression' && PAUSES.test(text(child(node, 'function')))) flag(node, `${text(child(node, 'function'))}()`);
    if (node.type === 'string_fragment' && SHELL_PAUSE.test(text(node))) flag(node, 'a command with sleep');
  }
  if (!WAITING.has(file.path)) return [...found.values()];
  return found.size ? [] : [{ line: 1, message: 'waits for time no more: take it off the list WAITING in .lawcheck/rules/tests-never-wait.mjs' }];
}
