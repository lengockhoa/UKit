// @test-size light
// b48 lane 4: the cold index build is profiled before anything is moved to compiled code, and the decision follows the profile
// (V5-13:162). The earlier step (comment stripping) had no profile from its own time; this record says so. Cases: 3.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decide, median, profileShares } from './l4-native-scope.mjs';
import { compareRanges } from './l4-lean-report.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const EV = 'docs/release/evidence/v5-b48-l4-native-scope'; const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8')); const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
const S = json(`${EV}.json`); const A = json(`${EV}-after.json`); const CORE = 'template_project/.claude/ukit/index/lib/index-core.mjs'; const added = (f) => git('log', '--format=%H', '--diff-filter=A', '--', f).trim(); const wall = (arm) => A.samples.filter((s) => s.arm === arm).map((s) => s.wallMs);

describe('b48 l4: profile before a compiled substitution', () => {
  it('V5-13:162 the whole cold command was profiled first; the largest remaining cost was a JavaScript loop, so nothing more was moved to native code', () => {
    const [rule, prof] = [added(`${EV}-expected.json`), added(`${EV}.json`)]; expect(prof).not.toBe(rule); expect(git('merge-base', rule, prof).trim()).toBe(rule); const change = git('log', '--format=%H', '--reverse', '--ancestry-path', `${prof}..HEAD`, '--', CORE).trim().split('\n')[0]; expect(change).toMatch(/^[0-9a-f]{40}$/); // rule, then profile, then change
    expect(JSON.parse(git('show', `${prof}:${EV}.json`))).toEqual(S); expect(Date.parse(S.profiles.strip.takenAt)).toBeLessThan(Number(git('show', '-s', '--format=%ct', change)) * 1000);
    const { decision, ...raw } = S; expect(decision).toMatchObject(decide(raw)); expect(decision.left).toContain('scoreTestMatch index-core.mjs'); expect(decision.next).toEqual([]); expect(decision.nativeStep).toMatch(/^none/);
    expect(git('show', '--format=', '--name-only', change).split('\n').filter((f) => /^(native|prebuilds)\//.test(f))).toEqual([]);
  });

  it('V5-13:162 V5-15:208 after the correction the stored index is the same and the profile no longer names that loop; what the time shows is recomputed from alternating whole commands', () => {
    expect(new Set(A.samples.map((s) => s.index)).size).toBe(1); expect(new Set(S.samples.map((s) => s.index)).size).toBe(1); const share = (f) => f.find((x) => x.name === 'scoreTestMatch index-core.mjs')?.share ?? 0; expect(share(S.profiles.strip.functions)).toBeGreaterThanOrEqual(0.2); expect(share(A.profile)).toBeLessThan(0.1);
    expect([wall('before').length, wall('after').length]).toEqual([7, 7]); expect(A.result).toEqual({ medianMs: { before: median(wall('before')), after: median(wall('after')) }, ranges: compareRanges(wall('before'), wall('after')) }); expect(A.result.medianMs.after).toBeLessThan(A.result.medianMs.before);
  });

  it('V5-13:162 the decision can go the other way, and the shares count a recursive function once', () => {
    const s = structuredClone(S); const f = s.profiles.strip.functions.find((x) => x.name === 'scoreTestMatch index-core.mjs'); f.selfContained = true; expect(decide(s).next).toEqual([f.name]); f.share = 0.19; expect(decide(s).next).toEqual([]);
    const cf = (functionName) => ({ functionName, url: 'x/a.mjs' }); expect(profileShares({ nodes: [{ id: 1, callFrame: cf('(root)'), children: [2] }, { id: 2, callFrame: cf('f'), children: [3] }, { id: 3, callFrame: cf('f') }], samples: [3, 2, 1], timeDeltas: [2, 1, 1] }, (c) => c.functionName !== '(root)')).toEqual([{ name: 'f a.mjs', share: 0.75, self: 0.75 }]);
  });
});
