// @test-size medium
// b48 lane 4: the check after an edit counts changed lines between the unchanged head and tail of a file (V5-15).
// The record holds three ways over the same files and edits; the shipped check is driven here again, without timing claims.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../evidenceOut.mjs';
import { RULE, SHAPES, choose, editOnce } from './l4-delta-primitive.mjs';

const E = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/release/evidence/v5-b48-l4-delta-primitive.json'), 'utf8'));
const index = path.join(REPO_ROOT, 'template_project/.claude/ukit/index');
let root; beforeAll(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-delta-')); }); afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('b48 l4: counting the lines of an edit', () => {
  it('V5-15:155 the way that counts was chosen from repeated runs over the same file, edit and state, and it is the shipped one', () => {
    expect(E.rule).toBe(RULE);
    const n = E.samples.length / 12; expect(n).toBeGreaterThanOrEqual(7);
    for (const shape of Object.keys(SHAPES)) for (const arm of ['whole', 'coarse', 'middle']) expect(E.samples.filter((s) => s.shape === shape && s.arm === arm).map((s) => s.rep)).toEqual(Array.from({ length: n }, (_, i) => i));
    for (const pos of [0, 4, 8]) expect(new Set(E.samples.filter((_, i) => i % 12 === pos).map((s) => s.arm)).size).toBe(3); // no way always goes first
    const r = choose(E.samples); expect(E.result).toEqual(r); expect(r.chosen).toBe('middle');
    const arm = (a) => r.arms.find((x) => x.arm === a); expect(arm('whole').wrong).toEqual(['large']); expect(arm('coarse').wrong).toEqual(['large', 'near', 'spread']); expect(arm('middle').wrong).toEqual([]);
    // the rule is not a formality: one wrong count takes the way out, whatever its time
    expect(choose(E.samples.map((s) => (s.arm === 'middle' && s.rep === 0 && s.shape === 'near' ? { ...s, changedLines: 5 } : s))).chosen).toBe(null);
    // and the shipped check counts like the chosen one, also where the earlier one gave up
    for (const [shape, s] of Object.entries(SHAPES)) { const got = editOnce(root, s, { index }); expect(got, shape).toMatchObject({ ...s.truth, exit: 0, algorithm: 'lcs' }); expect(got.cellCount).toBe(E.samples.find((x) => x.arm === 'middle' && x.shape === shape).cellCount); }
  }, 60_000);

  it('V5-15:094 the chosen way removes the real defect at its entry point: a six-line edit in a large shared file is no longer refused, a real large rewrite still is', () => {
    expect(E.result.chosen).toBe('middle'); // from the measured comparison above
    const shipped = path.join(REPO_ROOT, 'template_project'); expect(fs.readFileSync(path.join(shipped, '.claude/settings.json'), 'utf8')).toContain('post-edit-verify'); expect(fs.readFileSync(path.join(shipped, '.claude/hooks/post-edit-verify.sh'), 'utf8')).toContain('.claude/ukit/index/post-edit-verify.mjs');
    const owners = fs.readdirSync(shipped, { recursive: true }).filter((f) => f.endsWith('.mjs') && /function (diffLineStats|boundedDiffLineStats)\(/.test(fs.readFileSync(path.join(shipped, f), 'utf8'))); expect(owners).toEqual([path.join('.claude', 'ukit', 'index', 'post-edit-verify.mjs')]); expect(fs.readFileSync(path.join(shipped, owners[0]), 'utf8').match(/function \w*[dD]iffLineStats\(/g)).toHaveLength(1);
    expect(E.samples.filter((s) => s.arm === 'whole' && s.shape === 'large').every((s) => s.exit === 2)).toBe(true); // what it did before
    expect(editOnce(root, SHAPES.large, { index }).exit).toBe(0);
    const at = Array.from({ length: 130 }, (_, i) => 1000 + i); const big = editOnce(root, { lines: 4000, at }, { index });
    expect(big).toMatchObject({ exit: 2, changedLines: 260 }); expect(big.err).toContain('changedLines=260/120');
    expect(editOnce(root, SHAPES.spread, { index, maxCells: 1000 })).toMatchObject({ algorithm: 'bounded-fallback', hunkCount: 1, exit: 2 }); // the cell limit still holds
  }, 60_000);
});
