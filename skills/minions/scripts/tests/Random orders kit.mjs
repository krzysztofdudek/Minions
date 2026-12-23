import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

export const words = ['--words', 'yes'];

// throws that a seed fixes, so a failure names an order that fails again
export function dice(seed) {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

export const asking = (e) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' }).board();
