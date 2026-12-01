import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { runTechIntel } from '../../src/core/techIntel/run.js';
import { listRuns } from '../../src/core/techIntel/lifecycle.js';
import { cacheStatus, listEnvelopes } from '../../src/core/techIntel/store.js';
import { cannedScript, makeApp, makeFakeProvider, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

async function world(script = cannedScript(), files) {
  const proj = await mk(); const home = await mk();
  await makeApp(path.join(proj, 'dist'), files);
  await makeFakeProvider(home, script);
  return { proj, home };
}
const go = (w, extra = {}) => runTechIntel({ projectRoot: w.proj, homeDir: w.home, op: 'js-app', target: 'dist', gap: 'g', question: 'q', config: { timeoutMs: 8000 }, ...extra });

describe('runTechIntel no-new-evidence stop rule', () => {
  it('same question + same digest returns no-new-evidence with the previous id', async () => {
    const w = await world(); const a = await go(w); const b = await go(w);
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
    const e1 = await go(w, { question: '', forceStatic: true }); const e2 = await go(w, { question: '', forceStatic: true });
    expect(e1.status).not.toBe('no-new-evidence'); expect(e2.status).not.toBe('no-new-evidence');
  });
});

describe('runTechIntel happy path and cache', () => {
  it('completes, writes envelope + run record, never leaves tmp dirs', async () => {
    const w = await world(); const r = await go(w);
    expect(r.status).toBe('completed'); expect(r.cacheHit).toBe(false);
    expect((await listRuns(w.proj))[0].state).toBe('completed');
    expect((await listEnvelopes(w.proj)).length).toBe(1);
    expect(await fs.readdir(path.join(w.proj, '.ukit/storage/tech-intel/tmp'))).toEqual([]);
  });
  it('second identical run hits cache and mints a NEW envelope', async () => {
    const w = await world(); const a = await go(w); const b = await go(w, { question: 'q2' });
    expect(b.cacheHit).toBe(true); expect(b.evidenceId).not.toBe(a.evidenceId);
    expect((await cacheStatus(w.proj)).entries).toBe(1); expect((await listEnvelopes(w.proj)).length).toBe(2);
  });
  it('same content at another path shares the cached result', async () => {
    const w = await world(); await go(w);
    await makeApp(path.join(w.proj, 'dist2'));
    expect((await go(w, { target: 'dist2', forceStatic: true, question: 'q2' })).cacheHit).toBe(true);
  });
  it('content change is a cache miss', async () => {
    const w = await world(); await go(w);
    await fs.writeFile(path.join(w.proj, 'dist', 'index.js'), 'changed');
    expect((await go(w)).cacheHit).toBe(false);
  });
  it('cache hit re-runs authorization (admission narrowed after caching)', async () => {
    const w = await world(); await go(w);
    await fs.writeFile(path.join(w.proj, 'dist', '.env'), 'K=v');
    expect((await go(w)).code).toBe('denied:sensitive-file');
  });
  it('cache hit honours owner STOP', async () => {
    const w = await world(); await go(w);
    const { setStop } = await import('./helpers.js'); await setStop(w.proj, 'sess1');
    expect((await go(w, { sessionId: 'sess1' })).code).toBe('stop-active');
  });
  it('source dir yields source-first decision without spawning', async () => {
    const w = await world(); await makeApp(path.join(w.proj, 'src'));
    const r = await go(w, { target: 'src' });
    expect(r.status).toBe('decision'); expect(r.decision.action).toBe('source-first');
  });
  it('compare diffs two targets as inference', async () => {
    const w = await world(); await makeApp(path.join(w.proj, 'dist2'), { 'index.js': 'other' });
    const r = await runTechIntel({ projectRoot: w.proj, homeDir: w.home, op: 'compare', targets: ['dist', 'dist2'], gap: 'g', config: { timeoutMs: 8000 } });
    expect(r.status).toBe('completed'); expect(r.envelope.target.compareWith.relPath).toBe('dist2');
  });
});

describe('runTechIntel failures all warn and skip', () => {
  it('disabled', async () => expect((await go(await world(), { config: { enabled: false } })).code).toBe('disabled'));
  it('denied op', async () => expect((await go(await world(), { op: 'frida' })).code).toBe('denied:operation'));
  it('outside project', async () => expect((await go(await world(), { target: '/etc' })).code).toBe('denied:outside-allowed-roots'));
  it('option-like target', async () => expect((await go(await world(), { target: '--help' })).code).toBe('denied:bad-argument'));
  it('missing provider', async () => {
    const proj = await mk(); await makeApp(path.join(proj, 'dist'));
    expect((await runTechIntel({ projectRoot: proj, homeDir: await mk(), op: 'js-app', target: 'dist', gap: 'g' })).code).toBe('provider-missing');
  });
  it('unsupported node', async () => {
    const w = await world(); expect((await go(w, { nodeVersion: '20.18.3' })).code).toBe('node-unsupported');
  });
  it('artifact on a directory is target-unsupported', async () => expect((await go(await world(), { op: 'artifact' })).code).toBe('target-unsupported'));
  it('crashing provider -> spawn-error, run failed', async () => {
    const w = await world('process.exit(3)'); const r = await go(w);
    expect(r.status).toBe('skipped'); expect(r.code).toBe('spawn-error');
    expect((await listRuns(w.proj))[0].state).toBe('failed');
  });
  it('bad output', async () => expect((await go(await world('process.stdout.write("not json")'))).code).toBe('bad-output'));
  it('json without normalized_result is bad-output', async () => expect((await go(await world('process.stdout.write("{}")'))).code).toBe('bad-output'));
  it('hang -> timeout', async () => {
    const w = await world('setTimeout(()=>{},60000)'); const r = await go(w, { config: { timeoutMs: 700 } });
    expect(r.code).toBe('timeout'); expect((await listRuns(w.proj))[0].state).toBe('timeout');
  });
  it('output overflow -> budget-exceeded', async () => {
    const w = await world('process.stdout.write("x".repeat(200000))'); expect((await go(w, { config: { timeoutMs: 8000, maxOutputBytes: 1000 } })).code).toBe('budget-exceeded');
  });
  it('target mutated mid-run -> target-changed and nothing cached', async () => {
    const w = await world(); const target = path.join(w.proj, 'dist', 'index.js');
    const script = cannedScript(`fs.writeFileSync(${JSON.stringify(target)}, 'mutated by provider');`);
    await makeFakeProvider(w.home, script);
    const r = await go(w);
    expect(r.code).toBe('target-changed'); expect((await cacheStatus(w.proj)).entries).toBe(0);
  });
  it('second concurrent run gets busy', async () => {
    const w = await world('setTimeout(()=>{},3000)');
    const first = go(w, { forceStatic: true, config: { timeoutMs: 1500 } });
    await new Promise((r) => setTimeout(r, 400));
    await makeApp(path.join(w.proj, 'dist2'), { 'index.js': 'z' });
    expect((await go(w, { target: 'dist2', forceStatic: true, lockWaitMs: 100 })).code).toBe('busy');
    await first;
  });
  it('secret in provider failure detail never reaches the warning', async () => {
    const w = await world('console.error("ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD"); process.exit(2)');
    const r = await go(w); expect(JSON.stringify(r)).not.toContain('ghp_abcdefgh');
  });
});
