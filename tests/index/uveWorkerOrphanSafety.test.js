// W531: test helper children (hang workers / lock holders) must not outlive a killed parent.
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';

const WATCHDOG = 'const pp = process.ppid; setInterval(() => { try { process.kill(pp, 0); } catch { process.exit(0); } }, 100);';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

describe('orphan-safe helper children', () => {
  it('watchdog child exits on its own after its parent is SIGKILLed', async () => {
    const parentSrc = `const { spawn } = require('node:child_process');
const c = spawn(process.execPath, ['-e', ${JSON.stringify(WATCHDOG)}], { stdio: 'ignore', detached: true });
console.log(c.pid); setInterval(() => {}, 1000);`;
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
