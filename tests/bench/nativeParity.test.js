// V5-18 native parity harness: classification/comparison logic with synthetic results.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyResults, comparePair, decide, parseTimeOutput } from '../../scripts/bench/native-parity.mjs';

const labels = { expected: ['a.js', 'b.py', 'c.json'], absent: ['vendor/x.js'] };
const truth = { 'a.js': 'h1', 'b.py': 'h2', 'c.json': 'h3' };

describe('native parity classification', () => {
  it('counts exact-correct, missing, stale, misplaced', () => {
    const r = classifyResults([{ path: 'a.js', sha256: 'h1' }, { path: 'b.py', sha256: 'WRONG' }, { path: 'vendor/x.js', sha256: 'z' }], labels, truth);
    expect(r.counts).toEqual({ exactCorrect: 1, missing: 1, stale: 1, misplaced: 1 });
    expect(r.missing).toEqual(['c.json']);
    expect(r.stale).toEqual(['b.py']);
  });
  it('a perfect result has zero defects; null results count everything missing', () => {
    const all = Object.entries(truth).map(([path, sha256]) => ({ path, sha256 }));
    expect(classifyResults(all, labels, truth).counts).toEqual({ exactCorrect: 3, missing: 0, stale: 0, misplaced: 0 });
    expect(classifyResults(null, labels, truth).counts.missing).toBe(3);
  });
  it('comparePair detects identical and divergent candidates', () => {
    const a = classifyResults([{ path: 'a.js', sha256: 'h1' }], labels, truth);
    const b = classifyResults([{ path: 'a.js', sha256: 'h1' }], labels, truth);
    const c = classifyResults([{ path: 'a.js', sha256: 'h1' }, { path: 'q.js', sha256: 'x' }], labels, truth);
    expect(comparePair(a, b).identical).toBe(true);
    expect(comparePair(a, c).identical).toBe(false);
  });
  it('parseTimeOutput reads darwin and linux forms, else UNKNOWN', () => {
    expect(parseTimeOutput('  2048000  maximum resident set size\n').peakRssKb).toBe(2000);
    expect(parseTimeOutput('\tMaximum resident set size (kbytes): 1234\n').peakRssKb).toBe(1234);
    expect(parseTimeOutput('nothing').peakRssKb).toBe('UNKNOWN');
  });
  it('decide keeps JS without native, without parity, or without a material win', () => {
    expect(decide({ native: { status: 'UNKNOWN' }, parity: {} }).decision).toBe('keep-js');
    expect(decide({ native: { status: 'measured', coldMs: { medianMs: 1 }, jsColdMs: { medianMs: 9 } }, parity: { identical: false } }).decision).toBe('keep-js');
    expect(decide({ native: { status: 'measured', coldMs: { medianMs: 9 }, jsColdMs: { medianMs: 7 } }, parity: { identical: true } }).decision).toBe('keep-js');
    expect(decide({ native: { status: 'measured', coldMs: { medianMs: 2 }, jsColdMs: { medianMs: 9 } }, parity: { identical: true } }).decision).toBe('consider-native');
  });
  it('committed fixtures include malformed/unsupported files and every label exists on disk', () => {
    const dir = path.resolve('tests/fixtures/native-parity');
    const l = JSON.parse(fs.readFileSync(path.join(dir, 'labels.json'), 'utf8'));
    for (const rel of [...l.expected, ...l.absent]) expect(fs.existsSync(path.join(dir, 'project', rel)), rel).toBe(true);
    expect(l.expected.some((r) => /malformed|truncated|invalid/.test(r))).toBe(true);
    expect(l.absent.some((r) => r.endsWith('.xyz'))).toBe(true);
  });
  it('evidence JSON carries no absolute machine paths', () => {
    const p = path.resolve('docs/release/evidence/v5-18-native-parity.json');
    if (!fs.existsSync(p)) return;
    expect(fs.readFileSync(p, 'utf8')).not.toMatch(/\/Users|\/var\/folders|\/private|\/Volumes/);
  });
});
