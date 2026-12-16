// @test-size small
// Worker reuse requires an explicit, complete reuse declaration: enforced by the real runWithReuseGate / isolationPolicy with
// the real adapter manifests (a manifest lacking reuseSafe or its reason is data given to the real gate). 4 cases.
import { describe, it, expect } from 'vitest';
import { ADAPTERS, adapterManifest, isolationPolicy, reuseDeclaration, runWithReuseGate } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const ok = () => ({ index: 1, files: ['f'], complete: true, fileErrors: [], silentFiles: [], results: [{ outcome: 'passed' }], peakRss: null });
const worker = () => ({ actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 });
const batch = { index: 1, files: ['f'], reuse: true };
async function gate(adapter, deps = {}) {
  const calls = []; const w = worker();
  await runWithReuseGate({ persistentWorkers: true }, adapter, batch, w, { ...deps, runBatch: async (c) => { calls.push(c.reuse === true); return ok(); } });
  return { calls, w };
}
const vitest = { name: 'vitest', reuseArgs: ADAPTERS.vitest.reuseArgs };

describe('reuse declaration enforcement', () => {
  it('reuse declaration: every shipped adapter manifest carries a boolean reuseSafe and a reason', () => {
    for (const name of Object.keys(ADAPTERS)) expect(reuseDeclaration(adapterManifest(name)), name).toMatchObject({ declared: true });
  });

  it('reuse declaration: an adapter with no manifest is refused reuse by the gate and the policy even under the persistentWorkers opt-in', async () => {
    const r = await gate({ name: 'ghost', reuseArgs: ['x'] });
    expect(r.calls).toEqual([false]);
    expect(r.w.reusedBatches).toBe(0);
    expect(r.w.fallbacks[0].reason).toMatch(/reuse refused: no capability manifest/);
    expect(isolationPolicy('ghost', { persistent: true }).mode).toBe('fresh-process-batch');
  });

  it('reuse declaration: a manifest lacking reuseSafe, or declaring it without a reason, is refused reuse', async () => {
    const base = adapterManifest('vitest');
    const noFlag = { ...base, isolation: { default: 'process-per-batch', reason: 'x' } };
    const noReason = { ...base, isolation: { ...base.isolation, reason: '' } };
    const a = await gate(vitest, { manifestFor: () => noFlag });
    const b = await gate(vitest, { manifestFor: () => noReason });
    expect(a.calls).toEqual([false]); expect(a.w.fallbacks[0].reason).toMatch(/does not declare isolation\.reuseSafe/);
    expect(b.calls).toEqual([false]); expect(b.w.fallbacks[0].reason).toMatch(/without an isolation\.reason/);
    // ... while the real, fully declared vitest manifest passes the declaration gate (explicit opt-in + hygiene gate still apply)
    const c = await gate(vitest);
    expect(c.calls).toEqual([true]);
  });

  it('reuse declaration: a declared reuseSafe=false adapter is never reused automatically (no opt-in, or only by bench evidence)', async () => {
    const calls = [];
    await runWithReuseGate({ persistentWorkers: false }, vitest, batch, worker(), { runBatch: async (c) => { calls.push(c.reuse === true); return ok(); } });
    expect(calls).toEqual([false]);
    const auto = isolationPolicy('vitest', { evidence: { decision: { persistentReuse: true } } });
    expect(auto.mode).toBe('fresh-process-batch');
    expect(auto.reasons.join(' ')).toMatch(/reuseSafe=false/);
  });
});
