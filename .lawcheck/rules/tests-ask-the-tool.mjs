import { child, named, plain, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const RECORD_MODULE = /(^|\/)lib\/(store|state)\.mjs$/;
// the helpers of tests/ that read the event files or write lines into them
const HELPERS = new Set(['agreedBySession', 'ruledByLead', 'beforeTracing', 'trackEvents', 'yesterday', 'olderRecordCard', 'actsOf', 'changeActs', 'actOfOldTool', 'recordText', 'firstWriter', 'lengthenRecord', 'eventsOf', 'gates', 'runsOf', 'of', 'started', 'workers']);
// the same helpers taken as a whole module, without the names that other objects use too, and the methods of the test's board
const METHODS = new Set(['events', 'older', ...[...HELPERS].filter((name) => !['of', 'started', 'workers', 'gates'].includes(name))]);
const RECORD_PATH = /(^|[^\w.-])(\.minions\/(local\/shared\/)?events(?![\w.-])|(shared\/)?events\/[^\s/]*\.jsonl)/;

// helpers.mjs's boards lose entries after init (withEnv and the Env behind it), so only board.mjs hands a test its board
const BOARD_NAMES = new Set(['withEnv', 'Env']);
const BOARD = /(^|\/)board\.mjs$/;
const PLAIN_HELPERS = /(^|\/)helpers\.mjs$/;

const ASK = 'ask the tool instead: show, list, or whether the call wrote';

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const found = new Map();
  const flag = (node, message) => found.set(`${node.line} ${message}`, { line: node.line, message: `${message}; ${ASK}` });
  for (const source of sourcesOf(root, text)) {
    if (source.name === null) continue;
    if (RECORD_MODULE.test(source.name)) flag(source, `imports ${source.name.split('/').pop()}, which reads the files of the record`);
    if (source.name.startsWith('.') && !/(^|\/)lib\//.test(source.name)) {
      for (const one of source.taken) if (HELPERS.has(one.name)) flag(one, `takes the helper ${one.name}, which reads or writes the files of the record`);
      if (!BOARD.test(source.name)) for (const one of source.taken) if (BOARD_NAMES.has(one.name)) flag(one, `takes ${one.name} from ${source.name.split('/').pop()}, whose boards lose entries after init; take withEnv from '../board.mjs'`);
      if (PLAIN_HELPERS.test(source.name) && !source.taken.length) flag(source, 'takes the whole of helpers.mjs, which holds helpers that write into a record; name what you take');
    }
  }
  for (const { node, parent } of walk(root)) {
    if (node.type === 'call_expression') {
      const fn = child(node, 'function');
      const method = fn?.type === 'member_expression' ? text(child(fn, 'property')) : null;
      if (METHODS.has(method)) flag(node, `calls ${method}(), which reads or writes the files of the record`);
      if (/(^|\.)(join|resolve)$/.test(text(fn)) && named(child(node, 'arguments')).some((one) => plain(text, one) === 'events')) flag(node, 'names the folder of the event files');
    }
    // a path inside the text of a small program is written in parts too: '.minions', 'events'
    if ((node.type === 'string' || node.type === 'template_string') && parent?.type !== 'import_statement' && RECORD_PATH.test(text(node).slice(1, -1).replace(/\\?['"]\s*,\s*\\?['"]/g, '/'))) flag(node, 'names a file of the record');
  }
  return [...found.values()];
}
