// Route shadow measurement: out-of-vocab baselines are never asked/scored, and
// per-question receipts carry route identity. Isolated temp root, no provider.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const load = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0);
const FP = 'routefp-v3:0123456789abcdef0123456789abcdef';
const CFG = { decisionPlane: { enabled: true, stage: 'default', routeShadow: { enabled: true } } };
let root;

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-meas-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const route = (nextActionType) => ({
  execution: { rigor: 'R2' }, nextActionType, executionMode: 'direct', intent: { kind: 'mutation' },
});

async function run(nextActionType, extra = {}, answers = []) {
  const { runRouteDecisionShadow } = await load();
  const spawned = [];
  const rows = [];
  const receipt = await runRouteDecisionShadow({
    rootDir: root, config: CFG, routeSummary: route(nextActionType),
    spawnImpl: (_n, _a, opts) => {
      spawned.push(JSON.parse(opts.input));
      return { status: 0, stdout: JSON.stringify({ status: 'accepted', checkpoint: 'cp', answers }) };
    },
    appendDecisionImpl: async (_r, row) => { rows.push(row); },
    now: () => T0, ...extra,
  });
  return { receipt, spawned, rows };
}
const keysOf = (spawned) => spawned[0].questions.map((q) => q.decisionKey);

describe('route shadow measurement: baseline vocabulary', () => {
  it('out-of-vocab nextActionType is skipped, never asked, no row', async () => {
    const { receipt, spawned, rows } = await run('execute-current-milestone');
    expect(keysOf(spawned)).not.toContain('resume.next-action.v1');
    expect(receipt.skippedDecisions).toContainEqual({ decisionKey: 'resume.next-action.v1', reason: 'baseline-out-of-vocab' });
    expect(rows.some((r) => r.decisionKeys.includes('resume.next-action.v1'))).toBe(false);
  });

  it('in-vocab baseline is asked and scored', async () => {
    const answers = [{ decisionKey: 'resume.next-action.v1', validationStatus: 'valid', value: 'pull-indexed-context' }];
    const { receipt, spawned, rows } = await run('pull-indexed-context', {}, answers);
    expect(keysOf(spawned)).toContain('resume.next-action.v1');
    expect(receipt.skippedDecisions ?? []).not.toContainEqual(expect.objectContaining({ reason: 'baseline-out-of-vocab', decisionKey: 'resume.next-action.v1' }));
    expect(rows.find((r) => r.decisionKeys[0] === 'resume.next-action.v1').agreement).toBe('agree');
  });
});

describe('route shadow measurement: route identity', () => {
  it('checkpoint cell: batch= first, then route=<16 chars>', async () => {
    const { rows } = await run('pull-indexed-context', { routeFingerprint: FP });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.checkpoint).toMatch(/^cp batch=\S+ route=0123456789abcdef$/);
      expect(r.checkpoint.length).toBeLessThan(120);
    }
  });

  it('raw fingerprint without prefix is truncated to 16 chars', async () => {
    const { rows } = await run('pull-indexed-context', { routeFingerprint: 'abcdefghijklmnopqrstuvwxyz' });
    expect(rows[0].checkpoint).toMatch(/ route=abcdefghijklmnop$/);
  });

  it('gateway rejection keeps its HTTP status in the fallback code', async () => {
    const { runRouteDecisionShadow } = await load();
    const rows = [];
    await runRouteDecisionShadow({
      rootDir: root, config: CFG, routeSummary: route('pull-indexed-context'),
      spawnImpl: () => ({ status: 0, stdout: JSON.stringify({ status: 'unavailable', fallbackCode: 'endpoint-rejected', httpStatus: 400, answers: [] }) }),
      appendDecisionImpl: async (_r, row) => { rows.push(row); }, now: () => T0,
    });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.kind).toBe('fallback');
      expect(r.fallbackCode).toBe('endpoint-rejected:400');
    }
  });

  it('null fingerprint: no route= token, rows still land', async () => {
    const { rows } = await run('pull-indexed-context');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.checkpoint).not.toContain('route=');
  });
});
