import { parentPort, workerData } from 'node:worker_threads';
import { Tick, engineCtx } from './engine.mjs';

parentPort?.on('message', () => {
  let t = null;
  const tell = () => t?.done.splice(0).forEach((said) => parentPort.postMessage({ said }));
  try {
    const ctx = engineCtx(workerData.root);
    ctx.checking = (checking) => parentPort.postMessage({ checking });
    if (workerData.lane === 'sweep') ctx.halt = { stopped: () => Atomics.load(workerData.told, 0) !== 0, file: workerData.stopFile };
    t = new Tick(ctx);
    const pass = workerData.lane === 'sweep' ? t.gates() : t.lands({ sweeps: false });
    for (const _ of pass) {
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
