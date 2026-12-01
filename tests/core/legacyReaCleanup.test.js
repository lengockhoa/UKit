import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeLegacyRea, legacyReaDir, formatLegacyReaResult } from '../../src/core/legacyReaCleanup.js';

let home;
beforeEach(() => { home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-legacyrea-'))); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const mk = (rel, content = '{}') => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };

describe('removeLegacyRea', () => {
  it('absent when nothing was installed', async () => {
    expect((await removeLegacyRea({ homeDir: home })).status).toBe('absent');
  });

  it('removes a UKit-managed provider (active.json) and the empty providers dir', async () => {
    mk('.ukit/providers/rea/active.json');
    mk('.ukit/providers/rea/6.7.0-6789738d/node_modules/rea-agents/package.json');
    const r = await removeLegacyRea({ homeDir: home });
    expect(r.status).toBe('removed');
    expect(fs.existsSync(legacyReaDir(home))).toBe(false);
    expect(fs.existsSync(path.join(home, '.ukit/providers'))).toBe(false);
    expect(fs.existsSync(path.join(home, '.ukit'))).toBe(true);
    expect(formatLegacyReaResult(r)).toContain('Removed legacy REA provider');
  });

  it('recognises a receipt-only install and keeps sibling providers', async () => {
    mk('.ukit/providers/rea/6.7.0-x/ukit-provider.json');
    mk('.ukit/providers/other/keep.txt', 'x');
    expect((await removeLegacyRea({ homeDir: home })).status).toBe('removed');
    expect(fs.existsSync(path.join(home, '.ukit/providers/other/keep.txt'))).toBe(true);
  });

  it('skips a directory without UKit markers', async () => {
    mk('.ukit/providers/rea/user-notes.txt', 'mine');
    const r = await removeLegacyRea({ homeDir: home });
    expect(r).toMatchObject({ status: 'skipped', reason: 'not-ukit-managed' });
    expect(fs.existsSync(path.join(home, '.ukit/providers/rea/user-notes.txt'))).toBe(true);
    expect(formatLegacyReaResult(r)).toBeNull();
  });

  it('never follows a symlinked provider dir', async () => {
    mk('outside/active.json');
    fs.mkdirSync(path.join(home, '.ukit/providers'), { recursive: true });
    fs.symlinkSync(path.join(home, 'outside'), legacyReaDir(home));
    expect((await removeLegacyRea({ homeDir: home })).status).toBe('skipped');
    expect(fs.existsSync(path.join(home, 'outside/active.json'))).toBe(true);
  });
});
