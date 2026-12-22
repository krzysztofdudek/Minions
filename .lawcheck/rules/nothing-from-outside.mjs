import { child, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const WORLD = new Set(['process', 'global', 'globalThis', 'self', 'console', 'fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource', 'navigator', 'performance', 'crypto']);
const NAMES = new Set(['identifier', 'shorthand_property_identifier', 'shorthand_property_identifier_pattern']);
const CLOCK = /^(Date\.now|new\s+Date\s*(\(\s*\))?|Date\s*\(\s*\))$/;

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const found = new Map();
  const flag = (line, what) => found.set(`${line} ${what}`, { line, message: `${what}; take what you need from a port or an argument` });
  for (const { line, name } of sourcesOf(root, text)) {
    if (name === null) flag(line, 'imports a module by a computed name');
    else if (!name.startsWith('.')) flag(line, `imports ${name}`);
  }
  const all = [...walk(root)];
  const names = all.filter(({ node }) => NAMES.has(node.type) && WORLD.has(text(node)));
  // a name the file declares itself, such as a parameter called self, is its own
  const declares = ({ node, parent }) => node.type === 'shorthand_property_identifier_pattern' || ['name', 'pattern', 'parameter'].includes(node.field) || ['import_specifier', 'formal_parameters'].includes(parent?.type);
  const own = new Set(names.filter(declares).map(({ node }) => text(node)));
  for (const { node } of names) if (!own.has(text(node))) flag(node.line, `reaches ${text(node)}`);
  for (const { node } of all) {
    if (['member_expression', 'new_expression', 'call_expression'].includes(node.type) && CLOCK.test(text(node))) flag(node.line, 'reads the clock');
    if (node.type === 'member_expression' && text(child(node, 'object')) === 'import.meta') flag(node.line, `reads ${text(node)}`);
  }
  return [...found.values()];
}
