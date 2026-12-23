const WITHOUT_A_PASS = new Set(['cancelled', 'timed_out', 'failure', 'startup_failure']);

export const neverStarted = (job) => WITHOUT_A_PASS.has(job.conclusion) && !(job.steps ?? []).length;
