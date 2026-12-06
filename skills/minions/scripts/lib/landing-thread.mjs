import { parentPort, workerData } from 'node:worker_threads';
import { Tick, engineCtx } from './engine.mjs';

parentPort?.on('message', () => {
  let t = null;
  const tell = () => t?.done.splice(0).forEach((said) => parentPort.postMessage({ said }));
  try {
    const ctx = engineCtx(workerData.root);
    ctx.checking = (checking) => parentPort.postMessage({ checking });
    t = new Tick(ctx);
    for (const _ of t.lands()) {
      tell();
      if (Atomics.load(workerData.told, 0)) break;
    }
    tell();
  } catch (e) {
    tell();
    parentPort.postMessage({ said: `engine: ${e.message}` });
  }
  parentPort.postMessage({ ended: true });
});
