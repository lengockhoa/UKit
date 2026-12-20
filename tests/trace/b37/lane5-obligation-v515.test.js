// @test-size large — b37 lane 5: master binding + eligibility + owner scope + closure audit
// (V5-15). One literal it() per pooled row (5 rows, pool-plan §Lane 5); every title
// byte-carries the master sentence and the row id, and the sentence is bound to the ledger by
// raw sha256 16-hex === textSha (helpers expectRowIdentity, flip-safe GAP_TIE). All rows
// partial at write time.
//
// Drives use the real shipped entry points only: the project/master binder (readMasterFile +
// admission), route-task eligibility assessment (measured, hot cache vs recomputed), the
// mission graph owner-scoped evidence seam, shipped module-identity seams, and the closure
// audit ordinary caller. No network. Measured rows run each side in its own child process
// (per-process resourceUsage) and record through the shipped claim gates — never invented
// numbers.
// Split from lane5-obligation.test.js (V5-15 half): every it() block moved byte-identical;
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

describe('b37 lane 5 — master binding + eligibility + owner scope + module identity + closure audit (V5-15)', () => {
  it('[V5-15:052] "Scope project and master binding to the smallest actual code or configuration change that fulfills its acceptance contract." — binder drive: readMasterFile refuses traversal/not-a-file/empty/missing without writing anything, and master admission writes only the mission surface with the master bytes untouched', async () => {
    expectRowIdentity('V5-15:052');
    const hooks = await import(runtimeUrl('runtime/mission/hooks.mjs'));
    const tracker = makeTmpTracker();
    try {
      // the bound project is a nested dir of the git fixture, so a ../ ref escapes into a real
      // tracked file and the outside-root refusal is observable without touching the shared tmpdir
      const { root } = makeGitProject(tracker, 'master', { files: { 'escape.md': 'escaped\n', 'proj/materials/notes.md': '# Notes\n\nFix the totals export.\n', 'proj/src/a.js': 'export const a = 1;\n', 'proj/src/empty.md': '' } });
      const projectRoot = path.join(root, 'proj');
      const masterPath = path.join(projectRoot, 'materials', 'notes.md');
      const masterBefore = fs.readFileSync(masterPath, 'utf8');
      // refusal path (read-only): every refused ref performs no writes
      expect(hooks.readMasterFile(projectRoot, '../escape.md')).toMatchObject({ ok: false, reason: 'outside-project-root' });
      expect(hooks.readMasterFile(projectRoot, 'materials')).toMatchObject({ ok: false, reason: 'not-a-file' });
      expect(hooks.readMasterFile(projectRoot, 'src/empty.md')).toMatchObject({ ok: false, reason: 'empty' });
      expect(hooks.readMasterFile(projectRoot, 'materials/missing.md').ok).toBe(false);
      expect(hooks.parseMasterRef('--master "materials/notes.md" fix it')).toMatchObject({ ref: 'materials/notes.md', explicit: true });
      expect(hooks.parseMasterRef('@materials/notes.md fix it')).toMatchObject({ ref: 'materials/notes.md' });
      expect(hooks.parseMasterRef('no ref here')).toBe(null);
      // the smallest admitted change: one capture referencing the master writes only mission surfaces
      const before = walkFiles(projectRoot);
      const cap = await hooks.captureStep({ projectRoot, payload: { session_id: 'b37-l5-052', prompt: '@materials/notes.md Fix the totals export and keep the CLI flag.' }, config: {} });
      expect(cap).toBeTruthy();
      const after = walkFiles(projectRoot);
      const created = after.filter((f) => !before.includes(f));
      expect(created.length).toBeGreaterThan(0);
      expect(created.every((f) => f.startsWith('.ukit/'))).toBe(true);
      expect(fs.readFileSync(masterPath, 'utf8')).toBe(masterBefore);
      expect(fs.readFileSync(path.join(projectRoot, 'src', 'a.js'), 'utf8')).toBe('export const a = 1;\n');
      const assertMasterUnchanged = (bytes) => {
        if (bytes !== masterBefore) throw new Error('master file bytes changed by the binding drive');
      };
      assertMasterUnchanged(fs.readFileSync(masterPath, 'utf8'));
      kill('a binder that copied master bytes into the journal would mutate the master file', () => assertMasterUnchanged(`${masterBefore}\n<!-- copied into the journal -->\n`));
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-15:071] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps eligibility before speed." — measured comparison drive: routeTask eligibility assessment with the router\'s default hot cache vs recomputed per call, recorded through the shipped time+resource+repeated-work claim gates', async () => {
    expectRowIdentity('V5-15:071');
    const speedCompare = await import(scriptUrl('scripts/bench/speed-compare.mjs'));
    const tracker = makeTmpTracker();
    try {
      const { root, git } = makeGitProject(tracker, 'route-bench');
      // one measured side per child (per-process resourceUsage); fixed driver, inputs via env only
      const DRIVER = [
        "const { routeTask } = await import(new URL('file://' + process.env.B37_ROOT + '/template_project/.claude/ukit/index/route-task.mjs').href);",
        'const input = { rootDir: process.env.B37_FIXTURE, promptText: \'Fix the failing unit test in src/a.js and add a regression test\', targetFile: \'src/a.js\', taskType: \'bug\', adapter: \'claude\', visionFlag: false };',
        'const side = process.env.B37_SIDE;',
        "const opts = { deadlineMs: 30000, ...(side === 'baseline' ? { cache: { read: async () => null, write: async () => false } } : {}) };",
        'const warmup = await routeTask(input, opts);',
        'const K = 4;',
        'const samples = [];',
        'let ioSum = 0; let hits = 0;',
        'for (let i = 0; i < K; i++) {',
        '  const t0 = performance.now();',
        '  const r = await routeTask(input, opts);',
        '  const ms = performance.now() - t0;',
        '  ioSum += r.routeMeta?.ioReads ?? 0;',
        '  if (r.routeMeta?.cacheHit) hits += 1;',
        '  samples.push({ ms, cacheHit: Boolean(r.routeMeta?.cacheHit), ioReads: r.routeMeta?.ioReads ?? null, reduced: Boolean(r.routeMeta?.reduced), mode: r.routeSummary?.executionMode ?? null });',
        '}',
        'const ru = process.resourceUsage();',
        "process.stdout.write(JSON.stringify({ side, warmMode: warmup.routeSummary?.executionMode ?? null, samples, ioSum, hits, counts: { routeComputations: K - hits }, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 } }) + '\\n');",
      ].join('\n');
      const [baselineSide, candidateSide] = ['baseline', 'candidate'].map((side) => runMeasuredEval(DRIVER, { env: { B37_SIDE: side, B37_FIXTURE: root, B37_ROOT: ROOT } }));
      // parity: both sides reduce the same prompt to the same eligibility mode, no reduced fallbacks
      expect(baselineSide.warmMode).toBeTruthy();
      expect(candidateSide.warmMode).toBe(baselineSide.warmMode);
      for (const s of [...baselineSide.samples, ...candidateSide.samples]) expect(s.reduced).toBe(false);
      expect(baselineSide.samples.every((s) => s.mode === baselineSide.warmMode)).toBe(true);
      expect(candidateSide.samples.every((s) => s.mode === baselineSide.warmMode)).toBe(true);
      // the cached side actually hits the router's cache and pays fewer I/O reads
      expect(candidateSide.hits).toBe(candidateSide.samples.length);
      expect(candidateSide.ioSum).toBeLessThan(baselineSide.ioSum);
      const workload = {
        command: 'routeTask(input) eligibility assessment per admission',
        testScope: 'template_project/.claude/ukit/index/route-task.mjs#routeTask',
        inputFixture: 'b37 measured fixture: seeded git repo routed for a failing-test fix prompt',
        outputObligations: ['identical executionMode on every assessment on both sides', 'no reduced fallback on either side'],
      };
      const record = (side) => speedCompare.baselineRecord({
        workload,
        selectedChecks: ['eligibility-parity', 'cache-hit'],
        acceptedEvidence: [
          { check: 'eligibility-parity', ref: 'b37 measured sides return identical executionMode' },
          { check: 'cache-hit', ref: `b37 candidate side cache hits: ${candidateSide.hits}/${candidateSide.samples.length}` },
        ],
        provenance: { commit: git(['rev-parse', 'HEAD']), candidate: sha256(fs.readFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/route-task.mjs'))) },
        cacheState: 'warm',
        samplesMs: (side === 'baseline' ? baselineSide : candidateSide).samples.map((s) => s.ms),
        operationRef: `routeTask:${side}`,
      });
      const time = speedCompare.speedClaim({ claim: 'the router hot cache answers repeated eligibility assessments faster than recomputing per call', baseline: record('baseline'), candidate: record('candidate') });
      expect(time.status).toBe('measured');
      expect(time.result.verdict).toBe('faster');
      const resource = speedCompare.resourceClaim({
        claim: 'the cached side does not cost more peak RSS or CPU time',
        baseline: speedCompare.resourceRecord({ ...baselineSide.resource, operationRef: 'routeTask baseline side' }),
        candidate: speedCompare.resourceRecord({ ...candidateSide.resource, operationRef: 'routeTask candidate side' }),
      });
      expect(resource.status).toBe('measured');
      const repeatedWork = speedCompare.repeatedWorkClaim({
        claim: 'the hot cache collapses repeated route computations into cache hits',
        baseline: speedCompare.repeatedWorkRecord({ counts: { routeComputations: baselineSide.samples.length, ioReads: baselineSide.ioSum }, operationRef: 'routeTask baseline side' }),
        candidate: speedCompare.repeatedWorkRecord({ counts: { routeComputations: candidateSide.samples.length - candidateSide.hits, ioReads: candidateSide.ioSum }, operationRef: 'routeTask candidate side' }),
      });
      expect(repeatedWork.status).toBe('measured');
      expect(repeatedWork.verdict).toBe('less-duplicate-work');
      expect(speedCompare.comparisonRecord({ time, resource, repeatedWork }).complete).toBe(true);
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-15:084] "Limit changes to the affected one or more owners." — mission-graph drive: recording evidence on one owner verifies exactly that owner and leaves the sibling owner byte-identical', async () => {
    expectRowIdentity('V5-15:084');
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      await missionFeed(ctx, 'Fix the totals crash in src/totals.js. Also fix the export path in src/export.js.');
      gitifyMissionRoot(ctx.projectRoot, { file: 'src/a.js' });
      const g = await loadGraph(ctx);
      const acs = Object.values(g.state.acs);
      expect(acs.length).toBe(2);
      const [acA, acB] = acs;
      const taskB = JSON.stringify(g.state.tasks[acB.taskId]);
      const reqB = JSON.stringify(g.state.reqs[acB.reqId]);
      // the change touches exactly the affected owner: AC-A's evidence is recorded
      expect(g.recordEvidence(acA.id, boundRunEvidence({ ref: 'b37 l5-084 run 001', files: ['src/a.js'] }))).toBe(true);
      await persistGraph(g, ctx);
      const g2 = await loadGraph(ctx);
      expect(g2.state.acs[acA.id].status).toBe('verified');
      expect(g2.state.acs[acA.id].evidence.length).toBe(1);
      // the unaffected owner is byte-identical
      expect(JSON.stringify(g2.state.tasks[acB.taskId])).toBe(taskB);
      expect(JSON.stringify(g2.state.reqs[acB.reqId])).toBe(reqB);
      expect(g2.state.acs[acB.id].status).toBe('unverified');
      expect(g2.state.acs[acB.id].evidence ?? []).toEqual([]);
      const assertSiblingUntouched = (sibling, beforeDigest) => {
        if (JSON.stringify(sibling) !== beforeDigest) throw new Error('the unaffected owner changed');
      };
      assertSiblingUntouched(g2.state.tasks[acB.taskId], taskB);
      assertSiblingUntouched(g2.state.reqs[acB.reqId], reqB);
      kill('a change that mutated the sibling owner would break the byte-identity assert', () => assertSiblingUntouched({ ...g2.state.tasks[acB.taskId], status: 'verified' }, taskB));
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-15:086] "Avoid unnecessary cross-module churn and new abstractions." — module-identity drive: the shipped seams reuse the canonical modules by reference (same exported surface, same function objects), never a duplicated table', async () => {
    expectRowIdentity('V5-15:086');
    const canonicalContracts = await import(runtimeUrl('index/execution-contracts.mjs'));
    const wrapperContracts = await import(srcUrl('src/core/executionContracts.js'));
    const canonicalAccept = await import(runtimeUrl('index/decision-accept.mjs'));
    const wrapperAccept = await import(srcUrl('src/decision/accept.js'));
    // every canonical export the wrapper re-exports is the SAME function object — reuse, not a copy
    const assertReused = (canonical, wrapper, label) => {
      for (const key of Object.keys(canonical)) {
        if (!(key in wrapper)) throw new Error(`${label}: wrapper dropped canonical export ${key}`);
        if (wrapper[key] !== canonical[key]) throw new Error(`${label}: wrapper re-implemented canonical export ${key} instead of reusing it`);
      }
    };
    assertReused(canonicalContracts, wrapperContracts, 'executionContracts');
    assertReused(canonicalAccept, wrapperAccept, 'decisionAccept');
    expect(wrapperAccept.decideAcceptance).toBe(canonicalAccept.decideAcceptance);
    expect(Object.keys(wrapperAccept).sort()).toEqual(Object.keys(canonicalAccept).sort());
    // the seams are declared re-exports in source, not new abstractions
    const acceptSrc = fs.readFileSync(path.join(ROOT, 'src/decision/accept.js'), 'utf8');
    expect(acceptSrc).toContain("export * from '../../template_project/.claude/ukit/index/decision-accept.mjs'");
    kill('a duplicated table would re-implement a canonical export as a new function object', () => {
      const mutant = { ...canonicalAccept, decideAcceptance: () => ({ applied: false }) };
      assertReused(canonicalAccept, mutant, 'decisionAccept mutant');
    });
  });

  it('[V5-15:223] "Confirm required behavior, ordinary callers, and valid existing user state." — closure-audit drive: evidence recorded through the ordinary caller is consumed, an unbound receipt is refused before the audit treats it as proof, stale proof is not reused, and a prompt whose source is lost is refused', async () => {
    expectRowIdentity('V5-15:223');
    const { closureCheck } = await import(runtimeUrl('runtime/mission/closure.mjs'));
    const { missionDir } = await import(runtimeUrl('runtime/mission/store.mjs'));
    const evidence = await import(runtimeUrl('runtime/mission/evidence.mjs'));
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      fs.mkdirSync(path.join(ctx.projectRoot, 'src'), { recursive: true });
      fs.writeFileSync(path.join(ctx.projectRoot, 'src', 'a.js'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(ctx.projectRoot, 'src', 'guide.md'), '# Guide\n');
      const first = await missionFeed(ctx, 'Fix the totals crash in src/totals.js.');
      expect(first.applied).toBeTruthy();
      // ordinary caller: the real graph.recordEvidence path records bound run proof
      const g1 = await loadGraph(ctx);
      const ac1 = Object.values(g1.state.acs)[0];
      expect(g1.recordEvidence(ac1.id, boundRunEvidence({ ref: 'b37 l5-223 run 001', files: ['src/a.js'], extra: { ...evidence.bindFiles(ctx.projectRoot, ['src/a.js']), env: evidence.envOf() } }))).toBe(true);
      await persistGraph(g1, ctx);
      const rep1 = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep1.requirements.satisfied).toBe(1);
      expect(rep1.audit[0].outcome).toBe('satisfied');
      expect(rep1.audit[0].results[0].acId).toBe(ac1.id);
      // a second requirement whose only proof is an unbound receipt: the audit refuses to consume it
      await missionFeed(ctx, 'Add a --version flag to the CLI entry point.');
      const g2 = await loadGraph(ctx);
      const acs2 = Object.values(g2.state.acs);
      const ac2 = acs2.find((a) => a.id !== ac1.id);
      expect(g2.recordEvidence(ac2.id, { kind: 'receipt', ref: 'owner said it worked' })).toBe(true);
      await persistGraph(g2, ctx);
      const rep2 = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep2.unverified.find((u) => u.reason === 'receipt-without-run-proof')).toBeTruthy();
      expect(rep2.audit.find((a) => a.id === ac2.reqId).outcome).toBe('unverified');
      expect(rep2.audit.find((a) => a.id === ac1.reqId).outcome).toBe('satisfied');
      // proof whose file bytes changed is not reused: the audit names it stale
      fs.appendFileSync(path.join(ctx.projectRoot, 'src', 'a.js'), 'export const b = 2;\n');
      const rep3 = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep3.stale.find((s) => s.id === ac1.reqId)).toBeTruthy();
      expect(rep3.audit.find((a) => a.id === ac1.reqId).outcome).toBe('stale');
      // a prompt whose stored source is lost (the documented lost-side-file condition) is refused
      // outright: its reqs are first brought to a complete, fresh state (bound guide.md proof on
      // every AC of the reqs the big prompt created) so the ONLY remaining defect is the lost source
      const big = 'Summarize the repository layout for onboarding docs. ' + 'x'.repeat(40000);
      const fed = await missionFeed(ctx, big);
      expect(fed.prompt.truncated).toBe(true);
      expect(fed.prompt.fullRef).toBeTruthy();
      const g3 = await loadGraph(ctx);
      const knownPrompts = new Set(Object.values(g2.state.reqs).map((r) => r.promptId));
      const bigReqIds = Object.values(g3.state.reqs).filter((r) => !knownPrompts.has(r.promptId)).map((r) => r.id);
      expect(bigReqIds.length).toBeGreaterThan(0);
      const bigAcs = Object.values(g3.state.acs).filter((a) => bigReqIds.includes(a.reqId));
      const guideProof = { ...evidence.bindFiles(ctx.projectRoot, ['src/guide.md']), env: evidence.envOf() };
      for (const ac of bigAcs) {
        expect(g3.recordEvidence(ac.id, boundRunEvidence({ ref: `b37 l5-223 run ${ac.id}`, files: ['src/guide.md'], extra: guideProof }))).toBe(true);
      }
      await persistGraph(g3, ctx);
      fs.rmSync(path.join(missionDir(ctx.projectRoot, ctx.missionId), fed.prompt.fullRef), { force: true });
      const rep4 = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey });
      expect(rep4.refused.some((r) => r.reason === 'source-prompt-incomplete')).toBe(true);
      expect(rep4.status).toBe('refused');
      const assertLostSourceRefused = (refused) => {
        if (!refused.some((r) => r.reason === 'source-prompt-incomplete')) throw new Error('lost-source prompt was consumed');
      };
      assertLostSourceRefused(rep4.refused);
      kill('an audit that consumed a lost-source prompt would not refuse it', () => assertLostSourceRefused(rep4.refused.filter((r) => r.reason !== 'source-prompt-incomplete')));
    } finally {
      tracker.teardown();
    }
  });
});
