// @test-size medium
// V5-18 measured native choice (wave 9): real reading/index costs are profiled in committed evidence, the Rust path is
// selected only on parity plus a material win, labeled discovery holds before and after the backend swap, and the
// selected implementation stays under its fallback controls (crash, disable, malformed request) with exact status.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  resetNativeBackendCache, getLastNativeStatus, runNativeOp, resolveNativeBackend,
} from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { classifyResults, comparePair, decide } from '../../scripts/bench/native-parity.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const EV = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-18-native-parity.json'), 'utf8'));
const FIX = path.join(REPO, 'tests/fixtures/native-parity');
const LABELS = JSON.parse(fs.readFileSync(path.join(FIX, 'labels.json'), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const TRUTH = Object.fromEntries(LABELS.expected.map((rel) => [rel, sha(fs.readFileSync(path.join(FIX, 'project', rel)))]));
const hostBin = resolveHostBinary();
const posix = process.platform !== 'win32';

const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w91-native-'))); tmps.push(d); return d; };
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});
const asResults = (files, root) => files.map((f) => ({ path: path.relative(root, f.absolutePath).split(path.sep).join('/'), sha256: f.sha256 }));
async function discoverWith(env, root) {
  process.env.UKIT_NATIVE = env.UKIT_NATIVE ?? '';
  if (env.UKIT_NATIVE_BIN) process.env.UKIT_NATIVE_BIN = env.UKIT_NATIVE_BIN; else delete process.env.UKIT_NATIVE_BIN;
  resetNativeBackendCache();
  const files = await discoverProjectFiles(root);
  return { results: asResults(files, root), status: getLastNativeStatus() };
}

describe('V5-18 profiled costs drive the native choice', () => {
  // V5-18 #162
  it('the committed profile measures reading, index build, incremental update and query costs for the JS reference', () => {
    expect(EV.js.status).toBe('measured');
    for (const k of ['discoverMs', 'coldIndexMs', 'incrementalUpdateMs', 'queryLatencyMs']) {
      expect(EV.js[k].samples).toBeGreaterThanOrEqual(3);
      expect(EV.js[k].minMs).toBeLessThanOrEqual(EV.js[k].medianMs);
    }
    expect(EV.native.coldMs.samples).toBe(EV.runs);
    expect(EV.native.coldIndexMs).toMatch(/^N\/A/);
  });

  // V5-18 #163 #425
  it('the committed decision recomputes from its own measurements: parity holds but no material win keeps JS', () => {
    const parity = comparePair(EV.js.details, EV.native.details);
    expect(parity).toEqual(EV.parity);
    expect(decide({ native: EV.native, parity })).toEqual(EV.decision);
    expect(EV.native.jsColdMs.medianMs / EV.native.coldMs.medianMs).toBeLessThan(2);
  });

  // V5-18 #163
  it('Rust is selected only where it is a material bottleneck win: 2x faster with parity, never without parity', () => {
    const native = (n, j) => ({ status: 'measured', coldMs: { medianMs: n }, jsColdMs: { medianMs: j } });
    expect(decide({ native: native(5, 10), parity: { identical: true } }).decision).toBe('consider-native');
    expect(decide({ native: native(5.1, 10), parity: { identical: true } }).decision).toBe('keep-js');
    expect(decide({ native: native(1, 100), parity: { identical: false } }).reason).toBe('native result is not identical to JS on the labeled set');
  });

  // V5-18 #425
  it('an unmeasured native candidate is UNKNOWN and is never reported as a verified migration', () => {
    expect(decide({ native: { status: 'UNKNOWN' }, parity: { identical: true } })).toEqual({ decision: 'keep-js', reason: 'native not measured on this platform (UNKNOWN); nothing to compare' });
  });

  // V5-18 #162
  it('the scale run profiles the real template tree, not only the small fixture, and records memory for both paths', () => {
    expect(EV.scaleRun.root).toBe('template_project');
    expect(EV.scaleRun.fileCount).toBeGreaterThan(100);
    expect(EV.scaleRun.jsDiscoverMs.samples).toBe(5);
    expect(EV.scaleRun.nativePeakRssKb).toBeGreaterThan(0);
    expect(EV.scaleRun.jsChildPeakRssKb).toBeGreaterThan(0);
  });
});

describe('V5-18 labeled discovery before and after replacement', () => {
  // V5-18 #362
  it('the JS path finds every labeled file with its committed bytes and skips every labeled absent file', async () => {
    const { results, status } = await discoverWith({ UKIT_NATIVE: '0' }, path.join(FIX, 'project'));
    const c = classifyResults(results, LABELS, TRUTH);
    expect(c.counts).toEqual({ exactCorrect: LABELS.expected.length, missing: 0, stale: 0, misplaced: 0 });
    expect(status).toMatchObject({ backend: 'js', reason: 'disabled' });
  });

  // V5-18 #362 #424
  it.skipIf(!hostBin)('the native path gives identical labeled results and its status names the native backend', async () => {
    const root = path.join(FIX, 'project');
    const js = classifyResults((await discoverWith({ UKIT_NATIVE: '0' }, root)).results, LABELS, TRUTH);
    const nat = await discoverWith({ UKIT_NATIVE_BIN: hostBin }, root);
    expect(nat.status).toMatchObject({ backend: 'native', source: 'override' });
    const n = classifyResults(nat.results, LABELS, TRUTH);
    expect(comparePair(js, n)).toEqual({ identical: true });
  });

  // V5-18 #424
  it.skipIf(!hostBin)('a post-edit rediscovery reflects the edited bytes on both paths', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'export const a = 1;\n');
    await discoverWith({ UKIT_NATIVE_BIN: hostBin }, root);
    fs.writeFileSync(path.join(root, 'a.js'), 'export const a = 2;\n');
    const want = sha('export const a = 2;\n');
    expect((await discoverWith({ UKIT_NATIVE_BIN: hostBin }, root)).results).toEqual([{ path: 'a.js', sha256: want }]);
    expect((await discoverWith({ UKIT_NATIVE: '0' }, root)).results).toEqual([{ path: 'a.js', sha256: want }]);
  });
});

describe('V5-18 the selected implementation stays under its controls', () => {
  function fakeBin(script) {
    const p = path.join(mk(), 'fake-native');
    fs.writeFileSync(p, `#!${process.execPath}\n${script}\n`, { mode: 0o755 });
    return p;
  }

  // V5-18 #166
  it.skipIf(!posix)('a crashing native binary falls back to identical JS records and disables itself for the process', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'x.js'), 'x\n');
    const bin = fakeBin("process.stdin.on('data',()=>{});process.stdin.on('end',()=>{process.stdout.write('not json');});");
    const r = await discoverWith({ UKIT_NATIVE_BIN: bin }, root);
    expect(r.results).toEqual([{ path: 'x.js', sha256: sha('x\n') }]);
    expect(r.status).toMatchObject({ backend: 'js', reason: 'crashed' });
    expect(resolveNativeBackend({ env: process.env })).toEqual({ ok: false, reason: 'crashed' });
  });

  // V5-18 #166
  it.skipIf(!hostBin)('a request error such as a missing root is typed and does not disable the native backend', async () => {
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: hostBin };
    const r = await runNativeOp('discover', { root: path.join(mk(), 'gone'), extensions: ['.js'], excludedDirs: [] }, { env });
    expect(r).toMatchObject({ ok: false, reason: 'root-unavailable' });
    expect(resolveNativeBackend({ env })).toMatchObject({ ok: true, source: 'override' });
  });

  // V5-18 #166
  it('a missing override binary is not-installed with the path named, and discovery still answers through JS', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'y.js'), 'y\n');
    const missing = path.join(root, 'nope-native');
    expect(resolveNativeBackend({ env: { UKIT_NATIVE_BIN: missing } })).toEqual({ ok: false, reason: 'not-installed', detail: missing });
    resetNativeBackendCache();
    const r = await discoverWith({ UKIT_NATIVE_BIN: missing }, root);
    expect(r.results).toEqual([{ path: 'y.js', sha256: sha('y\n') }]);
    expect(r.status).toMatchObject({ backend: 'js', reason: 'not-installed', detail: missing });
  });
});
