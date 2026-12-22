// A port at lib/<area>/ports/<port>.mjs has its real side in lib/<area>/adapters/<port>/, its simulated side at
// tests/sim/<area>/<port>.mjs, and one suite at tests/contracts/<area>/<port>.test.mjs that runs contract('simulated', …)
// and contract('real', …). A port that waits for its real side has the other two, and its contract says that it waits
// with test.todo('real …').
import { child, named, plain, sourcesOf, textIn, walk } from '../lib/tree.mjs';
import { WAITS_FOR_ITS_REAL_SIDE } from '../lib/waits.mjs';

const LIB = 'skills/minions/scripts/lib';
const TESTS = 'skills/minions/scripts/tests';

const waits = (id) => Object.hasOwn(WAITS_FOR_ITS_REAL_SIDE, id);

const PLACE = {
  'area-port': /\/lib\/([^/]+)\/ports\/([^/]+)\.mjs$/,
  'area-adapter': /\/lib\/([^/]+)\/adapters\/([^/]+)\/[^/]+$/,
  contract: /\/contracts\/([^/]+)\/([^/]+)\.test\.mjs$/,
};

function ofPort(area, name, repo) {
  const id = `${area}/${name}`;
  const real = `${LIB}/${area}/adapters/${name}/`;
  const stands = repo.filesOf('area-adapter').some((file) => file.startsWith(real));
  const out = [];
  if (!stands && !waits(id)) out.push(`has no real side in ${real}`);
  if (stands && waits(id)) out.push('has its real side and is still named in .lawcheck/lib/waits.mjs; take its name out');
  if (!repo.filesOf('simulated-side').includes(`${TESTS}/sim/${id}.mjs`)) out.push(`has no simulated side ${TESTS}/sim/${id}.mjs`);
  if (!repo.filesOf('contract').includes(`${TESTS}/contracts/${id}.test.mjs`)) out.push(`has no contract ${TESTS}/contracts/${id}.test.mjs`);
  return out;
}

async function ofContract(file, area, name, repo) {
  const { root } = await file.tree();
  if (root === null) return ['has a contract that cannot be read'];
  const text = textIn(file);
  const id = `${area}/${name}`;
  const calls = [...walk(root)].filter(({ node }) => node.type === 'call_expression').map(({ node }) => ({ of: text(child(node, 'function')), first: plain(text, named(child(node, 'arguments'))[0]) }));
  const sources = sourcesOf(root, text).map((one) => one.name ?? '');
  const runs = (side, place) => calls.some((call) => call.of === 'contract' && call.first === side) && sources.some((source) => source.includes(place));
  const out = [];
  if (!repo.filesOf('area-port').includes(`${LIB}/${id.replace('/', '/ports/')}.mjs`)) out.push('has a contract and does not exist');
  if (!calls.some((call) => ['test', 'it'].includes(call.of))) out.push('has a contract with no test in it');
  if (!runs('simulated', `/sim/${id}.mjs`)) out.push(`has a contract that does not run contract('simulated', …) on ${TESTS}/sim/${id}.mjs`);
  if (waits(id)) {
    if (!calls.some((call) => call.of === 'test.todo' && call.first?.startsWith('real '))) out.push("waits for its real side, and its contract does not say so with test.todo('real …')");
  } else if (!runs('real', `/${area}/adapters/${name}/`)) out.push(`has a contract that does not run contract('real', …) on ${LIB}/${area}/adapters/${name}/`);
  return out;
}

export async function check({ files: [file], repo }) {
  const place = PLACE[file.type]?.exec(file.path);
  if (!place) return [];
  const [, area, name] = place;
  let found;
  if (file.type === 'contract') found = await ofContract(file, area, name, repo);
  else if (file.type === 'area-port') found = ofPort(area, name, repo);
  else found = repo.filesOf('area-port').includes(`${LIB}/${area}/ports/${name}.mjs`) ? [] : ["does not exist; an adapter's folder is named after its port"];
  return found.map((message) => ({ message: `the port ${area}/${name} ${message}` }));
}
