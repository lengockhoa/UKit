// @test-size small
// Interrupted garbage collection on the real impact cache (real files, real gcImpactCache): the GC is interrupted midway at its
// real injection point (an exception between two removals); the live checkpoint stays warm and the next run finishes the job.
// Also an interrupted reclaim leaves a tombstone that the next acquire sweeps. 2 cases.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeImpact, gcImpactCache, sweepTombstones } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';

const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
function setup() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b23-gc-'))); tmps.push(root);
  fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b');
  return { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] };
}
const seg = (q) => path.join(q.stateDir, 'cache', 'segments');

describe('interrupted GC on the real impact cache', () => {
  it('GC interrupted midway: live checkpoint intact and warm, remaining orphans removed by the next GC run', () => {
    const q = setup(); computeImpact(q);
    const live = fs.readdirSync(seg(q));
    const orphans = ['1', '2', '3'].map((c) => `${c.repeat(64)}.json`);
    for (const o of orphans) fs.writeFileSync(path.join(seg(q), o), '{}');
    let steps = 0;
    // gcImpactCache swallows an abort inside its removal loop (best-effort cache GC): it stops and reports what it removed.
    expect(gcImpactCache(q.stateDir, 0, { beforeRemove: () => { if (++steps === 2) throw new Error('interrupted'); } })).toBe(1);
    const left = fs.readdirSync(seg(q)).filter((n) => !live.includes(n));
    expect(left).toHaveLength(2); // one orphan already removed, the interrupted one and the unreached one remain
    expect(live.every((n) => fs.existsSync(path.join(seg(q), n)))).toBe(true);
    const warm = computeImpact(q);
    expect(warm.cold).toBe(false); // the interrupted GC did not damage the live checkpoint
    expect(gcImpactCache(q.stateDir, 0)).toBe(2); // the next run completes the interrupted collection
    expect(fs.readdirSync(seg(q)).sort()).toEqual(live.sort());
    expect(gcImpactCache(q.stateDir, 0)).toBe(0); // and it is idempotent
  });

  it('a reclaimer that died mid-reclaim leaves a tombstone which the next lock acquisition sweeps', () => {
    const q = setup(); computeImpact(q);
    const lp = path.join(q.stateDir, 'cache', 'checkpoint-p.lock');
    const tomb = `${lp}.reclaim.123.${Date.now() - 60_000}.abcdef`;
    fs.writeFileSync(tomb, '{}');
    fs.writeFileSync(path.join(q.root, 'b.js'), 'b2');
    const r = computeImpact(q); // acquires the checkpoint lock -> sweeps stale tombstones, then commits
    expect(r.commit).toBe('committed');
    expect(fs.existsSync(tomb)).toBe(false);
    expect(sweepTombstones(lp)).toBe(0);
  });
});
