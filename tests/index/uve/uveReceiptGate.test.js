import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { reconcileReceipt, fileResultsOf, fileOk, selectExecution, writeGate, readGate, gatePath, buildPlan as buildPlanRaw, rulesHash, integrityOf, renderPlan, explainFile } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { writeShadow, goodResults } from '../../helpers/uveGateLedger.mjs';
import { evaluateGate } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const batch = (files, results, over = {}) => ({ files, results, fileErrors: [], complete: true, exitCode: 0, ...over });
const res = (file, n, outcome = 'passed') => Array.from({ length: n }, (_, i) => ({ id: `${file}>${i}`, file, outcome }));

describe('closed run receipt (not-PASS conditions)', () => {
  it('all planned files return results: PASS stays PASS', () => {
    const s = { verdict: 'PASS', fileResults: fileResultsOf([batch(['a', 'b'], [...res('a', 2), ...res('b', 1)])]) };
    expect(reconcileReceipt(['a', 'b'], s)).toMatchObject({ verdict: 'PASS', exitCode: 0, problems: [] });
  });
  it('run returns too few results (planned file missing): not PASS', () => {
    const s = { verdict: 'PASS', fileResults: fileResultsOf([batch(['a', 'b'], res('a', 2))]) };
    const r = reconcileReceipt(['a', 'b'], s);
    expect(r.verdict).toBe('INCOMPLETE'); expect(r.exitCode).toBe(2); expect(r.problems).toEqual([{ file: 'b', kind: 'missing-results' }]);
  });
  it('file never reached by any batch: not PASS', () => {
    const r = reconcileReceipt(['a', 'z'], { verdict: 'PASS', fileResults: fileResultsOf([batch(['a'], res('a', 1))]) });
    expect(r.verdict).not.toBe('PASS');
  });
  it('failed collection (file error, zero results): not PASS', () => {
    const s = { verdict: 'FAIL', fileResults: fileResultsOf([batch(['a'], [], { fileErrors: [{ file: 'a', message: 'SyntaxError' }], exitCode: 1 })]) };
    const r = reconcileReceipt(['a'], s);
    expect(r.verdict).not.toBe('PASS'); expect(r.problems[0].kind).toBe('missing-results');
  });
  it('crashed process (incomplete batch) cannot be PASS even if the summary says PASS', () => {
    const s = { verdict: 'PASS', fileResults: fileResultsOf([batch(['a'], res('a', 1), { complete: false, exitCode: null })]) };
    const r = reconcileReceipt(['a'], s);
    expect(r.verdict).toBe('INCOMPLETE'); expect(r.problems[0].kind).toBe('incomplete-batch');
  });
  it('failed test keeps FAIL / exit 1', () => {
    const s = { verdict: 'FAIL', fileResults: fileResultsOf([batch(['a'], [...res('a', 1), ...res('a', 1, 'failed').map((r) => ({ ...r, id: 'x' }))], { exitCode: 1 })]) };
    expect(reconcileReceipt(['a'], s)).toMatchObject({ verdict: 'FAIL', exitCode: 1 });
  });
  it('fileOk demands count, a pass, no failure, complete batch and exit 0', () => {
    const base = { count: 1, passed: 1, failed: 0, collectionError: false, batchComplete: true, batchExit: 0 };
    expect(fileOk(base)).toBe(true);
    for (const o of [{ count: 0 }, { passed: 0 }, { failed: 1 }, { collectionError: true }, { batchComplete: false }, { batchExit: 1 }]) expect(fileOk({ ...base, ...o })).toBe(false);
    expect(fileOk(undefined)).toBe(false);
  });
});

describe('selection gate (default conservative)', () => {
  const planWith = () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    return { p, plan: buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null }) };
  };
  it('no gate file: gate closed, unaffected tests still execute, would-skip reported', () => {
    const { p, plan } = planWith();
    const g = readGate(p.root); expect(g.open).toBe(false);
    const s = selectExecution(plan, g);
    expect(s.execute).toHaveLength(4); expect(s.wouldSkip).toHaveLength(3); expect(s.skipped).toHaveLength(0);
    expect(renderPlan(plan, s)).toMatch(/Gate closed: running the full set; would have skipped 3/);
  });
  it('gate with zero missed faults opens: only required run', async () => {
    const { p, plan } = planWith();
    writeShadow(p.root, goodResults()); await evaluateGate(p.root, { nativeProbe: async () => true });
    const g = readGate(p.root); expect(g.open).toBe(true);
    const s = selectExecution(plan, g);
    expect(s.execute).toEqual(['tests/c.test.js']); expect(s.skipped).toHaveLength(3);
  });
  it('gate with a missed fault stays closed', () => {
    const p = mk(); writeGate(p.root, { seeded: 8, missed: 1 });
    expect(readGate(p.root).open).toBe(false);
  });
  it('gate with zero seeded faults stays closed', () => {
    const p = mk(); writeGate(p.root, { seeded: 0, missed: 0 });
    expect(readGate(p.root).open).toBe(false);
  });
  it('forged gate (hand-edited missed) is rejected by integrity', () => {
    const p = mk(); writeGate(p.root, { seeded: 8, missed: 2 });
    const j = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8')); j.missed = 0; fs.writeFileSync(gatePath(p.root), JSON.stringify(j));
    expect(readGate(p.root)).toMatchObject({ open: false });
  });
  it('gate recorded against different selection rules stays closed', async () => {
    const p = mk(); writeShadow(p.root, goodResults()); const j = (await evaluateGate(p.root, { nativeProbe: async () => true })).record;
    const f = { ...j, rulesHash: 'old' }; delete f.integrity; f.integrity = integrityOf(f);
    fs.writeFileSync(gatePath(p.root), JSON.stringify(f));
    expect(readGate(p.root).reason).toMatch(/different selection rules/);
    expect(rulesHash()).toMatch(/^[0-9a-f]{64}$/);
  });
  it('a forced-all plan skips nothing even with an open gate', async () => {
    const p = mk(); writeShadow(p.root, goodResults()); await evaluateGate(p.root, { nativeProbe: async () => true });
    expect(readGate(p.root).open).toBe(true);
    const plan = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['package.json'], index: p.index(), lastEnv: null });
    expect(selectExecution(plan, readGate(p.root)).execute).toHaveLength(4);
  });
});

describe('explain output', () => {
  it('summary lines and per-file reasons', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const plan = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, head: 'abcdef1234567' });
    const t = renderPlan(plan, null, { explain: 'tests/c.test.js' });
    for (const re of [/Verification candidate: [0-9a-f]{16}/, /Discovered tests: 4/, /Required fresh execution: 2/, /Valid reusable evidence: 0/, /Proven unaffected: 2/, /Unknown: 0/, /tests\/c\.test\.js: unaffected/]) expect(t).toMatch(re);
    expect(explainFile(plan, 'nope.js')).toMatch(/NOT in the discovered universe/);
    expect(renderPlan(plan, null, { explain: true })).toMatch(/required tests\/a\.test\.js/);
  });
  it('forced-all explanation names the reason', () => {
    const p = mk(); const plan = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['yarn.lock'], index: p.index(), lastEnv: null });
    expect(renderPlan(plan)).toMatch(/ALL tests required[\s\S]*reason: shared-input-changed: yarn.lock/);
  });
});
