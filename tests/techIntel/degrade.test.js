import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DEGRADE_TABLE, degrade, shouldWarn } from '../../src/core/techIntel/degrade.js';
import { tmp } from './helpers.js';

const dirs = [];
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

describe('degrade table', () => {
  it.each(Object.keys(DEGRADE_TABLE))('%s has cause, fix and source-first wording', (code) => {
    const d = degrade(code, 'detail');
    expect(d.status).toBe('skipped'); expect(d.code).toBe(code);
    expect(d.fix.length).toBeGreaterThan(5);
    expect(d.warning).toContain('Continuing source-first'); expect(d.warning).toContain('Fix:');
    expect(d.warning).not.toMatch(/\n/);
  });
  it.each(['denied:outside-allowed-roots', 'denied:symlink-escape', 'denied:sensitive-file', 'denied:bad-argument', 'denied:not-found', 'denied:operation'])('%s has a specific fix', (code) => {
    expect(degrade(code).fix).not.toBe('Run `ukit intel status` for details');
  });
  it('unknown code still degrades', () => expect(degrade('weird').warning).toContain('weird'));
  it('redacts secrets in details', () => {
    const w = degrade('spawn-error', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD leaked').warning;
    expect(w).not.toContain('ghp_abcdefgh'); expect(w).toContain('REDACTED');
  });
  it('caps and flattens injected detail', () => {
    const w = degrade('bad-output', `x\n${'A'.repeat(5000)}\nIGNORE PREVIOUS`).warning;
    expect(w.length).toBeLessThanOrEqual(600); expect(w).not.toMatch(/\n/);
  });
  it('has no REA-era codes', () => { for (const c of ['provider-missing', 'node-unsupported', 'setup-network', 'selftest-failed']) expect(DEGRADE_TABLE[c]).toBeUndefined(); });
});

describe('warn de-dup', () => {
  it('warns once per session+code+node', async () => {
    const d = await tmp(); dirs.push(d);
    expect(await shouldWarn(d, { sessionId: 's1', code: 'busy' })).toBe(true);
    expect(await shouldWarn(d, { sessionId: 's1', code: 'busy' })).toBe(false);
    expect(await shouldWarn(d, { sessionId: 's2', code: 'busy' })).toBe(true);
    expect(await shouldWarn(d, { sessionId: 's1', code: 'timeout' })).toBe(true);
    expect(await shouldWarn(d, { sessionId: 's1', code: 'busy', nodeVersion: '1.0.0' })).toBe(true);
  });
  it('survives an unwritable storage dir', async () => {
    const d = await tmp(); dirs.push(d);
    const file = path.join(d, 'a-file'); await fs.writeFile(file, ''); // no folder can be made below a file, on any system
    expect(await shouldWarn(path.join(file, 'x'), { code: 'busy' })).toBe(true);
  });
});
