import { parentPort, workerData } from 'node:worker_threads';
import { makeReader } from './reader.mjs';
import { makeLeadSender } from './leadthread.mjs';
import { leadThreadOf } from './watch.mjs';
import { findBoards, patternsOf } from './boards.mjs';
import { commonDir } from './git.mjs';

const { env } = workerData ?? {};
const say = (root, said) => parentPort.postMessage({ root, said });
const reader = makeReader({ env });
const sender = makeLeadSender({ env, say, boardOf: reader.board });

// git names the folders of each board, and the hub has them from here
function look({ sweep }) {
  const roots = findBoards(patternsOf(env), env);
  reader.only(roots);
  parentPort.postMessage({ boards: roots.map((root) => [root, { wanted: reader.wanted(root), common: commonDir(root) }]) });
  for (const root of sweep ? roots : []) {
    try {
      reader.sweep(root);
    } catch (e) {
      say(root, `the logs were not cleared: ${e.message.split('\n')[0]}`);
    }
  }
  sender.pass(roots);
  // only a board whose events go to a lead is asked for again and again; another is held as its record alone
  for (const root of roots) if (!leadThreadOf(root)) reader.letGo(root);
}

parentPort?.on('message', (m) => {
  try {
    look(m);
  } catch (e) {
    say(null, `the boards could not be read: ${e.message}`);
  }
  parentPort.postMessage({ looked: true });
});
