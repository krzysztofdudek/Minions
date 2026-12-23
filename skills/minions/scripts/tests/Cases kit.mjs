// One test over several cases, one after another: a failure names the case it came from. A test of its own for each case would be a test inside a test, which the report of a run writes as a suite, so it is not found by its name.
export async function eachCase(cases, run) {
  for (const [name, one] of cases) {
    try {
      await run(one, name);
    } catch (error) {
      throw new Error(`${name}: ${error.message}`, { cause: error });
    }
  }
}
