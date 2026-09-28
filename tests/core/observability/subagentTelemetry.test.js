import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  resolveTelemetry,
  newRunContext,
  makeSpanContext,
  recordSubagentUsage,
} from '../../../src/core/agentRuntime/telemetry.js';
import { buildTraceExcerpt } from '../../../src/core/agentRuntime/telemetry.js';
import { SEMANTIC_REGISTRY } from '../../../src/core/observability/schema/registry.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { sanitizeForSupport } from '../../../src/core/observability/privacy/sanitizeForSupport.js';
import {
  buildDefaultRuntimeConfig,
  validateRuntimeConfig,
  resolveSubagentOrchestratorStage,
} from '../../../src/core/runtimeConfig.js';
import { loadSubagentCorpus } from '../../../scripts/bench/subagent-orchestrator-corpus.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const shadowConfig = () => buildDefaultRuntimeConfig({
  subagentOrchestrator: { telemetry: { stage: 'shadow' } },
});

function makeRecorder() {
  const records = [];
  return {
    emit(record) {
      records.push(record);
      return { status: 'accepted' };
    },
    records,
  };
}

function shadowLane() {
  const rec = makeRecorder();
  const telemetry = resolveTelemetry({ recorder: rec, config: shadowConfig() });
  return { rec, telemetry };
}

// Feed a captured emit through the full write+read gate chain the persisted
// record would experience. The fake recorder does not stamp envelope fields,
// so we fill the same contract fields the real recorder fills before the
// observed/sanitized gates run, then return the surviving record (or null).
let envelopeSeq = 0;
function persistAndProject(record) {
  const stamped = {
    record_type: 'fact',
    schema_version: 1,
    record_id: `rec-test-${envelopeSeq}`,
    session_id: 'session-test',
    project_ref: 'project-test',
    boot_id: 'boot-test',
    writer_id: 'writer-test',
    sequence: (envelopeSeq += 1),
    wall_time_utc: '2026-09-28T00:00:00.000Z',
    monotonic_ns: envelopeSeq,
    importance: 'normal',
    privacy_class: 'internal',
    ...record,
  };
  const sanitized = sanitizeObserved(stamped);
  if (!sanitized.ok) return { persisted: null, reason: sanitized.reason };
  const revalidated = validateSemanticRecord(sanitized.record);
  if (!revalidated.ok) return { persisted: null, reason: revalidated.errors.join('; ') };
  return { persisted: sanitized.record, reason: null };
}

describe('recordSubagentUsage — provenance-first child-run telemetry', () => {
  it('child span links to an observed parent and keeps bytes vs estimated tokens separate', () => {
    // Consume a frozen C89-001 corpus fixture id as the trace lineage anchor —
    // the linkage contract is what C89-007 later scores against.
    const fixture = loadSubagentCorpus().fixtures.find((f) => f.id === 'SO-F02-retrieval-symbol');
    const { rec, telemetry } = shadowLane();

    const parent = newRunContext(telemetry, { traceId: `trace-${fixture.id}` });
    const child = makeSpanContext(parent);
    const result = recordSubagentUsage(telemetry, child, {
      parentRunId: 'run-parent-001',
      components: [
        { ref: 'file:src/a.js', text: 'a'.repeat(40) },
        { ref: 'file:src/b.js', text: 'b'.repeat(80) },
      ],
      usage: { value: 256, source: 'PROVIDER' },
    });

    expect(result.status).toBe('accepted');
    expect(rec.records).toHaveLength(1);
    const emitted = rec.records[0];
    expect(emitted.semantic_name).toBe('subagent.usage');
    // Observed lineage: same trace, exact parent span, shared execution.
    expect(emitted.trace_id).toBe(parent.trace_id);
    expect(emitted.parent_span_id).toBe(parent.span_id);
    expect(emitted.execution_id).toBe(parent.execution_id);
    // Component bytes are locally measured facts; tokens stay separately
    // typed as ESTIMATED — never folded into one number.
    expect(emitted.payload.count).toBe(2);
    expect(emitted.payload.components).toHaveLength(2);
    const byRef = new Map(emitted.payload.components.map((c) => [c.ref, c]));
    expect(byRef.get('file:src/a.js').bytes).toBe(40);
    expect(byRef.get('file:src/b.js').bytes).toBe(80);
    for (const c of emitted.payload.components) {
      expect(c.tokens.source).toBe('ESTIMATED');
      expect(typeof c.tokens.value).toBe('number');
      expect(c.fingerprint).toMatch(/^sha256:/);
    }
    expect(emitted.payload.tokens).toEqual({ value: byRef.get('file:src/a.js').tokens.value + byRef.get('file:src/b.js').tokens.value, source: 'ESTIMATED' });
    // Provider usage only because the caller supplied a real provider value.
    expect(emitted.payload.resource).toEqual({ value: 256, source: 'PROVIDER' });
    expect(emitted.payload.parent_run_ref).toBe('run-parent-001');
    expect(emitted.payload.telemetry_complete).toBe(true);

    const { persisted } = persistAndProject(emitted);
    expect(persisted).not.toBeNull();
  });

  it('blind host: missing usage/lineage stays UNKNOWN/null, never 0 or fabricated', () => {
    const { rec, telemetry } = shadowLane();
    const child = makeSpanContext(newRunContext(telemetry));
    const result = recordSubagentUsage(telemetry, child, {});

    expect(result.status).toBe('accepted');
    const emitted = rec.records[0];
    expect(emitted.payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    expect(emitted.payload.tokens).toEqual({ value: null, source: 'UNKNOWN' });
    expect(emitted.payload.parent_run_ref).toBeNull();
    expect(emitted.payload.telemetry_complete).toBe(false);
    // The persisted record must survive both gates and the support projection.
    const { persisted } = persistAndProject(emitted);
    expect(persisted).not.toBeNull();
    const gate = sanitizeForSupport(persisted);
    expect(gate.ok, gate.reason ?? '').toBe(true);
    const excerpt = buildTraceExcerpt([persisted]);
    expect(excerpt.entries).toHaveLength(1);
    expect(excerpt.entries[0].payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    expect(excerpt.entries[0].payload.parent_run_ref).toBeNull();
  });

  it('stage off is a typed no-op: zero emit work, route/run untouched', () => {
    const offConfig = buildDefaultRuntimeConfig(); // family default = 'off'
    const rec = makeRecorder();
    const telemetry = resolveTelemetry({ recorder: rec, config: offConfig });
    const ctx = newRunContext(telemetry);
    const result = recordSubagentUsage(telemetry, ctx, {
      parentRunId: 'run-x',
      components: [{ ref: 'file:src/a.js', text: 'aaaa' }],
      usage: { value: 10, source: 'PROVIDER' },
    });
    expect(result).toEqual({ status: 'dropped', reason: 'stage_off' });
    expect(rec.records).toHaveLength(0);
  });

  it('duplicate reads fingerprint-dedupe to one component with count incremented once', () => {
    const { rec, telemetry } = shadowLane();
    const ctx = makeSpanContext(newRunContext(telemetry));
    const read = { ref: 'file:src/dup.js', text: 'same bytes' };
    recordSubagentUsage(telemetry, ctx, { components: [read, { ...read }] });
    const emitted = rec.records[0];
    expect(emitted.payload.components).toHaveLength(1);
    expect(emitted.payload.components[0].count).toBe(2);
    expect(emitted.payload.components[0].bytes).toBe('same bytes'.length);
    expect(emitted.payload.count).toBe(2);
  });

  it('raw component text and secrets never reach the payload or support view', () => {
    const { rec, telemetry } = shadowLane();
    const ctx = makeSpanContext(newRunContext(telemetry));
    const secret = 'sk-live-SECRET-9f2c91ab';
    const result = recordSubagentUsage(telemetry, ctx, {
      components: [{ ref: 'file:env', text: `API_KEY=${secret}`, bytes: 4 + secret.length }],
    });
    expect(result.status).toBe('accepted');
    const emitted = rec.records[0];
    const serialized = JSON.stringify(emitted.payload);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain('API_KEY=');
    expect(emitted.payload.components[0]).not.toHaveProperty('text');
    const { persisted } = persistAndProject(emitted);
    expect(persisted).not.toBeNull();
    const excerpt = buildTraceExcerpt([persisted]);
    const out = JSON.stringify(excerpt.entries);
    expect(out).not.toContain(secret);
    expect(out).not.toContain('API_KEY=');
    expect(excerpt.entries[0].payload.components[0].fingerprint).toMatch(/^sha256:/);
  });
});

describe('subagentOrchestrator.* stage family (SPEC §11)', () => {
  it('pins the four proposed keys, all default off', () => {
    const defaults = buildDefaultRuntimeConfig();
    expect(defaults.subagentOrchestrator).toEqual({
      telemetry: { stage: 'off' },
      referenceHandoff: { stage: 'off' },
      roleAdvice: { stage: 'off' },
      contextSelection: { stage: 'off' },
    });
  });

  it('resolver honors configured stage and falls back to off on garbage', () => {
    expect(resolveSubagentOrchestratorStage(null, 'telemetry')).toBe('off');
    expect(resolveSubagentOrchestratorStage({}, 'telemetry')).toBe('off');
    expect(resolveSubagentOrchestratorStage(shadowConfig(), 'telemetry')).toBe('shadow');
    expect(resolveSubagentOrchestratorStage(
      { subagentOrchestrator: { telemetry: { stage: 'banana' } } }, 'telemetry',
    )).toBe('off');
    expect(resolveSubagentOrchestratorStage(shadowConfig(), 'not-a-key')).toBe('off');
  });

  it('validator accepts the family, rejects malformed stage values', () => {
    expect(validateRuntimeConfig(shadowConfig()).valid).toBe(true);
    const bad = validateRuntimeConfig(buildDefaultRuntimeConfig({
      subagentOrchestrator: { telemetry: { stage: 'banana' } },
    }));
    expect(bad.valid).toBe(false);
    expect(bad.errors.join(' ')).toContain('subagentOrchestrator.telemetry.stage');
    const nonObject = validateRuntimeConfig({ ...shadowConfig(), subagentOrchestrator: 'x' });
    expect(nonObject.valid).toBe(false);
    expect(nonObject.errors.join(' ')).toContain('subagentOrchestrator must be an object');
  });

  it('shipped template config mirrors the code default block (BUG-C21-17 drift class)', () => {
    const shipped = JSON.parse(
      readFileSync(resolve(repoRoot, 'template_project/ukit/storage/config.json'), 'utf8'),
    );
    expect(shipped.subagentOrchestrator)
      .toEqual(buildDefaultRuntimeConfig().subagentOrchestrator);
  });
});

describe('registry registration', () => {
  it('subagent.usage is an additive dated entry at internal floor', () => {
    const entry = SEMANTIC_REGISTRY['subagent.usage'];
    expect(entry).toBeTruthy();
    expect(entry.introduced_version).toBeTruthy();
    expect(entry.privacy_class).toBe('internal');
    expect(entry.deprecated).toBeNull();
    // The name must validate — an unregistered name never reaches disk.
    const { rec, telemetry } = shadowLane();
    const ctx = makeSpanContext(newRunContext(telemetry));
    recordSubagentUsage(telemetry, ctx, {});
    const { persisted } = persistAndProject(rec.records[0]);
    expect(persisted).not.toBeNull();
  });
});
