import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sweepTelemetryDir } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w65-ret-')); tmps.push(d); return d; };
const put = (d, name, ageMs, now) => { const p = path.join(d, name); fs.writeFileSync(p, '{}\n'); const t = (now - ageMs) / 1000; fs.utimesSync(p, t, t); };

describe('telemetry retention sweep', () => {
  it('removes only files older than the max age', () => {
    const d = mk(); const now = Date.now();
    put(d, 'old.jsonl', 10 * 86400000, now); put(d, 'new.jsonl', 1000, now);
    const r = sweepTelemetryDir(d, { now: () => now, maxAgeMs: 5 * 86400000 });
    expect(r.removed).toBe(1);
    expect(fs.readdirSync(d)).toEqual(['new.jsonl']);
  });
  it('enforces the count cap by evicting the oldest first', () => {
    const d = mk(); const now = Date.now();
    for (let i = 0; i < 5; i++) put(d, `s${i}.jsonl`, (5 - i) * 1000, now);
    sweepTelemetryDir(d, { now: () => now, maxFiles: 3 });
    expect(fs.readdirSync(d).sort()).toEqual(['s2.jsonl', 's3.jsonl', 's4.jsonl']);
  });
  it('never touches foreign entries and bounds removals per sweep', () => {
    const d = mk(); const now = Date.now();
    put(d, 'keep.txt', 99 * 86400000, now);
    for (let i = 0; i < 6; i++) put(d, `o${i}.jsonl`, 99 * 86400000, now);
    const r = sweepTelemetryDir(d, { now: () => now, maxRemovals: 2 });
    expect(r.removed).toBe(2);
    expect(fs.existsSync(path.join(d, 'keep.txt'))).toBe(true);
    expect(fs.readdirSync(d).filter((n) => n.endsWith('.jsonl'))).toHaveLength(4);
  });
  it('a missing directory is a no-op', () => {
    expect(sweepTelemetryDir(path.join(mk(), 'nope'))).toEqual({ scanned: 0, removed: 0 });
  });
});
