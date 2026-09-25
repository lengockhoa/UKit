/**
 * perturbation.test.js (TASK-002, SPEC §2 G5-FR06/G5-FR07) —
 * synthetic perturbation detection + replay fidelity pins.
 *
 * Owns: seeded mutation harness coverage through the REAL
 * computeFingerprint/detectOpportunities path, plus the replay tag →
 * limitations contract. evaluation.test.js is sole-owned by TASK-001.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import {
  MUTATION_KINDS,
  detectPerturbations,
  mutateSummaries,
} from '../../../src/core/observability/evaluation/perturbation.js';
import {
  REPLAY_LIMITATIONS,
  REPLAY_TAGS,
  replayCase,
} from '../../../src/core/observability/evaluation/replay.js';
import { runPerturb } from '../../../scripts/bench/data-foundation.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

function corpusSummaries() {
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  return corpus.traces.map((t) => summarizeTrace(t.records));
}

function goldenCase(overrides = {}) {
  return {
    case_id: 'case-x',
    fidelity: { tag: 'POLICY' },
    runs: { p1: { records: [] } },
    ...overrides,
  };
}

describe('mutation harness', () => {
  // Case 1: each mutation kind on a clean baseline summary is detected —
  // fingerprint kind/count diverges or an opportunity/inconclusive covers it.
  it('detects every injected mutation kind through the real pipeline', () => {
    const baseline = corpusSummaries();
    const { summaries: mutated, manifest } = mutateSummaries(baseline, { seed: 42 });
    expect(manifest.length).toBeGreaterThanOrEqual(MUTATION_KINDS.length);
    expect(new Set(manifest.map((m) => m.kind))).toEqual(new Set(MUTATION_KINDS));

    const report = detectPerturbations(mutated, baseline, manifest);
    expect(report.injected).toBe(manifest.length);
    expect(report.missed).toEqual([]);
    expect(report.detected).toBe(report.injected);
  });

  // Case 2: unmutated control traces produce zero detections (no false positives).
  it('reports zero detections on an empty mutation plan', () => {
    const baseline = corpusSummaries();
    const { summaries: mutated, manifest } = mutateSummaries(baseline, { seed: 42, plan: [] });
    expect(manifest).toEqual([]);
    const report = detectPerturbations(mutated, baseline, manifest);
    expect(report.injected).toBe(0);
    expect(report.detected).toBe(0);
    expect(report.missed).toEqual([]);
  });

  // Case 3: telemetry_incomplete → inconclusive, never a savings claim.
  it('keeps telemetry_incomplete on the inconclusive path', () => {
    const baseline = corpusSummaries();
    const { summaries: mutated, manifest } = mutateSummaries(baseline, {
      seed: 42,
      plan: [{ kind: 'telemetry_incomplete' }],
    });
    expect(manifest).toHaveLength(1);
    const report = detectPerturbations(mutated, baseline, manifest);
    const detail = report.details.find((d) => d.mutation_id === manifest[0].mutation_id);
    expect(detail.detected).toBe(true);
    expect(detail.via).toContain('inconclusive');
    const opp = detail.opportunity;
    expect(opp).not.toBeNull();
    expect(opp.status).toBe('inconclusive');
    expect(opp.estimated_savings.value).toBeNull();
  });

  // Case 4: fixed seed → identical manifest across two calls.
  it('is deterministic at a fixed seed', () => {
    const baseline = corpusSummaries();
    const a = mutateSummaries(baseline, { seed: 42 });
    const b = mutateSummaries(baseline, { seed: 42 });
    expect(a.manifest).toEqual(b.manifest);
    expect(a.summaries).toEqual(b.summaries);
    const c = mutateSummaries(baseline, { seed: 7 });
    expect(c.manifest.map((m) => m.trace_id)).not.toEqual(a.manifest.map((m) => m.trace_id));
  });

  // Case 5: --perturb bench exits 0 with missed[] empty; a sabotaged
  // manifest entry (unmutated trace) surfaces by name in missed.
  it('measures the shipped corpus end-to-end and names sabotage', async () => {
    const baseline = corpusSummaries();
    const { summaries: mutated, manifest } = mutateSummaries(baseline, { seed: 42 });

    const sabotage = {
      mutation_id: 'mut-sabotage',
      trace_id: baseline.find(
        (s) => !manifest.some((m) => m.trace_id === s.trace_id),
      )?.trace_id ?? 'trace-nonexistent',
      kind: 'drop_record',
      detail: { note: 'unmutated control claimed as mutated' },
    };
    const report = detectPerturbations(mutated, baseline, [...manifest, sabotage]);
    expect(report.missed.map((m) => m.mutation_id)).toContain('mut-sabotage');

    const bench = await runPerturb({ quiet: true });
    expect(bench.code).toBe(0);
    expect(bench.report.missed).toEqual([]);
    expect(bench.report.detected).toBe(bench.report.injected);
  });
});

describe('replay fidelity pins', () => {
  // Case 6: tag → limitations mapping is pinned.
  it('maps fidelity tags to the pinned limitation sets', () => {
    expect(REPLAY_TAGS).toEqual(['POLICY', 'CONTEXT', 'SIMULATED']);
    expect(REPLAY_LIMITATIONS.POLICY).toEqual([]);
    expect(REPLAY_LIMITATIONS.CONTEXT).toEqual(['imported_content_static_only']);
    expect(REPLAY_LIMITATIONS.SIMULATED).toEqual([
      'recorded_inputs_only',
      'no_user_acceptance_observable',
      'no_full_causal_claim',
    ]);

    for (const tag of REPLAY_TAGS) {
      const result = replayCase(goldenCase({ fidelity: { tag } }), { policyId: 'p1' });
      expect(result.tag).toBe(tag);
      expect(result.limitations).toEqual([...REPLAY_LIMITATIONS[tag]]);
    }

    // Unknown tag → POLICY.
    const unknown = replayCase(goldenCase({ fidelity: { tag: 'BOGUS' } }), { policyId: 'p1' });
    expect(unknown.tag).toBe('POLICY');
    expect(unknown.limitations).toEqual([]);
  });

  // Case 7: support_bundle provenance appends imported_content_static_only.
  it('appends imported_content_static_only for support_bundle provenance', () => {
    const result = replayCase(
      goldenCase({
        fidelity: { tag: 'CONTEXT' },
        provenance: { source: 'support_bundle' },
      }),
      { policyId: 'p1' },
    );
    expect(result.limitations.filter((l) => l === 'imported_content_static_only')).toHaveLength(1);

    const policyBundle = replayCase(
      goldenCase({
        fidelity: { tag: 'POLICY' },
        provenance: { source: 'support_bundle' },
      }),
      { policyId: 'p1' },
    );
    expect(policyBundle.limitations).toEqual(['imported_content_static_only']);
  });
});
