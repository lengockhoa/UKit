import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDispatchRecord, buildObservedRecord, appendDispatchRecord, readDispatchRecords, dispatchRecordPath,
} from '../../template_project/.claude/ukit/runtime/dispatch-record.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'disp-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const route = { executionMode: 'review-release', tierLane: { instruction: 'dispatch x', tier: 'smart', effort: 'high', mainTier: 'code' } };

describe('dispatch record (v4 M2 S2)', () => {
  it('builds only when a worker/handoff lane is requested', () => {
    expect(buildDispatchRecord({ tierLane: { tier: 'code' } })).toBeNull();
    expect(buildDispatchRecord(null)).toBeNull();
    expect(buildDispatchRecord(route, { requestKey: 'rk', now: 5 })).toEqual({
      ts: 5, kind: 'dispatch', requestKey: 'rk', contract: 'review-release', lane: 'handoff',
      requestedTier: 'smart', requestedEffort: 'high', mainTier: 'code', observedModel: null,
    });
  });
  it('smart main -> dispatch-worker lane', () => {
    expect(buildDispatchRecord({ ...route, tierLane: { ...route.tierLane, mainTier: 'smart' } }).lane).toBe('dispatch-worker');
  });
  it('appends JSONL and folds a later observed model', async () => {
    const d = tmp();
    await appendDispatchRecord(d, buildDispatchRecord(route, { requestKey: 'rk' }));
    await appendDispatchRecord(d, buildObservedRecord({ requestKey: 'rk', observedModel: 'claude-x' }));
    expect(buildObservedRecord({ requestKey: 'rk' })).toBeNull();
    const rows = await readDispatchRecords(d);
    expect(rows).toHaveLength(1);
    expect(rows[0].observedModel).toBe('claude-x');
  });
  it('rotates past the byte bound to one generation', async () => {
    const d = tmp();
    const rec = buildDispatchRecord(route, { requestKey: 'a' });
    for (let i = 0; i < 4; i++) await appendDispatchRecord(d, rec, 100);
    expect(fs.existsSync(`${dispatchRecordPath(d)}.1`)).toBe(true);
    expect(fs.existsSync(`${dispatchRecordPath(d)}.2`)).toBe(false);
  });
  it('never throws on bad input and skips malformed lines', async () => {
    expect(await appendDispatchRecord(null, {})).toBe(false);
    const d = tmp();
    fs.mkdirSync(path.dirname(dispatchRecordPath(d)), { recursive: true });
    fs.writeFileSync(dispatchRecordPath(d), 'garbage\n');
    expect(await readDispatchRecords(d)).toEqual([]);
  });
});
