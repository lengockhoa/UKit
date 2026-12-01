import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { redactString, containsForbiddenContent } from '../../src/core/observability/privacy/redaction.js';
import { promote } from '../../src/core/agentRuntime/promotion.js';
import { verifyManifest, buildManifest } from '../../src/core/observability/support/manifest.js';
import { evaluateCompletionEvidence } from '../../src/core/agentRuntime/completionGate.js';
import { maybeRefreshSupport, lastProjectionStampPath } from '../../src/core/observability/support/schedule.js';
import { detectAnomalies } from '../../src/core/observability/analytics/anomalies.js';

const tmps = [];
afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

const noScan = () => ({ hasSecret: false });

describe('redaction: quoted KEY="value" assignments', () => {
  for (const text of [
    'API_KEY="supersecretvalue123"',
    "DB_PASSWORD='hunter2hunter2'",
    'export CLIENT_SECRET = "abcd efgh"',
  ]) {
    it(`redacts ${text}`, () => {
      const out = redactString(text, { scanner: noScan, maxChars: 500 });
      expect(out).not.toMatch(/supersecretvalue|hunter2|abcd/);
      expect(containsForbiddenContent(text)).toBe(true);
    });
  }
  it('still redacts unquoted', () => {
    expect(redactString('API_KEY=abc123', { scanner: noScan, maxChars: 500 })).toContain('[REDACTED:secret]');
  });
});

describe('promote: forbiddenFailures aggregate must not mask forbidden runs', () => {
  const runs = Array.from({ length: 9 }, () => ({ qualityDelta: 0.02, wallP95Ratio: 0.9, costRatio: 0.9 }));
  it('explicit forbiddenFailures:0 + a forbidden run still rolls back', () => {
    const r = promote(
      { decisionRuntime: { vm: { stage: 'shadow' } } },
      { forbiddenFailures: 0, runs: [{ ...runs[0], forbidden: true }, ...runs.slice(1)] },
    );
    expect(r.stage).toBe('off');
    expect(r.reason).toBe('rollback:forbidden:1');
  });
});

describe('verifyManifest: inherited property names are not listed entries', () => {
  it('rejects smuggled entry named "constructor" in strict mode', () => {
    const manifest = buildManifest({ files: { 'a.txt': 'x' } });
    const entries = new Map([
      ['a.txt', Buffer.from('x')],
      ['constructor', Buffer.from('evil')],
      ['toString', Buffer.from('evil')],
    ]);
    const res = verifyManifest(manifest, entries, { strict: true });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unlisted_entries');
    expect(res.details.unlisted.sort()).toEqual(['constructor', 'toString']);
  });
});

describe('completionGate: null requirement entries', () => {
  it('does not throw and reports the unknown requirement as missing', () => {
    const r = evaluateCompletionEvidence({ requirements: [null], checks: [{ requirementId: 'x', status: 'passed' }] });
    expect(r.verdict).toBe('MORE_EVIDENCE');
    expect(r.missing).toEqual(['unknown']);
  });
});

describe('maybeRefreshSupport: future-dated stamp', () => {
  it('a stamp ahead of now does not block refresh as min_interval', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r4-sched-'));
    tmps.push(root);
    const stamp = lastProjectionStampPath(root);
    fs.mkdirSync(path.dirname(stamp), { recursive: true });
    fs.writeFileSync(stamp, JSON.stringify({ format: 'ukit-last-projection/1', projected_at: 10_000_000_000_000 }));
    const res = await maybeRefreshSupport({
      projectRoot: root,
      homeDir: root,
      env: {},
      platform: 'linux',
      config: { observability: { stage: 'canary' } },
      now: 1_000_000,
    });
    expect(res.reason).not.toBe('min_interval');
  });
});

describe('detectAnomalies: record_id uniqueness across traces', () => {
  function stormSummary(traceId) {
    const spans = [1, 2, 3].map((i) => ({
      span_id: `${traceId}-s${i}`, parent_span_id: null, family: 'model', operation: 'op',
      status: 'completed', attempt_index: i + 1, start_record_id: `${traceId}-r${i}a`, end_record_id: `${traceId}-r${i}b`,
    }));
    return { trace_id: traceId, spans, coverage: {}, durations: {}, retries: { retries: 3, failed_spans: 0 } };
  }
  it('two traces in one cohort get distinct anomaly record_ids', () => {
    const out = detectAnomalies([stormSummary('t-a'), stormSummary('t-b')]).filter((a) => a.payload.kind === 'retry-storm');
    expect(out).toHaveLength(2);
    expect(new Set(out.map((a) => a.record_id)).size).toBe(2);
  });
});
