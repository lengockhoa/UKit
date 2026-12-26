// Child process for c69.test.js (no test cases). Waits at the barrier of raceProcesses, then runs its steps one after the
// other as real commands and prints when each of them started and ended.
// argv: <barrierDir> <index> <json steps: [{cmd, args, cwd}]>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [barrierDir, index, steps] = process.argv.slice(2);
fs.writeFileSync(path.join(barrierDir, `ready-${index}`), '1');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const deadline = Date.now() + 20000;
while (!fs.existsSync(path.join(barrierDir, 'go')) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 1);
const done = JSON.parse(steps).map(({ cmd, args, cwd }) => {
  const start = Date.now();
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: process.env });
  return { start, end: Date.now(), status: r.status, stdout: r.stdout, stderr: r.stderr };
});
process.stdout.write(JSON.stringify(done));
