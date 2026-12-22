import { child, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const TIMERS = /^(setTimeout|setInterval|Atomics)$/;
const PAUSES = /(^|\.)(sleep|sleepSync|usleep|delay|AbortSignal\.timeout)$/;
const SHELL_PAUSE = /(^|[;&|`\n]\s*|\b(?:exec|then|do)\s+)sleep\s+[\d.]/;
const INSTEAD = 'wait for an event, move the clock, or let a stand-in wait for the test\'s go';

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
  return [...found.values()];
}
