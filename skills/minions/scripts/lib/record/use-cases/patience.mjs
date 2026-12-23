// How long an act tries. Returns a function that pauses before the next try and says true, or says false once longest milliseconds are over.
const LONGEST_PAUSE = 500;

export function patience({ now, pause, chance }, longest) {
  const end = now() + longest;
  let misses = 0;
  return () => {
    if (now() >= end) return false;
    misses += 1;
    pause(chance() * Math.min(LONGEST_PAUSE, 10 * 2 ** misses));
    return true;
  };
}
