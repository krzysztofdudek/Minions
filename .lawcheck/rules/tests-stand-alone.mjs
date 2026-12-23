import { child, named, textIn, walk } from '../lib/tree.mjs';

const TEST = /^(test|it)$/;
const INSTEAD = 'the report of a run writes the outer test as a suite, so it is not found by its name; keep one test and name the case in the failure (tests/Cases kit.mjs)';

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const found = new Map();
  const parts = (node) => {
    const callee = child(node, 'function');
    return callee?.type === 'member_expression'
      ? { object: child(callee, 'object'), name: text(child(callee, 'property')) }
      : { object: null, name: callee ? text(callee) : '' };
  };
  for (const { node } of walk(root)) {
    if (node.type !== 'call_expression') continue;
    const outer = parts(node);
    if (outer.object || !TEST.test(outer.name)) continue;
    for (const { node: inner } of walk(child(node, 'arguments'))) {
      if (inner.type !== 'call_expression') continue;
      const { object, name } = parts(inner);
      // a pattern has .test too, and takes one text
      if (TEST.test(name) && (!object || (object.type === 'identifier' && named(child(inner, 'arguments')).length > 1))) {
        found.set(inner.line, { line: inner.line, message: `a test calls a test inside it: ${INSTEAD}` });
      }
    }
  }
  return [...found.values()];
}
