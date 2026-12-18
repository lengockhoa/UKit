// @test-size small
import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStaleManagedFiles, readInstallManifest } from '../../scripts/e2e/lib/update-hygiene.mjs';

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'ukit');
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const CACHE = '.ukit/storage/cache/';

describe('seed-once runtime cache stays owned (ledger, stale check, uninstall)', () => {
  it('real install -> reinstall -> uninstall: cache seeds are tracked, not stale, and removed; memory untouched by ledger', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cache-own-'));
    roots.push(root);
    const home = path.join(root, 'home'); const proj = path.join(root, 'proj');
    fs.mkdirSync(home); fs.mkdirSync(proj);
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const run = (cmd) => execFileSync(process.execPath, [BIN, cmd], { cwd: proj, env, stdio: 'pipe', timeout: 240000 });
    run('install');
    const cacheDir = path.join(proj, '.ukit', 'storage', 'cache');
    expect(fs.readdirSync(cacheDir).length).toBeGreaterThan(0);

    const ledger = () => (readInstallManifest(proj).files || []).map((e) => (typeof e === 'string' ? e : e.p));
    const cacheLedger = ledger().filter((p) => p.startsWith(CACHE));
    expect(cacheLedger.length).toBe(fs.readdirSync(cacheDir).length);
    expect(ledger().some((p) => p.startsWith('.ukit/storage/memory/'))).toBe(false);

    // pre-fix predecessor ledger listed the cache files; after an update they must not be stale
    const before = readInstallManifest(proj);
    run('install');
    const after = readInstallManifest(proj);
    expect(ledger().filter((p) => p.startsWith(CACHE))).toEqual(cacheLedger);
    expect(checkStaleManagedFiles(proj, before, after).stale.filter((p) => p.startsWith(CACHE))).toEqual([]);

    run('uninstall');
    expect(fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir) : []).toEqual([]);
  }, 400000);

  it('stale check: a path the candidate ledger still tracks is never stale; a really retired one is', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cache-stale-'));
    roots.push(dir);
    fs.mkdirSync(path.join(dir, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit/storage/cache/prompt-cache.json'), '{}');
    fs.writeFileSync(path.join(dir, '.ukit/storage/cache/gone.json'), '{}');
    const before = { files: [{ p: '.ukit/storage/cache/prompt-cache.json' }, { p: '.ukit/storage/cache/gone.json' }] };
    const after = { files: [{ p: '.ukit/storage/cache/prompt-cache.json' }] };
    expect(checkStaleManagedFiles(dir, before, after).stale).toEqual(['.ukit/storage/cache/gone.json']);
  });
});
