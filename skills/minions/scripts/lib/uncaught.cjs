'use strict';
const file = process.env.MINIONS_UNCAUGHT;
if (file) {
  // only the outermost Node process of a run speaks: the processes it starts see the environment it was started with
  const kept = process.env.MINIONS_UNCAUGHT_KEPT;
  if (kept) process.env.NODE_OPTIONS = kept;
  else delete process.env.NODE_OPTIONS;
  delete process.env.MINIONS_UNCAUGHT;
  delete process.env.MINIONS_UNCAUGHT_KEPT;
  let crashed = false;
  process.on('uncaughtExceptionMonitor', () => {
    crashed = process.listenerCount('uncaughtException') === 0;
  });
  process.on('exit', () => {
    try {
      require('node:fs').appendFileSync(file, crashed ? 'uncaught\n' : 'own\n');
    } catch {}
  });
}
