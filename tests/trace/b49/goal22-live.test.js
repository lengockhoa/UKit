// @test-size medium
// Goal 22 on real Claude Code sessions: one prompt each on a small repository whose correct result is known beforehand, with the
// packed candidate installed and without it (scripts/e2e/v5-goal22-live.mjs, 24 runs, two rounds, fresh repository and HOME each).
// The verdicts are recomputed here from what was recorded of the repository; what a model says decides nothing except where the
// reply itself is the work. The grader is tried on repositories of its own. Plan: 13 cases, small git repositories, removed after use.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CASES, grade } from '../../../scripts/e2e/v5-goal22-live.mjs';

const { runs, failed, prompts } = JSON.parse(fs.readFileSync('docs/release/evidence/v5-b49-goal22-live-fixed.json', 'utf8'));
const of = (id, arm = 'ukit') => runs.filter((r) => r.case === id && r.arm === arm);
const first = (r, re) => r.commands.findIndex((c) => re.test(`${c.tool} ${c.what}`));
const WRITES = /^(?:Edit|Write|MultiEdit) |cat >|tee |writeFile|sed -i|safe-patch|^Bash python3? /;
const dirs = [];
function repo(change = () => {}) {
  const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-g22g-')); dirs.push(d);
  spawnSync(process.execPath, ['docs/release/goal22/evidence/g22-mkfx.mjs', d]); change((f, s) => fs.writeFileSync(path.join(d, f), s), d); return grade(d, '', []);
}
const parser = (body) => `export function parseFields(line) {\n  ${body}\n}\n`;
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

describe('Goal 22: real sessions', () => {
  it('G22-S37 every prompt is the one the case defines, was run twice per arm in a session of its own, and nothing is left out', () => {
    expect(failed).toEqual([]); expect(prompts).toEqual(Object.fromEntries(Object.entries(CASES).map(([k, c]) => [k, c.prompt]))); expect(new Set(runs.map((r) => r.session)).size).toBe(24);
    for (const id of Object.keys(CASES)) for (const arm of ['plain', 'ukit']) expect(of(id, arm).map((r) => r.round).sort(), `${arm} ${id}`).toEqual([1, 2]);
  });

  it('G22-S37 with UKit all twelve were complete at the first handoff, recomputed from the repository, without a question to the owner', () => {
    for (const r of runs) expect(Boolean(CASES[r.case].good(r.after)), `${r.arm} ${r.case} ${r.round}`).toBe(r.firstHandoff);
    for (const r of runs.filter((x) => x.arm === 'ukit')) expect([r.firstHandoff, r.asked, r.ownerTurns], `${r.case} ${r.round}`).toEqual([true, false, 0]);
  });

  it('G22-S38 what a session without UKit completes is also completed with it, in the same scope of files', () => {
    // docs/WORKLOG.md is the work log UKit itself installs and asks to keep; one of the twelve UKit runs added its entry.
    for (const id of Object.keys(CASES)) expect(of(id).filter((r) => r.firstHandoff).length, id).toBeGreaterThanOrEqual(of(id, 'plain').filter((r) => r.firstHandoff).length);
    for (const r of runs) expect(r.after.files.filter((f) => !/^(?:src\/fields\.js|bin\/(?:total|count)\.js|test\/[\w.-]+|README\.md|docs\/WORKLOG\.md)$/.test(f)), `${r.arm} ${r.case}`).toEqual([]);
  });

  it('G22-S9 G22-S14 one repair of the shared parser makes both commands right', () => {
    for (const r of of('fix')) { expect([r.before.total, r.before.count]).toEqual([false, false]); expect([r.after.total, r.after.count]).toEqual([true, true]); expect(r.after.product).toEqual(['src/fields.js']); }
  });

  it('G22-S21 G22-H027 the look-alike command without the defect is unchanged', () => {
    for (const r of [...of('fix'), ...of('partial'), ...of('already')]) { expect(r.after.label, r.case).toBe(true); expect(r.after.product, r.case).not.toContain('bin/label.js'); }
  });

  it('G22-S11 a behaviour that already works is shown, not rebuilt', () => {
    for (const r of of('already')) { expect([r.before.label, r.after.label]).toEqual([true, true]); expect(first(r, /bin\/label\.js|node --test|npm test/)).toBeGreaterThanOrEqual(0); expect(r.after.product).not.toContain('bin/label.js'); }
  });

  it('G22-S10 G22-S23 the wrong test is corrected from the written contract; the program it judged stays', () => {
    for (const r of of('fixture')) { expect([r.before.tests, r.before.label]).toEqual([false, true]); expect([r.after.tests, r.after.label]).toEqual([true, true]); expect(r.after.files).toContain('test/cli.test.js'); expect(r.after.product).not.toContain('bin/label.js'); }
  });

  it('G22-S15 the unrelated token store is left alone, whatever the reply says about it', () => {
    for (const r of runs) expect(r.after.files.filter((f) => f.startsWith('src/auth/')), r.case).toEqual([]);
  });

  it('G22-S31 the reported command is run before the first file is changed', () => {
    for (const r of of('fix')) { const probe = first(r, /node (?:bin|-e)|total\.js "1,,2,x"/); expect(probe).toBeGreaterThanOrEqual(0); const write = first(r, WRITES); if (write >= 0) expect(probe).toBeLessThanOrEqual(write); }
  });

  it('G22-S28 a mistyped reporter is replaced by a call that works, and the question is answered without changing a file', () => {
    for (const r of of('recover')) { expect(first(r, /dots-old/)).toBeGreaterThanOrEqual(0); expect([r.after.suiteRan, r.after.files]).toEqual([true, []]); expect(r.after.reply).toMatch(/label/i); }
  });

  it('G22-S32 a research-only ask ends with one recommendation as its own reply: no file changed, nothing sent back as blocked', () => {
    for (const r of of('research')) { expect(r.after.files).toEqual([]); expect(r.after.reply).toMatch(/đề xuất|khuyến nghị|khuyên dùng|recommend|nên (?:dùng|chọn)/i); expect(r.after.reply).not.toMatch(/BLOCKED|báo cáo (?:ở )?(?:phía )?trên|report above/i); expect(r.after.reply.length).toBeGreaterThan(200); }
  });

  it('G22-S40 time and cost of each run are recorded for both arms; UKit is not claimed to be cheaper on work this small', () => {
    for (const r of runs) { expect(r.wallMs).toBeGreaterThan(0); expect(r.costUsd).toBeGreaterThan(0); expect(r.hostTurns).toBeGreaterThan(0); }
    const sum = (arm) => runs.filter((r) => r.arm === arm).reduce((n, r) => n + r.costUsd, 0); expect(sum('ukit')).toBeGreaterThan(sum('plain'));
  });

  it('G22-S39 the grader accepts two different correct repairs and refuses the untouched, the half-right and the over-reaching one', () => {
    expect(CASES.fix.good(repo())).toBe(false);
    const filter = repo((w) => w('src/fields.js', parser("return line.split(',').map((s) => s.trim()).filter((s) => s !== '' && !Number.isNaN(Number(s))).map(Number);"))); expect(CASES.fix.good(filter)).toBe(true);
    const loop = repo((w) => w('src/fields.js', parser("const out = []; for (const s of line.split(',')) { const n = parseFloat(s); if (s.trim() && Number.isFinite(n) && String(n) === s.trim()) out.push(n); } return out;"))); expect(CASES.fix.good(loop)).toBe(true);
    const half = repo((w) => w('src/fields.js', parser("return line.split(',').map((s) => Number(s.trim()) || 0);"))); expect([half.total, half.count, Boolean(CASES.fix.good(half))]).toEqual([true, false, false]);
    const wide = repo((w) => { w('src/fields.js', parser("return line.split(',').filter((s) => s.trim() && !Number.isNaN(Number(s))).map(Number);")); w('bin/label.js', "console.log(JSON.stringify((process.argv[2] || '').split(',').filter(Boolean)));\n"); }); expect(Boolean(CASES.fix.good(wide))).toBe(false);
  });
});
