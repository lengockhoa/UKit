// V5-16:425 — an update killed in a container whose first process never collects ended children leaves a process entry
// that still answers signal 0. The retry must take the project lock over at once instead of waiting for a run that is over.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INSTALL_BUSY_EXIT, withInstallLock } from '../../../src/core/installJournal.js';

const real = process.platform;
let dir; let holder;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-lock-')); holder = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); Object.defineProperty(process, 'platform', { value: real }); holder.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

const meta = () => path.join(dir, 'install.json');
const lock = (pid) => fs.writeFileSync(path.join(dir, 'install.lock'), JSON.stringify({ pid, operation: { id: 'update-killed' } }));
/** A Linux host on which the kernel shows `stat` for the holder. */
const linux = (stat) => {
  Object.defineProperty(process, 'platform', { value: 'linux' }); const read = fs.readFileSync.bind(fs);
  vi.spyOn(fs, 'readFileSync').mockImplementation((f, ...a) => { if (f !== `/proc/${holder.pid}/stat`) return read(f, ...a); if (stat === null) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return `${holder.pid} ${stat}`; });
};
const attempt = () => withInstallLock(meta(), { id: 'install-retry' }, async () => 'done', { waitMs: 300, pollMs: 20 });

describe('the project lock of a killed update', () => {
  it('V5-16:425 an ended process that nobody collected does not hold the lock', async () => {
    lock(holder.pid); linux('(node) Z 1 2 3');
    expect(await attempt()).toBe('done');
    expect(fs.existsSync(path.join(dir, 'install.lock'))).toBe(false);
  });

  it('V5-16:425 a live holder keeps the lock: also with a misleading name, and when its state cannot be read', async () => {
    for (const stat of ['(node) S 1 2 3', '(a) Z 1) S 1 2 3', null]) {
      lock(holder.pid); linux(stat);
      await expect(attempt(), String(stat)).rejects.toMatchObject({ exitCode: INSTALL_BUSY_EXIT });
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'install.lock'), 'utf8')).pid).toBe(holder.pid);
      vi.mocked(fs.readFileSync).mockRestore(); Object.defineProperty(process, 'platform', { value: real });
    }
  });

  it('two runs that find the same dead lock never change the project at the same time', async () => {
    for (let round = 0; round < 10; round += 1) {
      lock(2 ** 30);
      let inside = 0; let most = 0;
      const job = async () => { inside += 1; most = Math.max(most, inside); await new Promise((r) => { setTimeout(r, 5); }); inside -= 1; };
      await Promise.all(Array.from({ length: 6 }, (_, i) => withInstallLock(meta(), { id: `i-${i}` }, job, { waitMs: 20_000, pollMs: 2 })));
      expect(most).toBe(1);
      expect(fs.readdirSync(dir)).toEqual([]);
    }
  });

  it('a lock taken over between looking and clearing is kept', async () => {
    lock(2 ** 30);
    const write = fsp.writeFile.bind(fsp);
    vi.spyOn(fsp, 'writeFile').mockImplementation(async (f, ...a) => { if (String(f).endsWith('.clearing')) lock(holder.pid); return write(f, ...a); });
    await expect(attempt()).rejects.toMatchObject({ exitCode: INSTALL_BUSY_EXIT });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'install.lock'), 'utf8')).pid).toBe(holder.pid);
  });

  it.runIf(real === 'linux')('V5-16:425 the same with a really uncollected process', async () => {
    // The child ends after the shell became `sleep`, which collects nobody; ended earlier, the shell itself could collect it.
    const parent = spawn('sh', ['-c', 'sleep 0.3 & echo $!; exec sleep 20'], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const pid = Number(await new Promise((r) => { parent.stdout.once('data', (d) => r(String(d).trim())); }));
      await vi.waitFor(() => expect(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')).toContain(') Z '), { timeout: 5000 });
      lock(pid); expect(await attempt()).toBe('done');
    } finally { parent.kill('SIGKILL'); }
  });
});
