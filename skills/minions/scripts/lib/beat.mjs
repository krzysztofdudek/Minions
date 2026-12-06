import fs from 'node:fs';
import { workerData } from 'node:worker_threads';
import { realMs } from './clock.mjs';

if (workerData?.file) {
  setInterval(() => {
    const t = realMs() / 1000;
    try {
      fs.utimesSync(workerData.file, t, t);
    } catch {}
  }, workerData.ms);
}
