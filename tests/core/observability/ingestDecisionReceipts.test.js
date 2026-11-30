// decision_receipts source: .ukit/storage/decisions.tsv (appendDecisionReceipt format).
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult';
const TSV = (root) => path.join(root, '.ukit', 'storage', 'decisions.tsv');
const row = (cells) => cells.join('\t');
const receipt = (over = {}) => row([
  '2026-09-21T10:00:00.000Z', 'decision-plane', over.decision ?? 'route-shadow', 'stage=shadow',
  over.evidence ?? 'unic-decision/laya fast keys=route.intent-kind.v1,route.risk.v1',
  over.result ?? 'accepted agree=match',
]);

function setup(content) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ingest-dr-'));
  roots.push(root);
  fs.mkdirSync(path.dirname(TSV(root)), { recursive: true });
  fs.writeFileSync(TSV(root), content);
  const emitted = [];
  const recorder = createRecorder({
    root: '/nonexistent-segment-root', config: { observability: { stage: 'default' } }, writer: () => ({ ok: true }),
  });
  const emit = recorder.emit.bind(recorder);
  recorder.emit = (r) => { const res = emit(r); if (res?.status === 'accepted') emitted.push(r); return res; };
  return { root, recorder, emitted };
}
const run = (s) => ingestStoredTelemetry({ projectRoot: s.root, recorder: s.recorder, deadlineMs: 5000, sources: ['decision_receipts'] });

describe('decision_receipts source', () => {
  it('maps decision-plane rows (applied only for kind applied)', async () => {
    const s = setup([
      HEADER,
      receipt(),
      receipt({ decision: 'route-applied', evidence: 'unic-decision batch=b9 route=0123456789abcdef none keys=none', result: 'fallback-x agree=unknown fallback=gateway-error' }),
    ].join('\n') + '\n');
    const r = await run(s);
    expect(r.coverage.decision_receipts).toMatchObject({ read: 2, emitted: 2, rejected: 0 });
    const [a, b] = s.emitted.map((x) => x.payload);
    expect(a).toMatchObject({
      stage: 'shadow', outcome_class: 'accepted', latency_class: 'fast',
      decision_keys: ['route.intent-kind.v1', 'route.risk.v1'], agreement: { value: 'match' },
      fallback_code: null, applied: false,
    });
    expect(s.emitted[0].origin).toMatchObject({ experiment: 'decision-plane', checkpoint: 'unic-decision/laya' });
    expect(s.emitted[1].origin).toMatchObject({ checkpoint: 'unic-decision' });
    expect(b).toMatchObject({ latency_class: 'none', batch_id: 'b9', fallback_code: 'gateway-error', applied: true, decision_keys: [] });
  });

  it('rejects non-decision-plane rows without error', async () => {
    const s = setup([HEADER, row(['2026-09-21T10:00:00.000Z', 'build', 'x', 'y', 'z', 'ok']), receipt()].join('\n') + '\n');
    const r = await run(s);
    expect(r.status).toBe('complete');
    expect(r.coverage.decision_receipts).toMatchObject({ read: 2, emitted: 1, rejected: 1 });
    expect(r.coverage.decision_receipts.errors).toBeUndefined();
  });

  it('resumes from the byte cursor without duplicates', async () => {
    const s = setup(`${HEADER}\n${receipt()}\n`);
    expect((await run(s)).coverage.decision_receipts.emitted).toBe(1);
    expect((await run(s)).coverage.decision_receipts.read).toBe(0);
    fs.appendFileSync(TSV(s.root), `${receipt({ decision: 'route-fallback' })}\n`);
    const third = await run(s);
    expect(third.coverage.decision_receipts).toMatchObject({ read: 1, emitted: 1 });
    expect(s.emitted).toHaveLength(2);
  });

  it('tolerates malformed lines and resets after rotation', async () => {
    const s = setup(`${HEADER}\ngarbage line\n${receipt()}\n`);
    const r = await run(s);
    expect(r.coverage.decision_receipts).toMatchObject({ read: 2, emitted: 1, rejected: 1 });
    fs.writeFileSync(TSV(s.root), `${HEADER}\n${receipt()}\n`); // smaller than offset
    expect((await run(s)).coverage.decision_receipts.emitted).toBe(1);
  });
});
