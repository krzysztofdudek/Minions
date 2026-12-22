// The ports whose real side is not written yet, as '<area>/<port>': what brings it. A port here is not finished: its contract
// says so in every run of the tests, and the port breaks the law as soon as its real side stands and its name is still here.
export const WAITS_FOR_ITS_REAL_SIDE = {
  'record/store': 'the store on git, built on this contract once the contract is reviewed',
  'record/remote': 'the remote of git, built on this contract once the store on git has landed',
};
