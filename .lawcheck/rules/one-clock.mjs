export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = (n) => file.text.slice(n.start, n.end);
  const findings = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    let read = null;
    if (node.type === 'member_expression' && /^(Date\.now|performance\.now|process\.hrtime)$/.test(text(node))) read = text(node);
    if (node.type === 'new_expression' && /^new\s+Date\s*\(\s*\)$/.test(text(node))) read = 'new Date()';
    if (node.type === 'call_expression' && /^Date\s*\(\s*\)$/.test(text(node))) read = 'Date()';
    if (read) findings.push({ line: node.line, message: `reads the system time with ${read}; take it from lib/clock.mjs` });
    stack.push(...node.children);
  }
  return findings;
}
