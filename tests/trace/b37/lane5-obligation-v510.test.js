// @test-size large — b37 lane 5: obligation distinct-cases + drift/gate reassessment (V5-10).
// One literal it() per pooled row (9 rows, pool-plan §Lane 5); every title byte-carries the
// master sentence and the row id, and the sentence is bound to the ledger by raw sha256 16-hex
// === textSha (helpers expectRowIdentity, flip-safe GAP_TIE). All rows partial at write time.
//
// Drives use the real shipped entry points only: mission fold/closure/goal/plan/journal hooks,
// route-task cache seam, release verifier + publish guard + platform-gate policy, candidate
// fingerprint, speed-compare claim gates. No network: remote provenance runs through the
// guard's injectable runGit/runGh; measured rows run each side in its own child process
// (per-process resourceUsage) and record the comparison through the shipped claim gates —
// never invented numbers.
// Split from lane5-obligation.test.js (V5-10 half): every it() block moved byte-identical;
// lane5-helpers.mjs and the file-level afterEach cleanup untouched.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ROOT, SENTENCES, expectRowIdentity, kill, makeTmpTracker, makeGitProject, gitifyMissionRoot,
  walkFiles, missionSetup, missionFeed, missionCleanRoots, loadGraph, persistGraph, boundRunEvidence,
  runMeasuredEval, GUARD, runGuard, makeGuardFixture, verifierPassIn, runtimeUrl, scriptUrl, digest, sha256,
} from './lane5-helpers.mjs';

afterEach(missionCleanRoots);

const srcUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const iso = () => new Date().toISOString();

// The b37 dispatch config shape (routeFallback.test.js pattern): tiers only — mission routing is
// default-on, so a dispatch payload without any lane field still gets its lane from the dispatcher.
const dispatchCfg = () => ({
  orchestration: {
    modelTiers: {
      lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' },
      code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' },
      smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' },
    },
  },
});

describe('b37 lane 5 — obligation distinct-cases + drift/gate reassessment (V5-10)', () => {
  it('[V5-10:051] "Reassess the chosen change for obligation inventory if it expands affected callers, supported behavior, or owner authority." — mission-fold drive: a second steered work order expands the inventory, and the real fold + closure audit reassess over the expanded caller set', async () => {
    expectRowIdentity('V5-10:051');
    const goal = await import(runtimeUrl('runtime/mission/goal.mjs'));
    const { closureCheck } = await import(runtimeUrl('runtime/mission/closure.mjs'));
    const evidence = await import(runtimeUrl('runtime/mission/evidence.mjs'));
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      await missionFeed(ctx, 'Fix the totals crash in src/totals.js.');
      gitifyMissionRoot(ctx.projectRoot, { file: 'src/a.js' });
      // chosen change accepted through the ordinary caller: first caller dispatch + bound AC evidence
      const g1 = await loadGraph(ctx);
      const ac1 = Object.values(g1.state.acs)[0];
      expect(ac1).toBeTruthy();
      const ev = boundRunEvidence({ ref: 'b37 l5-051 run 001', files: ['src/a.js'], extra: { ...evidence.bindFiles(ctx.projectRoot, ['src/a.js']), candidate: evidence.candidateOf(ctx.projectRoot), env: evidence.envOf() } });
      expect(g1.recordEvidence(ac1.id, ev)).toBe(true);
      await persistGraph(g1, ctx);
      await goal.dispatchStart({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey, toolUseId: 'b37-l5-051-a', description: 'obligation inventory change, first caller' });
      // the affected-caller set EXPANDS: a second, independent work order joins the inventory
      const expansion = await missionFeed(ctx, 'Add a --version flag to the CLI entry point.');
      expect(expansion.applied).toBeTruthy();
      await goal.dispatchStart({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey, toolUseId: 'b37-l5-051-b', description: 'obligation inventory change, second caller' });
      // reassessment on the REAL mission fold (goal.mjs fold via goalStatus) and the closure audit
      const view = goal.goalStatus(ctx.projectRoot, ctx.missionId, ctx.sessionKey);
      expect(view.dispatches.map((d) => d.toolUseId).sort()).toEqual(['b37-l5-051-a', 'b37-l5-051-b']);
      const rep = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep.requirements.total).toBe(2);
      expect(rep.requirements.satisfied).toBe(1);
      expect(rep.verdict).toBe('not-closable');
      const outcomes = Object.fromEntries(rep.audit.map((a) => [a.id, a]));
      const expanded = rep.audit.find((a) => a.id !== rep.audit[0].id);
      expect(Object.values(outcomes).some((a) => a.outcome === 'satisfied' && a.results.length === 1)).toBe(true);
      expect(expanded.outcome).toBe('unverified');
      // mutation-kill: a closure frozen at the pre-expansion inventory must not cover the expanded caller set
      const assertCoversExpanded = (report, want) => {
        if (report.requirements.total !== want) throw new Error(`closure folded ${report.requirements.total} requirements, expected ${want}`);
        if (report.audit.length !== want) throw new Error(`audit covered ${report.audit.length} requirements, expected ${want}`);
      };
      assertCoversExpanded(rep, 2);
      kill('a frozen pre-expansion closure would miss the expanded caller', () => assertCoversExpanded({ ...rep, requirements: { total: 1, satisfied: 1 }, audit: rep.audit.slice(0, 1) }, 2));
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:052] "Scope obligation inventory to the smallest actual code or configuration change that fulfills its acceptance contract." — file-set drive: the inventory drive writes only mission surfaces, leaves scoped files untouched, and refuses out-of-scope evidence', async () => {
    expectRowIdentity('V5-10:052');
    const { closureCheck } = await import(runtimeUrl('runtime/mission/closure.mjs'));
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      gitifyMissionRoot(ctx.projectRoot, { file: 'src/a.js' });
      const scoped = path.join(ctx.projectRoot, 'src', 'a.js');
      const scopedBefore = fs.readFileSync(scoped, 'utf8');
      const before = walkFiles(ctx.projectRoot);
      // the smallest inventory change: one master capture + one bound evidence record, nothing else
      await missionFeed(ctx, 'Fix the totals crash in src/totals.js and keep the CLI --emit flag unchanged.');
      const g = await loadGraph(ctx);
      const ac = Object.values(g.state.acs)[0];
      expect(g.recordEvidence(ac.id, boundRunEvidence({ ref: 'b37 l5-052 run 001', files: ['src/a.js'] }))).toBe(true);
      await persistGraph(g, ctx);
      const after = walkFiles(ctx.projectRoot);
      const created = after.filter((f) => !before.includes(f));
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((f) => f.startsWith('.ukit/'))).toBe(true);
      expect(fs.readFileSync(scoped, 'utf8')).toBe(scopedBefore);
      const rep = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep.audit[0].outcome).toBe('satisfied');
      // out-of-scope evidence refused: proof stated for another requirement never verifies this AC
      const foreign = g.recordEvidence(ac.id, { kind: 'test', ref: 'b37 l5-052 foreign', reqId: 'R-999' });
      expect(foreign).toBe(false);
      expect(g.lastRejection).toBe('foreign-requirement');
      const foreignTask = g.recordEvidence(ac.id, { kind: 'test', ref: 'b37 l5-052 foreign task', taskId: 'T-999' });
      expect(foreignTask).toBe(false);
      expect(g.lastRejection).toBe('foreign-task');
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:112] "Reassess the chosen change for candidate drift and scope if it expands affected callers, supported behavior, or owner authority." — git-diff fixture drive: per-file invalidation over the expanded file set, then the committed change forces re-proof on the moved candidate', async () => {
    expectRowIdentity('V5-10:112');
    const evidence = await import(runtimeUrl('runtime/mission/evidence.mjs'));
    const tracker = makeTmpTracker();
    try {
      const { root, git } = makeGitProject(tracker, 'drift', { files: { 'src/a.js': 'export const a = 1;\n', 'src/extra.js': 'export const extra = 2;\n', 'README.md': '# fixture\n' } });
      const ev1 = {
        kind: 'test', ref: 'b37 l5-112 run 001', runBound: { exitCode: 0, via: 'run', ts: Date.now() },
        ...evidence.bindFiles(root, ['src/a.js', 'README.md']), candidate: evidence.candidateOf(root), env: evidence.envOf(),
      };
      expect(evidence.evidenceStale(root, ev1)).toBe(null);
      // the affected-caller set expands: the same evidence record is re-assessed over a third bound file
      const ev2 = {
        kind: 'test', ref: 'b37 l5-112 run 002', runBound: { exitCode: 0, via: 'run', ts: Date.now() },
        ...evidence.bindFiles(root, ['src/a.js', 'README.md', 'src/extra.js']), candidate: evidence.candidateOf(root), env: evidence.envOf(),
      };
      expect(evidence.evidenceStale(root, ev2)).toBe(null);
      fs.appendFileSync(path.join(root, 'src', 'a.js'), 'export const b = 2;\n');
      const stale1 = evidence.evidenceStale(root, ev1);
      expect(stale1).toBeTruthy();
      expect(stale1.files).toEqual(['src/a.js']);
      const stale2 = evidence.evidenceStale(root, ev2);
      expect(stale2.files).toEqual(['src/a.js']);
      // per-file invalidation names only the drifted file, never the whole expanded set
      const assertOnlyDrifted = (report) => {
        if (report.files.length !== 1 || report.files[0] !== 'src/a.js') throw new Error(`expected exactly src/a.js, got ${JSON.stringify(report.files)}`);
      };
      assertOnlyDrifted(stale1);
      kill('an invalidation that names the whole expanded set would blame untouched files too', () => assertOnlyDrifted({ files: ['src/a.js', 'README.md'] }));
      // the change is committed: the committed bytes no longer match the recorded per-file hashes
      git(['add', '-A']);
      git(['commit', '-qm', 'expand callers']);
      expect(evidence.evidenceStale(root, ev1)).toMatchObject({ files: ['src/a.js'] });
      // the candidate plane itself: proof bound to the candidate (no file hashes) survives a commit of
      // the very diff it recorded, but any further byte drift moves the candidate and invalidates it
      const candidateBefore = evidence.candidateOf(root);
      const evCommitted = {
        kind: 'test', ref: 'b37 l5-112 run 003', runBound: { exitCode: 0, via: 'run', ts: Date.now() },
        candidate: candidateBefore, env: evidence.envOf(),
      };
      expect(evidence.evidenceStale(root, evCommitted)).toBe(null);
      fs.appendFileSync(path.join(root, 'src', 'extra.js'), 'export const extra2 = 3;\n');
      expect(evidence.evidenceStale(root, evCommitted)).toEqual({ reason: 'candidate-changed', files: [] });
      // re-recorded proof on the moved candidate binds fresh and is current again
      const ev3 = {
        kind: 'test', ref: 'b37 l5-112 run 004', runBound: { exitCode: 0, via: 'run', ts: Date.now() },
        ...evidence.bindFiles(root, ['src/a.js', 'README.md', 'src/extra.js']), candidate: evidence.candidateOf(root), env: evidence.envOf(),
      };
      expect(evidence.evidenceStale(root, ev3)).toBe(null);
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:160] "Keep the owner of applicability and existing gates responsible for canonical state and permit other roles to contribute scoped evidence." — route-task cache seam drive: the router keeps the canonical hot cache, contributors only add scoped adapter evidence, wrong-scope evidence is never honored', async () => {
    expectRowIdentity('V5-10:160');
    const { routeTask } = await import(runtimeUrl('index/route-task.mjs'));
    const tracker = makeTmpTracker();
    try {
      const { root } = makeGitProject(tracker, 'routecache');
      const input = { rootDir: root, promptText: 'Fix the failing unit test in src/a.js', targetFile: 'src/a.js', taskType: 'bug', adapter: 'claude', visionFlag: false };
      const deadline = { deadlineMs: 30000 };
      // warmup settles any index artifact the fingerprint reads, so later fingerprints are stable
      const warm = await routeTask(input, deadline);
      expect(warm.routeMeta.reduced).toBe(false);
      // the OWNER keeps canonical state: the default hot cache is written by the router itself and honored
      const ownerRun1 = await routeTask(input, deadline);
      expect(ownerRun1.routeMeta.reduced).toBe(false);
      const canonicalFile = path.join(root, '.claude', 'ukit', 'route-hot-cache.json');
      expect(fs.existsSync(canonicalFile)).toBe(true);
      const canonicalDigest = digest(fs.readFileSync(canonicalFile, 'utf8'));
      const ownerRun2 = await routeTask(input, deadline);
      expect(ownerRun2.routeMeta.cacheHit).toBe(true);
      expect(ownerRun2.routeSummary.executionMode).toBe(ownerRun1.routeSummary.executionMode);
      // other roles contribute SCOPED evidence only through the typed cache adapter; the owner's
      // canonical file is untouched by contributor runs
      const entries = [];
      const adapter = {
        read: async (requestKey) => entries.find((e) => e.requestKey === requestKey) ?? null,
        write: async (entry) => { entries.push(entry); return true; },
      };
      const c1 = await routeTask(input, { ...deadline, cache: adapter });
      expect(c1.routeMeta.cacheHit).toBe(false);
      expect(c1.routeMeta.cachePath).toBe(null);
      expect(entries.length).toBe(1);
      expect(entries[0].state.routeSummary.executionMode).toBe(ownerRun1.routeSummary.executionMode);
      const c2 = await routeTask(input, { ...deadline, cache: adapter });
      expect(c2.routeMeta.cacheHit).toBe(true);
      expect(c2.routeSummary.executionMode).toBe(ownerRun1.routeSummary.executionMode);
      expect(digest(fs.readFileSync(canonicalFile, 'utf8'))).toBe(canonicalDigest);
      // scoped: a different request never consumes the contributed evidence, and I/O stays inside the budget
      const other = await routeTask({ ...input, promptText: 'Summarize the repository layout for onboarding docs', targetFile: null }, { ...deadline, cache: adapter });
      expect(other.routeMeta.cacheHit).toBe(false);
      expect(ownerRun1.routeMeta.ioReads).toBeLessThanOrEqual(ownerRun1.routeMeta.ioBudget);
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:161] "[Implement Final native-exit verification] Establish the current implementation and expected effect of repository release verifier and applicable platform gates." — real verifier pass + platform-gate policy drive: phase list, native-exit discipline and host platform recorded from the actual run; concurrency caps resolved from real policy', async () => {
    expectRowIdentity('V5-10:161');
    const { releaseSteps } = await import(scriptUrl('scripts/release/release-steps.mjs'));
    const dag = await import(scriptUrl('scripts/release/release-dag.mjs'));
    const { npmRegistryEnv } = await import(scriptUrl('scripts/release/staged-release-core.mjs'));
    const tracker = makeTmpTracker();
    const roots = [];
    try {
      const fixture = makeGuardFixture(tracker, '161');
      const { run } = await verifierPassIn(fixture.root, roots);
      expect(run.result).toBe('passed');
      expect(run.exitCode).toBe(0);
      // the recorded phase list IS the official step list (single source), at the official count
      expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
      expect(run.phases.length).toBe(releaseSteps.length);
      for (const p of run.phases) {
        expect(p.nativeExitCode).toBe(0);
        expect(p.terminationReason).toBe('native-exit');
        expect(p.signal).toBe(null);
      }
      // the host platform gates are recorded from the real host, not asserted
      expect(run.invocation.platform).toBe(process.platform);
      expect(run.invocation.arch).toBe(process.arch);
      // applicable platform gates resolved from real policy (release-dag.mjs)
      const edges = dag.buildEdges(releaseSteps);
      expect(Object.keys(edges).length).toBe(releaseSteps.length);
      expect(dag.heavyConcurrency({ env: {}, cap: dag.DEFAULT_HEAVY_CAP })).toBe(dag.DEFAULT_HEAVY_CAP);
      expect(dag.heavyConcurrency({ env: { UKIT_VERIFY_CONCURRENCY: '3' }, cap: dag.DEFAULT_HEAVY_CAP })).toBe(3);
      const idle = dag.adaptiveHeavyCap({ env: {}, cap: 4, cpus: 8, freeMemMb: 16384, loadavg1: 0.2 });
      const pressured = dag.adaptiveHeavyCap({ env: {}, cap: 4, cpus: 8, freeMemMb: 512, loadavg1: 0.2 });
      const loaded = dag.adaptiveHeavyCap({ env: {}, cap: 4, cpus: 8, freeMemMb: 16384, loadavg1: 9 });
      expect(idle).toBeGreaterThanOrEqual(pressured);
      expect(pressured).toBe(1);
      expect(loaded).toBe(1);
      // registry gate policy: a yarnpkg mirror override is stripped, a real registry override is kept
      const stripped = npmRegistryEnv({ npm_config_registry: 'https://registry.yarnpkg.com' });
      expect('npm_config_registry' in stripped).toBe(false);
      const kept = npmRegistryEnv({ npm_config_registry: 'https://registry.npmjs.org' });
      expect(kept.npm_config_registry).toBe('https://registry.npmjs.org');
    } finally {
      tracker.teardown();
      while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
    }
  });

  it('[V5-10:173] "Reassess the chosen change for final native-exit verification if it expands affected callers, supported behavior, or owner authority." — publish-guard drive: a run recorded against the pre-expansion step list, a renamed phase, or a drifted candidate is reassessed and refused before any verdict is used', async () => {
    expectRowIdentity('V5-10:173');
    const { releaseSteps } = await import(scriptUrl('scripts/release/release-steps.mjs'));
    const { candidateFingerprint } = await import(scriptUrl('scripts/release/candidate-state.mjs'));
    const tracker = makeTmpTracker();
    try {
      const fixture = makeGuardFixture(tracker, '173');
      const fp = candidateFingerprint(fixture.root);
      const phase = (label) => ({ label, nativeExitCode: 0, terminationReason: 'native-exit', signal: null, candidateBefore: fp, candidateAfter: fp });
      const resultFixture = (run) => {
        const file = path.join(fixture.root, `result-${run.phases.length}-${run.phases[0].label.length}.json`);
        fs.writeFileSync(file, JSON.stringify({ ...run, candidate: fp, startedAt: iso(), finishedAt: iso() }));
        const receipt = path.join(fixture.root, `receipt-${run.phases.length}.json`);
        fs.writeFileSync(receipt, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version: '3.4.72', candidate: fp, verdict: 'APPROVED' }));
        return [file, receipt];
      };
      const base = { result: 'passed', exitCode: 0 };
      // (a) the official list expanded after the run: a stale shorter phase list never gates a verdict
      const [staleList, receiptA] = resultFixture({ ...base, phases: releaseSteps.slice(0, -1).map((s) => phase(s.label)) });
      const r1 = runGuard(['--verify-result', staleList, '--review-receipt', receiptA], fixture.root);
      expect(r1.status).toBe(1);
      expect(r1.stderr).toContain('phase evidence incomplete');
      expect(r1.stderr).toContain('a run may not declare its own step list');
      // (b) a renamed phase is not bound to the real step list
      const renamed = releaseSteps.map((s, i) => phase(i === 0 ? 'Renamed phase' : s.label));
      const [renamedFile, receiptB] = resultFixture({ ...base, phases: renamed });
      const r2 = runGuard(['--verify-result', renamedFile, '--review-receipt', receiptB], fixture.root);
      expect(r2.status).toBe(1);
      expect(r2.stderr).toContain('not bound to the real step list');
      // (c) bytes changed during a phase: no PASS applies to the current bytes
      const drifted = releaseSteps.map((s) => ({ ...phase(s.label), candidateAfter: `${fp.slice(0, -1)}0` }));
      const [driftFile, receiptC] = resultFixture({ ...base, phases: drifted });
      const r3 = runGuard(['--verify-result', driftFile, '--review-receipt', receiptC], fixture.root);
      expect(r3.status).toBe(1);
      expect(r3.stderr).toContain('candidate drift');
      // refusal legs wrote no canonical decision record: only a passing gate ever does
      expect(fs.existsSync(path.join(fixture.root, '.ukit', 'storage', 'release-guard'))).toBe(false);
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:174] "Scope final native-exit verification to the smallest actual code or configuration change that fulfills its acceptance contract." — file-set drive: a real verifier pass leaves the candidate tree byte-identical and keeps all run evidence outside it', async () => {
    expectRowIdentity('V5-10:174');
    const tracker = makeTmpTracker();
    const roots = [];
    try {
      const fixture = makeGuardFixture(tracker, '174');
      const before = walkFiles(fixture.root);
      const { run, evidenceDir } = await verifierPassIn(fixture.root, roots);
      expect(run.result).toBe('passed');
      const after = walkFiles(fixture.root);
      expect(after.filter((f) => !before.includes(f))).toEqual([]);
      // the verifier's own evidence surface lives under the OS temp dir, never inside the candidate
      expect(evidenceDir.startsWith(os.tmpdir())).toBe(true);
      expect(evidenceDir.startsWith(fixture.root)).toBe(false);
      const evidenceFiles = walkFiles(evidenceDir);
      expect(evidenceFiles).toContain('result.json');
      expect(evidenceFiles.some((f) => /^phase-\d+\.log$/.test(f))).toBe(true);
    } finally {
      tracker.teardown();
      while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
    }
  });

  it('[V5-10:190] "Keep the owner of package and registry provenance responsible for canonical state and permit other roles to contribute scoped evidence." — publish-guard-core drive: remote provenance is fail-closed on the owner\'s own commands (injectable, no network), contributor receipts are refused off-candidate, refusal legs write no decision record', async () => {
    expectRowIdentity('V5-10:190');
    const core = await import(scriptUrl('scripts/release/publish-guard-core.mjs'));
    const tracker = makeTmpTracker();
    try {
      const tagLine = 'abc123\trefs/tags/v3.4.72\n';
      const ok = core.checkRemoteProvenance('3.4.72', { runGit: () => tagLine, runGh: () => 'name:\ntagName: v3.4.72\n' });
      expect(ok.ok).toBe(true);
      expect(ok.tag).toBe('refs/tags/v3.4.72');
      const noTag = core.checkRemoteProvenance('3.4.72', { runGit: () => '', runGh: () => 'x' });
      expect(noTag.ok).toBe(false);
      expect(noTag.prerequisite).toBe('git-tag');
      const gitDown = core.checkRemoteProvenance('3.4.72', { runGit: () => { throw new Error('git unreachable'); }, runGh: () => 'x' });
      expect(gitDown.ok).toBe(false);
      expect(gitDown.prerequisite).toBe('git-tag');
      expect(gitDown.reason).toContain('git ls-remote');
      const ghDown = core.checkRemoteProvenance('3.4.72', { runGit: () => tagLine, runGh: () => { throw new Error('gh auth expired'); } });
      expect(ghDown.ok).toBe(false);
      expect(ghDown.prerequisite).toBe('github-release');
      // contributor evidence is scoped: a receipt naming different candidate bytes never gates this candidate
      const fixture = makeGuardFixture(tracker, '190');
      const { candidateFingerprint } = await import(scriptUrl('scripts/release/candidate-state.mjs'));
      // run artifacts live OUTSIDE the candidate: candidateFingerprint hashes every tracked+untracked
      // file in the root, so an evidence file dropped inside would drift the very fingerprint it names.
      const evidenceRoot = tracker.tmp('ukit-b37-l5-guard-190-evidence-');
      const fp = candidateFingerprint(fixture.root);
      const { releaseSteps } = await import(scriptUrl('scripts/release/release-steps.mjs'));
      const phase = (label) => ({ label, nativeExitCode: 0, terminationReason: 'native-exit', signal: null, candidateBefore: fp, candidateAfter: fp });
      const resultFile = path.join(evidenceRoot, 'result-190.json');
      fs.writeFileSync(resultFile, JSON.stringify({ result: 'passed', exitCode: 0, candidate: fp, startedAt: iso(), finishedAt: iso(), phases: releaseSteps.map((s) => phase(s.label)) }));
      const offReceipt = path.join(evidenceRoot, 'receipt-off-190.json');
      const offFp = `${fp.slice(0, -1)}${fp.endsWith('0') ? '1' : '0'}`;
      expect(offFp).not.toBe(fp);
      fs.writeFileSync(offReceipt, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version: '3.4.72', candidate: offFp, verdict: 'APPROVED', reviewer: { model: 'b37-review-model', executorModel: 'b37-executor-model' } }));
      const r = runGuard(['--verify-result', resultFile, '--review-receipt', offReceipt], fixture.root);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('receipt fingerprint drift');
      // the canonical decision record lives in exactly one place, written only by the gate itself
      const coreSrc = fs.readFileSync(path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), 'utf8');
      expect(coreSrc).toContain("const DECISION_DIR = ['.ukit', 'storage', 'release-guard'].join('/');");
      expect(fs.existsSync(path.join(fixture.root, '.ukit', 'storage', 'release-guard'))).toBe(false);
      const decisionSurfaces = (src) => [...src.matchAll(/['"]\.ukit['"],\s*['"]storage['"],\s*['"]release-guard['"]/g)];
      expect(decisionSurfaces(coreSrc).length).toBe(1);
      kill('a second decision-record surface would scatter canonical provenance state', () => {
        const duplicated = `${coreSrc}\nconst DECISION_DIR2 = ['.ukit', 'storage', 'release-guard'].join('/');\n`;
        if (decisionSurfaces(duplicated).length !== 1) throw new Error(`expected exactly one canonical decision-record surface, found ${decisionSurfaces(duplicated).length}`);
      });
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-10:193] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps package and registry provenance." — measured comparison drive: repeated candidateFingerprint provenance queries with vs without a one-read memo, recorded through the shipped time+resource+repeated-work claim gates', async () => {
    expectRowIdentity('V5-10:193');
    const speedCompare = await import(scriptUrl('scripts/bench/speed-compare.mjs'));
    const { candidateFingerprint } = await import(scriptUrl('scripts/release/candidate-state.mjs'));
    const tracker = makeTmpTracker();
    try {
      const files = {};
      for (let i = 0; i < 300; i++) files[`src/m${i}.js`] = `export const m${i} = ${i};\n${'// provenance surface pad\n'.repeat(3)}`;
      const { root, git } = makeGitProject(tracker, 'fingerprint', { files });
      const fp = candidateFingerprint(root);
      expect(fp).toMatch(/^[0-9a-f]{64}$/);
      // one measured side per child (per-process resourceUsage); the driver is a fixed constant
      const DRIVER = [
        "const { candidateFingerprint } = await import(new URL('file://' + process.env.B37_ROOT + '/scripts/release/candidate-state.mjs').href);",
        'const root = process.env.B37_FIXTURE;',
        'const side = process.env.B37_SIDE;',
        'const K = 5;',
        'const samplesMs = [];',
        'const counts = { fingerprintComputes: 0 };',
        'let memo = null;',
        "if (side === 'candidate') { memo = candidateFingerprint(root); counts.fingerprintComputes += 1; }",
        'const values = [];',
        'for (let i = 0; i < K; i++) {',
        '  const t0 = performance.now();',
        "  const value = side === 'candidate' ? memo : candidateFingerprint(root);",
        '  samplesMs.push(performance.now() - t0);',
        "  if (side === 'baseline') counts.fingerprintComputes += 1;",
        '  values.push(value);',
        '}',
        'const ru = process.resourceUsage();',
        "process.stdout.write(JSON.stringify({ side, samplesMs, counts, fingerprints: values, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 } }) + '\\n');",
      ].join('\n');
      const [baselineSide, candidateSide] = ['baseline', 'candidate'].map((side) => runMeasuredEval(DRIVER, { env: { B37_SIDE: side, B37_FIXTURE: root, B37_ROOT: ROOT } }));
      // parity: every side observes the identical candidate fingerprint
      expect([...baselineSide.fingerprints, ...candidateSide.fingerprints].every((v) => v === fp)).toBe(true);
      const workload = {
        command: 'candidateFingerprint(root) per package/registry provenance query',
        testScope: 'scripts/release/candidate-state.mjs#candidateFingerprint',
        inputFixture: 'b37 measured fixture: seeded git repo with 300 generated source files',
        outputObligations: ['identical sha256 candidate fingerprint on every query on both sides'],
      };
      const record = (side) => speedCompare.baselineRecord({
        workload,
        selectedChecks: ['fingerprint-parity'],
        acceptedEvidence: [{ check: 'fingerprint-parity', ref: 'b37 measured sides print identical fingerprints' }],
        provenance: { commit: git(['rev-parse', 'HEAD']), candidate: fp },
        cacheState: 'warm',
        samplesMs: side === 'baseline' ? baselineSide.samplesMs : candidateSide.samplesMs,
        operationRef: `candidateFingerprint:${side}`,
      });
      const baseline = record('baseline');
      const candidate = record('candidate');
      const time = speedCompare.speedClaim({ claim: 'a one-read memo answers repeated provenance queries faster than recomputing the fingerprint per query', baseline, candidate });
      expect(time.status).toBe('measured');
      expect(time.result.verdict).toBe('faster');
      const resource = speedCompare.resourceClaim({
        claim: 'the memo side does not cost more peak RSS or CPU time than recomputing per query',
        baseline: speedCompare.resourceRecord({ ...baselineSide.resource, operationRef: 'candidateFingerprint baseline side' }),
        candidate: speedCompare.resourceRecord({ ...candidateSide.resource, operationRef: 'candidateFingerprint candidate side' }),
      });
      expect(resource.status).toBe('measured');
      const repeatedWork = speedCompare.repeatedWorkClaim({
        claim: 'the memo collapses repeated fingerprint computations into one',
        baseline: speedCompare.repeatedWorkRecord({ counts: baselineSide.counts, operationRef: 'candidateFingerprint baseline side' }),
        candidate: speedCompare.repeatedWorkRecord({ counts: candidateSide.counts, operationRef: 'candidateFingerprint candidate side' }),
      });
      expect(repeatedWork.status).toBe('measured');
      expect(repeatedWork.verdict).toBe('less-duplicate-work');
      const comparison = speedCompare.comparisonRecord({ time, resource, repeatedWork });
      expect(comparison.complete).toBe(true);
    } finally {
      tracker.teardown();
    }
  });

});
