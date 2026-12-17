// Barrier child: publishes one ordinary task route through the real route-task CLI entry
// (the exact node invocation skill-router.sh makes), after every sibling is loaded.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [barrier, index, jobJson] = process.argv.slice(2);
const job = JSON.parse(jobJson);
fs.writeFileSync(path.join(barrier, `ready-${index}`), '1');
const end = Date.now() + 20000;
while (!fs.existsSync(path.join(barrier, 'go'))) {
  if (Date.now() > end) { console.log(JSON.stringify({ code: 'barrier-timeout', stdout: '', stderr: '' })); process.exit(0); }
  await new Promise((r) => setTimeout(r, 10));
}
const args = [job.cli, job.prompt, '--root', job.root, '--session-id', job.sessionId];
const r = spawnSync(process.execPath, args, { cwd: job.root, encoding: 'utf8', timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
console.log(JSON.stringify({ code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }));
