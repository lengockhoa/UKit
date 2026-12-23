// What became of the verification code UKit shipped in 4.0.1: every replaced implementation answers as its successor does, except
// where the record names the difference, and the replaced ones are gone. l2-replaced.mjs asks the questions and writes the record.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLACES, RECORD, ROOT, VERIFIES, answersOf, differences, pathsAt, treeOfV4, V4 } from './l2-replaced.mjs';
import { hasHistory } from './l2-history.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(ROOT, RECORD), 'utf8')); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const there = (f) => fs.existsSync(path.join(ROOT, f));
const sources = PLACES.flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => path.posix.join(d, String(f).split(path.sep).join('/')))).filter((f) => /\.m?js$/.test(f));
/** The files that define a function of this name, whichever way it is written. */
const definers = (name, files = sources, text = read) => files.filter((f) => new RegExp(`(?:function\\*?\\s+${name}\\s*\\(|(?:const|let|var)\\s+${name}\\s*=(?!=)(?!\\s*typeof\\b))`).test(text(f)));
let now; beforeAll(() => { now = answersOf(ROOT); }, 240_000);
const box = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-replaced-test-')); afterAll(() => fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe('the implementations that replaced those of 4.0.1', () => {
  it('UVE:752 UVE-P2:L460 answer every recorded question as the old ones did, except the differences the record explains', () => {
    expect(now).toEqual(rec.now); expect(Object.keys(rec.old)).toEqual(Object.keys(now)); expect(Object.keys(now).length).toBeGreaterThanOrEqual(17);
    expect(differences(rec.old, now).sort()).toEqual(Object.keys(rec.changed).sort()); for (const why of Object.values(rec.changed)) expect(why.length).toBeGreaterThan(80);
    const plans = Object.entries(now).filter(([k]) => k.startsWith('plan: ')).map(([, v]) => v); expect(new Set(plans.map((p) => p.module.mode)).size).toBeGreaterThan(1); // the questions do tell answers apart
    expect(now['impact: one symbol']).toMatchObject({ importers: ['src/b.js', 'tests/a.test.js'], tests: ['tests/a.test.js'] }); expect(now['review: verdict and buckets'].all).not.toEqual(now['review: verdict and buckets'].none);
  });
  it('UVE:752 the explained difference is what the record says: only the level that asks still asks', async () => {
    const { deriveVerificationPlan } = await import('../../../template_project/.claude/ukit/index/verification-plan.mjs'); const dir = path.join(box, 'risky'); fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"jest"}}'); fs.writeFileSync(path.join(dir, 'src/lone.js'), 'export const token = () => 1;\n');
    const policy = async (autonomyLevel) => { const p = await deriveVerificationPlan({ rootDir: dir, targetFile: 'src/lone.js', intent: 'security audit of token handling', ...(autonomyLevel ? { autonomyLevel } : {}) }); return p.executionPolicy.policyMode; };
    expect([await policy(), await policy('balanced'), await policy('conservative')]).toEqual(['auto-run-primary', 'auto-run-primary', 'confirm-then-broad']);
  });
  it.skipIf(!hasHistory())('UVE:752 UVE-P2:L460 the recorded old answers are the answers of 4.0.1 itself, asked again', () => {
    expect(rec.v4).toBe(V4); expect(answersOf(treeOfV4(box))).toEqual(rec.old); expect(rec.v4Paths).toEqual(pathsAt(V4));
  }, 240_000);
});

describe('the code that was replaced', () => {
  it('UVE:454 UVE-P2:L461 every verification file of 4.0.1 is accounted for: removed ones are gone, the others exist and say what they are for', () => {
    expect(Object.keys(rec.paths).sort()).toEqual([...rec.v4Paths].sort()); expect(rec.v4Paths.length).toBeGreaterThan(35); expect(rec.v4Paths.every((f) => VERIFIES.test(path.basename(f)))).toBe(true);
    for (const [f, why] of Object.entries(rec.paths)) { expect(why.length, f).toBeGreaterThan(15); expect(there(f), f).toBe(!why.startsWith('removed: ')); }
    const imports = sources.flatMap((f) => [...read(f).matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)].map((m) => path.posix.join(path.posix.dirname(f), m[1])));
    expect(Object.keys(rec.paths).filter((f) => !there(f) && imports.includes(f))).toEqual([]);
  });
  it('UVE:798 UVE-P2:L464 UVE-P2:L688 each replaced implementation has one successor, and what is left under the old name only passes on to it', () => {
    expect(rec.replaced.length).toBeGreaterThanOrEqual(10);
    for (const r of rec.replaced) {
      expect(there(r.now), r.what).toBe(true); expect(r.removedIn, r.what).toMatch(/^([0-9a-f]{9}|this record)$/);
      for (const f of r.old.filter((x) => x.startsWith('src/') && there(x))) { const code = read(f).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''); expect(code.split('\n').filter((l) => l.trim()).length, f).toBeLessThan(9); expect(code, f).toContain(path.basename(r.now)); }
    }
  });
  it('UVE-P2:L571 one definition of each question: which tests a change needs, how to verify, how it was judged', () => {
    const I = 'template_project/.claude/ukit/index/'; const one = { deriveVerificationPlan: 'verification-plan.mjs', resolveImpactContext: 'lib/index-core.mjs', deriveDeterministicVerdict: 'review-verdict.mjs', recipeForArtifact: 'verification-map.mjs', triageBug: 'lib/index-core.mjs', buildPlan: 'uve.mjs', runBatch: 'test-batches.mjs', commitImpactCheckpoint: 'uve.mjs', planBatches: 'test-batches.mjs' };
    const shipped = sources.filter((f) => !f.startsWith('scripts/')); for (const [name, file] of Object.entries(one)) expect(definers(name, shipped).filter((f) => f !== 'src/bug/triageBug.js'), name).toEqual([I + file]);
    expect(definers('buildPlan', ['a.js', 'b.js', 'c.js'], (f) => ({ 'a.js': 'export async function buildPlan(x) {', 'b.js': 'const buildPlan = (x) => x;', 'c.js': 'buildPlan(1); // no definition' })[f])).toEqual(['a.js', 'b.js']); // the search does see a second one
  });
  it.skipIf(!hasHistory())('UVE-P2:L459 when an implementation was removed nothing used it any more', () => {
    const removed = JSON.parse(read('docs/release/evidence/v5-b48-l2-history.json')).removed; const gone = rec.replaced.flatMap((r) => r.old.filter((f) => f.startsWith('src/') && !there(f)).map((f) => [f, r.removedIn]));
    expect(gone.length).toBeGreaterThanOrEqual(6);
    for (const [f, commit] of gone) { expect(removed.find((r) => r.module === f), f).toMatchObject({ commit, importers: [] }); expect(spawnSync('git', ['cat-file', '-e', `${commit}:${f}`], { cwd: ROOT }).status, f).not.toBe(0); expect(spawnSync('git', ['cat-file', '-e', `${commit}^:${f}`], { cwd: ROOT }).status, f).toBe(0); }
  });
});
