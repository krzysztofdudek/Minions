// The tool's one clock. Tests that run commands inside their own process move it in memory; no setting, variable or flag outside the process reaches it.
let shift = 0;

export function clockMs() {
  return Date.now() + shift;
}

export function clockNow() {
  return new Date(clockMs());
}

// how long this process has waited or worked, and how old a lock a live process may hold is: a moved clock must not end a wait or take a lock early
export function realMs() {
  return Date.now();
}

// the moved part of the clock, so that a worker thread of this process can move its own clock the same way
export function clockShift() {
  return shift;
}

export const testClock = {
  shift(ms) {
    shift += ms;
  },
  reset() {
    shift = 0;
  },
};
