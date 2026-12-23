import { sendToThread } from './leadthread.mjs';
import { noteLetter } from './letters.mjs';
import { letterOnWay } from './watch.mjs';

const root = process.argv[2];
const way = root ? letterOnWay(root) : null;
if (way) {
  noteLetter(root, { id: way.id, pid: process.pid });
  const { ok, said } = await sendToThread(process.env, way.thread, way.message);
  noteLetter(root, { id: way.id, pid: process.pid, ok, said });
}
