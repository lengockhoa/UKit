// Test-only fault/barrier injection for the route publication protocol (pending marker -> shared -> final sidecar).
// Counts renames into the session sidecar / shared route slot; FAULT_STEP selects the Nth one, FAULT_MODE the fault:
//   throw | exit-before | exit-after | replace-throw (another session takes the shared slot, then ours fails)
//   | pause-after (write READY, block until RELEASE exists: a deterministic barrier for interleaved readers)
const fs = require('node:fs/promises'); const sync = require('node:fs'); const rename = fs.rename;
const isSidecar = p => /route-state\/s1\.json$/.test(p); const isShared = p => /skill-router-state\.json$/.test(p);
const step = Number(process.env.FAULT_STEP || 0), mode = process.env.FAULT_MODE || '';
let count = 0;
const wait = () => { const cell = new Int32Array(new SharedArrayBuffer(4)); while (!sync.existsSync(process.env.RELEASE)) Atomics.wait(cell, 0, 0, 20); };
fs.rename = async (from, to, ...rest) => {
  const dest = String(to);
  if (!(isSidecar(dest) || isShared(dest))) return rename(from, to, ...rest);
  const n = ++count;
  sync.appendFileSync(process.env.LOG, `${process.pid} ${n} ${isSidecar(dest) ? 'sidecar' : 'shared'}\n`);
  const hit = step && n === step;
  if (hit && mode === 'throw') { const e = new Error('injected publication failure'); e.code = 'EIO'; throw e; }
  if (hit && mode === 'exit-before') process.exit(74);
  if (hit && mode === 'replace-throw') { // another session takes the shared slot, then our write fails
    sync.writeFileSync(dest, JSON.stringify({ sessionId: 'other', taskInstanceId: 'other-task', routeGeneration: 'other-task', routePersistenceRevision: 'other-rev' }));
    const e = new Error('injected publication failure'); e.code = 'EIO'; throw e;
  }
  const result = await rename(from, to, ...rest);
  if (hit && mode === 'exit-after') process.exit(75);
  if (hit && mode === 'pause-after') { sync.writeFileSync(process.env.READY, String(n)); wait(); }
  return result;
};
