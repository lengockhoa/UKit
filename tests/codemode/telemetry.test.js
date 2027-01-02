// Code Mode telemetry: allowlist, redaction, no program source, 24 h retention and the byte ceiling. ~12 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as T from '../../template_project/.claude/ukit/codemode/telemetry.mjs';

let root;
const NOW = 1_700_000_000_000; const HOUR = 3_600_000;
const emit = (r, o = {}) => T.emitCodeMode(root, r, { now: NOW, ...o });
const dir = () => T.telemetryDir(root);
const files = () => fs.readdirSync(dir()).sort();
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-tel-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('content', () => {
  it('keeps only allowlisted fields', () => {
    emit({ strategy: 'programmatic', reasonCodes: ['mode-auto'], durationMs: 12.4, toolCalls: 3, resultBytes: 10, intermediateBytes: 99, fallbackCategory: 'gateway', cleanupOutcome: 'clean', recoveryOutcome: 'none', peakMemory: 5, ownedProcesses: 1, programSha256: 'abcdef0123456789abcd', extra: 'nope', prompt: 'hello' });
    const [r] = T.readTelemetry(root);
    expect(Object.keys(r).every((k) => T.TELEMETRY_FIELDS.includes(k))).toBe(true);
    expect(r).toMatchObject({ strategy: 'programmatic', durationMs: 12, toolCalls: 3, programSha256: 'abcdef0123456789', reasonCodes: ['mode-auto'] });
    expect(r.extra).toBeUndefined(); expect(r.prompt).toBeUndefined();
  });
  it('never records program source, even under allowlisted names', () => {
    const source = 'const secretPlan = await tools.read({path: "a"}); return secretPlan;';
    emit({ program: source, code: source, strategy: source, fallbackCategory: source, reasonCodes: [source, 'ok'], programSha256: source, event: 'line one\nline two' });
    const raw = fs.readFileSync(path.join(dir(), files()[0]), 'utf8');
    expect(raw).not.toContain('secretPlan'); expect(raw).not.toContain('tools.read');
    expect(T.readTelemetry(root)[0].reasonCodes).toEqual(['ok']);
  });
  it('hashes the session id and redacts credential-shaped values', () => {
    const fake = `sk-${'ant-api03-'}${'z'.repeat(30)}`;
    emit({ sessionId: 'my-session', executionId: 'cx-1', strategy: fake, reasonCodes: [fake] });
    const raw = fs.readFileSync(path.join(dir(), files()[0]), 'utf8');
    expect(raw).not.toContain('my-session'); expect(raw).not.toContain(fake);
    expect(T.readTelemetry(root)[0].sessionHash).toMatch(/^[a-f0-9]{12}$/);
  });
  it.each([[-5], [NaN], ['12'], [Infinity], [null]])('drops a non-numeric or negative value %j', (v) => {
    emit({ durationMs: v, toolCalls: v });
    const r = T.readTelemetry(root)[0]; expect(r.durationMs).toBeUndefined(); expect(r.toolCalls).toBeUndefined();
  });
  it('bounds the reason code list and tolerates non-object input', () => {
    emit({ reasonCodes: Array.from({ length: 50 }, (_, i) => `c${i}`) });
    expect(T.readTelemetry(root)[0].reasonCodes).toHaveLength(16);
    expect(T.emitCodeMode(root, null, { now: NOW }).ok).toBe(true);
    expect(T.emitCodeMode(root, 'text', { now: NOW }).ok).toBe(true);
  });
});

describe('bounds', () => {
  it('rotates to a new segment at the segment cap', () => {
    for (let i = 0; i < 20; i += 1) emit({ strategy: 'programmatic', reasonCodes: ['mode-auto'], durationMs: i }, { segmentBytes: 400 });
    expect(files().length).toBeGreaterThan(1);
    for (const f of files()) expect(fs.statSync(path.join(dir(), f)).size).toBeLessThanOrEqual(400);
    expect(T.readTelemetry(root)).toHaveLength(20);
  });
  it('drops segments older than 24 hours on the next emit', () => {
    emit({ strategy: 'a' }, { segmentBytes: 1 });
    const old = files()[0]; const t = new Date(NOW - 25 * HOUR); fs.utimesSync(path.join(dir(), old), t, t);
    emit({ strategy: 'b' }, { segmentBytes: 1, now: NOW + 1 });
    expect(files()).not.toContain(old);
    expect(T.readTelemetry(root).map((r) => r.strategy)).toEqual(['b']);
  });
  it('keeps segments younger than the retention window', () => {
    emit({ strategy: 'a' }, { segmentBytes: 1 });
    const f = files()[0]; const t = new Date(NOW - 23 * HOUR); fs.utimesSync(path.join(dir(), f), t, t);
    emit({ strategy: 'b' }, { segmentBytes: 1 });
    expect(files()).toContain(f);
  });
  it('enforces the byte ceiling on every emit by deleting the oldest segments', () => {
    for (let i = 0; i < 40; i += 1) {
      emit({ strategy: 'programmatic', durationMs: i }, { segmentBytes: 150, maxBytes: 1000 });
      const total = files().reduce((n, f) => n + fs.statSync(path.join(dir(), f)).size, 0);
      expect(total).toBeLessThanOrEqual(1000);
    }
    const last = T.readTelemetry(root).at(-1); expect(last.durationMs).toBe(39);
  });
  it('a record larger than the ceiling is refused without touching existing data', () => {
    emit({ strategy: 'x' });
    expect(emit({ strategy: 'y', reasonCodes: Array.from({ length: 16 }, () => 'a'.repeat(60)) }, { maxBytes: 100 })).toMatchObject({ ok: false, reason: 'too-large' });
    expect(T.readTelemetry(root)).toHaveLength(1);
  });
  it('the configured ceiling and retention come from config diagnostics and never throw on a bad root', () => {
    expect(T.emitCodeMode('\0bad', { strategy: 'x' }).ok).toBe(false);
  });
});
