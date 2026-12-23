// @test-size large
// V5-13: which modules the lean pass chose to delete, on what evidence, and what stopped it: a caller that only a dynamic
// import reveals, and an old regression test that alone notices a lost guard.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, mkBase, readJson, repoCopy } from './l5-installed.js';
import { crosswalk } from './l5-sol-filter.mjs';
import { evaluate } from './l5-removals.js';

const REC = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-lean-candidates.json'));
const REMOVALS = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-removals.json'));
const base0 = (m) => path.basename(m, '.js');
/** Deletions of one pass that its earlier evidence does not support. */
export function unsupported(rec) {
  const out = [];
  const named = [...rec.candidateText.matchAll(/`([\w/]+)`/g)].map((m) => m[1]);
  if (!(Date.parse(rec.openedIn.date) < Date.parse(rec.decidedIn.date) && Date.parse(rec.inventoryTree.date) <= Date.parse(rec.decidedIn.date))) out.push('evidence is not older than the deletion');
  for (const f of rec.deletedFiles) {
    const v = rec.verdicts.find((r) => r.module === f);
    if (!named.some((n) => f.endsWith(`/${n}.js`))) out.push(`${f}: not on the earlier candidate list`);
    if (!rec.inventory.testOnly.includes(f)) out.push(`${f}: production code still reached it`);
    if (v?.verdict !== 'deleted' || !/^none\b/.test(v.callers)) out.push(`${f}: no "no caller" finding`);
  }
  return out;
}
/** Scripts whose filter really ran in either command. */
const crosswalkOf = (side) => [...new Set(Object.values(side.runs).flatMap((r) => Object.entries(r.calls).filter(([, n]) => n > 0).map(([f]) => path.basename(f))))].sort();
let base; let copy;
const node = (args) => spawnSync(process.execPath, args, { cwd: copy, encoding: 'utf8', timeout: 60_000 });
const vitest = (files) => {
  const r = spawnSync(process.execPath, [path.join(copy, 'node_modules/vitest/vitest.mjs'), 'run', '--maxWorkers=2', '--reporter=json', ...files], { cwd: copy, encoding: 'utf8', timeout: 170_000, maxBuffer: 64 * 1024 * 1024 });
  const j = JSON.parse(r.stdout.slice(r.stdout.indexOf('{"')));
  return j.testResults.flatMap((t) => t.assertionResults.filter((a) => a.status === 'failed').map((a) => `${path.basename(t.name)}: ${a.title}`));
};
const without = (rel, fn, change = null) => { const f = path.join(copy, rel); const s = fs.readFileSync(f); if (change) { const b = change(String(s)); if (b === String(s)) throw new Error('no change'); fs.writeFileSync(f, b); } else fs.unlinkSync(f); try { return fn(); } finally { fs.writeFileSync(f, s); } };

beforeAll(() => { base = mkBase('cand'); copy = repoCopy(base, 'repo'); }, 200_000);
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

describe('lean deletion candidates', { timeout: 175_000 }, () => {
  it('V5-13:267 every deleted module was an open candidate and had a no-caller finding before the deletion', () => {
    expect(REC.deletedFiles).toHaveLength(9);
    expect(unsupported(REC)).toEqual([]);
    for (const f of REC.deletedFiles) expect(fs.existsSync(path.join(REPO, f)), f).toBe(false);
    // Three candidates turned out to have a caller. They were kept, are still here, and that caller still loads them.
    const kept = REC.verdicts.filter((r) => r.verdict === 'kept');
    expect(kept.map((r) => base0(r.module)).sort()).toEqual(['perturbation', 'replay', 'scorecard']);
    const caller = fs.readFileSync(path.join(REPO, 'scripts/bench/data-foundation.mjs'), 'utf8');
    for (const r of kept) { expect(fs.existsSync(path.join(REPO, r.module)), r.module).toBe(true); expect(caller).toContain(r.module.split('/').slice(-2).join('/')); expect(REC.inventory.testOnly).not.toContain(r.module); }
    // The same reading refuses a deletion chosen first.
    const early = structuredClone(REC); early.deletedFiles.push(kept[0].module);
    expect(unsupported(early)).toEqual([`${kept[0].module}: production code still reached it`, `${kept[0].module}: no "no caller" finding`]);
    expect(unsupported({ ...REC, openedIn: { date: '2026-12-08T09:00:00+07:00' } })).toEqual(['evidence is not older than the deletion']);
    expect(unsupported({ ...REC, candidateText: REC.candidateText.replace('`classifyHang`', '') })).toEqual(['src/diagnostics/classifyHang.js: not on the earlier candidate list']);
  });

  it('V5-13:221 the baseline names every lean repository change, its proof and what an installed consumer must show', () => {
    const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
    const EXP = JSON.parse(read('docs/release/evidence/v5-b48-l5-lean-expected.json'));
    const FILTER = JSON.parse(read('docs/release/evidence/v5-b48-l5-path-filter.json'));
    const rows = [...read('docs/release/v5-lean-audit.md').matchAll(/^\| `(src\/[^`]+)` \|[^|]*\|[^|]*\| \*{0,2}DELETED[^|]*\|([^\n]*)\|$/gm)];
    // repository changes: the deletions the audit argues for are exactly the ones the consumer must not receive any more
    expect([...EXP.cleanup.deletedModules].sort()).toEqual([...new Set(rows.map((r) => r[1]))].sort());
    for (const r of rows) expect(r[2].trim().length, r[1]).toBeGreaterThan(20);
    // the consolidation: two filters before, one after, as measured on the two published packages
    expect(crosswalkOf(FILTER.before)).toEqual(['sol-advisor.mjs', 'sol-review.mjs']);
    expect(crosswalkOf(FILTER.after)).toEqual([EXP.reuse.owner]);
    // current implementation: the shipped scripts have that one owner and those callers now
    const now = crosswalk(path.join(REPO, 'template_project/.claude/ukit/runtime'));
    expect(now.owners.map((o) => o.script)).toEqual([EXP.reuse.owner]);
    expect([...new Set(now.callers.map((c) => c.script))].sort()).toEqual(EXP.reuse.callers);
  });

  it('V5-13:422 a rarely used live caller and a unique older regression both stop a deletion that looks safe', () => {
    // Rare caller: the import check calls this module test-only, yet one command loads it by a computed path.
    const M = 'src/core/experiments/scorecard.js';
    const input = path.join(base, 'results.json');
    fs.writeFileSync(input, JSON.stringify(['A', 'B', 'C'].flatMap((arm) => [1, 2, 3].map((run) => ({ task: 't', arm, run, valid: true, pass: true, score: 1 })))));
    const command = () => node(['scripts/audit/instruction-audit.mjs', 'scorecard', input]);
    expect(JSON.parse(node(['scripts/dev/dead-code-check.mjs', '--json']).stdout).testOnly).toContain(M);
    expect(command()).toMatchObject({ status: 0, stdout: expect.stringContaining('Verdict:') });
    const gone = without(M, () => ({ command: command(), guard: vitest(['tests/audit/deadModulesRepoGuard.test.js']) }));
    expect(gone.command.status).not.toBe(0);
    expect(gone.command.stderr).toContain('experiments/scorecard.js');
    expect(gone.guard).toEqual(['deadModulesRepoGuard.test.js: keeps the allow-list free of stale entries']);
    // Older regression: a guard in shipped code that looks redundant. Of every test file that builds this packet, only the
    // 2026-12-01 bug test notices when it goes.
    const V = 'src/decision/statePacket.js';
    const users = ['tests/core/cliRound2Bugs.test.js', 'tests/audit/decisionPlane.test.js', 'tests/decision/w104DecisionSeam.test.js', 'tests/decision/statePacket.test.js', 'tests/decision/w53DecisionInput.test.js'];
    const clean = vitest(users);
    const lost = without(V, () => vitest(users), (s) => s.replace(/const end = .*max - 1 : max;/, 'const end = max;'));
    expect(lost.filter((t) => !clean.includes(t))).toEqual(['cliRound2Bugs.test.js: state packet summary truncated at 280 keeps valid UTF-16']);
  });

  it('V5-13:422 removing a kept old regression from the repository is named by the removal audit', () => {
    expect(evaluate(REMOVALS, copy)).toEqual([]);
    const old = REMOVALS.removed.find((r) => r.disposition === 'kept' && r.file === 'tests/hooks/createOwnerGitPublish.test.js');
    const into = old.cases[0].into;
    const said = without(into, () => evaluate(REMOVALS, copy));
    expect(said).toContain(`${old.file}: "${old.cases[0].title}" is not held by ${into} any more`);
    expect(said.every((l) => l.includes(into))).toBe(true);
  });
});
