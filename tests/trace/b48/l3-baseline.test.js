// @test-size heavy
// CAPTURE: v5-b48-l3-baseline.json, the same workload 5 times on the published 5.2.63 and 5 times on the packed candidate. DRIVE: that workload once on this checkout. Cases: 10
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { workload } from './_l3-baseline-drive.js';

const C = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-baseline.json'), 'utf8'));
const side = (k) => C.samples.filter((s) => s.k === k); const step = (s, l) => s.steps.find((x) => x.label === l);
const flags = (x) => ({ exit: x.exit, denied: x.denied, ...(x.verdict ? { verdict: x.verdict, status: x.status, openJobs: x.openJobs, unverified: x.unverified, stop: x.stop, stale: x.stale, running: x.running } : {}) });

describe('the same workload on the published predecessor, the packed candidate and this checkout', { timeout: 300000 }, () => {
  let now; beforeAll(() => { now = workload(); }, 300000);
  // Every step of a subject has one outcome in all ten captured runs and in the run on this checkout; the stored times are recomputed from the raw samples.
  // One intended difference: on 5.2.63 `verify all` of session B also recorded the proof of A's requirement as its own, so A could not close; the candidate leaves it with A.
  const CHANGED = { 'A complete': [['not-closable', ['R-1']], ['closable', []]], close: [1, 0] };
  const changed = () => { for (const s of [...C.samples, now]) { const i = s.k === 'predecessor' ? 0 : 1; const x = step(s, 'A complete'); expect([x.verdict, x.unverified]).toEqual(CHANGED['A complete'][i]); expect(step(s, 'close').exit).toBe(CHANGED.close[i]); } };
  const compared = (subject) => {
    const c = C.comparison.find((x) => x.subject === subject); expect(side('predecessor').length).toBe(5); expect(side('candidate').length).toBe(5); expect(new Set(side('predecessor').map((s) => s.version))).not.toEqual(new Set(side('candidate').map((s) => s.version)));
    for (const l of c.steps.filter((x) => !CHANGED[x])) for (const s of [...C.samples, now]) expect([l, flags(step(s, l))]).toEqual([l, flags(step(C.samples[0], l))]);
    for (const k of ['predecessor', 'candidate']) { const t = side(k).map((s) => c.steps.reduce((a, l) => a + step(s, l).ms, 0)).sort((a, b) => a - b); expect(c[k]).toEqual({ medianMs: t[2], minMs: t[0], maxMs: t[4] }); }
    // a time difference is claimed only when the ranges are apart; here they overlap and the record claims nothing
    expect(Math.max(c.predecessor.minMs, c.candidate.minMs)).toBeLessThan(Math.min(c.predecessor.maxMs, c.candidate.maxMs)); expect(c.claim).toMatch(/^no improvement and no regression claimed/);
    return (l) => flags(step(now, l));
  };
  const sent = (s, id) => s.dispatches.find((d) => d.id === id);

  it('V5-02:260 a routed prompt and its first workers give the same result as on 5.2.63, with overlapping times and no claimed gain', () => {
    const at = compared('eligibility and normal entry'); expect(at('worker A')).toEqual({ exit: [0, 0], denied: false }); expect(sent(now, 'wa')).toMatchObject({ session: 'A', lane: 'find-cause', tier: 'code' });
  });
  it('V5-02:310 two sessions keep the placement of 5.2.63: the worker of B neither runs nor waits under A, and each has its own goal', () => {
    const at = compared('session placement'); expect([at('B running').running, at('A beside B').running]).toEqual([1, 0]);
    for (const s of [...C.samples, now]) { expect([sent(s, 'wa').session, sent(s, 'wb').session]).toEqual(['A', 'B']); expect((s.k ? sent(s, 'wb').goalOf : sent(s, 'wb').goal) === (s.k ? sent(s, 'wa').goalOf : sent(s, 'wa').goal)).toBe(false); }
    // the one intended difference: the worker of B is bound to the task of B, on 5.2.63 it was bound to the task of A
    expect(side('predecessor').map((s) => sent(s, 'wb').taskId)).toEqual(Array(5).fill('T-1')); expect([...side('candidate'), now].map((s) => sent(s, 'wb').taskId)).toEqual(Array(6).fill('T-2'));
  });
  it('V5-02:356 a background job that completes, fails or is killed opens and closes as on 5.2.63 and keeps its own terminal status', () => {
    const at = compared('notification, status and exit'); for (const j of ['j-ok', 'j-bad', 'j-kill']) expect([at(`${j} open`).openJobs, at(`${j} ended`).openJobs], j).toEqual([1, 0]);
    for (const s of [...C.samples, now]) expect(s.ends.filter(([id]) => id.startsWith('j-'))).toEqual([['j-ok', 'completed', null], ['j-bad', 'failed', null], ['j-kill', 'killed', null]]);
  });
  it('V5-02:379 the running, unverified, stopped and resumed states of one session read as on 5.2.63, and only the completed state is corrected', () => {
    const at = compared('states'); expect(at('A running')).toMatchObject({ status: 'unverified', running: 1, stop: false }); expect(at('A stopped')).toMatchObject({ status: 'stopped', stop: true }); expect(at('A resumed')).toMatchObject({ status: 'unverified', stop: false }); changed();
  });
  it('V5-02:389 owner STOP and an explicit resume have the same effect and overlapping times on both versions', () => {
    const at = compared('STOP and resume'); expect([at('worker under stop').denied, at('worker after resume').denied]).toEqual([true, false]); expect(now.ends.find(([id]) => id === 'ws')).toEqual(['ws', 'killed', 'owner-stop']);
  });
  it('V5-02:412 a steered requirement, its new proof and the closure attempt are compared on both versions: same steering effect, and the closure that another session broke on 5.2.63 now succeeds', () => {
    const at = compared('requirement change and closure'); changed(); expect(at('A steered').unverified.length).toBeGreaterThan(flags(step(now, 'A verified')).unverified.length); expect(at('A complete').unverified.length).toBeLessThan(at('A steered').unverified.length); expect([at('A complete').verdict, at('A complete').unverified, at('close').exit]).toEqual(['closable', [], 0]);
  });
  it('V5-05:260 every dispatch records the same Director on both versions and the cost of a dispatch is not claimed to change', () => {
    compared('director record at dispatch'); for (const s of [...C.samples, now]) for (const d of s.dispatches) expect(d.director).toEqual({ engine: 'claude-code', model: null });
  });
  it('V5-05:412 with the code tier unavailable the worker moves to the smart tier on both versions, compared with the same request on the normal route', () => {
    compared('fallback route'); for (const s of [...C.samples, now]) { expect(sent(s, 'wa')).toMatchObject({ lane: 'find-cause', tier: 'code', fallback: null }); expect(sent(s, 'wc')).toMatchObject({ lane: 'find-cause', tier: 'smart', fallback: { from: 'code', to: 'smart', reason: 'quota' } }); }
  });
  it('V5-06:412 an ordinary command passes all policies on both versions with overlapping times, while the same session is refused under STOP', () => {
    const at = compared('ordinary command policy'); expect(at('ordinary command').denied).toBe(false); for (const s of [...C.samples, now]) expect(step(s, 'worker under stop').denied).toBe(true);
  });
  it('V5-02:223 dispatch time, repeated dispatches, blocked turn ends and owner messages are measured for both versions', () => {
    for (const k of ['predecessor', 'candidate']) { const d = side(k).flatMap((s) => s.steps.filter((x) => /^worker (A|B|after resume|C on fallback)$/.test(x.label)).map((x) => x.ms)); expect(d.length).toBe(20); expect(Math.min(...d)).toBeGreaterThan(0); }
    // the repeated call with one id is recorded once; the task binding of B removes one false duplicate in every sample
    for (const s of [...C.samples, now]) expect(s.dispatches.filter((d) => d.id === 'wa').length).toBe(1);
    expect(side('predecessor').map((s) => s.metrics.duplicates)).toEqual([2, 2, 2, 2, 2]); expect(side('candidate').map((s) => s.metrics.duplicates)).toEqual([1, 1, 1, 1, 1]); expect(now.metrics.duplicates.dispatches).toBe(1);
    // four turn ends with open work: one continuation, then the turn may end; no step asks the owner for a permission
    for (const s of C.samples) { expect(s.steps.filter((x) => x.blocked).map((x) => x.label)).toEqual(['turn end 1']); expect(s.steps.filter((x) => x.asks)).toEqual([]); } expect(new Set(C.samples.map((s) => s.metrics.turns))).toEqual(new Set([now.metrics.turns])); expect(now.steps.some((x) => /"permissionDecision":\s*"ask"/.test(x.out))).toBe(false);
  });
});
