// V5-03 on a packed and installed UKit: reads the committed journey record (scripts/e2e/v5-b48-decision-journey.mjs), whose
// expectations were committed before the run. Cases: 24, no fixture; the behaviour itself is driven in l4-decision-*.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, misses } from './l4-decision-drive.mjs';

const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l4-decision-${n}.json`));
const R = ev('journey'); const X = ev('expectations'); const I = R.scenarios.installed; const C = I.cand; const P = I.prev; const T = R.scenarios.timing; const V = R.scenarios.live;
const PATHS = ['intake', 'settle', 'fallback', 'longTask', 'lanes', 'proof', 'authority']; const ARMS = ['prev', 'cand']; const MODES = ['off', 'cached', 'inline'];
const pick = (arm, mode, key) => T.samples.filter((s) => s.arm === arm && s.mode === mode).map((s) => s[key]);
const apart = (a, b) => Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a);
const installed = (arm, version) => { const c = I.callers[arm]; expect(c).toMatchObject({ packageVersion: version, projectVersion: version, versionOut: `ukit ${version}` }); expect(c.bin).toBe('lib/node_modules/@ngockhoale/ukit/bin/ukit'); expect(Object.values(c.sameAsPackage).length).toBeGreaterThan(5); expect(Object.values(c.sameAsPackage).every(Boolean)).toBe(true); };
const tools = (s) => s.sessions.flatMap((x) => x.tools);

describe('V5-03 installed journey', () => {
  it('V5-03:001 V5-03:424 V5-03:441 one installed project takes intake, Playbook, routing, tests and recovery through the registered hooks and commands', () => {
    installed('cand', '5.2.84'); expect(Object.keys(C)).toEqual(PATHS); expect(Object.values(R.scenarios).every((s) => !s.harnessError)).toBe(true);
    for (const e of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse']) expect(I.callers.cand.hooks[e].join()).toContain('hook-chain-runner.mjs');
    expect(C.intake.prompts.feature.playbookId).toBe('feature-implementation'); expect(C.lanes.report.admitted).toBe(6); expect([C.longTask.run3, C.longTask.run4]).toEqual([1, 0]); expect(C.fallback.back.accept.applied).toBe(true);
  });
  it('V5-03:442 every expectation written before the run was met, by the new version and for the old one', () => {
    expect(Object.keys(X.candidate).length).toBeGreaterThan(100); expect(misses(C, X.candidate)).toEqual([]); expect(Object.keys(X.previousRelease.expect).length).toBeGreaterThan(5); expect(misses(P, X.previousRelease.expect)).toEqual([]);
  });
  it('V5-03:368 V5-03:391 the expected observations were written down before the run and were not changed after it', () => {
    expect(Date.parse(X.writtenAt)).toBeLessThan(Date.parse(R.startedAt)); expect(crypto.createHash('sha256').update(text(R.expectations.file)).digest('hex')).toBe(R.expectations.sha256);
    for (const p of ['proof.', 'authority.']) expect(Object.keys(X.candidate).filter((k) => k.startsWith(p)).length, p).toBeGreaterThan(5);
  });
  it('V5-03:002 an accepted answer is applied at intake, in a failing fix and after an outage, without a question to the owner', () => {
    expect(C.settle.first.accept).toMatchObject({ applied: true, previousValue: 'investigation', appliedValue: 'mutation', eligibility: { source: 'model', guard: 'passed' } }); expect(C.longTask.after.lane).toBe('map-impact');
    expect(C.fallback.down.accept).toMatchObject({ applied: false, reason: 'unavailable' }); expect(C.fallback.back).toMatchObject({ intent: 'mutation', playbookId: 'bug-fix' }); for (const s of Object.values(C.settle)) if (s?.prompt) expect(s.blocked).toBe(false);
  });
  it('V5-03:021 V5-03:500 one real decision goes from the configured gateway to the lane of the next worker and to a proven result', () => {
    const g = V.gateway; const call = g.calls.find((c) => c.keys.includes('lane.deepening.v1')); expect(call).toMatchObject({ mode: 'live', status: 'accepted', observedModel: 'gpt-6-luna' }); const value = call.answers.find((a) => a.decisionKey === 'lane.deepening.v1').value;
    expect(g.route2).toMatchObject({ calls: 1, fixLoop: 2, escalatedLane: value }); expect(g.before.lane).toBe('find-cause'); expect(g.after.lane).toBe(value); expect(g.receipts.some((l) => l.includes(`lane=${value}`) && l.endsWith('agree=model'))).toBe(true);
    expect([g.run3, g.run4]).toEqual([1, 0]); expect(g.verify.exit).toBe(0); expect(g.evidence[0]).toMatchObject({ kind: 'test', status: 'passed', runBound: { exitCode: 0, via: 'run' } }); expect(g.close.verdict).toBe('closable');
  });
  it('V5-03:423 in a real session the chosen approach is really executed: the deeper lane gets a worker, the worker edits, the test passes', () => {
    const l = V.long; expect(l.sessions.map((s) => s.exit)).toEqual([0, 0]); expect(l.dispatch).toHaveLength(1); expect(l.dispatch[0]).toMatchObject({ lane: 'map-impact', tier: 'code', files: expect.arrayContaining(['src/order.js']) });
    // under this load the gateway answered too late, so the applied value is the deterministic one, and the receipt says so
    expect(l.calls.every((c) => c.status === 'timeout')).toBe(true); expect(l.receipts.some((r) => r.includes('fallback=deadline-exceeded') && r.includes('lane=map-impact'))).toBe(true);
    expect(tools(l).some((t) => t.worker && t.name === 'Edit' && !t.error)).toBe(true); expect(l.finalTest).toBe(0); expect(l.close.audit.find((a) => a.id === 'R-1').outcome).toBe('satisfied');
  });
  it('V5-03:034 V5-03:040 the old version was observed first on the same prompts: it already applied the answer, but the Playbook stayed open and a repeat lost it', () => {
    installed('prev', '5.2.83'); expect(P.settle.first.accept).toMatchObject({ applied: true, appliedValue: 'mutation' }); expect(P.settle.first).toMatchObject({ playbookId: null, playbookReason: 'ambiguous-route', prompt: C.settle.first.prompt }); expect(P.settle.repeat.accept).toBeNull();
    expect(Object.keys(P.intake.prompts)).toEqual(Object.keys(C.intake.prompts)); for (const m of MODES) expect(pick('prev', m, 'prompt')).toHaveLength(pick('cand', m, 'prompt').length); expect(T.bareNodeMs.every((x) => x > 0)).toBe(true);
  });
  it('V5-03:048 V5-03:079 V5-03:231 from the ukit command to the file that decides: package, project copy, hook entry, receipt', () => {
    const c = I.callers.cand; for (const f of ['index/route-task.mjs', 'index/decision-accept.mjs', 'index/decision-accept-route.mjs', 'index/unic-decision.mjs', 'runtime/skill-router-core.mjs', 'runtime/mission/plan.mjs']) expect(c.sameAsPackage[f], f).toBe(true);
    expect(C.intake.batch).toMatchObject({ boundary: 'route', questions: [{ decisionKey: 'route.intent-kind.v1' }] }); expect(C.intake.receipts.some((l) => l.includes('route-applied') && l.includes('confident-in-candidate'))).toBe(true);
    expect(C.settle.tie.accept).toMatchObject({ reason: 'saved-preference', eligibility: { source: 'saved-preference', tiedOptions: ['review', 'investigation'] } }); expect(C.fallback.off).toMatchObject({ calls: 0, accept: null });
    expect(C.longTask.close).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } }); expect(C.longTask.evidence[0].command).toBe('npm test');
  });
  it('V5-03:042 each step of the task shows its own decision: intake, plan, Playbook, lane, test, recovery', () => {
    expect(C.intake.prompts.typo.class).toBe('trivial'); expect(C.lanes.next.map((n) => n.milestone ?? n.kind)).toEqual(['M1', 'M2', 'M3', 'M4', 'complete']); expect(C.intake.prompts['crash-release-delivery']).toMatchObject({ playbookId: 'release', playbookReason: 'accepted-intent' });
    expect(C.longTask.before.lane).toBe('find-cause'); expect(C.longTask.intake.primaryCommands[0]).toBe('npm test -- test/pay.test.js'); expect(C.longTask.route2.reason).toContain('fixLoopCount=2'); expect(C.longTask.route3).toMatchObject({ fixLoop: 0, escalatedLane: null });
  });
  it('V5-03:242 an ordinary choice with two possible Playbooks is settled and started, with no question', () => {
    const p = C.intake.prompts['crash-release']; expect(p).toMatchObject({ playbookCandidates: ['bug-fix', 'release'], playbookId: 'bug-fix', blocked: false, calls: 1 }); expect(p.injected).toContain('bug-fix'); expect(p.steps.length).toBeGreaterThan(4);
  });
  it('V5-03:244 V5-03:388 V5-03:411 V5-03:434 controlled answers and live answers are kept apart in the record', () => {
    expect(R.boundaries.mode.installed).toMatch(/^controlled replay/); expect(R.boundaries.mode.timing).toMatch(/^controlled replay/); expect(R.boundaries.mode.live).toMatch(/^live observation/);
    expect(C.longTask.calls.every((c) => c.mode === 'stub')).toBe(true); expect(C.settle.first.accept.observedModel).toBe('stub'); for (const c of [...V.gateway.calls, ...V.long.calls]) expect(c.mode).toBe('live'); expect(V.gateway.intake.accept).toMatchObject({ observedModel: 'gpt-6-luna', applied: false, reason: 'uncalibrated' });
    for (const s of [...V.long.sessions, ...V.three.sessions]) { expect(s.command).toMatch(/^claude -p /); expect(s.hostVersion).toMatch(/^2\.1\./); expect(s.sessionId).toBeTruthy(); }
  });
  it('V5-03:390 V5-03:413 V5-03:436 the record names what it does not cover', () => {
    const b = R.boundaries; expect(b.platform).toBe('darwin-arm64 only'); expect(b.hosts).toContain('omp is not part of this run'); expect(b.hosts).toContain('Codex uses the same project commands without hooks'); expect(b.configuration).toContain('shipped defaults'); expect(b.policy).toContain('nothing is published'); expect(b.load).toContain('no version is called faster');
    expect(I.callers.cand.versionOut).toBe('ukit 5.2.84'); expect(R.host.os).toContain('arm64');
  });
  it('V5-03:299 candidate, machine, inputs and end result are in the record of each selected action', () => {
    expect(R.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(R.candidate.sha256).toMatch(/^[0-9a-f]{64}$/); expect(R.host).toMatchObject({ node: expect.stringMatching(/^v22/), cpus: 10 }); expect(R.host.load).toHaveLength(3);
    for (const arm of ARMS) for (const s of PATHS) expect(I[arm][s].load, `${arm} ${s}`).toBeGreaterThan(0); for (const p of Object.values(C.intake.prompts)) { expect(p.prompt).toBeTruthy(); expect(p.exit).toEqual([0]); }
    expect(C.longTask.evidence[0]).toMatchObject({ candidate: { head: expect.any(String) }, status: 'passed' });
  });
  it('V5-03:333 V5-03:356 what already worked is the same as in the old version', () => {
    const view = (p) => [p.class, p.intent, p.playbookId, p.calls, p.blocked]; for (const k of ['feature', 'typo', 'why-wrong', 'explain-only', 'unsure', 'two-jobs']) expect(view(C.intake.prompts[k]), k).toEqual(view(P.intake.prompts[k]));
    expect(C.lanes.next.map((n) => n.milestone ?? n.kind)).toEqual(P.lanes.next.map((n) => n.milestone ?? n.kind)); expect([C.lanes.read.tier, C.lanes.code.tier]).toEqual([P.lanes.read.tier, P.lanes.code.tier]); expect([C.lanes.sameFile.denied, P.lanes.sameFile.denied]).toEqual([true, true]);
    expect(C.lanes.report.dispatches).toBe(P.lanes.report.dispatches); expect(C.lanes.report.admitted).toBeGreaterThan(P.lanes.report.admitted);
  });
  it('V5-03:224 the whole chain before and after is held to the same required result', () => {
    for (const a of [P, C]) { expect(a.longTask.close0).toBe('not-closable'); expect(a.longTask.close.verdict).toBe('closable'); expect(a.longTask.run4).toBe(0); expect(a.proof.again.verdict).toBe('closable'); }
    expect([P.longTask.route2.escalatedLane, C.longTask.route2.escalatedLane]).toEqual([null, 'map-impact']); expect([P.longTask.after.lane, C.longTask.after.lane]).toEqual(['find-cause', 'map-impact']);
  });
  it('V5-03:225 provider calls, waiting time, retries and owner messages are counted', () => {
    for (const s of T.samples) { expect(s.calls).toBe(s.mode === 'off' ? 0 : 1); expect(s.repeatCalls).toBe(0); expect(s.prompt).toBeGreaterThan(0); expect(s.repeat).toBeGreaterThan(0); expect(s.load).toBeGreaterThan(0); }
    for (const k of ['down', 'invalid', 'slow']) expect(C.fallback[k].calls, k).toBe(2); expect(V.long.sessions.map((s) => s.ms).every((x) => x > 0)).toBe(true); expect(V.long.sessions).toHaveLength(2); expect(V.three.sessions).toHaveLength(1); expect([...tools(V.long), ...tools(V.three)].some((t) => t.name === 'AskUserQuestion')).toBe(false);
  });
  it('V5-03:018 the fast path is a repeat that asks nothing and still gives the same decision', () => {
    for (const s of T.samples.filter((x) => x.arm === 'cand' && x.mode === 'inline')) expect(s.afterRepeat).toEqual({ intent: s.intent, playbookId: s.playbookId }); const lost = T.samples.filter((x) => x.arm === 'prev' && x.mode === 'inline' && x.afterRepeat.intent !== x.intent); expect(lost.length).toBeGreaterThan(0);
    expect(C.settle.repeat).toMatchObject({ calls: 0, intent: C.settle.first.intent, playbookId: C.settle.first.playbookId }); expect(C.settle.otherSession).toMatchObject({ calls: 0, playbookId: 'bug-fix' }); expect(C.settle.changed.calls).toBe(1);
  });
  it('V5-03:260 V5-03:389 V5-03:412 times come from the same prompts in turn on both versions, and where the ranges overlap nothing is called faster', () => {
    for (const m of MODES) { const [a, b] = ARMS.map((x) => pick(x, m, 'prompt')); expect(a).toHaveLength(b.length); expect(a.length).toBeGreaterThanOrEqual(5); expect(apart(a, b), m).toBe(false); expect(apart(...ARMS.map((x) => pick(x, m, 'permission'))), m).toBe(false); }
    const firsts = [0, 1, 2, 3].map((r) => T.samples.find((s) => s.round === r).arm); expect(new Set(firsts).size).toBe(2); expect(X.timing.expect).toContain('no version is called faster unless every sample'); expect(T.note).toContain('milliseconds include process start');
  });
  it('V5-03:132 V5-03:155 V5-03:193 V5-03:216 what decided the design was admitted work and calls on the same workload, so no cache, setting or new primitive was added', () => {
    const s = ev('slice').added; expect(s).toEqual({ primitives: [], caches: [], settings: [], dependencies: [] }); expect([P.lanes.report.admitted, C.lanes.report.admitted]).toEqual([4, 6]); expect([P.lanes.report.peakConcurrency, C.lanes.report.peakConcurrency]).toEqual([3, 5]);
    // the existing answer store already saves the second call in both versions; a second cache could not save one
    for (const a of ARMS) for (const m of MODES) expect(pick(a, m, 'repeatCalls').every((x) => x === 0)).toBe(true); expect([P.settle.otherSession.calls, C.settle.otherSession.calls]).toEqual([0, 0]); expect(C.proof.moved.stale[0].files).toEqual(['src/cart.js']); expect(P.proof.moved.stale[0].files).toEqual(['src/cart.js']);
  });
  it('V5-03:335 the earlier record was made before the STOP correction, so the journey ran again on the corrected tree', () => {
    const inv = ev('slice').invalidated; expect(inv.record.commit).not.toBe(R.candidate.commit); expect(R.candidate.commit.startsWith(inv.correction)).toBe(true); expect(Date.parse(inv.record.finishedAt)).toBeLessThan(Date.parse(R.startedAt));
    for (const k of ['feature', 'typo', 'why-wrong', 'crash-release']) expect(C.intake.prompts[k].exit, k).toEqual([0]);
  });
  it('V5-03:342 a light read, a scoped code task and a design decision ran in one real session', () => {
    const t = V.three; expect(t.sessions[0].exit).toBe(0); const agents = t.sessions[0].tools.filter((x) => x.name === 'Agent'); expect(agents).toHaveLength(3); expect(agents.every((a) => !a.error)).toBe(true); expect(t.dispatch.map((d) => [d.tier, d.effort, d.files?.length ?? 0])).toEqual([['lite', 'medium', 0], ['code', 'medium', 1], ['smart', 'high', 0]]);
    expect(t.dispatch.map((d) => d.toolUseId)).toEqual(agents.map((a) => a.id)); expect(t.schedule).toMatchObject({ dispatches: 3, admitted: 3, denied: { total: 0 }, peakConcurrency: 3 });
  });
  it('V5-03:348 V5-03:371 V5-03:394 V5-03:417 V5-03:440 lanes, proof, authority, fallback and effect are claimed for the installed files of a checked version only', () => {
    installed('cand', R.candidate.version); installed('prev', R.comparator.version); expect(R.candidate.installedVersion).toBe(R.candidate.version); expect(R.candidate.sha256).not.toBe(R.comparator.sha256);
    expect([C.lanes.read.tier, C.lanes.code.tier, C.lanes.design.tier]).toEqual(['lite', 'code', 'smart']); expect([C.proof.failing.exit, C.proof.pass.exit, C.proof.reuse.exit, C.proof.recheck.exit]).toEqual([1, 0, 1, 0]);
    expect([C.authority.noProof.exit, C.authority.noGrant.exit, C.authority.granted.exit, C.authority.nextCandidate.exit, C.authority.stopGuard.exit]).toEqual([1, 1, 0, 1, 1]); expect(Object.values(C.authority.stopped).every(Boolean)).toBe(true); expect(Object.values(C.authority.resumed).some(Boolean)).toBe(false); expect(C.fallback.slow.accept.reason).toBe('unavailable');
  });
  it('V5-03:421 the same requests need fewer open choices, fewer refusals and no extra call', () => {
    const open = (a) => Object.values(I[a].intake.prompts).filter((p) => p.playbookReason === 'ambiguous-route').length; expect([open('prev'), open('cand')]).toEqual([3, 1]); const calls = (a) => Object.values(I[a].intake.prompts).reduce((n, p) => n + p.calls, 0); expect(calls('cand')).toBe(calls('prev'));
    expect([P.lanes.report.denied.total, C.lanes.report.denied.total]).toEqual([4, 2]); expect(C.longTask.close.verdict).toBe('closable'); expect(V.gateway.close.verdict).toBe('closable');
  });
});
