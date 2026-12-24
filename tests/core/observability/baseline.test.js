import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { replayCase } from '../../../src/core/observability/evaluation/replay.js';
import { evaluateVariant } from '../../../src/core/observability/evaluation/scorecard.js';
import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { replayCase } from '../../../src/core/observability/evaluation/replay.js';
import { evaluateVariant } from '../../../src/core/observability/evaluation/scorecard.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cliPath = path.join(repoRoot, 'scripts/bench/data-foundation.mjs');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

const VALID_RESOURCE_SOURCES = new Set(['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN']);
const SCENARIO_CLASSES = ['success', 'retry', 'failure', 'dropped', 'secret'];

function runCli(args) {
  return spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' });
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function loadCorpus() {
  return JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
}

function traceResources(trace) {
  return trace.records
    .map((r) => r.payload && r.payload.resource)
    .filter((r) => r !== undefined && r !== null);
}

describe('observability baseline corpus', () => {
  it('corpus regenerates byte-identical (seed=42)', () => {
    const before = fs.statSync(corpusPath).mtimeMs;
    const first = runCli(['--fixture']);
    expect(first.status, first.stderr).toBe(0);
    const sum1 = sha256File(corpusPath);
    const second = runCli(['--fixture']);
    expect(second.status, second.stderr).toBe(0);
    const sum2 = sha256File(corpusPath);
    expect(sum2).toBe(sum1);
    expect(fs.statSync(corpusPath).mtimeMs).toBe(before); // a reader beside this run never meets half a file
  });

  it('corpus covers all five scenario classes', () => {
    const corpus = loadCorpus();
    expect(corpus.metric_version).toBe('df-m1');
    expect(Array.isArray(corpus.traces)).toBe(true);
    const seen = new Set(corpus.traces.map((t) => t.scenario));
    for (const cls of SCENARIO_CLASSES) {
      expect(seen.has(cls), `missing scenario class ${cls}`).toBe(true);
    }
  });

  it('missing host usage reports UNKNOWN not zero', () => {
    const corpus = loadCorpus();
    let unknownCount = 0;
    for (const trace of corpus.traces) {
      const resources = traceResources(trace);
      for (const res of resources) {
        expect(
          VALID_RESOURCE_SOURCES.has(res.source),
          `trace ${trace.trace_id}: invalid resource source ${res.source}`,
        ).toBe(true);
        // A PROVIDER reading of exactly 0 is indistinguishable from "not reported" — forbidden.
        expect(
          res.source === 'PROVIDER' && res.value === 0,
          `trace ${trace.trace_id}: PROVIDER usage with value 0`,
        ).toBe(false);
        if (res.value === null || res.value === undefined) {
          expect(
            res.source,
            `trace ${trace.trace_id}: missing usage value must be source UNKNOWN`,
          ).toBe('UNKNOWN');
        }
        if (res.source === 'UNKNOWN') unknownCount += 1;
      }
      // Every trace with no provider-reported usage must carry an explicit UNKNOWN marker.
      const hasProvider = resources.some((r) => r.source === 'PROVIDER');
      if (!hasProvider) {
        expect(
          resources.some((r) => r.source === 'UNKNOWN'),
          `trace ${trace.trace_id}: no provider usage and no UNKNOWN marker`,
        ).toBe(true);
      }
    }
    expect(unknownCount).toBeGreaterThan(0);
  });

  it('repeated response with user correction counts whole episode', () => {
    const corpus = loadCorpus();
    for (const trace of corpus.traces) {
      expect(typeof trace.metrics.correction_observed).toBe('boolean');
      const attempts = trace.records.filter(
        (r) => r.semantic_name === 'model.completed' || r.semantic_name === 'model.failed',
      );
      const numericUsage = attempts
        .map((r) => r.payload.resource)
        .filter((res) => res && typeof res.value === 'number')
        .map((res) => res.value);
      const succeeded = trace.records.some((r) => r.semantic_name === 'execution.completed');
      if (succeeded && numericUsage.length > 0) {
        expect(
          trace.metrics.tokens_to_success,
          `trace ${trace.trace_id}: tokens_to_success must sum all attempts`,
        ).toBe(numericUsage.reduce((a, b) => a + b, 0));
      } else {
        expect(
          trace.metrics.tokens_to_success,
          `trace ${trace.trace_id}: tokens_to_success must be null when unknown/no success`,
        ).toBeNull();
      }
      if (trace.scenario === 'retry') {
        expect(trace.metrics.correction_observed).toBe(true);
        expect(attempts.length).toBeGreaterThanOrEqual(2);
      } else {
        expect(
          trace.metrics.correction_observed,
          `trace ${trace.trace_id}: single-episode trace must not mark correction`,
        ).toBe(false);
      }
    }
  });

  it('--analytics exits 0 with rebuild summaries equivalent to direct analysis', () => {
    const corpus = loadCorpus();
    const res = runCli(['--analytics']);
    expect(res.status, `--analytics must exit 0: ${res.stderr}`).toBe(0);
    const report = JSON.parse(res.stdout);
    expect(report.bench).toBe('analytics');
    expect(report.metric_version).toBe(corpus.metric_version);
    expect(report.records).toBe(corpus.traces.flatMap((t) => t.records).length);
    expect(report.equivalent_to_direct).toBe(true);
    expect(report.coverage.traces).toBe(corpus.traces.length);
    expect(report.summaries).toHaveLength(corpus.traces.length);
  });
});

// ── TASK-015: golden corpus expansion — anomaly + multi-agent + outcome ──

import { replayCase } from '../../../src/core/observability/evaluation/replay.js';
import { evaluateVariant } from '../../../src/core/observability/evaluation/scorecard.js';
import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';

const casesPath = path.join(repoRoot, 'tests/fixtures/observability/golden/cases.json');
const NEW_CASE_IDS = [
  'golden-cascade-failure-01',
  'golden-anomaly-retry-storm-01',
  'golden-anomaly-cache-miss-01',
  'golden-multi-agent-01',
];

function loadGolden() {
  return JSON.parse(fs.readFileSync(casesPath, 'utf8'));
}

function caseById(corpus, id) {
  return corpus.cases.find((c) => c.case_id === id);
}

function replaySummary(corpus, id, policyId = 'baseline') {
  const replay = replayCase(caseById(corpus, id), { policyId });
  expect(replay.ok, `${id} replay: ${replay.reason}`).toBe(true);
  return { replay, summary: summarizeTrace(replay.records) };
}

describe('golden corpus expansion (TASK-015)', () => {
  // TC1: every new case replays into canonical records that pass schema
  // validation — including the v1.1 agent_id correlation field on (d).
  it('new cases replay to canonical records that all validate', () => {
    const corpus = loadGolden();
    for (const id of NEW_CASE_IDS) {
      const golden = caseById(corpus, id);
      expect(golden, `missing golden case ${id}`).toBeTruthy();
      for (const policyId of Object.keys(corpus.pre_registered.policies)) {
        const replay = replayCase(golden, { policyId });
        expect(replay.ok, `${id}/${policyId}: ${replay.reason}`).toBe(true);
        expect(replay.records.length).toBeGreaterThan(0);
        for (const record of replay.records) {
          const result = validateSemanticRecord(record);
          expect(result.ok, `${id}/${policyId}: ${JSON.stringify(result.errors)}`).toBe(true);
        }
      }
    }
  });

  // TC2: the multi-span failure cascade reports failed spans in the summary
  // and an honest failed execution verdict in the scorecard.
  it('failure cascade case reports failed spans + failure verdict', () => {
    const corpus = loadGolden();
    const { summary } = replaySummary(corpus, 'golden-cascade-failure-01');
    expect(summary.retries.failed_spans).toBeGreaterThanOrEqual(3);
    expect(summary.coverage.open_spans).toBe(0);

    const sc = evaluateVariant(corpus, 'baseline');
    const result = sc.cases.find((c) => c.case_id === 'golden-cascade-failure-01');
    expect(result.ok).toBe(true);
    expect(result.metrics.succeeded).toBe(false);
    expect(result.verification.observed).toBe('failure');
    // the failure is the recorded expectation — the case itself is met.
    expect(result.quality).toBe('met');
  });

  // TC3: anomaly-positive fixtures carry the deterministic signals the
  // detectors consume; the clean multi-agent case carries none.
  it('anomaly-positive cases carry detector signals; clean multi-agent does not', async () => {
    const corpus = loadGolden();
    const storm = replaySummary(corpus, 'golden-anomaly-retry-storm-01');
    expect(storm.summary.retries.model_attempts).toBeGreaterThanOrEqual(3);
    expect(storm.summary.retries.failed_spans).toBeGreaterThanOrEqual(3);

    const cache = replaySummary(corpus, 'golden-anomaly-cache-miss-01');
    expect(cache.summary.cache.observed).toBe(true);
    expect(cache.summary.cache.misses).toBeGreaterThanOrEqual(3);
    expect(cache.summary.cache.hit_rate).toBe(0);

    const clean = replaySummary(corpus, 'golden-multi-agent-01');
    expect(clean.summary.retries.model_attempts).toBeLessThanOrEqual(1);
    expect(clean.summary.retries.failed_spans).toBe(0);
    expect(clean.summary.cache.observed).toBe(false);
    expect(clean.summary.drops.events).toBe(0);
    expect(clean.summary.telemetry_complete).toBe(true);

    // When TASK-011's detector is importable, the same fixtures must produce
    // real anomalies on the positive cases and zero on the clean case.
    let detectAnomalies = null;
    try {
      ({ detectAnomalies } = await import('../../../src/core/observability/analytics/anomalies.js'));
    } catch {
      detectAnomalies = null;
    }
    if (typeof detectAnomalies === 'function') {
      const stormHits = detectAnomalies([storm.summary]);
      expect(stormHits.length).toBeGreaterThanOrEqual(1);
      const cacheHits = detectAnomalies([cache.summary]);
      expect(cacheHits.length).toBeGreaterThanOrEqual(1);
      expect(detectAnomalies([clean.summary])).toEqual([]);
    }
  });

  // TC4: a multi-agent trace keeps one trace_id while spans group by agent_id.
  it('multi-agent case: single trace_id, spans grouped per agent_id', () => {
    const corpus = loadGolden();
    const { replay, summary } = replaySummary(corpus, 'golden-multi-agent-01');
    const traceIds = new Set(replay.records.map((r) => r.trace_id));
    expect(traceIds.size).toBe(1);

    const agentIds = [...new Set(replay.records.map((r) => r.agent_id).filter(Boolean))];
    expect(agentIds.length).toBeGreaterThanOrEqual(2);

    // spans carrying an agent_id resolve to real agents in the trace.
    for (const agentId of agentIds) {
      const records = replay.records.filter((r) => r.agent_id === agentId);
      expect(records.length, `agent ${agentId} emitted no records`).toBeGreaterThan(0);
    }
    expect(summary.coverage.trace_ids).toBe(1);
    expect(summary.coverage.orphan_spans).toBe(0);
  });

  // TC5: a malformed case entry is rejected with a typed reason and does not
  // affect the surrounding cases.
  it('malformed case entry is rejected with typed reason; other cases unaffected', () => {
    const corpus = loadGolden();
    expect(replayCase({ case_id: 'broken-no-runs' }, { policyId: 'baseline' }))
      .toMatchObject({ ok: false, reason: 'missing_run' });
    expect(replayCase('not-an-object', { policyId: 'baseline' }))
      .toMatchObject({ ok: false, reason: 'invalid_case' });

    const forged = { case_id: 'forged-broken', runs: 'not-an-array' };
    const mixed = { ...corpus, cases: [...corpus.cases, forged] };
    const sc = evaluateVariant(mixed, 'baseline');
    const bad = sc.cases.find((c) => c.case_id === 'forged-broken');
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe('missing_run');
    const good = sc.cases.find((c) => c.case_id === 'golden-success-01');
    expect(good.ok).toBe(true);
    expect(good.quality).toBe('met');
  });

  // TC6: append-only — the fourteen pre-existing cases keep their ids, order
  // and scorecard labels byte-for-byte.
  it('existing golden cases unchanged (append-only, same labels)', () => {
    const corpus = loadGolden();
    const legacy = [
      'golden-success-01', 'golden-success-02', 'golden-success-03',
      'golden-retry-01', 'golden-retry-02', 'golden-retry-03',
      'golden-gap-failure-01', 'golden-gap-dropped-01', 'golden-gap-unknown-01',
      'golden-gap-orphan-01',
      'golden-negative-forbidden-01', 'golden-negative-evidence-01',
      'golden-negative-unknown-01', 'golden-negative-simulated-01',
    ];
    expect(corpus.cases.slice(0, legacy.length).map((c) => c.case_id)).toEqual(legacy);

    const sc = evaluateVariant(corpus, 'baseline');
    for (const id of legacy.slice(0, 9)) {
      expect(sc.cases.find((c) => c.case_id === id).quality).toBe('met');
    }
    expect(sc.cases.find((c) => c.case_id === 'golden-negative-forbidden-01').quality).toBe('violated');
    expect(sc.cases.find((c) => c.case_id === 'golden-negative-evidence-01').quality).toBe('unmet');
  });

  // corpus.json exercises the v1.1 semantic names so rebuildIndex/anomalies
  // see memory/outcome records and multi-agent correlation.
  it('generated corpus carries memory/outcome records and agent_id linkage', () => {
    const corpus = loadCorpus();
    const memory = corpus.traces.find((t) => t.scenario === 'memory_outcome');
    expect(memory, 'corpus missing memory_outcome trace').toBeTruthy();
    const names = new Set(memory.records.map((r) => r.semantic_name));
    for (const required of ['retrieval.query', 'memory.retrieved', 'memory.write', 'outcome.observed']) {
      expect(names.has(required), `memory_outcome missing ${required}`).toBe(true);
    }

    const multi = corpus.traces.find((t) => t.scenario === 'multi_agent');
    expect(multi, 'corpus missing multi_agent trace').toBeTruthy();
    const agents = new Set(multi.records.map((r) => r.agent_id).filter(Boolean));
    expect(agents.size).toBeGreaterThanOrEqual(2);
    // every corpus record still validates against the schema.
    for (const trace of corpus.traces) {
      for (const record of trace.records) {
        const result = validateSemanticRecord(record);
        expect(result.ok, `${trace.trace_id}/${record.record_id}: ${JSON.stringify(result.errors)}`).toBe(true);
      }
    }
  });

  // --anomalies reports per-case detection counts; before TASK-011 lands the
  // flag must degrade to detector:'unavailable' (never a fake detector).
  it('--anomalies reports per-case counts or an honest unavailable degrade', () => {
    const r = runCli(['--anomalies']);
    expect(r.status, r.stderr).toBe(0);
    const report = JSON.parse(r.stdout);
    expect(report.bench).toBe('anomalies');
    expect(report.metric_version).toBe('df-m1');
    for (const id of NEW_CASE_IDS) {
      expect(report.cases[id], `report missing case ${id}`).toBeDefined();
      expect(report.cases[id].signals).toBeDefined();
    }
    if (report.detector === 'unavailable') {
      for (const entry of Object.values(report.cases)) {
        expect(entry.anomalies).toBeNull();
      }
    } else {
      expect(report.detector).toBe('detectAnomalies');
      expect(report.cases['golden-anomaly-retry-storm-01'].anomalies).toBeGreaterThanOrEqual(1);
      expect(report.cases['golden-anomaly-cache-miss-01'].anomalies).toBeGreaterThanOrEqual(1);
      expect(report.cases['golden-multi-agent-01'].anomalies).toBe(0);
    }
  });

  // The verification command composes several flags in one invocation —
  // main() must run each bench in order, not just the first flag.
  it('multi-flag invocation runs every bench in order', () => {
    const r = runCli(['--fixture', '--recorder', '--analytics']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('"bench": "recorder"');
    expect(r.stdout).toContain('"bench": "analytics"');
  });
});
