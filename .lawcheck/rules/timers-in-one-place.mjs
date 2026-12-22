import { child, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const MAKES = new Set(['setTimeout', 'setInterval', 'setImmediate', 'randomUUID', 'randomBytes', 'randomInt', 'randomFill', 'randomFillSync', 'getRandomValues']);
// the tool's own words for the same, which its flat modules share: an area is handed them
const SHARED = new Set(['randomBase36', 'sleepSync']);
const NAMES = new Set(['identifier', 'property_identifier', 'shorthand_property_identifier', 'shorthand_property_identifier_pattern']);

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const area = file.type?.startsWith('area-');
  const found = new Map();
  const flag = (line, what) => found.set(line, { line, message: `${what}; ${area ? 'take it as an argument' : 'a timer or an id belongs to the modules of the type keeps-time, or comes in as an argument'}` });
  for (const { line, name } of sourcesOf(root, text)) if (name && /^(node:)?timers(\/promises)?$/.test(name)) flag(line, `imports ${name}`);
  for (const { node } of walk(root)) {
    if (NAMES.has(node.type) && (MAKES.has(text(node)) || (area && SHARED.has(text(node))))) flag(node.line, `uses ${text(node)}`);
    if (node.type === 'member_expression' && text(child(node, 'object')) === 'Math' && text(child(node, 'property')) === 'random') flag(node.line, 'uses Math.random');
  }
  return [...found.values()];
}
