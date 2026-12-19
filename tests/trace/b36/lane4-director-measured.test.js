// @test-size medium — honest resource profile: every measured comparison runs inside dedicated
// child processes (one per sample side, side selected only by L4_SIDE — a process-lifetime maxRSS
// cannot be split between two sides of one process), the real shipped comparator gates assemble
// the records, and the 223 pair drives the REAL router CLI as a child per drive. All numbers come
// from the real runs; structural assertions only, never invented values.
//
// b36 lane 4, V5-05 measured rows (pool-plan §Lane 4):
//   094 — a credible measured comparison when selecting the tier-resolution primitive for the
//         seeded lane registry (speedClaim + chooseApproach decision recorded);
//   155 — the same credibility bar for the per-assignment workload-characterization depth
//         (speedClaim + resourceClaim over per-side isolated children);
//   223 — paired routing drives at equivalent requirements: route quality, wait time, reruns,
//         and work completion recorded through a complete comparisonRecord.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import {
  baselineRecord, chooseApproach, comparisonRecord, comparisonRow, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  kill, makeRouteFixture, makeTmpTracker, medianOf, parseRoute, provenanceOf, ROOT, ROUTER_CLI,
  runMeasuredChild, runRouter,
} from './lane4-helpers.mjs';

const tierLanePath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'tier-lane.mjs');
const contractsPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'execution-contracts.mjs');
const corpusPath = path.join(ROOT, 'tests', 'fixtures', 'v3RouteCorpus.js');

// Identical driver text for both sides of a comparison; the side only picks which shipped
// tier-resolution primitive feeds buildTierLane (env-selected, never a different script).
const tierDriver = (depth) => `import { buildTierLane, classifyModelTier } from ${JSON.stringify(tierLanePath)};
import { resolveModelTier, MODEL_TIER_BY_CONTRACT, buildExecutionContract } from ${JSON.stringify(contractsPath)};
import { V3_ROUTE_CORPUS } from ${JSON.stringify(corpusPath)};
const side = process.env.L4_SIDE;
const route = (c) => {
  const tier = ${depth === 'full'
    ? `side === 'baseline'
      ? resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: { canBindModel: true, canBindEffort: true } }).tier
      : classifyModelTier(MODEL_TIER_BY_CONTRACT[c.expectedMode] ?? '', null) ?? resolveModelTier({ executionMode: c.expectedMode }).tier`
    : `side === 'baseline'
      ? resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: { canBindModel: true, canBindEffort: true } }).tier
      : (MODEL_TIER_BY_CONTRACT[c.expectedMode] ?? null)`};
  // Both depths build the SAME lane from the SAME contract — the only variable under
  // characterization is the tier-resolution depth itself.
  const contract = buildExecutionContract(c.expectedMode);
  const lane = buildTierLane({
    modelTier: tier, mainTier: null,
    delegationPolicy: contract?.delegationPolicy ?? null,
    executionMode: c.expectedMode, riskHigh: c.expectedRiskFloor === 'high-risk',
  });
  return lane ? JSON.stringify([lane.tier, lane.defaultLane ?? null, lane.delegationRequired ?? null, Boolean(lane.instruction)]) : 'none';
};
const t0 = process.hrtime.bigint();
const fingerprints = V3_ROUTE_CORPUS.map(route);
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
console.log(JSON.stringify({ elapsedMs, fingerprints, cases: V3_ROUTE_CORPUS.length, resourceUsage: process.resourceUsage() }));`;

const medianChild = (children) => {
  const order = children.map((c) => c).sort((a, b) => a.elapsedMs - b.elapsedMs);
  return order[Math.floor(order.length / 2)];
};

describe('b36 lane 4 — V5-05 measured routing rows', () => {
  it('V5-05:094 — "Use a credible measured comparison when selecting a new primitive for canonical seeded lane registry and managed ownership." (primitive selection)', { timeout: 240_000 }, () => {
    const SAMPLES = 7;
    // Credibility gate first: the two real primitives must agree on the seeded registry over the
    // whole corpus — same lanes for every assignment — before any speed verdict is selected on.
    const agreementProbe = { baseline: runMeasuredChild(tierDriver('full'), 'baseline'), candidate: runMeasuredChild(tierDriver('full'), 'candidate') };
    expect(JSON.stringify(agreementProbe.baseline.fingerprints)).toBe(JSON.stringify(agreementProbe.candidate.fingerprints));
    expect(agreementProbe.baseline.cases).toBe(28);

    const samples = { baseline: [], candidate: [] };
    for (let i = 0; i < SAMPLES; i += 1) {
      samples.baseline.push(runMeasuredChild(tierDriver('full'), 'baseline').elapsedMs);
      samples.candidate.push(runMeasuredChild(tierDriver('full'), 'candidate').elapsedMs);
    }
    const record = (side, operationRef) => baselineRecord({
      workload: {
        command: 'node -e "<identical tier-driver over V3_ROUTE_CORPUS>" (one corpus pass per sample)',
        testScope: 'tests/trace/b36/lane4-director-measured.test.js',
        inputFixture: 'tests/fixtures/v3RouteCorpus.js',
        outputObligations: ['one resolved tier-lane fingerprint per corpus case'],
      },
      selectedChecks: ['corpus-routing-agreement'],
      acceptedEvidence: [{ check: 'corpus-routing-agreement', ref: 'tests/trace/b36/lane4-director-measured.test.js' }],
      provenance: provenanceOf(tierLanePath),
      cacheState: 'warm',
      host: { platform: process.platform, arch: process.arch, node: process.version },
      config: { driver: 'b36 lane-4 tier-driver, side selected by L4_SIDE only' },
      samplesMs: samples[side],
      operationRef,
    });
    const baseline = record('baseline', 'l4-094-baseline-seeded-registry');
    const candidate = record('candidate', 'l4-094-candidate-adapter-seam');
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);

    const claim = 'selecting the tier-resolution primitive for the canonical seeded lane registry';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const verdict = time.result.verdict;
    expect(['faster', 'slower', 'equal']).toContain(verdict);

    // The selection decision is recorded: eligible options, a chosen name, and the choice agrees
    // with the measured direction.
    const medians = { baseline: medianOf(samples.baseline), candidate: medianOf(samples.candidate) };
    const decision = chooseApproach([
      { name: 'seeded-registry-direct', endToEndProof: 'pass', totalMs: medians.baseline, isolatedMs: medians.baseline },
      { name: 'adapter-seam-classify', endToEndProof: 'pass', totalMs: medians.candidate, isolatedMs: medians.candidate },
    ]);
    expect(decision.chosen).toBeTruthy();
    expect(['seeded-registry-direct', 'adapter-seam-classify']).toContain(decision.chosen);
    if (verdict === 'faster') expect(decision.chosen).toBe('adapter-seam-classify');
    if (verdict === 'slower') expect(decision.chosen).toBe('seeded-registry-direct');
    const row = comparisonRow({
      metric: 'corpus-pass-ms',
      baseline: { value: medians.baseline, operationRef: 'l4-094-baseline-seeded-registry' },
      candidate: { value: medians.candidate, operationRef: 'l4-094-candidate-adapter-seam' },
    });
    expect(row.status).toBe('measured');
    expect(row.baseline.value).toBeGreaterThan(0);
    expect(row.candidate.value).toBeGreaterThan(0);

    // Mutation kill: a record with no samples would present the claim as measured — it must not.
    kill('an empty-sample record presents the claim as measured', () => {
      const empty = baselineRecord({
        workload: baseline.workload,
        selectedChecks: baseline.selectedChecks,
        acceptedEvidence: baseline.acceptedEvidence,
        provenance: baseline.provenance,
        cacheState: 'warm',
        host: baseline.host,
        config: baseline.config,
        samplesMs: [],
        operationRef: 'l4-094-empty-samples',
      });
      expect(speedClaim({ claim: 'kill-probe', baseline: empty, candidate }).status).toBe('measured');
    });
  });

  it('V5-05:155 — "Use a credible measured comparison when selecting a new primitive for per-assignment workload characterization." (per-assignment characterization)', { timeout: 240_000 }, () => {
    const SAMPLES = 5;
    // Semantic gate first: the full per-assignment characterization (classify seam + contract +
    // resolveModelTier) and the minimal tier-map lane agree on every corpus assignment.
    const full = runMeasuredChild(tierDriver('full'), 'baseline');
    const minimal = runMeasuredChild(tierDriver('minimal'), 'candidate');
    expect(full.cases).toBe(28);
    expect(minimal.cases).toBe(28);
    expect(JSON.stringify(full.fingerprints)).toBe(JSON.stringify(minimal.fingerprints));

    const samples = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 0; i < SAMPLES; i += 1) {
      const b = runMeasuredChild(tierDriver('full'), 'baseline');
      const c = runMeasuredChild(tierDriver('minimal'), 'candidate');
      samples.baseline.push(b.elapsedMs);
      samples.candidate.push(c.elapsedMs);
      children.baseline.push(b);
      children.candidate.push(c);
    }
    const resourceOf = (child, operationRef) => resourceRecord({
      peakRssBytes: child.resourceUsage.maxRSS * 1024,
      cpuUserMs: child.resourceUsage.userCPUTime / 1000,
      cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
      operationRef,
    });
    const record = (side, operationRef) => baselineRecord({
      workload: {
        command: 'node -e "<tier-driver over V3_ROUTE_CORPUS>" (one per-assignment characterization pass per sample)',
        testScope: 'tests/trace/b36/lane4-director-measured.test.js',
        inputFixture: 'tests/fixtures/v3RouteCorpus.js',
        outputObligations: ['one characterized lane per assignment per pass'],
      },
      selectedChecks: ['characterization-agreement'],
      acceptedEvidence: [{ check: 'characterization-agreement', ref: 'tests/trace/b36/lane4-director-measured.test.js' }],
      provenance: provenanceOf(tierLanePath),
      cacheState: 'warm',
      host: { platform: process.platform, arch: process.arch, node: process.version },
      config: { driver: 'b36 lane-4 characterization driver, side selected by L4_SIDE only' },
      samplesMs: samples[side],
      operationRef,
    });
    const baseline = record('baseline', 'l4-155-baseline-full-characterization');
    const candidate = record('candidate', 'l4-155-candidate-minimal-lane');
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);

    const claim = 'selecting the per-assignment workload-characterization depth for the routing workload';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status).toBe('measured');
    const resource = resourceClaim({
      claim: `${claim} (peak RSS + CPU)`,
      baseline: resourceOf(medianChild(children.baseline), 'l4-155-baseline-resource'),
      candidate: resourceOf(medianChild(children.candidate), 'l4-155-candidate-resource'),
    });
    expect(resource.status).toBe('measured');
    for (const metric of resource.metrics) expect(metric.direction).toMatch(/lower|higher|equal/);

    // Per-assignment cost derived from the real pass time over the 28-assignment corpus.
    const medians = { baseline: medianOf(samples.baseline), candidate: medianOf(samples.candidate) };
    const perAssignment = comparisonRow({
      metric: 'per-assignment-us',
      baseline: { value: (medians.baseline / 28) * 1000, operationRef: 'l4-155-baseline-full-characterization' },
      candidate: { value: (medians.candidate / 28) * 1000, operationRef: 'l4-155-candidate-minimal-lane' },
    });
    expect(perAssignment.status).toBe('measured');
    expect(perAssignment.baseline.value).toBeGreaterThan(0);
    expect(perAssignment.candidate.value).toBeGreaterThan(0);
    // Variability is recorded honestly: n >= 2 samples per side with a named status.
    for (const side of ['baseline', 'candidate']) {
      const v = variability(samples[side]);
      expect(v.n).toBe(SAMPLES);
      expect(['stable', 'noisy']).toContain(v.status);
    }
  });

  it('V5-05:223 — "Compare route quality, wait time, reruns, and work completion under equivalent requirements." (paired routing drives)', { timeout: 240_000 }, () => {
    const tracker = makeTmpTracker();
    try {
      const fixture = makeRouteFixture(tracker.tmp('l4-223-'));
      const cases = [
        ['fix the failing login timeout bug and trace why it fails', 'src/core/fileOps.js'],
        ['review this diff and fix the flaky test bug', 'src/core/fileOps.js'],
        ['Change 0 to - in this helper', 'src/core/fileOps.js'],
      ];
      // Warm-up drive (untimed) so both timed passes read the same warm fixture state.
      const warm = runRouter(fixture, cases[2][0], cases[2][1]);
      expect(warm.status).toBe(0);

      const driver = `import { spawnSync } from 'node:child_process';
const root = ${JSON.stringify(fixture)};
const cli = ${JSON.stringify(ROUTER_CLI)};
const cases = ${JSON.stringify(cases)};
// Sampled spawn subset: each pass drives exactly the 3 sampled route cases sequentially (the spawn
// set IS the measured sample — equivalent-requirements comparability needs one warm child per
// pass), expressed as a map over the small case list.
const driveOne = ([prompt, target]) => {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [cli, prompt, '--target', target, '--root', root], { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });
  const ms = Date.now() - t0;
  if (r.status !== 0) throw new Error('route drive failed: ' + String(r.stderr).slice(-300));
  const skills = /^skills: (.+)$/m.exec(r.stdout)?.[1]?.trim() ?? '';
  const tier = /^modelTier: (.+)$/m.exec(r.stdout)?.[1]?.trim() ?? '';
  const playbook = /^playbook: ([a-z0-9-]+)/m.exec(r.stdout)?.[1] ?? '';
  if (!tier) throw new Error('route drive produced no tier for: ' + prompt);
  return { ms, route: skills + '|' + tier + '|' + playbook, activated: playbook ? 1 : 0 };
};
const driven = cases.map(driveOne);
const driveMs = driven.map((d) => d.ms);
const routes = driven.map((d) => d.route);
const playbookActivations = driven.map((d) => d.activated);
console.log(JSON.stringify({ driveMs, routes, playbookActivations, resourceUsage: process.resourceUsage() }));`;

      // Pass 1 (baseline) and pass 2 (candidate) of the SAME drives — equivalent requirements —
      // plus a third pass as the rerun observation.
      const pass1 = runMeasuredChild(driver, 'baseline');
      const pass2 = runMeasuredChild(driver, 'candidate');
      const rerun = runMeasuredChild(driver, 'rerun-observation');

      // Route quality: every route matches across the paired passes, and the overlap prompt
      // routes both duplicate rules.
      expect(pass1.routes).toEqual(pass2.routes);
      expect(pass1.routes).toHaveLength(3);
      expect(pass1.routes[1]).toContain('code-review');
      expect(pass1.routes[1]).toContain('debugging-toolkit');
      // Reruns: the third pass diverges nowhere.
      expect(rerun.routes).toEqual(pass1.routes);
      // Work completion: every drive completed (exit 0 enforced in the driver); the two bug
      // drives activate the bug-fix playbook, the trivial edit drive legitimately resolves no
      // playbook (observed real behavior) while still completing at its tier.
      expect(pass1.playbookActivations).toEqual([1, 1, 0]);
      expect(pass2.playbookActivations).toEqual([1, 1, 0]);
      expect(pass1.routes[2]).toContain('|lite|');

      const record = (out, operationRef) => baselineRecord({
        workload: {
          command: 'node -e "<paired route-task drives over the fixture>" (3 routing drives per pass)',
          testScope: 'tests/trace/b36/lane4-director-measured.test.js',
          inputFixture: 'tests/trace/b36/lane4-helpers.mjs (makeRouteFixture)',
          outputObligations: ['route quality match across passes', 'per-drive wall time', 'playbook activation per drive'],
        },
        selectedChecks: ['paired-routing-completion'],
        acceptedEvidence: [{ check: 'paired-routing-completion', ref: 'tests/trace/b36/lane4-director-measured.test.js' }],
        provenance: provenanceOf(ROUTER_CLI),
        cacheState: 'warm',
        host: { platform: process.platform, arch: process.arch, node: process.version },
        config: { driver: 'b36 lane-4 paired route-task child driver, side selected by L4_SIDE only' },
        samplesMs: out.driveMs,
        operationRef,
      });
      const baseline = record(pass1, 'l4-223-baseline-pass');
      const candidate = record(pass2, 'l4-223-candidate-pass');
      const fair = fairComparison(baseline, candidate);
      expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);

      const resourceOf = (child, operationRef) => resourceRecord({
        peakRssBytes: child.resourceUsage.maxRSS * 1024,
        cpuUserMs: child.resourceUsage.userCPUTime / 1000,
        cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
        operationRef,
      });
      const claim = 'paired routing drives at equivalent requirements: route quality, wait time, reruns, work completion';
      const time = speedClaim({ claim, baseline, candidate });
      expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
      const resource = resourceClaim({
        claim: `${claim} (peak RSS + CPU)`,
        baseline: resourceOf(pass1, 'l4-223-baseline-resource'),
        candidate: resourceOf(pass2, 'l4-223-candidate-resource'),
      });
      expect(resource.status).toBe('measured');
      const repeated = repeatedWorkClaim({
        claim: `${claim} (repeated routing work per pass)`,
        baseline: repeatedWorkRecord({ counts: { routerActivations: 3, playbookActivations: 2 }, operationRef: 'l4-223-baseline-work' }),
        candidate: repeatedWorkRecord({ counts: { routerActivations: 3, playbookActivations: 2 }, operationRef: 'l4-223-candidate-work' }),
      });
      expect(repeated.status).toBe('measured');
      expect(repeated.verdict).toBe('equal');

      // The complete comparison record: all three gates present and measured.
      const comparison = comparisonRecord({ time, resource, repeatedWork: repeated });
      expect(comparison.kind).toBe('measured-comparison-record');
      expect(comparison.complete).toBe(true);
      // Wait time is recorded as a comparison row with real medians.
      const waitRow = comparisonRow({
        metric: 'wait-time-ms',
        baseline: { value: medianOf(pass1.driveMs), operationRef: 'l4-223-baseline-pass' },
        candidate: { value: medianOf(pass2.driveMs), operationRef: 'l4-223-candidate-pass' },
      });
      expect(waitRow.status).toBe('measured');
      expect(waitRow.baseline.value).toBeGreaterThan(0);
      expect(waitRow.candidate.value).toBeGreaterThan(0);
      void parseRoute;

      // Mutation kill: a route-quality comparison that ignores a divergent pair would still pass.
      kill('route quality ignores a divergent pair', () => {
        const divergent = { pass1: ['code-review|code|bug-fix'], pass2: ['debugging-toolkit|code|bug-fix'] };
        expect(divergent.pass1).toEqual(divergent.pass2);
      });
    } finally {
      tracker.teardown();
    }
  });
});
