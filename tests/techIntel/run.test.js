import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { runTechIntel, stillSamePath } from '../../src/core/techIntel/run.js';
import { listRuns } from '../../src/core/techIntel/lifecycle.js';
import { cacheStatus, listEnvelopes } from '../../src/core/techIntel/store.js';
import { makeApp, setStop, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

const FILES = { 'index.js': "ipcMain.handle('app:open', () => 1); module.exports = { open: 1 };\n", 'package.json': '{"name":"x","version":"1.0.0","main":"index.js"}' };
async function world(files = FILES) {
  const proj = await mk(); const home = await mk();
  await makeApp(path.join(proj, 'dist'), files);
  return { proj, home };
}
const go = (w, extra = {}) => runTechIntel({ projectRoot: w.proj, homeDir: w.home, op: 'recon', target: 'dist', gap: 'g', question: 'q', config: { timeoutMs: 8000 }, ...extra });

describe('runTechIntel no-new-evidence stop rule', () => {
  it('same question + same digest returns no-new-evidence with the previous id', async () => {
    const w = await world(); const a = await go(w); const b = await go(w);
    expect(a.status).toBe('completed');
    expect(b.status).toBe('no-new-evidence'); expect(b.evidenceId).toBe(a.evidenceId);
    expect(b.info).toContain('--force'); expect((await listEnvelopes(w.proj)).length).toBe(1);
  });
  it('a different question runs', async () => {
    const w = await world(); await go(w);
    expect((await go(w, { question: 'other question' })).status).toBe('completed');
  });
  it('--force runs again; empty question never short-circuits', async () => {
    const w = await world(); await go(w);
    expect((await go(w, { force: true })).status).toBe('completed');
    expect((await go(w, { question: '' })).status).not.toBe('no-new-evidence');
    expect((await go(w, { question: '' })).status).not.toBe('no-new-evidence');
  });
});

describe('runTechIntel happy path and cache', () => {
  it('completes with lean observations, writes envelope + run record', async () => {
    const w = await world(); const r = await go(w);
    expect(r.status).toBe('completed'); expect(r.cacheHit).toBe(false);
    expect(r.envelope.provider.id).toBe('lean');
    expect(JSON.stringify(r.envelope.observations)).toContain('app:open');
    expect((await listRuns(w.proj))[0].state).toBe('completed');
    expect((await listEnvelopes(w.proj)).length).toBe(1);
  });
  it('second identical run hits cache and mints a NEW envelope', async () => {
    const w = await world(); const a = await go(w); const b = await go(w, { question: 'q2' });
    expect(b.cacheHit).toBe(true); expect(b.evidenceId).not.toBe(a.evidenceId);
    expect((await cacheStatus(w.proj)).entries).toBe(1); expect((await listEnvelopes(w.proj)).length).toBe(2);
  });
  it('finds change the cache key', async () => {
    const w = await world(); await go(w);
    const r = await go(w, { question: 'q2', finds: ['module.exports'] });
    expect(r.cacheHit).toBe(false); expect(JSON.stringify(r.envelope.observations)).toContain('module.exports');
  });
  it('same content at another path shares the cached result', async () => {
    const w = await world(); await go(w);
    await makeApp(path.join(w.proj, 'dist2'), FILES);
    expect((await go(w, { target: 'dist2', question: 'q2', forceStatic: true })).cacheHit).toBe(true);
  });
  it('content change is a cache miss', async () => {
    const w = await world(); await go(w);
    await fs.writeFile(path.join(w.proj, 'dist', 'index.js'), 'changed');
    expect((await go(w)).cacheHit).toBe(false);
  });
  it('cache hit re-runs admission (sensitive file added after caching)', async () => {
    const w = await world(); await go(w);
    await fs.writeFile(path.join(w.proj, 'dist', '.env'), 'K=v');
    expect((await go(w)).code).toBe('denied:sensitive-file');
  });
  it('cache hit honours owner STOP', async () => {
    const w = await world(); await go(w); await setStop(w.proj, 'sess1');
    expect((await go(w, { sessionId: 'sess1' })).code).toBe('stop-active');
  });
  it('source dir yields source-first decision without recon', async () => {
    const w = await world(); await makeApp(path.join(w.proj, 'src'));
    const r = await go(w, { target: 'src' });
    expect(r.status).toBe('decision'); expect(r.decision.action).toBe('source-first');
  });
  it('compare diffs two targets as inference', async () => {
    const w = await world(); await makeApp(path.join(w.proj, 'dist2'), { 'index.js': 'module.exports = { other: 1 };', 'package.json': '{"name":"x","version":"2.0.0","main":"index.js"}' });
    const r = await runTechIntel({ projectRoot: w.proj, homeDir: w.home, op: 'compare', targets: ['dist', 'dist2'], gap: 'g', config: { timeoutMs: 8000 } });
    expect(r.status).toBe('completed'); expect(r.envelope.target.compareWith.relPath).toBe('dist2');
    expect(r.envelope.observations.some((o) => o.kind === 'diff')).toBe(true);
  });
  it('a recon of a single file works (wasm)', async () => {
    const w = await world(); await fs.writeFile(path.join(w.proj, 'm.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    const r = await go(w, { target: 'm.wasm' });
    expect(r.status).toBe('completed'); expect(r.envelope.targetType).toBe('wasm');
  });
});

describe('runTechIntel failures all warn and skip', () => {
  it('disabled', async () => expect((await go(await world(), { config: { enabled: false } })).code).toBe('disabled'));
  it('denied op (REA-era ops are gone)', async () => {
    for (const op of ['frida', 'js-app', 'artifact']) expect((await go(await world(), { op })).code).toBe('denied:operation');
  });
  it('outside project', async () => expect((await go(await world(), { target: '/etc' })).code).toBe('denied:outside-allowed-roots'));
  it('option-like target', async () => expect((await go(await world(), { target: '--help' })).code).toBe('denied:bad-argument'));
  it('compare needs two targets', async () => expect((await go(await world(), { op: 'compare', targets: ['dist'] })).code).toBe('denied:bad-argument'));
  it('aborted signal -> cancelled', async () => {
    const ac = new AbortController(); ac.abort();
    expect((await go(await world(), { signal: ac.signal })).code).toBe('cancelled');
  });
  it('secret in the target never reaches the envelope', async () => {
    const w = await world({ 'index.js': "var t = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD'; module.exports = 1;", 'package.json': '{"name":"x"}' });
    const r = await go(w, { finds: ['ghp_'] });
    expect(JSON.stringify(r.envelope)).not.toContain('ghp_abcdefgh');
  });
});

describe('stillSamePath (admission -> read window)', () => {
  it('accepts the admitted dir, rejects a symlink swapped in or a type change', async () => {
    const base = await fs.realpath(await tmp());
    const dir = path.join(base, 'app'); await fs.mkdir(dir);
    expect(await stillSamePath(dir, 'directory')).toBe(true);
    expect(await stillSamePath(dir, 'file')).toBe(false);
    const other = path.join(base, 'other'); await fs.mkdir(other);
    await fs.rm(dir, { recursive: true }); await fs.symlink(other, dir);
    expect(await stillSamePath(dir, 'directory')).toBe(false);
    expect(await stillSamePath(path.join(base, 'gone'), 'directory')).toBe(false);
    await fs.rm(base, { recursive: true, force: true });
  });
});
