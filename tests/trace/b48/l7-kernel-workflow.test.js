// UVE:529 the benefit of the native program is shown on whole working steps (change a file, run the tests), not on single calls.
import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { A, openGate, passed, t } from './l1-kit.js';

const rec = JSON.parse(fs.readFileSync('docs/release/evidence/v5-b48-l7-kernel-workflow.json', 'utf8'));
const open = [];
afterAll(() => { for (const p of open) fs.rmSync(p.root ?? p, { recursive: true, force: true }); });

describe('the native program in a whole working step', () => {
  it('UVE:529 after the same change the installed commands leave the untouched test out only with the program', async () => {
    const p = await passed({ [A]: t("import { subject } from '../src/subject.js';", 'subject') }, openGate, open);
    await p.edit({ 'src/subject.js': 'export const subject = 2;\n' });
    const ran = async (env) => { const { body } = await p.json(['run', '--changed'], env); expect(body.verdict).toBe('PASS'); return body.counts.passed; }; // one case per file
    expect(await ran({ UKIT_NATIVE: '0' })).toBe(2);
    await p.edit({ 'src/subject.js': 'export const subject = 3;\n' });
    expect(await ran({})).toBe(1);
  }, 120_000);

  it('UVE:529 the same project and commands were run with and without the program, and all runs passed', () => {
    const { native: a, without: b } = rec;
    expect([a.cases, a.testFiles, a.platform, a.node]).toEqual([b.cases, b.testFiles, b.platform, b.node]); expect(a.cases).toBeGreaterThan(5000);
    for (const r of [a, b]) for (const x of Object.values(r.runs)) expect([x.exitCode, x.verdict]).toEqual([0, 'PASS']);
    expect(a.gate).toMatchObject({ open: true, misses: 0 }); expect(b.gate.open).toBe(false);
    expect(b.gate.reasons.join()).toContain('native impact authority unavailable');
    for (const step of ['isolatedRun', 'localizedRun', 'warmUnchanged']) { expect(a.runs[step].wallMs * 10, step).toBeLessThan(b.runs[step].wallMs); expect(b.runs[step].required).toBe(b.testFiles); }
    expect(a.runs.isolatedRun.required).toBe(5);
    expect(a.runs.moduleRun.wallMs * 3).toBeLessThan(b.runs.moduleRun.wallMs);
    expect(a.runs.sharedRun.required).toBeGreaterThan(240); // where it gains nothing is part of the record
  });

  it('UVE:529 the document states the measured figures, also those without a gain', () => {
    const doc = fs.readFileSync('docs/release/uve-scale.md', 'utf8').split('## What the native program changes in a working day')[1];
    const s = (v) => (v / 1000).toFixed(1);
    for (const k of Object.keys(rec.native.runs)) { const [x, y] = [rec.native.runs[k], rec.without.runs[k]]; expect(doc, k).toContain(`| ${s(x.wallMs)} (${x.required}) | ${s(y.wallMs)} (${y.required}) |`); }
    expect(doc).toMatch(/94 ms in Rust and 91 ms in a warm JavaScript/); expect(doc).toMatch(/shared core gain nothing/);
  });
});
