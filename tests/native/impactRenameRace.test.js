// @test-size small
// Regression (CI windows-11-arm, UVE #120): a transient win32 rename failure (EPERM/EBUSY/EACCES) while a concurrent
// writer holds the target must not turn a checkpoint commit into 'error'. Simulated on every OS via a renameSync spy.
import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeImpact } from '../../template_project/.claude/ukit/index/lib/impact.mjs';

const tmps = [];
afterEach(() => { vi.restoreAllMocks(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const setup = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'impact-rr-'))); tmps.push(root);
  fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b');
  return { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] };
};
const eperm = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
const leftovers = (q) => fs.readdirSync(path.join(q.stateDir, 'cache'), { recursive: true }).filter((x) => String(x).endsWith('.tmp'));

describe('impact checkpoint rename race', () => {
  it('retries a transient rename failure and still commits', () => {
    const q = setup();
    const real = fs.renameSync; let failures = 2;
    vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => { if (failures-- > 0) throw eperm(); return real(a, b); });
    const r = computeImpact(q);
    expect(r.commit).toBe('committed');
    expect(leftovers(q)).toEqual([]);
  });

  it('accepts a segment already placed with identical bytes by a concurrent writer', () => {
    const q = setup();
    expect(computeImpact(q).commit).toBe('committed');
    // Same content again with a fresh pointer: the segment exists; force its rename to fail persistently.
    fs.rmSync(path.join(q.stateDir, 'cache', 'checkpoint-p.json'));
    const segDir = path.join(q.stateDir, 'cache', 'segments');
    const seg = fs.readdirSync(segDir).find((x) => x.endsWith('.json'));
    const body = fs.readFileSync(path.join(segDir, seg));
    const real = fs.readFileSync; let firstRead = true;
    // First read of the segment reports a mismatch (as if a racer was mid-write), later reads see the finished bytes.
    vi.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => {
      if (String(p).endsWith(seg) && firstRead) { firstRead = false; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); }
      return real(p, ...rest);
    });
    const realRename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => { if (String(b).endsWith(seg)) throw eperm(); return realRename(a, b); });
    const r = computeImpact(q);
    expect(r.commit).toBe('committed');
    expect(fs.readFileSync(path.join(segDir, seg)).equals(body)).toBe(true);
    expect(leftovers(q)).toEqual([]);
  });

  it('never accepts a segment whose bytes do not match the digest', () => {
    const q = setup();
    expect(computeImpact(q).commit).toBe('committed');
    fs.rmSync(path.join(q.stateDir, 'cache', 'checkpoint-p.json'));
    const segDir = path.join(q.stateDir, 'cache', 'segments');
    const seg = fs.readdirSync(segDir).find((x) => x.endsWith('.json'));
    fs.writeFileSync(path.join(segDir, seg), 'junk'); // corrupt / half-written segment at the target
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw eperm(); });
    expect(computeImpact(q).commit).toBe('error');
    expect(fs.existsSync(path.join(q.stateDir, 'cache', 'checkpoint-p.json'))).toBe(false);
    expect(leftovers(q)).toEqual([]);
  });

  it('still reports a non-transient rename failure as error', () => {
    const q = setup();
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); });
    expect(computeImpact(q).commit).toBe('error');
    expect(leftovers(q)).toEqual([]);
  });
});
