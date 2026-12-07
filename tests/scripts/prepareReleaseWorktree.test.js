import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, isUnderTmp } from '../../scripts/release/prepare-release-worktree.mjs';

describe('prepare-release-worktree args', () => {
  it('requires --ref and --dir', () => {
    expect(() => parseArgs(['--dir', '/Volumes/x/rel'])).toThrow(/--ref is required/);
    expect(() => parseArgs(['--ref', 'abc'])).toThrow(/--dir is required/);
  });
  it('rejects unknown flags and missing values', () => {
    expect(() => parseArgs(['--bogus', '1'])).toThrow(/unknown flag/);
    expect(() => parseArgs(['--ref'])).toThrow(/missing value/);
  });
  it('refuses dirs under OS temp paths', () => {
    expect(() => parseArgs(['--ref', 'abc', '--dir', '/tmp/rel'])).toThrow(/temp/);
    expect(() => parseArgs(['--ref', 'abc', '--dir', path.join(os.tmpdir(), 'a', 'b')])).toThrow(/temp/);
    expect(isUnderTmp('/private/tmp/x')).toBe(true);
  });
  it('accepts a normal dir and defaults source to cwd', () => {
    const r = parseArgs(['--ref', 'abc', '--dir', path.join(os.homedir(), 'ukit-rel-x')], '/repo');
    expect(r.source).toBe('/repo');
    expect(r.ref).toBe('abc');
  });
});
