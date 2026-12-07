import { describe, it, expect } from 'vitest';
import { auditFileText, timeFindings, updateHistory, TIME_BUDGETS_MS } from '../../template_project/.claude/ukit/index/test-batches.mjs';

// Fixture snippets are assembled at runtime so this file does not itself match the audit rules.
const j = (...p) => p.join('');
const codes = (r) => r.findings.map((f) => f.code);

describe('audit: fast-test static rules', () => {
  it('flags a real sleep over 200 ms, not a short one', () => {
    expect(codes(auditFileText('tests/a.test.js', j('await new Promise((r) => set', 'Timeout(r, 600));')))).toContain('real-sleep');
    expect(codes(auditFileText('tests/a.test.js', j('Atomics', '.wait(i32, 0, 0, 1000);')))).toContain('real-sleep');
    expect(codes(auditFileText('tests/a.test.js', j('await new Promise((r) => set', 'Timeout(r, 50));')))).not.toContain('real-sleep');
  });
  it('flags per-test install in beforeEach but not in beforeAll', () => {
    const bad = j('before', 'Each(async () => {\n  await run', 'InstallPipeline({});\n});\n');
    expect(codes(auditFileText('tests/a.test.js', bad))).toContain('per-test-install');
    expect(codes(auditFileText('tests/a.test.js', bad.replace('beforeEach', 'beforeAll')))).not.toContain('per-test-install');
  });
  it('flags a spawn inside a loop', () => {
    const t = j('for (const p of prompts) {\n  exec', 'FileSync(HOOK, [p]);\n}\n');
    expect(codes(auditFileText('tests/a.test.js', t))).toContain('spawn-in-loop');
    expect(codes(auditFileText('tests/a.test.js', j('exec', 'FileSync(HOOK, []);')))).not.toContain('spawn-in-loop');
  });
});

describe('audit: per-file wall-time ratchet', () => {
  it('over-budget by category', () => {
    expect(timeFindings('tests/u.test.js', 'unit', { ms: 2500, msRuns: [2500] }).map((f) => f.code)).toEqual(['file-over-time-budget']);
    expect(timeFindings('tests/u.test.js', 'unit', { ms: 1500, msRuns: [1500] })).toEqual([]);
    expect(timeFindings('tests/i.test.js', 'integration', { ms: 9000, msRuns: [9000] })).toEqual([]);
    expect(TIME_BUDGETS_MS).toMatchObject({ unit: 2000, integration: 10000, 'app-heavy': 30000, e2e: 30000 });
  });
  it('config overrides the budget', () => {
    expect(timeFindings('tests/u.test.js', 'unit', { ms: 2500, msRuns: [2500] }, { config: { timeBudgetsMs: { unit: 3000 } } })).toEqual([]);
  });
  it('regression vs history median fails; load noise within tolerance passes; too little history is not judged', () => {
    const runs = (a) => ({ ms: a[a.length - 1], msRuns: a });
    expect(timeFindings('tests/i.test.js', 'integration', runs([4000, 4100, 3900, 9000, 9000, 9000])).map((f) => f.code)).toEqual(['file-time-regression']);
    expect(timeFindings('tests/i.test.js', 'integration', runs([4000, 4100, 3900, 5000, 5200, 5100]))).toEqual([]);
    expect(timeFindings('tests/i.test.js', 'integration', runs([4000, 9000]))).toEqual([]);
    expect(timeFindings('tests/i.test.js', 'integration', null)).toEqual([]);
  });
  it('a single load spike does not trip the ratchet (median of newest three)', () => {
    expect(timeFindings('tests/i.test.js', 'integration', { ms: 9000, msRuns: [4000, 4100, 3900, 4000, 4050, 9000] })).toEqual([]);
  });
  it('updateHistory records a bounded msRuns series', () => {
    let h = { files: {} };
    for (let i = 0; i < 10; i += 1) h = updateHistory(h, [{ complete: true, files: ['a.test.js'], fileMs: { 'a.test.js': 100 + i } }]);
    expect(h.files['a.test.js'].msRuns).toHaveLength(7);
    expect(h.files['a.test.js'].ms).toBe(109);
  });
});
