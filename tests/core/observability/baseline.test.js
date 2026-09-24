import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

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
    const first = runCli(['--fixture']);
    expect(first.status, first.stderr).toBe(0);
    const sum1 = sha256File(corpusPath);
    const second = runCli(['--fixture']);
    expect(second.status, second.stderr).toBe(0);
    const sum2 = sha256File(corpusPath);
    expect(sum2).toBe(sum1);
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
