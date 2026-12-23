import { parentPort, workerData } from 'node:worker_threads';
import { makeReader } from './reader.mjs';
import { makeLeadSender, sendToThread } from './leadthread.mjs';
import { leadThreadOf } from './watch.mjs';

const { env, sending } = workerData ?? {};
const say = (root, said) => parentPort.postMessage({ root, said });
const reader = makeReader({ env });
const sender = makeLeadSender({
  env, say, boardOf: reader.board,
  send: (...args) => {
    Atomics.store(sending, 0, 1);
    return sendToThread(...args);
  },
});

let passes = 0;
function pass(roots) {
  passes++;
  // only once the last pass has written down what it sent
  sender.pass(roots).finally(() => {
    if (--passes === 0) Atomics.store(sending, 0, 0);
  });
}

function look({ roots, sweep }) {
  reader.only(roots);
  parentPort.postMessage({ wants: roots.map((root) => [root, reader.wanted(root)]) });
  for (const root of sweep ? roots : []) {
    try {
      reader.sweep(root);
    } catch (e) {
      say(root, `the logs were not cleared: ${e.message.split('\n')[0]}`);
    }
  }
  pass(roots);
  // only a board whose events go to a lead is asked for again and again; another is held as its record alone
  for (const root of roots) if (!leadThreadOf(root)) reader.letGo(root);
}

parentPort?.on('message', (m) => {
  if (m.end) {
    parentPort.close();
    return;
  }
  try {
    look(m);
  } catch (e) {
    say(null, `the boards could not be read: ${e.message}`);
  }
  parentPort.postMessage({ looked: true });
});
