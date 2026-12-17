// Barrier child: runs one real PreToolUse verification-guard evaluation through the shared
// CLI entry after every sibling is loaded. Records the attempt like parallel subagents do.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [barrier, index, jobJson] = process.argv.slice(2);
const job = JSON.parse(jobJson);
fs.writeFileSync(path.join(barrier, `ready-${index}`), '1');
const end = Date.now() + 20000;
while (!fs.existsSync(path.join(barrier, 'go'))) {
  if (Date.now() > end) { console.log(JSON.stringify({ code: 'barrier-timeout', stdout: '', stderr: '' })); process.exit(0); }
  await new Promise((r) => setTimeout(r, 10));
}
const payload = JSON.stringify({ tool_input: { command: job.command }, session_id: job.sessionId });
const r = spawnSync(process.execPath, [job.cli], {
  cwd: job.root, encoding: 'utf8', timeout: 30000, input: payload,
  env: { ...process.env, PROJECT_ROOT: job.root, CLAUDE_PROJECT_DIR: job.root, UKIT_TEST_CLAUDE_DIR: job.claudeDir },
});
console.log(JSON.stringify({ code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }));
