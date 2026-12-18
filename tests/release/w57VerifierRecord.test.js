// V5-10 wave-5: the final native-exit verifier records invocation, commands, exits, scope and the gate decision,
// keeps skipped phases visible as not-run, and hands a precise result or prerequisite to the publish guard.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-ver-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-bin-'));
  roots.push(bin);
  return { root, bin };
}
function tool(bin, name, body) { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); }
function verify(root, bin, env = {}) {
  const r = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', ...env } });
  const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (evidence) roots.push(evidence);
  return { r, evidence, run: evidence ? JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')) : null };
}
const guard = (root, resultPath) => {
  const r = spawnSync(process.execPath, [GUARD, '--verify-result', resultPath, '--review-receipt', path.join(root, 'no-receipt.json')], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const passing = (bin) => { tool(bin, 'yarn', `${fakeCoreLaneShell()}\necho "ran yarn $*"\nexit 0`); tool(bin, 'npm', 'echo "ran npm $*"\nexit 0'); };

describe('the final verification entry and its stated scope', () => {
  // V5-10 #162 #170
  it('package release:verify and prepublishOnly lead to the verifier and the guard that owns the publish decision', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    expect(pkg.scripts['release:verify']).toBe('node ./scripts/release/verify-release.mjs');
    expect(pkg.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    const dispatcher = fs.readFileSync(path.join(REPO, 'scripts/release/publish-guard.mjs'), 'utf8');
    expect(dispatcher).toContain("'publish-guard-core.mjs'");
    // both ends load the one shared step list: the verifier executes it and the guard binds result.json to it
    for (const f of ['scripts/release/verify-release.mjs', 'scripts/release/publish-guard-core.mjs']) {
      expect(fs.readFileSync(path.join(REPO, f), 'utf8')).toMatch(/import \{[^}]*releaseSteps[^}]*\} from '\.\/release-steps\.mjs'/);
    }
  });
});

describe('a passing run records invocation, commands, exits, scope and the gate decision', () => {
  // V5-10 #63 #367 #377 #163 #363 #175
  it('result.json names argv, cwd, toolchain, platform, verifier config and each phase command with its native exit', () => {
    const { root, bin } = fixture();
    passing(bin);
    const { r, run, evidence } = verify(root, bin, { UKIT_VERIFY_STEP_TIMEOUT_MS: '45000' });
    expect(r.status, r.stderr).toBe(0);
    expect(run.invocation).toMatchObject({ argv: [], node: process.version, platform: process.platform, arch: process.arch, collectAll: false });
    expect(fs.realpathSync(run.invocation.cwd)).toBe(fs.realpathSync(root));
    expect(run.invocation.config).toMatchObject({ UKIT_VERIFY_CONCURRENCY: '4', UKIT_VERIFY_STEP_TIMEOUT_MS: '45000' });
    expect(Object.keys(run.invocation.config).every((k) => k.startsWith('UKIT_VERIFY_'))).toBe(true);
    expect(run.invocation.config.PATH).toBeUndefined();
    // executed scope: every official phase, in order, with the exact command and arguments (test collection)
    expect(run.phases.map((p) => [p.label, p.command, p.args])).toEqual(releaseSteps.map((s) => [s.label, s.command, s.args]));
    const docContracts = run.phases.find((p) => p.label === 'Doc contracts');
    expect(docContracts.args).toEqual(['vitest', 'run', 'tests/consistency/docContracts.test.js']);
    for (const [i, p] of run.phases.entries()) {
      expect(p).toMatchObject({ nativeExitCode: 0, signal: null, terminationReason: 'native-exit' });
      expect(p.pid).toBeGreaterThan(0);
      // the real phase output is kept beside the record, linked to the phase that produced it
      expect(path.dirname(p.logFile)).toBe(evidence);
      expect(fs.readFileSync(p.logFile, 'utf8')).toContain(`ran ${p.command} ${p.args.join(' ')}`);
      expect(p.logFile).toBe(path.join(evidence, `phase-${i}.log`));
    }
    expect(run.gate).toEqual({ decision: 'pass', reason: `${releaseSteps.length} official phases ended in native exit 0 on candidate ${run.candidate}` });
    expect(run).toMatchObject({ result: 'passed', exitCode: 0, expectedPhases: releaseSteps.length });
  });

  // V5-10 #368
  it('the expected phase count and candidate are persisted before any phase output exists', () => {
    const { root, bin } = fixture();
    const snap = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-snap-'));
    roots.push(snap);
    // the first phase copies the live record while it is still running; cheap phases run concurrently in the DAG,
    // so every other phase waits (bounded, 30 s) for that copy — otherwise under host load a sibling phase can
    // finish first and the snapshot would race the record instead of observing it before any phase output.
    tool(bin, 'yarn', `case "$*" in *test:audit-cycle*) cp "$(dirname "$UKIT_VERIFY_PROGRESS_FILE")/result.json" "${snap}/early.json";; *) i=0; while [ ! -f "${snap}/early.json" ] && [ $i -lt 600 ]; do sleep 0.05; i=$((i+1)); done;; esac\n${fakeCoreLaneShell()}\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status, r.stderr).toBe(0);
    const early = JSON.parse(fs.readFileSync(path.join(snap, 'early.json'), 'utf8'));
    expect(early).toMatchObject({ result: 'running', expectedPhases: releaseSteps.length, candidate: run.candidate });
    expect(early.phases).toEqual([]);
    expect(early.gate).toBeUndefined();
  });

  // V5-10 #373
  it('the collect-all variation is recorded in the invocation and changes how many phases run', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', 'case "$*" in *liveStateDocs*) exit 7;; esac\nexit 0');
    tool(bin, 'npm', 'exit 0');
    const normal = verify(root, bin);
    const all = verify(root, bin, { UKIT_VERIFY_COLLECT_ALL: '1' });
    expect(normal.run.invocation.collectAll).toBe(false);
    expect(all.run.invocation.collectAll).toBe(true);
    expect(all.run.invocation.config.UKIT_VERIFY_COLLECT_ALL).toBe('1');
    expect(normal.run.phases.length).toBeLessThan(releaseSteps.length);
    expect(all.run.phases).toHaveLength(releaseSteps.length);
    expect([normal.run.gate.decision, all.run.gate.decision]).toEqual(['refuse', 'refuse']);
  });
});

describe('failure, skips and recovery stay visible', () => {
  // V5-10 #364 #179 #180 #176
  it('a failed phase refuses with its name, keeps never-run phases as skipped and propagates the native exit code', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', 'case "$*" in *liveStateDocs*) echo LIVE-DOC-BOOM; exit 7;; esac\ncase "$*" in *docs:render*) exit 0;; esac\nsleep 0.3; exit 0');
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(7);
    expect(run.gate).toEqual({ decision: 'refuse', reason: 'phase failed: Live documentation preflight (headers, budgets, current status)' });
    expect(run.failedPhases).toEqual(['Live documentation preflight (headers, budgets, current status)']);
    expect(run.skippedPhases.length).toBeGreaterThan(0);
    const ran = new Set(run.phases.map((p) => p.label));
    for (const s of run.skippedPhases) expect(ran.has(s)).toBe(false);
    expect(run.skippedPhases.some((s) => s.startsWith('Core test suite'))).toBe(true);
    // every official phase is accounted for as ran, skipped or discarded; none is silently missing
    const discarded = (run.discardedPhases ?? []).map((p) => p.label);
    expect(new Set([...ran, ...run.skippedPhases, ...discarded])).toEqual(new Set(releaseSteps.map((s) => s.label)));
    const failed = run.phases.find((p) => p.nativeExitCode === 7);
    expect(fs.readFileSync(failed.logFile, 'utf8')).toContain('LIVE-DOC-BOOM');
    expect(r.stderr).toContain('LIVE-DOC-BOOM');
    expect(run).toMatchObject({ result: 'failed', exitCode: 7 });
  });

  // V5-10 #172 #363
  it('bytes changing during a passing phase refuse PASS even though every phase exited 0', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) printf x >> package.json;; esac\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(1);
    expect(run.result).toBe('failed');
    expect(run.gate.decision).toBe('refuse');
    expect(r.stdout).not.toContain('All release checks passed');
  });
});

describe('hand-off of the verified result to the next real caller', () => {
  // V5-10 #169
  it('the guard accepts the verifier result path for the same bytes and names the next missing prerequisite', () => {
    const { root, bin } = fixture();
    passing(bin);
    const { r, evidence } = verify(root, bin);
    expect(r.status).toBe(0);
    const g = guard(root, path.join(evidence, 'result.json'));
    expect(g.status).toBe(1);
    expect(g.out).not.toMatch(/phase evidence|candidate drift|not 'passed'/);
    expect(g.out).toContain('review receipt not found');
    expect(g.out).toContain('UKIT_RELEASE_REVIEW_RECEIPT');
  });

  // V5-10 #168 #167 #106 #366
  it('after a repair the old result refuses as drift with a re-run instruction, and a fresh full run on the new bytes is accepted', () => {
    const { root, bin } = fixture();
    passing(bin);
    const first = verify(root, bin);
    expect(first.r.status).toBe(0);
    fs.writeFileSync(path.join(root, 'fix.js'), 'export const repaired = true;\n');
    expect(candidateFingerprint(root)).not.toBe(first.run.candidate);
    const stale = guard(root, path.join(first.evidence, 'result.json'));
    expect(stale.out).toMatch(/candidate drift: bytes changed during phase .* Re-run 'yarn release:verify'/);
    const second = verify(root, bin);
    expect(second.r.status).toBe(0);
    expect(second.run.candidate).toBe(candidateFingerprint(root));
    expect(second.run.phases).toHaveLength(releaseSteps.length);
    const fresh = guard(root, path.join(second.evidence, 'result.json'));
    expect(fresh.out).not.toMatch(/candidate drift/);
    expect(fresh.out).toContain('review receipt not found');
  });
});
