import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'ukit');
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

describe('runtime cache is seed-once state (regression: an update reset live hook state)', () => {
  it('a second install keeps hook-written compact-pressure state and writes no backup of it', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cache-seed-'));
    roots.push(root);
    const home = path.join(root, 'home'); const proj = path.join(root, 'proj');
    fs.mkdirSync(home); fs.mkdirSync(proj);
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const run = () => execFileSync(process.execPath, [BIN, 'install'], { cwd: proj, env, stdio: 'pipe', timeout: 240000 });
    run();
    const live = path.join(proj, '.ukit', 'storage', 'cache', 'compact-pressure.json');
    const mutated = `${JSON.stringify({ updatedAt: 1234567, phase: 'monitor', marker: 'live-state-7' })}\n`;
    fs.writeFileSync(live, mutated);
    run();
    expect(fs.readFileSync(live, 'utf8')).toBe(mutated);
    const bk = path.join(proj, '.claude', 'ukit', '.ukit', 'backups', '.ukit', 'storage', 'cache');
    expect(fs.existsSync(bk) ? fs.readdirSync(bk).filter((f) => f.startsWith('compact-pressure')) : []).toEqual([]);
  }, 300000);
});
