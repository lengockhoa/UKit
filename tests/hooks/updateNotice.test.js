import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getUpdateNotice, isNewer, refreshCache, resolveConfig, cacheFileFor, MARKER, REGISTRY_URL } from '../../template_project/.claude/ukit/runtime/update-notice.mjs';
import { capPromptInjection } from '../../template_project/.claude/ukit/runtime/prompt-injection-cap.mjs';

const H = 3_600_000;
const NOW = 1_800_000_000_000;
let root; let home;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-proj-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-home-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit', '.ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', '.ukit', 'install.json'), JSON.stringify({ version: '5.2.30' }));
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); });

const writeCache = (obj) => { const f = cacheFileFor(home); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };
const run = (extra = {}) => {
  const spawns = [];
  const p = getUpdateNotice({ projectRoot: root, config: {}, sessionId: 's1', now: NOW, homeDir: home, env: {}, spawnRefresh: (f) => spawns.push(f), ...extra });
  return p.then((text) => ({ text, spawns }));
};

describe('update-notice', () => {
  it('compares stable semver only; prerelease latest never nags', () => {
    expect(isNewer('5.2.32', '5.2.31')).toBe(true);
    expect(isNewer('5.10.0', '5.9.9')).toBe(true);
    expect(isNewer('5.2.31', '5.2.31')).toBe(false);
    expect(isNewer('5.2.30', '5.2.31')).toBe(false);
    expect(isNewer('5.3.0-beta.1', '5.2.31')).toBe(false);
    expect(isNewer('5.2.31', '5.2.31-rc.1')).toBe(true);
    expect(isNewer('garbage', '5.2.31')).toBe(false);
  });

  it('fresh cache with a newer npm version: shows installed + npm version once per session, no refresh', async () => {
    writeCache({ checkedAt: NOW - H, latest: '5.2.32' });
    const first = await run();
    expect(first.text).toContain(MARKER);
    expect(first.text).toContain('5.2.30');
    expect(first.text).toContain('npm đã có 5.2.32');
    expect(first.text).toContain('ukit update');
    expect(first.spawns).toEqual([]);
    expect((await run()).text).toBe('');
    expect((await run({ sessionId: 's2' })).text).toContain('5.2.32');
  });

  it('up to date or no install record: silent', async () => {
    writeCache({ checkedAt: NOW - H, latest: '5.2.30' });
    expect((await run()).text).toBe('');
    fs.rmSync(path.join(root, '.claude'), { recursive: true, force: true });
    writeCache({ checkedAt: NOW - H, latest: '9.9.9' });
    expect((await run()).text).toBe('');
  });

  it('stale/missing cache starts exactly one background refresh and never waits on it', async () => {
    const a = await run();
    expect(a.text).toBe('');
    expect(a.spawns).toEqual([cacheFileFor(home)]);
    // attempt recorded: a second prompt within the retry window does not spawn again
    expect((await run()).spawns).toEqual([]);
    expect((await run({ now: NOW + 2 * H })).spawns).toHaveLength(1);
  });

  it('disabled by config, env, or under CI/test runner (no network)', async () => {
    expect(resolveConfig({ updateCheck: { enabled: false } }).enabled).toBe(false);
    expect((await run({ config: { updateCheck: { enabled: false } } })).spawns).toEqual([]);
    expect((await run({ env: { UKIT_UPDATE_CHECK: '0' } })).spawns).toEqual([]);
    expect((await run({ env: { CI: 'true' } })).spawns).toEqual([]);
    expect((await run({ env: { VITEST: 'true' } })).spawns).toEqual([]);
  });

  it('refresh writes the registry version; failures keep the old cache', async () => {
    const f = cacheFileFor(home);
    const urls = [];
    expect(await refreshCache(f, { fetchImpl: async (u) => { urls.push(u); return { ok: true, json: async () => ({ version: '5.2.40' }) }; }, now: () => 7 })).toBe(true);
    expect(urls).toEqual([REGISTRY_URL]);
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toMatchObject({ checkedAt: 7, latest: '5.2.40' });
    expect(await refreshCache(f, { fetchImpl: async () => { throw new Error('ENOTFOUND'); } })).toBe(false);
    expect(await refreshCache(f, { fetchImpl: async () => ({ ok: false }) })).toBe(false);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).latest).toBe('5.2.40');
  });

  it('a registry that stalls while sending the body is aborted by the fetch timer (cache unchanged)', async () => {
    const f = cacheFileFor(home);
    writeCache({ checkedAt: 1, latest: '5.2.30' });
    const fetchImpl = async (_u, { signal }) => ({ ok: true, json: () => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) });
    const t0 = Date.now();
    expect(await refreshCache(f, { fetchImpl, timeoutMs: 50 })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toEqual({ checkedAt: 1, latest: '5.2.30' });
  });

  it('the prompt-injection cap never trims the reminder line', () => {
    const line = `${MARKER} Dự án đang dùng UKit 5.2.30 (bản cũ) — npm đã có 5.2.32.`;
    const text = [...Array.from({ length: 50 }, (_, i) => `advisory line ${i} ${'x'.repeat(40)}`), line].join('\n');
    expect(capPromptInjection(text, 500)).toContain(line);
  });
});
