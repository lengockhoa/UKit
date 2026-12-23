// @test-size medium
// V5-10 what a change takes away: a changed candidate, requirement, environment, dependency or setting reopens exactly the proof that
// rested on it, and an outcome nobody observed stays open with what it needs. Plan: 3 cases, `ukit mission` over a real git project.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { publishDecision, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { missionDir, readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const FILES = { source: 'src/totals.js', settings: 'config/app.json', dependency: 'package-lock.json', other: 'src/csv.js' };
const MASTER = '1. Fix the rounding bug in src/totals.js.\n2. Read the page size from config/app.json.\n3. Pin the csv dependency in package-lock.json.\n4. Add a CSV export button in src/csv.js.\n';
async function repo() {
  const c = await setup('s1'); const P = c.projectRoot; const git = (...a) => execFileSync('git', a, { cwd: P, encoding: 'utf8' }).trim();
  const put = (rel, body) => { const f = path.join(P, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
  const cli = async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: P, argv, log: (l) => lines.push(l), sessionKey: 's1' }); const code = process.exitCode || 0; process.exitCode = 0; return { out: lines.join('\n'), code }; };
  git('init', '-q'); git('config', 'user.email', 'l7@example.invalid'); git('config', 'user.name', 'l7'); put('.gitignore', '.ukit\n'); for (const f of Object.values(FILES)) put(f, `${f}\n`); git('add', '.'); git('commit', '-qm', 'init');
  await cli('capture', MASTER); const missionId = readActive(P).sessions.s1.missionId; const at = { projectRoot: P, missionId };
  return { P, git, put, cli, at, open: async () => (await closureCheck({ ...at, sessionKey: 's1' })).audit.filter((a) => a.outcome !== 'satisfied').map((a) => [a.id, a.outcome]) };
}
const proveAll = async (c) => { let n = 0; for (const f of Object.values(FILES)) expect((await c.cli('verify', `AC-${n += 1}`, 'test', `true # check of ${f}`, '--run', '--files', f)).code).toBe(0); };

describe('V5-10 what a change invalidates', () => {
  it('V5-10:320 a changed source file, setting or dependency reopens its own requirement; the three others keep their proof', async () => {
    const c = await repo(); await proveAll(c); expect(await c.open()).toEqual([]); let n = 0;
    for (const f of Object.values(FILES)) {
      n += 1; c.put(f, 'changed\n'); expect(await c.open(), f).toEqual([[`R-${n}`, 'stale']]); const r = await c.cli('close-check'); expect(r.code).toBe(1); expect(r.out).toContain(`R-${n}: stale evidence (${f})`); expect(r.out).toContain('3/4 requirement(s) satisfied');
      expect((await c.cli('verify', `AC-${n}`, 'test', `true # check of ${f} again`, '--run', '--files', f)).code).toBe(0); expect(await c.open()).toEqual([]);
    }
    // a check recorded without its files rests on the whole candidate: any change reopens it, and only it
    c.put(FILES.source, 'v3\n'); expect((await c.cli('verify', 'AC-1', 'test', 'true # whole candidate', '--run')).code).toBe(0); expect(await c.open()).toEqual([]);
    c.put('notes.md', 'x\n'); c.git('add', '.'); c.git('commit', '-qm', 'more'); const r = await c.cli('close-check'); expect(r.out).toContain('R-1: stale evidence (candidate-changed'); expect(await c.open()).toEqual([['R-1', 'stale']]);
  });

  it('V5-10:198 source, package, registry and consumer proof are lost separately when the candidate, a requirement or the machine changes', async () => {
    const c = await repo(); c.put('.ukit/plan-in.json', JSON.stringify({ objective: 'release demo', revision: 'r1', releaseGates: ['release-verify', 'review'], milestones: [{ id: 'M1', title: 'ship', status: 'ready' }] })); await c.cli('plan', 'set', '.ukit/plan-in.json');
    const A = c.git('rev-parse', '--short', 'HEAD'); await c.cli('plan', 'candidate', A, '1.0.1'); await proveAll(c); await c.cli('plan', 'evidence', 'release-verify', 'pack-1'); await c.cli('plan', 'evidence', 'review', 'rv-1', 'APPROVED'); await c.cli('plan', 'release', '1.0.1', 'latest', A, '--verified-ref', 'parity-1');
    const seen = async (version) => { const st = readPlan(c.P, c.at.missionId); const d = publishDecision(st, { version }); const rel = st.releases.find((r) => r.version === version); return { source: (await c.open()).map((x) => x[0]), package: d.missing.filter((k) => ['release-verify', 'review'].includes(k)), registry: rel?.verifiedRef || null, consumer: rel?.consumerRef || null }; };
    expect(await seen('1.0.1')).toEqual({ source: [], package: [], registry: 'parity-1', consumer: null }); await c.cli('plan', 'release', '1.0.1', 'latest', A, '--consumer-ref', 'cons-1');
    const before = { source: [], package: [], registry: 'parity-1', consumer: 'cons-1' }; expect(await seen('1.0.1')).toEqual(before);
    // a requirement: only the new one is open
    await c.cli('capture', 'Also add a total row to src/csv.js.'); const steered = await seen('1.0.1'); expect(steered.source.length).toBeGreaterThan(0); expect(steered.source).not.toEqual(expect.arrayContaining(['R-1'])); expect({ ...steered, source: [] }).toEqual(before);
    // the candidate: the next version has no package, registry or consumer proof, the shipped one keeps its record
    c.put(FILES.source, 'fixed\n'); c.git('commit', '-qam', 'fix'); await c.cli('plan', 'candidate', c.git('rev-parse', '--short', 'HEAD'), '1.0.2'); const next = await seen('1.0.2');
    expect(next).toMatchObject({ package: ['release-verify', 'review'], registry: null, consumer: null }); expect(next.source).toContain('R-1'); expect(next.source).not.toContain('R-2'); expect(await seen('1.0.1')).toMatchObject({ registry: 'parity-1', consumer: 'cons-1' });
    const guard = await c.cli('guard', 'npm publish'); expect(guard.code).toBe(1); expect(guard.out).toContain(`release-verify: bound to superseded candidate ${A}`);
    // the machine: checks made elsewhere are open again, release records are not touched
    const dir = missionDir(c.P, c.at.missionId); for (const f of fs.readdirSync(dir).filter((n) => /^(graph|events).*\.jsonl?$/.test(n))) { const file = path.join(dir, f); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll(`"platform":"${process.platform}"`, '"platform":"another"')); }
    const moved = await c.cli('close-check'); expect(moved.out).toContain('R-2: stale evidence (environment-changed)'); expect(await seen('1.0.1')).toMatchObject({ registry: 'parity-1', consumer: 'cons-1' });
  });

  it('V5-10:319 a check that could not be observed on this candidate is not a pass; it stays open with exactly what it needs', async () => {
    const c = await repo(); for (const n of [2, 3, 4]) expect((await c.cli('verify', `AC-${n}`, 'test', 'true # check', '--run', '--files', Object.values(FILES)[n - 1])).code).toBe(0);
    const none = await c.cli('verify', 'AC-1', 'test', 'unavailable: needs a Windows runner'); expect(none).toMatchObject({ code: 1, out: expect.stringContaining('unavailable-evidence') });
    let r = await c.cli('close-check'); expect(r.code).toBe(1); expect(r.out).toContain('R-1: no verified AC evidence; not observed yet: needs a Windows runner'); expect(r.out).toContain('3/4 requirement(s) satisfied');
    expect((await c.cli('verify', 'AC-1', 'test', 'true # check', '--run', '--files', FILES.source)).code).toBe(0); expect((await c.cli('close-check')).out).not.toContain('Windows runner');
    c.put(FILES.source, 'changed\n'); r = await c.cli('close-check'); expect(r.out).toContain(`R-1: stale evidence (${FILES.source})`); expect(r.out).not.toContain('Windows runner'); await c.cli('verify', 'AC-1', 'test', 'unknown: the build machine is offline'); r = await c.cli('close-check'); expect(r.out).toContain(`R-1: stale evidence (${FILES.source}); not observed yet: the build machine is offline`);
  });
});
