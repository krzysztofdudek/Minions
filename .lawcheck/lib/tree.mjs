export function* walk(node, parent = null) {
  if (!node) return;
  yield { node, parent };
  for (const one of node.children) yield* walk(one, node);
}

export const child = (node, field) => node?.children.find((one) => one.field === field);

export const named = (node) => node?.children.filter((one) => one.named && one.type !== 'comment') ?? [];

export const textIn = (file) => (node) => (node ? file.text.slice(node.start, node.end) : '');

// the text of a plain string, null for anything else
export const plain = (text, node) => (node?.type === 'string' ? text(node).slice(1, -1) : null);

// every module the file names, with the names taken from it; a module named by an expression comes back with the name null
export function sourcesOf(root, text) {
  const out = [];
  for (const { node } of walk(root)) {
    if (node.type === 'import_statement' || node.type === 'export_statement') {
      const source = child(node, 'source');
      if (!source) continue;
      const taken = [...walk(node)].filter(({ node: one }) => one.type === 'import_specifier' || one.type === 'export_specifier').map(({ node: one }) => ({ line: one.line, name: text(child(one, 'name')) }));
      out.push({ line: node.line, name: plain(text, source), taken });
    }
    if (node.type === 'call_expression' && ['import', 'require'].includes(text(child(node, 'function')))) {
      out.push({ line: node.line, name: plain(text, named(child(node, 'arguments'))[0]), taken: [] });
    }
  }
  return out;
}
