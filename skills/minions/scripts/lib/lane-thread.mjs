import { parentPort, workerData } from 'node:worker_threads';
import { Tick, engineCtx, collectGarbage } from './engine.mjs';
import { forgetEvents } from './store.mjs';

function pass() {
  let t = null;
  const tell = () => t?.done.splice(0).forEach((said) => parentPort.postMessage({ said }));
  try {
    const ctx = engineCtx(workerData.root);
    ctx.checking = (checking) => parentPort.postMessage({ checking });
    if (workerData.lane === 'sweep') {
      ctx.halt = { stopped: () => Atomics.load(workerData.told, 0) !== 0, file: workerData.stopFile };
      ctx.freeWhileWaiting = true;
    }
    t = new Tick(ctx);
    const steps = workerData.lane === 'sweep' ? t.gates() : t.lands({ sweeps: false });
    for (const _ of steps) {
      tell();
      if (Atomics.load(workerData.told, 0)) break;
    }
    tell();
  } catch (e) {
    tell();
    parentPort.postMessage({ said: `engine: ${e.message}` });
  }
}

// the pass runs in a function of its own: its board is out of reach only once that function has returned
parentPort?.on('message', () => {
  pass();
  forgetEvents(workerData.root);
  collectGarbage();
  parentPort.postMessage({ ended: true });
});
