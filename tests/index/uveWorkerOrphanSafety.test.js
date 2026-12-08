// W531: test helper children (hang workers / lock holders) must not outlive a killed parent.
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

// The watched pid comes from env (not process.ppid at startup): a parent killed before the child reads ppid
// would otherwise leave it watching its new reaper parent forever.
const WATCHDOG = "const pp = Number(process.env.UKIT_WATCH_PID) || process.ppid; const sp = process.ppid; const tick = () => { if (process.ppid !== sp) process.exit(0); try { process.kill(pp, 0); } catch { process.exit(0); } setTimeout(tick, 100); }; tick();";
// A zombie (exited, not yet reaped by a container init) still answers kill(pid, 0); count it as dead.
const zombie = (pid) => { try { return /\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
const alive = (pid) => { try { process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } return !zombie(pid); };

describe('orphan-safe helper children', () => {
  it('watchdog child exits on its own after its parent is SIGKILLed', async () => {
    const parentSrc = `const { spawn } = require('node:child_process');
const c = spawn(process.execPath, ['-e', ${JSON.stringify(WATCHDOG)}], { stdio: 'ignore', detached: true, env: { ...process.env, UKIT_WATCH_PID: String(process.pid) } });
console.log(c.pid); setTimeout(() => {}, 2147483647);`;
    const parent = spawn(process.execPath, ['-e', parentSrc], { stdio: ['ignore', 'pipe', 'ignore'] });
    const childPid = await new Promise((resolve, reject) => {
      parent.once('error', reject);
      parent.stdout.once('data', (d) => resolve(Number(String(d).trim())));
    });
    try {
      expect(alive(childPid)).toBe(true);
      parent.kill('SIGKILL');
      const deadline = Date.now() + 5000;
      while (alive(childPid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      expect(alive(childPid)).toBe(false);
    } finally {
      try { process.kill(childPid, 'SIGKILL'); } catch { /* gone */ }
      parent.kill('SIGKILL');
    }
  });
});
