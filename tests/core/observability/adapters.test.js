import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { adaptRouteOutcomes } from '../../../src/core/observability/adapters/routeAdapter.js';
import { adaptDecisionReceipts } from '../../../src/core/observability/adapters/decisionAdapter.js';
import { adaptContextItems } from '../../../src/core/observability/adapters/contextAdapter.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const leakCorpus = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'tests/fixtures/observability/leak-corpus.json'), 'utf8'),
);

function serialized(record) {
  return Buffer.from(JSON.stringify(record), 'utf8');
}

function expectNoForbidden(record, forbidden) {
  const bytes = serialized(record);
  for (const needle of forbidden) {
    expect(
      bytes.includes(Buffer.from(needle, 'utf8')),
      `forbidden bytes leaked into record: ${needle}`,
    ).toBe(false);
  }
}

function expectValidSanitized(record) {
  const validation = validateSemanticRecord(record);
  expect(validation.errors).toEqual([]);
  expect(validation.ok).toBe(true);
  expect(record.redaction_version).toBe(REDACTION_VERSION);
  // The adapter output must itself survive a second pass through the gate.
  const rescan = sanitizeObserved(record);
  expect(rescan.ok).toBe(true);
}

// --- fixtures ---------------------------------------------------------------

function auditEntry(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 20),
    source: 'route-task',
    requestKey: 'route-v3:aaa',
    taskType: 'bugfix',
    executionMode: 'local-fix',
    repeatCount: 0,
    rescueMode: null,
    ...overrides,
  };
}

function ledgerRow(overrides = {}) {
  return {
    version: 1,
    sessionKey: 'sess-1',
    sessionId: 'sess-1',
    requestKey: 'route-v3:aaa',
    writeAttempted: true,
    writeSucceeded: true,
    verificationAttempted: true,
    verificationSucceeded: true,
    verificationFailed: false,
    receipts: [{ receiptId: 'rcpt-1' }],
    ...overrides,
  };
}

function shadowReceipt(overrides = {}) {
  return {
    receiptVersion: 1,
    stage: 'shadow',
    batchId: 'batch-1',
    decisionKeys: ['executionLane', 'modelRole'],
    probabilityBands: { executionLane: 'high', modelRole: 'medium' },
    outcomeClass: 'accepted',
    checkpoint: 'unic-decision/laya-multilingual',
    latencyClass: 'fast',
    fallbackCode: null,
    agreement: { compared: 2, agreed: 2 },
    ...overrides,
  };
}

// --- test 1: routed task joins safely ----------------------------------------

describe('routeAdapter — routed task joins safely', () => {
  it('emits an execution record with safe codes/timings/receipt refs, no raw content', () => {
    const rows = [{ audit: auditEntry(), ledger: ledgerRow() }];
    const records = adaptRouteOutcomes(rows);

    expect(records.length).toBeGreaterThanOrEqual(1);
    const exec = records.find((r) => r.semantic_name === 'execution.completed');
    expect(exec).toBeDefined();
    expectValidSanitized(exec);
    expect(exec.payload.task_type).toBe('bugfix');
    expect(exec.payload.execution_mode).toBe('local-fix');
    expect(exec.payload.write_succeeded).toBe(true);
    expect(exec.payload.verification_succeeded).toBe(true);
    expect(exec.payload.receipt_refs).toEqual(['rcpt-1']);
    // requestKey is a safe ref, not content
    expect(exec.payload.request_key).toBe('route-v3:aaa');
    // raw owner fields must not cross the boundary
    const bytes = serialized(exec).toString('utf8');
    for (const raw of ['transcriptPath', 'sourceFiles', 'verdictHistory', 'bankedWrites']) {
      expect(bytes).not.toContain(raw);
    }
  });

  it('maps failed writes to execution.failed and rescue to execution.blocked', () => {
    const failed = adaptRouteOutcomes([
      { audit: auditEntry(), ledger: ledgerRow({ writeSucceeded: false, verificationFailed: true }) },
    ]);
    expect(failed.some((r) => r.semantic_name === 'execution.failed')).toBe(true);

    const blocked = adaptRouteOutcomes([
      { audit: auditEntry({ rescueMode: 'handoff' }), ledger: ledgerRow() },
    ]);
    expect(blocked.some((r) => r.semantic_name === 'execution.blocked')).toBe(true);
  });
});

// --- test 2: decision receipt provenance -------------------------------------

describe('decisionAdapter — decision receipt provenance', () => {
  it('acknowledged receipt → decision.made with applied: true', () => {
    const receipts = [
      shadowReceipt({ stage: 'canary', status: 'applied', acknowledged: true, confirmation: 'native-context-captured' }),
    ];
    const records = adaptDecisionReceipts(receipts);
    expect(records).toHaveLength(1);
    const rec = records[0];
    expect(rec.semantic_name).toBe('decision.made');
    expect(rec.record_type).toBe('decision');
    expectValidSanitized(rec);
    expect(rec.payload.applied).toBe(true);
    expect(rec.payload.selected).toBe(true);
    expect(rec.origin.experiment).toBeTruthy();
  });

  it('unacknowledged receipt → applied: false (selected ≠ applied)', () => {
    // shadow-stage receipts are never acknowledged; applyPreflight receipts
    // without host acknowledgement keep status 'rejected'.
    for (const receipt of [
      shadowReceipt(),
      shadowReceipt({ stage: 'canary', status: 'rejected' }),
    ]) {
      const records = adaptDecisionReceipts([receipt]);
      expect(records).toHaveLength(1);
      expect(records[0].payload.applied).toBe(false);
      expect(records[0].payload.selected).toBe(true);
    }
  });
});

// --- test 3: raw content never crosses ---------------------------------------

describe('adapters — raw content never crosses', () => {
  it('drops/redacts leak-corpus bytes embedded in owner rows', () => {
    for (const entry of leakCorpus.entries) {
      const rows = [{
        audit: auditEntry({ requestKey: `route-v3:${entry.id}`, rescueMode: null }),
        ledger: ledgerRow({
          requestKey: `route-v3:${entry.id}`,
          blocker: entry.value,
          verdict: entry.value,
          transcriptPath: entry.value,
          receipts: [{ receiptId: 'r1', output: entry.value }],
        }),
      }];
      const records = adaptRouteOutcomes(rows);
      for (const record of records) {
        expectNoForbidden(record, entry.forbidden);
      }

      const receipts = [shadowReceipt({ batchId: entry.value, fallbackCode: entry.value })];
      for (const record of adaptDecisionReceipts(receipts)) {
        expectNoForbidden(record, entry.forbidden);
      }

      const items = [{ kind: 'file', ref: entry.value, injected: true, referenced: true }];
      for (const record of adaptContextItems(items)) {
        expectNoForbidden(record, entry.forbidden);
      }
    }
  });
});

// --- test 4: missing host model data -----------------------------------------

describe('adapters — missing host model data stays UNKNOWN', () => {
  it('model.* record carries resource.source UNKNOWN, never fabricated', () => {
    const rows = [{
      audit: auditEntry(),
      ledger: ledgerRow({ model: { attempted: true, durationMs: 1234 } }),
    }];
    const records = adaptRouteOutcomes(rows);
    const model = records.find((r) => r.semantic_name === 'model.completed');
    expect(model).toBeDefined();
    expectValidSanitized(model);
    expect(model.payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    expect(model.payload.telemetry_complete).toBe(false);
    // no invented token counts
    const bytes = serialized(model).toString('utf8');
    expect(bytes).not.toContain('"value":0');
  });

  it('provider-reported usage stamps PROVIDER source', () => {
    const rows = [{
      audit: auditEntry(),
      ledger: ledgerRow({ model: { attempted: true, durationMs: 10, usage: { totalTokens: 512, source: 'PROVIDER' } } }),
    }];
    const model = adaptRouteOutcomes(rows).find((r) => r.semantic_name === 'model.completed');
    expect(model.payload.resource).toEqual({ value: 512, source: 'PROVIDER' });
    expect(model.payload.telemetry_complete).toBe(true);
  });

  it('injected-not-referenced context item is potentially_unused, never wasted', () => {
    const items = [
      { kind: 'file', ref: 'src/a.js', injected: true, referenced: false },
      { kind: 'skill', ref: 'debugging', injected: true, referenced: true },
    ];
    const records = adaptContextItems(items);
    expect(records).toHaveLength(2);
    const unused = records.find((r) => r.payload.item_ref === 'src/a.js');
    expectValidSanitized(unused);
    expect(unused.payload.usage_signal).toBe('potentially_unused');
    expect(typeof unused.payload.evaluator_caveat).toBe('string');
    expect(unused.payload.evaluator_caveat.length).toBeGreaterThan(0);
    expect(serialized(unused).toString('utf8')).not.toContain('wasted');
    const used = records.find((r) => r.payload.item_ref === 'debugging');
    expect(used.payload.usage_signal).not.toBe('potentially_unused');
    expect(used.payload.referenced).toBe(true);
  });
});

// --- test 5: adapters are read-only importers --------------------------------

describe('adapters — read-only contract', () => {
  it('does not mutate input rows and tolerates malformed input', () => {
    const row = { audit: auditEntry(), ledger: ledgerRow() };
    const snapshot = JSON.stringify(row);
    adaptRouteOutcomes([row]);
    expect(JSON.stringify(row)).toBe(snapshot);

    expect(adaptRouteOutcomes(null)).toEqual([]);
    expect(adaptRouteOutcomes([null, 'junk', {}])).toEqual([]);
    expect(adaptDecisionReceipts(undefined)).toEqual([]);
    expect(adaptDecisionReceipts([null, 42])).toEqual([]);
    expect(adaptContextItems('nope')).toEqual([]);
    expect(adaptContextItems([null])).toEqual([]);
  });
});

// --- test 6: usage categories (C98 FR-05) -------------------------------------
// Synthetic schema-contract fixtures only — nothing in the repo writes
// ledger.model usage today; these exercise the adapter mapping contract,
// not producer output.

describe('adapters — usage categories (C98 FR-05)', () => {
  const fullCategories = { freshInput: 120, cacheRead: 300, cacheWrite: 40, output: 55, reasoning: 9 };
  const allUnknownCategories = {
    fresh_input_tokens: { value: null, source: 'UNKNOWN' },
    cache_read_tokens: { value: null, source: 'UNKNOWN' },
    cache_write_tokens: { value: null, source: 'UNKNOWN' },
    output_tokens: { value: null, source: 'UNKNOWN' },
    reasoning_tokens: { value: null, source: 'UNKNOWN' },
  };

  function rowsWithModel(model) {
    return [{ audit: auditEntry(), ledger: ledgerRow({ model }) }];
  }

  function modelRecord(rows, semanticName) {
    return adaptRouteOutcomes(rows).find((r) => r.semantic_name === semanticName);
  }

  it('maps full provider-reported categories to five typed resources', () => {
    const record = modelRecord(
      rowsWithModel({
        attempted: true,
        durationMs: 10,
        usage: { source: 'PROVIDER', categories: fullCategories },
      }),
      'model.completed',
    );
    expect(record).toBeDefined();
    expect(record.payload.usage_categories).toEqual({
      fresh_input_tokens: { value: 120, source: 'PROVIDER' },
      cache_read_tokens: { value: 300, source: 'PROVIDER' },
      cache_write_tokens: { value: 40, source: 'PROVIDER' },
      output_tokens: { value: 55, source: 'PROVIDER' },
      reasoning_tokens: { value: 9, source: 'PROVIDER' },
    });
    expectValidSanitized(record);
  });

  it('omits usage_categories entirely when usage.categories is absent', () => {
    // existing aggregate fixture: provider-reported totalTokens only
    const record = modelRecord(
      rowsWithModel({
        attempted: true,
        durationMs: 10,
        usage: { totalTokens: 512, source: 'PROVIDER' },
      }),
      'model.completed',
    );
    expect('usage_categories' in record.payload).toBe(false);
    expect(record.payload).toEqual({
      request_key: 'route-v3:aaa',
      duration_ms: 10,
      resource: { value: 512, source: 'PROVIDER' },
      telemetry_complete: true,
    });
  });

  it('partial supply fills missing categories with UNKNOWN, never 0', () => {
    const record = modelRecord(
      rowsWithModel({
        attempted: true,
        usage: { source: 'PROVIDER', categories: { cacheRead: 300 } },
      }),
      'model.completed',
    );
    expect(record.payload.usage_categories).toEqual({
      fresh_input_tokens: { value: null, source: 'UNKNOWN' },
      cache_read_tokens: { value: 300, source: 'PROVIDER' },
      cache_write_tokens: { value: null, source: 'UNKNOWN' },
      output_tokens: { value: null, source: 'UNKNOWN' },
      reasoning_tokens: { value: null, source: 'UNKNOWN' },
    });
    expect(serialized(record).toString('utf8')).not.toContain('"value":0');
  });

  it('numeric categories require usage.source PROVIDER — any other source stays UNKNOWN', () => {
    for (const usage of [
      { source: 'ESTIMATED', categories: fullCategories },
      { categories: fullCategories },
      { source: 'UNKNOWN', categories: fullCategories },
      { source: 'LOCAL_TOKENIZER', categories: fullCategories },
    ]) {
      const record = modelRecord(rowsWithModel({ attempted: true, usage }), 'model.completed');
      expect(record.payload.usage_categories).toEqual(allUnknownCategories);
    }
  });

  it('invalid category values stay UNKNOWN under PROVIDER; a reported 0 is kept', () => {
    for (const invalid of [-5, 1.5, '12', NaN, null]) {
      const record = modelRecord(
        rowsWithModel({
          attempted: true,
          usage: { source: 'PROVIDER', categories: { output: invalid } },
        }),
        'model.completed',
      );
      expect(record.payload.usage_categories.output_tokens).toEqual({ value: null, source: 'UNKNOWN' });
    }
    const zero = modelRecord(
      rowsWithModel({
        attempted: true,
        usage: { source: 'PROVIDER', categories: { output: 0 } },
      }),
      'model.completed',
    );
    expect(zero.payload.usage_categories.output_tokens).toEqual({ value: 0, source: 'PROVIDER' });
  });

  it('emits usage_categories on model.failed too', () => {
    const record = modelRecord(
      rowsWithModel({
        attempted: true,
        status: 'failed',
        usage: { source: 'PROVIDER', categories: { output: 55 } },
      }),
      'model.failed',
    );
    expect(record).toBeDefined();
    expectValidSanitized(record);
    expect(record.payload.usage_categories.output_tokens).toEqual({ value: 55, source: 'PROVIDER' });
  });
});
