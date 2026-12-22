import { child, named, plain, sourcesOf, textIn, walk } from '../lib/tree.mjs';

const PROGRAMS = /^(node:)?(child_process|worker_threads|cluster|https?|http2|net|tls|dgram)$/;
// the kits that start the tool, the engine, the hub or a server, and the module the tool starts its own processes with
const KITS = /(^|\/)(engine-kit|hub-drive-kit|hub-restart-kit|t3-workflow-kit|lib\/spawns)\.mjs$/;
// the commands that keep running, which the test helper starts as processes; a test makes one pass of the engine with e.round(), inside its own process
const RUNS = new Set(['serve', 'hub', 'hook', '_engine', '_exec']);
const VALUED = new Set(['--root', '--record', '--by', '--words', '--file']);

const PLACE = 'a test that needs a second process lies in tests/programs';

function commandOf(words) {
  for (let i = 0; i < words.length; i++) {
    if (words[i] === null) return null;
    if (!words[i].startsWith('--')) return words[i];
    if (VALUED.has(words[i])) i++;
  }
  return null;
}

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const text = textIn(file);
  const found = new Map();
  const flag = (node, message) => found.set(`${node.line} ${message}`, { line: node.line, message: `${message}; ${PLACE}` });
  for (const source of sourcesOf(root, text)) {
    if (source.name === null) flag(source, 'imports a module by a computed name');
    else if (PROGRAMS.test(source.name) || KITS.test(source.name)) flag(source, `imports ${source.name}`);
  }
  let toolNamed = false;
  for (const { node } of walk(root)) {
    if (node.type === 'array') {
      const words = named(node).map((one) => plain(text, one));
      const command = commandOf(words);
      if (RUNS.has(command)) flag(node, `starts ${command}`);
      if (command === 'impact' && words.includes('--lines')) flag(node, 'starts impact --lines, which runs as a process');
    }
    if (node.type === 'pair' && text(child(node, 'key')) === 'processes' && text(child(node, 'value')) !== 'false') flag(node, 'runs the commands as processes');
    if (node.type === 'call_expression' && text(child(node, 'function')) === 'fetch') flag(node, 'calls fetch()');
    if (node.type === 'new_expression' && text(child(node, 'constructor')) === 'WebSocket') flag(node, 'opens a WebSocket');
    if (!toolNamed && node.type === 'identifier' && ['SCRIPT', 'TOOL'].includes(text(node))) {
      toolNamed = true;
      flag(node, `names the program of the tool (${text(node)})`);
    }
  }
  return [...found.values()];
}
