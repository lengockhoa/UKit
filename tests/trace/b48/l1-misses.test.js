// Every selector miss in the shadow evidence has a recorded cause, and what is said about each cause still holds in the repository.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { computeImpact } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { isLockContention } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { confirmMisses } from '../../../scripts/bench/uve-shadow-confirm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'); const LEDGER = path.join(ROOT, 'docs/release/uve-evidence');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const doc = JSON.parse(read('docs/release/evidence/v5-b48-l1-misses.json'));
const shadow = (f) => JSON.parse(fs.readFileSync(path.join(LEDGER, f), 'utf8'));
const recorded = fs.readdirSync(LEDGER).filter((f) => /^shadow-.*\.json$/.test(f)).sort()
  .flatMap((f) => (shadow(f).results ?? []).filter((r) => r.falseNegatives?.length).map((r) => ({ evidence: f, id: r.id, file: r.file, tests: r.falseNegatives, detail: r.falseNegativeEvidence })));
const key = (m) => `${m.evidence}#${m.id} ${[...m.tests].sort().join(' ')}`;
const about = (test) => doc.misses.filter((m) => m.tests.includes(test));

/** All modules a file loads through relative imports, itself included. */
function closure(start) {
  const seen = new Set(); const todo = [start];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f) || !fs.existsSync(path.join(ROOT, f))) continue; seen.add(f);
    for (const [, spec] of read(f).matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) todo.push(path.posix.join(path.posix.dirname(f), spec));
  }
  return seen;
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-misses-')); afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('UVE:377 causes of the recorded misses', () => {
  it('UVE:377 every miss in the shadow evidence is explained as a missing dependency, missing evidence or a product fault, and nothing else is', () => {
    expect(recorded.length).toBeGreaterThan(0); expect(doc.misses.map(key).sort()).toEqual(recorded.map(key).sort());
    for (const m of doc.misses) { expect(['dependency', 'evidence', 'product'], key(m)).toContain(m.gap); expect(m.cause.length, key(m)).toBeGreaterThan(40); expect(m.certainty, key(m)).toMatch(/^(confirmed|inferred)/); }
  });

  it('UVE:377 a miss whose failure message was not kept is called an inference, one with the message is not', () => {
    for (const m of recorded) { const entry = doc.misses.find((x) => key(x) === key(m)); if (entry.gap === 'dependency') continue; const kept = m.detail?.some((d) => d.failureDetail?.mutated.some(Boolean)) ?? false; expect(entry.certainty.startsWith('confirmed'), key(m)).toBe(kept); }
  });

  it('UVE:377 missing dependency: both files start a child process, and such a file is now affected by any code change', () => {
    const missed = doc.misses.filter((m) => m.gap === 'dependency').flatMap((m) => m.tests); expect(missed).toHaveLength(2); for (const f of missed) expect(read(f), f).toMatch(/from 'node:child_process'/);
    fs.mkdirSync(path.join(dir, 'state')); const edges = [{ from: 'tests/cli.test.js', to: 'node:child_process' }, { from: 'tests/pure.test.js', to: 'src/other.js' }];
    const files = ['src/a.js', 'src/other.js', 'tests/cli.test.js', 'tests/pure.test.js']; for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), '1;\n'); }
    const plan = (changed) => computeImpact({ root: dir, stateDir: path.join(dir, 'state'), projectId: 'misses', edges, testsMap: [], files, changed });
    plan([]); fs.writeFileSync(path.join(dir, 'src/a.js'), '2;\n'); const r = plan(['src/a.js']);
    expect(r.plan.affectedTests).toContain('tests/cli.test.js'); expect(r.plan.affectedTests).not.toContain('tests/pure.test.js');
    const later = shadow('shadow-2026-12-08-v4.json').results.find((x) => x.id === 11); expect(later.falseNegatives).toEqual([]); expect(later.failingTests).toEqual(expect.arrayContaining(missed));
  });

  it('UVE:377 lost updates on Windows: a lock directory that is being deleted now counts as held, and the same mutations missed nothing afterwards', () => {
    expect([isLockContention({ code: 'EPERM' }, 'win32'), isLockContention({ code: 'EPERM' }, 'linux')]).toEqual([true, false]);
    for (const run of ['r48447047988', 'r48463443761']) for (const id of [14, 17]) { const r = shadow(`shadow-ci-win32-x64-${run}-shard3.json`).results.find((x) => x.id === id); expect([r.error, r.falseNegatives], `${run} #${id}`).toEqual([undefined, []]); }
    for (const [f, module] of [['tests/core/stateFileLocks.test.js', 'execution-contracts.mjs'], ['tests/core/cacheUtilsConcurrency.test.js', 'skillProfile.js']]) { expect(about(f).length).toBeGreaterThan(0); const all = [...closure(f)]; expect(all.length).toBeGreaterThan(1); expect(all.filter((x) => x.endsWith(`/${module}`)), f).toEqual([]); }
  });

  it('UVE:377 the last open miss: the file does not load the changed module, passes with the mutation, and fails without it on a crowded machine at its time limit', () => {
    const e = doc.timeLimit; const all = [...closure(e.file)]; expect(all.some((f) => f.endsWith('/mission/graph.mjs'))).toBe(true); expect(all).not.toContain('src/index/sensitivePath.js');
    expect(e.unmutated).toEqual(Array(5).fill([])); expect(e.mutated).toEqual(Array(5).fill([]));
    const failed = e.unmutatedCrowded.flat(); expect(failed.length).toBeGreaterThanOrEqual(3); expect(e.unmutatedCrowded.some((r) => !r.length)).toBe(true);
    const title = /it\('(scales: 1000 tasks[^']*)'[\s\S]*?expect\(worst\)\.toBeLessThan\((\d+)\)/.exec(read(e.file));
    for (const f of failed) { expect(f.case).toBe(title[1]); const [, got, limit] = /expected ([\d.]+) to be less than (\d+)/.exec(f.message); expect(limit).toBe(title[2]); expect(Number(got)).toBeGreaterThan(Number(limit)); }
  });

  it('UVE:377 a miss found from now on keeps the failing case and its message, so its cause is not lost again', async () => {
    const { confirmedEvidence } = await confirmMisses({ candidates: ['tests/a.test.js'], attempts: 2, rerun: async (f, { mutated }) => ({ failed: mutated, detail: mutated ? ['adds: expected 3 to be 2'] : null }) });
    expect(confirmedEvidence[0].failureDetail).toEqual({ mutated: [['adds: expected 3 to be 2'], ['adds: expected 3 to be 2']], baseline: [null, null] });
  });
});
