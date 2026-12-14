const unquote = (s) => s.replace(/^['"`]|['"`]$/g, '');

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const findings = [];
  const flag = (node) => {
    const spec = unquote(file.text.slice(node.start, node.end));
    if (!spec.startsWith('node:') && !spec.startsWith('.')) findings.push({ line: node.line, message: `imports "${spec}", which is neither a node: built-in nor a file of the repository` });
  };
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.type === 'import_statement' || node.type === 'export_statement') {
      const src = node.children.find((c) => c.field === 'source');
      if (src) flag(src);
    }
    if (node.type === 'call_expression') {
      const fn = node.children.find((c) => c.field === 'function');
      const name = fn && file.text.slice(fn.start, fn.end);
      if (name === 'require' || name === 'import') {
        const first = node.children.find((c) => c.field === 'arguments')?.children.find((c) => c.named);
        if (first?.type === 'string') flag(first);
      }
    }
    stack.push(...node.children);
  }
  return findings;
}
