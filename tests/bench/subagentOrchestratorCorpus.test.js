// TASK-C89-001 — frozen subagent-orchestrator golden corpus tests
// (SPEC §3 FR-01 provenance-first, §9 FR-07 eval inputs, §12 comparability).
//
// The corpus is a frozen fixture manifest: deterministic metadata, fixed
// revision, per-class rubric and the A/B/C arm definitions. Comparability is
// never inferred — a run must carry the exact corpus revision, baseline SHA
// and rubric version to compare, and savings reporting requires provider
// usage provenance on both sides.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadSubagentCorpus,
  checkComparability,
  computeSavings,
  CORPUS_REVISION,
  RUBRIC_VERSION,
  BASELINE_SHA,
  ARMS,
} from '../../scripts/bench/subagent-orchestrator-corpus.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(REPO_ROOT, 'scripts/bench/subagent-orchestrator-corpus.mjs');

const MANDATORY_CLASSES = [
  'trivial',
  'retrieval',
  'debug',
  'review',
  'continuation',
  'constraint',
  'failure',
];

function runJson() {
  return spawnSync(process.execPath, [SCRIPT, '--json'], { encoding: 'utf8' });
}

function comparableRun() {
  return {
    corpusRevision: CORPUS_REVISION,
    baselineSha: BASELINE_SHA,
    rubricVersion: RUBRIC_VERSION,
  };
}

describe('subagent-orchestrator frozen corpus', () => {
  it('includes every mandatory task class with EN+VI coverage and a fixed revision', () => {
    const corpus = loadSubagentCorpus();
    expect(corpus.revision).toBe(CORPUS_REVISION);
    expect(typeof corpus.revision).toBe('string');
    expect(corpus.revision.length).toBeGreaterThan(0);
    expect(corpus.baselineSha).toMatch(/^[0-9a-f]{40}$/);

    const classes = new Set(corpus.fixtures.map((f) => f.taskClass));
    for (const cls of MANDATORY_CLASSES) {
      expect(classes, `missing task class ${cls}`).toContain(cls);
    }
    const languages = new Set(corpus.fixtures.map((f) => f.language));
    expect(languages).toContain('en');
    expect(languages).toContain('vi');

    // failure fixtures carry a typed failure kind, not just a class label
    const failures = corpus.fixtures.filter((f) => f.taskClass === 'failure');
    expect(failures.length).toBeGreaterThanOrEqual(2);
    for (const f of failures) {
      expect(typeof f.failureKind).toBe('string');
      expect(f.failureKind.length).toBeGreaterThan(0);
    }
    // fixture ids unique
    const ids = corpus.fixtures.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('declares the three frozen arms: current handoff, single strong, no pruning', () => {
    const corpus = loadSubagentCorpus();
    expect(corpus.arms).toEqual(ARMS);
    expect(corpus.arms).toHaveLength(3);
    expect(corpus.arms[0]).toContain('handoff');
    expect(corpus.arms[1]).toContain('single');
    expect(corpus.arms[2]).toContain('no-pruning');
  });

  it('every fixture rubric reference resolves to a declared rubric with the required dimensions', () => {
    const corpus = loadSubagentCorpus();
    expect(corpus.rubricVersion).toBe(RUBRIC_VERSION);
    for (const fixture of corpus.fixtures) {
      const rubric = corpus.rubrics[fixture.rubric];
      expect(rubric, `fixture ${fixture.id} references undeclared rubric ${fixture.rubric}`).toBeDefined();
      for (const dim of ['correctness', 'evidence', 'completeness']) {
        expect(rubric.dimensions, `rubric ${fixture.rubric} missing dimension ${dim}`).toContain(dim);
      }
      expect(rubric.criticalFailureBlocker).toBe(true);
    }
  });

  it('is byte-deterministic across invocations and immutable', () => {
    const a = runJson();
    const b = runJson();
    expect(a.status).toBe(0);
    expect(b.status).toBe(0);
    expect(a.stdout).toBe(b.stdout);

    const corpus = loadSubagentCorpus();
    expect(Object.isFrozen(corpus)).toBe(true);
    expect(Object.isFrozen(corpus.fixtures)).toBe(true);
    expect(Object.isFrozen(corpus.fixtures[0])).toBe(true);
    expect(Object.isFrozen(corpus.rubrics[corpus.fixtures[0].rubric])).toBe(true);
    expect(() => {
      corpus.fixtures.push({ id: 'x' });
    }).toThrow();
  });

  it('refuses savings reporting when usage source is unknown — never 0% or a free pass', () => {
    const result = computeSavings({
      baseline: { usageSource: 'unknown', tokens: null },
      candidate: { usageSource: 'unknown', tokens: null },
    });
    expect(result.reportable).toBe(false);
    expect(result.savingsPct).toBeNull();
    expect(result.reason).toMatch(/^usage_source_/);
    // 'estimated' is labeled provenance, not a provider measurement — also not reportable
    const estimated = computeSavings({
      baseline: { usageSource: 'estimated', tokens: 1000 },
      candidate: { usageSource: 'estimated', tokens: 500 },
    });
    expect(estimated.reportable).toBe(false);
    expect(estimated.savingsPct).toBeNull();
  });

  it('rejects comparison on stale corpus revision or baseline SHA with typed reasons', () => {
    const staleRevision = checkComparability({ ...comparableRun(), corpusRevision: 'so-corpus-old' });
    expect(staleRevision.comparable).toBe(false);
    expect(staleRevision.reason).toBe('stale_corpus_revision');

    const staleSha = checkComparability({ ...comparableRun(), baselineSha: '0'.repeat(40) });
    expect(staleSha.comparable).toBe(false);
    expect(staleSha.reason).toBe('stale_baseline_sha');
  });

  it('rejects comparison when the run carries no rubric version', () => {
    const missing = checkComparability({ corpusRevision: CORPUS_REVISION, baselineSha: BASELINE_SHA });
    expect(missing.comparable).toBe(false);
    expect(missing.reason).toBe('missing_rubric_version');

    const mismatched = checkComparability({ ...comparableRun(), rubricVersion: 'so-rubric-v0' });
    expect(mismatched.comparable).toBe(false);
    expect(mismatched.reason).toBe('missing_rubric_version');
  });

  it('accepts a run matching revision, baseline SHA and rubric version as comparable', () => {
    const ok = checkComparability(comparableRun());
    expect(ok.comparable).toBe(true);
    expect(ok.reason).toBeNull();
  });

  it('reports savings only when both runs carry provider-measured usage', () => {
    const result = computeSavings({
      baseline: { usageSource: 'provider', tokens: 2000 },
      candidate: { usageSource: 'provider', tokens: 1500 },
    });
    expect(result.reportable).toBe(true);
    expect(result.savingsPct).toBeCloseTo(25, 5);
    expect(result.reason).toBeNull();

    // one-sided provider usage is still not reportable
    const mixed = computeSavings({
      baseline: { usageSource: 'provider', tokens: 2000 },
      candidate: { usageSource: 'unknown', tokens: null },
    });
    expect(mixed.reportable).toBe(false);
    expect(mixed.savingsPct).toBeNull();
  });
});
