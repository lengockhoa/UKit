// A test that drives a real command with spawnSync for over a minute keeps the worker's event loop closed. When a progress report
// ("onTaskUpdate") was sent just before, its 60 s limit fires before the answer, which arrived long ago, is read. Vitest then drops
// every later result of the file and ends the run with an error although all tests passed. The report itself was delivered, so
// only this one message is not treated as an error; everything else passes through unchanged.
const LATE = 'Timeout calling "onTaskUpdate"';

export function tolerateLateReport(rpc) {
  return new Proxy(rpc, {
    get(target, method) {
      const call = target[method];
      if (method !== 'onTaskUpdate') return call;
      return (...args) => Promise.resolve(call(...args)).catch((error) => {
        if (!String(error?.message).includes(LATE)) throw error;
      });
    },
  });
}

const state = globalThis.__vitest_worker__;
if (state?.rpc && !state.ukitLateReport) {
  state.ukitLateReport = true;
  state.rpc = tolerateLateReport(state.rpc);
}
