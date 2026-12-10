import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  aggregate, buildInventory, planBatches, verifyPlan, EXIT,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const NM = path.resolve('node_modules');
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-bv-'));
  roots.push(root);
  const all = { 'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files };
  for (const [rel, c] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), c);
  }
  fs.symlinkSync(NM, path.join(root, 'node_modules'));
  return root;
}
const run = (root) => {
  const res = spawnSync(process.execPath, [CLI, 'run', '--framework', 'vitest', '--root', root, '--json'], { cwd: root, encoding: 'utf8', timeout: 180000 });
  return { status: res.status, summary: JSON.parse(res.stdout) };
};
const SUM = "export const sum = (a, b) => a + b;\n";
const BROKEN = "export const sum = (a, b) => a - b;\n";
const REG = "import { it, expect } from 'vitest';\nimport { sum } from '../src/sum.js';\nit('sum regression', () => expect(sum(2, 3)).toBe(5));\n";

describe('the actual runner reports a controlled failure and an expected skip exactly', () => {
  // V5-13 #343
  // V5-13 #344
  it('real vitest run: one pass, one expected skip, one controlled failure gives FAIL with exact counts and exit 1', () => {
    const root = project({
      // 2026-12-10 fixture string: the generated test file carries an intentional expected skip (V5-13 #343/#344).
      'tests/a.test.js': "import { it, expect } from 'vitest';\nit('ok one', () => expect(1).toBe(1));\nit.skip('expected skip', () => expect(1).toBe(2));\n",
      'tests/b.test.js': "import { it, expect } from 'vitest';\nit('controlled failure', () => expect(1).toBe(2));\n",
    });
    const { status, summary } = run(root);
    expect(status).toBe(EXIT.FAIL);
    expect(summary.verdict).toBe('FAIL');
    expect(summary.counts).toMatchObject({ passed: 1, failed: 1, skipped: 1, error: 0 });
    expect(summary.failedIds).toEqual(['tests/b.test.js > controlled failure']);
    expect(summary.batches).toMatchObject({ completed: summary.batches.planned, incomplete: [], notRun: [] });
    expect(summary.unaccounted).toEqual([]);
  });

  // V5-13 #404
  it('a meaningful regression test still fails when its defect is reintroduced and passes once fixed', () => {
    const broken = run(project({ 'src/sum.js': BROKEN, 'tests/sum.test.js': REG }));
    expect(broken.status).toBe(EXIT.FAIL);
    expect(broken.summary.failedIds).toEqual(['tests/sum.test.js > sum regression']);
    const fixed = run(project({ 'src/sum.js': SUM, 'tests/sum.test.js': REG }));
    expect(fixed.status).toBe(EXIT.PASS);
    expect(fixed.summary.counts).toMatchObject({ passed: 1, failed: 0 });
  });
});

const ok = (index, files, results) => ({ index, files, complete: true, results, fileErrors: [], peakRss: null });
const r = (id, outcome) => ({ id, file: id.split('::')[0], outcome });
const inv = buildInventory({ files: ['a.js', 'b.js'], tests: [{ id: 'a.js::t', file: 'a.js' }, { id: 'a.js::s', file: 'a.js' }, { id: 'b.js::t', file: 'b.js' }] });
const plan = planBatches(inv, { batchFiles: 1 });

describe('required membership, exit codes and expected skips are preserved', () => {
  // V5-13 #145
  it('verifyPlan reports a missing, duplicated or foreign member and an unrun batch keeps the run INCOMPLETE', () => {
    expect(verifyPlan(inv, plan)).toEqual({ missing: [], duplicated: [], extra: [] });
    expect(verifyPlan(inv, [plan[0]]).missing).toEqual(['b.js']);
    expect(verifyPlan(inv, [...plan, { index: 9, files: ['a.js'] }]).duplicated).toEqual(['a.js']);
    expect(verifyPlan(inv, [...plan, { index: 9, files: ['z.js'] }]).extra).toEqual(['z.js']);
    const s = aggregate({ inventory: inv, batches: plan, batchResults: [ok(1, ['a.js'], [r('a.js::t', 'passed'), r('a.js::s', 'skipped')])] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.exitCode).toBe(EXIT.INCOMPLETE);
    expect(s.batches.notRun).toEqual([2]);
  });

  // V5-13 #145
  it('an expected skip counts as accounted and keeps PASS, while a silently missing case is INCOMPLETE', () => {
    const full = aggregate({ inventory: inv, batches: plan, batchResults: [
      ok(1, ['a.js'], [r('a.js::t', 'passed'), r('a.js::s', 'skipped')]), ok(2, ['b.js'], [r('b.js::t', 'passed')]),
    ] });
    expect(full).toMatchObject({ verdict: 'PASS', exitCode: EXIT.PASS, unaccounted: [] });
    expect(full.counts.skipped).toBe(1);
    const lost = aggregate({ inventory: inv, batches: plan, batchResults: [
      ok(1, ['a.js'], [r('a.js::t', 'passed')]), ok(2, ['b.js'], [r('b.js::t', 'passed')]),
    ] });
    expect(lost).toMatchObject({ verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, unaccounted: ['a.js::s'] });
  });

  // V5-13 #404
  it('a failure cannot be masked by a passing re-report of the same id', () => {
    const s = aggregate({ inventory: inv, batches: plan, batchResults: [
      ok(1, ['a.js'], [r('a.js::t', 'failed'), r('a.js::t', 'passed'), r('a.js::s', 'skipped')]), ok(2, ['b.js'], [r('b.js::t', 'passed')]),
    ] });
    expect(s.verdict).toBe('FAIL');
    expect(s.failedIds).toEqual(['a.js::t']);
    expect(s.counts).toMatchObject({ passed: 1, failed: 1, skipped: 1 });
  });
});
