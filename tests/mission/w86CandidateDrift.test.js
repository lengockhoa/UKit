// Wave 8 (N=6) V5-10: candidate drift and scope - evidence is bound to the git candidate (HEAD + dirty diff) and per-file
// hashes; unaffected proof stays reusable, affected checks reopen, through the installed Codex CLI verify/close-check path.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { candidateOf, bindFiles, staleFiles, evidenceStale, MAX_EVIDENCE_FILES } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { setPlan, setCandidate, addEvidence, readPlan, publishDecision, explainMissing, reconcile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
const evOf = async (c, ac) => (await loadGraph(c)).state.acs[ac].evidence;

const MASTER = 'Fix the rounding bug in src/totals.js. Add a CSV export button to the reports page.';
async function repo({ commit = true } = {}) {
  const c = await setup('s1');
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'w86@example.invalid'); git(c, 'config', 'user.name', 'w86');
  write(c, '.gitignore', '.ukit\n');
  write(c, 'src/totals.js', 'export const round = (x) => Math.round(x);\n');
  write(c, 'src/csv.js', 'export const csv = () => "a,b";\n');
  if (commit) { git(c, 'add', '.'); git(c, 'commit', '-qm', 'init'); }
  await cli(c, 'capture', MASTER);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}

describe('candidate identity and scope', () => {
  // V5-10 #102
  // V5-10 #110
  it('the candidate is HEAD plus a hash of the dirty diff, so a dirty source edit is a different candidate', async () => {
    const c = await repo();
    const clean = candidateOf(c.projectRoot);
    expect(clean.head).toBe(git(c, 'rev-parse', 'HEAD'));
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    const dirty = candidateOf(c.projectRoot);
    expect(dirty.head).toBe(clean.head);
    expect(dirty.dirtySha).not.toBe(clean.dirtySha);
    expect(dirty.dirtySha).toMatch(/^[0-9a-f]{12}$/);
  });

  // V5-10 #102
  // V5-10 #315
  it('outside a git repository the candidate is unknown, never a fabricated identity', async () => {
    const c = await repo({ commit: false });
    fs.rmSync(path.join(c.projectRoot, '.git'), { recursive: true, force: true });
    expect(candidateOf(c.projectRoot)).toEqual({ head: null, dirtySha: null });
  });

  // V5-10 #113
  // V5-10 #119
  it('file binding is bounded, de-duplicated and records a null hash for a missing file', async () => {
    const c = await repo();
    const many = Array.from({ length: 30 }, (_, i) => `src/f${i}.js`);
    const b = bindFiles(c.projectRoot, ['src/totals.js', 'src/totals.js', ...many]);
    expect(b.files).toHaveLength(MAX_EVIDENCE_FILES);
    expect(b.files.filter((f) => f === 'src/totals.js')).toHaveLength(1);
    expect(b.hashes['src/totals.js']).toMatch(/^[0-9a-f]{40}$/);
    expect(b.hashes['src/f0.js']).toBeNull();
    expect(bindFiles(c.projectRoot, 'not-an-array')).toEqual({ files: [], hashes: {} });
  });

  // V5-10 #114
  // V5-10 #308
  it('the CLI verify is the canonical producer: evidence carries the candidate, file hashes, task and revision', async () => {
    const c = await repo();
    const r = await cli(c, 'verify', 'AC-1', 'test', 'true # vitest tests/totals.test.js 4 passed', '--run', '--files', 'src/totals.js');
    expect(r.out).toContain('verified AC-1 by test true # vitest tests/totals.test.js 4 passed');
    const [ev] = await evOf(c, 'AC-1');
    expect(ev).toMatchObject({ kind: 'test', ref: 'true # vitest tests/totals.test.js 4 passed', taskId: 'T-1', taskRevision: 1, files: ['src/totals.js'], candidate: candidateOf(c.projectRoot) });
    expect(ev.hashes['src/totals.js']).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('selective reuse and reopening', () => {
  // V5-10 #301
  // V5-10 #312
  // V5-10 #314
  // V5-10 #116
  it('a corrective edit reopens only the requirement whose bound file changed; the other proof stays reusable', async () => {
    const c = await repo();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run', '--files', 'src/totals.js');
    await cli(c, 'verify', 'AC-2', 'test', 'true # vitest csv 2 passed', '--run', '--files', 'src/csv.js');
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: ['src/totals.js'] }]);
    expect(r.audit.map((a) => [a.id, a.outcome])).toEqual([['R-1', 'stale'], ['R-2', 'satisfied']]);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
  });

  // V5-10 #311
  // V5-10 #316
  // V5-10 #313
  it('the installed close-check names the stale file, exits 1 and becomes closable after re-verification', async () => {
    const c = await repo();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 6 passed', '--run', '--files', 'src/totals.js');
    write(c, 'src/totals.js', 'export const round = () => 0;\n');
    let r = await cli(c, 'close-check');
    expect(r.code).toBe(1);
    expect(r.out).toContain('[UKit]   - R-1: stale evidence (src/totals.js)');
    expect(r.out).toContain('not-closable (0/2 requirement(s) satisfied)');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 6 passed after fix', '--run', '--files', 'src/totals.js');
    r = await cli(c, 'close-check');
    expect(r.code).toBe(0);
    expect(r.out).toContain('closable (2/2 requirement(s) satisfied)');
  });

  // V5-10 #111
  // V5-10 #309
  it('evidence without files falls back to the candidate: a new staged source file reopens it as candidate-changed', async () => {
    const c = await repo();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run');
    expect((await check(c)).candidateUnbound).toEqual(['AC-1']);
    write(c, 'src/extra.js', 'export default 1;\n');
    git(c, 'add', 'src/extra.js');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'candidate-changed' }]);
    expect(r.items).toContain('R-1: stale evidence (candidate-changed)');
  });

  // V5-10 #117
  // V5-10 #318
  it('committing exactly the verified dirty diff keeps the proof valid; committing more reopens it', async () => {
    const c = await repo();
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run');
    const [ev] = await evOf(c, 'AC-1');
    git(c, 'commit', '-qam', 'fix rounding');
    expect(evidenceStale(c.projectRoot, ev)).toBeNull();
    write(c, 'src/csv.js', 'export const csv = () => "a;b";\n');
    git(c, 'commit', '-qam', 'csv change');
    expect(evidenceStale(c.projectRoot, ev)).toEqual({ reason: 'candidate-changed', files: [] });
  });

  // V5-10 #103
  // V5-10 #109
  it('per-file hashes are authoritative over the candidate: an unrelated commit does not reopen file-bound proof', async () => {
    const c = await repo();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run', '--files', 'src/totals.js');
    write(c, 'README.md', '# docs\n');
    git(c, 'add', '.'); git(c, 'commit', '-qm', 'docs');
    const [ev] = await evOf(c, 'AC-1');
    expect(ev.candidate.head).not.toBe(candidateOf(c.projectRoot).head);
    expect(evidenceStale(c.projectRoot, ev)).toBeNull();
    expect(staleFiles(c.projectRoot, ev)).toEqual([]);
  });

  // V5-10 #115
  // V5-10 #118
  it('evidence recorded under an older task revision no longer counts after steering bumps the task', async () => {
    const c = await repo();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run', '--files', 'src/totals.js');
    const { mutateGraph } = await import('../../template_project/.claude/ukit/runtime/mission/graph.mjs');
    await mutateGraph(A(c), (g) => g.apply('task.update', { id: 'T-1', patch: { revision: 2 } }));
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    expect(r.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'stale', results: [] });
  });
});

describe('plan gates bound to the release candidate', () => {
  // V5-10 #108
  // V5-10 #317
  it('a new release candidate stales gate evidence and explains the superseded binding, and reconcile reports the drift', async () => {
    const c = await repo();
    await setPlan({ ...A(c), objective: 'ship', milestones: [{ id: 'M1', title: 'impl' }] });
    await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.0' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.0' }).missing).toEqual(['release-verify', 'review']);
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-verify: bound to superseded candidate c1, current is c2', 'review: bound to superseded candidate c1, current is c2']);
    const rc = reconcile(st, { candidate: 'c3' });
    expect(rc.mismatches.join('\n')).toContain('c3');
  });
});
