import { afterEach, describe, expect, it, vi } from 'vitest';
import { degrade } from '../../src/core/techIntel/degrade.js';
import { ensureReaProvider, formatReaWarningBox, reaSkipReason } from '../../src/core/techIntel/sync.js';

const io = () => { const logs = []; const warns = []; return { logs, warns, log: (l) => logs.push(l), warn: (l) => warns.push(l) }; };
const clean = {}; // env without test markers
afterEach(() => vi.restoreAllMocks());

describe('reaSkipReason', () => {
  it.each([[{ UKIT_SKIP_REA: '1' }, [], 'UKIT_SKIP_REA=1'], [{ VITEST: 'true' }, [], 'test environment'], [{ NODE_ENV: 'test' }, [], 'test environment'], [{}, ['--no-rea'], '--no-rea'], [{}, [], null]])('%j %j', (env, argv, want) => expect(reaSkipReason({ env, argv })).toBe(want));
});

describe('ensureReaProvider', () => {
  it('installs on missing and logs the message', async () => {
    const o = io(); const sync = vi.fn(async () => ({ status: 'installed', message: 'REA 6.7.0 installed and verified' }));
    const r = await ensureReaProvider({ ...o, env: clean, sync });
    expect(sync).toHaveBeenCalledOnce(); expect(r.status).toBe('installed');
    expect(o.logs).toContain('[UKit] REA 6.7.0 installed and verified'); expect(o.warns).toEqual([]);
  });
  it('node-unsupported prints the multi-line warning box and does not throw', async () => {
    const o = io(); const sync = async () => ({ ...degrade('node-unsupported', 'Node 20'), fix: 'Upgrade Node' });
    await ensureReaProvider({ ...o, env: clean, sync });
    const text = o.warns.join('\n');
    expect(o.warns.length).toBeGreaterThanOrEqual(5);
    expect(text).toMatch(/Technical Intelligence \(REA\) is not active/); expect(text).toMatch(/To enable: Upgrade Node, then run `ukit rea setup`/); expect(text).toMatch(/works normally without it/);
  });
  it('disabled (noop) is silent', async () => {
    const o = io(); await ensureReaProvider({ ...o, env: clean, sync: async () => ({ status: 'noop', message: 'REA disabled — skipped' }) });
    expect(o.logs).toEqual([]); expect(o.warns).toEqual([]);
  });
  it.each([[{ UKIT_SKIP_REA: '1' }, []], [{ VITEST: '1' }, []], [clean, ['--no-rea']]])('guard %j %j never syncs', async (env, argv) => {
    const o = io(); const sync = vi.fn();
    const r = await ensureReaProvider({ ...o, env, argv, sync });
    expect(sync).not.toHaveBeenCalled(); expect(r.status).toBe('guarded'); expect(o.logs.length).toBe(1);
  });
  it('install context skips when update already synced; update context still runs', async () => {
    const sync = vi.fn(async () => ({ status: 'up-to-date', message: 'x' }));
    expect((await ensureReaProvider({ ...io(), env: { UKIT_REA_SYNC_DONE: '1' }, sync })).status).toBe('already-synced');
    expect(sync).not.toHaveBeenCalled();
    await ensureReaProvider({ ...io(), context: 'update', env: { UKIT_REA_SYNC_DONE: '1' }, sync });
    expect(sync).toHaveBeenCalledOnce();
  });
  it('a throwing sync becomes a warning box', async () => {
    const o = io(); await ensureReaProvider({ ...o, env: clean, sync: async () => { throw new Error('kaboom'); } });
    expect(o.warns.join('\n')).toMatch(/not active/);
  });
  it('box lists cause and fix', () => expect(formatReaWarningBox(degrade('npm-missing')).join('\n')).toMatch(/npm was not found/));
});
