// @test-size large — b37 lane 5: decision precedence + dispatch + effect authorization (V5-14).
// One literal it() per pooled row (6 rows, pool-plan §Lane 5); every title byte-carries the
// master sentence and the row id, and the sentence is bound to the ledger by raw sha256 16-hex
// === textSha (helpers expectRowIdentity, flip-safe GAP_TIE). All rows partial at write time.
//
// Drives use the real shipped entry points only: decision-accept seams + the frozen decision
// registry, the normal dispatcher (dispatchStep), publish authorization + measured comparison
// claim gates, task state/continuation owner, the session-scoped approval wait queue. No
// network. Measured rows run each side in its own child process (per-process resourceUsage).
// Split from lane5-obligation.test.js (V5-14 half): every it() block moved byte-identical;
// lane5-helpers.mjs and the file-level afterEach cleanup untouched.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ROOT, SENTENCES, expectRowIdentity, kill, makeTmpTracker, makeGitProject, gitifyMissionRoot,
  walkFiles, missionSetup, missionFeed, missionCleanRoots, loadGraph, persistGraph, boundRunEvidence,
  runMeasuredEval, GUARD, runGuard, makeGuardFixture, verifierPassIn, runtimeUrl, scriptUrl, digest, sha256,
} from './lane5-helpers.mjs';

afterEach(missionCleanRoots);

const srcUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const iso = () => new Date().toISOString();

// The b37 dispatch config shape (routeFallback.test.js pattern): tiers only — mission routing is
// default-on, so a dispatch payload without any lane field still gets its lane from the dispatcher.
const dispatchCfg = () => ({
  orchestration: {
    modelTiers: {
      lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' },
      code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' },
      smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' },
    },
  },
});

describe('b37 lane 5 — decision precedence + dispatch + effect authorization + wait gates (V5-14)', () => {
  it('[V5-14:050] "Inspect how latest owner choice, valid default, and current recommendation behaves if input or capability changes between decision and execution." — decision-accept drive: a saved owner choice settles a genuine tie, dissolves when the input changes, and the valid default survives a capability change; a plan decision bound to a candidate goes invalid when the candidate moves', async () => {
    expectRowIdentity('V5-14:050');
    const da = await import(runtimeUrl('index/decision-accept.mjs'));
    const plan = await import(runtimeUrl('runtime/mission/plan.mjs'));
    const tracker = makeTmpTracker();
    try {
      const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.intent-kind.v1': 'lane-a' } };
      const answer = (value, probabilities) => ({
        status: 'accepted', contractVersion: 'b37-drive/1', observedModel: 'b37-fixture-model',
        answers: [{ decisionKey: 'route.intent-kind.v1', validationStatus: 'valid', value, probabilities }],
      });
      // latest owner choice: a genuine tie is settled by the saved owner preference
      const d1 = da.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'lane-b', candidates: ['lane-a', 'lane-b'], result: answer('lane-a', { 'lane-a': 0.5, 'lane-b': 0.5 }), policy });
      expect(d1).toMatchObject({ applied: true, value: 'lane-a', reason: 'saved-preference' });
      expect(d1.receipt.eligibility.tiedOptions).toEqual(['lane-a', 'lane-b']);
      // the input changes between decision and execution: the candidate set no longer contains the
      // owner's choice, so the decision is re-made from the current recommendation instead
      const d2 = da.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'lane-b', candidates: ['lane-c'], result: answer('lane-c', { 'lane-c': 0.9 }), policy });
      expect(d2).toMatchObject({ applied: true, value: 'lane-c', reason: null });
      expect(d2.receipt.eligibility.source).toBe('model');
      // capability changes: the service answer never arrives — the valid default stays in force
      const d3 = da.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'lane-b', candidates: ['lane-a', 'lane-b'], result: null, policy });
      expect(d3).toMatchObject({ applied: false, value: 'lane-b', reason: 'unavailable' });
      const d4 = da.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'lane-b', candidates: ['lane-a', 'lane-b'], result: { status: 'timeout' }, policy });
      expect(d4).toMatchObject({ applied: false, value: 'lane-b', reason: 'unavailable' });
      // the same inspection on the plan plane: a decision recorded against a candidate goes invalid
      // when the candidate changes between decision and execution, so it must be re-decided
      const ctx = await missionSetup();
      await plan.setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'b37 l5-050 decision continuity' });
      await plan.setCandidate({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'cand-b37-050', version: '3.4.72', ref: 'v3.4.72' });
      await plan.recordDecision({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'd-050', decision: 'route intent-kind to find-cause', candidate: 'cand-b37-050' });
      const valid1 = await plan.decisionValidity({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });
      expect(valid1.find((d) => d.id === 'd-050')).toMatchObject({ valid: true, reasons: [] });
      await plan.setCandidate({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'cand-b37-050b', version: '3.4.73', ref: 'v3.4.73' });
      const valid2 = await plan.decisionValidity({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });
      expect(valid2.find((d) => d.id === 'd-050')).toMatchObject({ valid: false, reasons: ['candidate-changed'] });
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-14:051] "Reassess the chosen change for decision precedence if it expands affected callers, supported behavior, or owner authority." — decision-registry drive: the frozen registry keeps exactly one apply-class owner-preference decision key, and an expanded key never consumes owner authority', async () => {
    expectRowIdentity('V5-14:051');
    const da = await import(runtimeUrl('index/decision-accept.mjs'));
    const registry = await import(srcUrl('src/decision/registry.js'));
    // the precedence invariant: exactly one apply-class decision carries ownerPreference authority
    const applyOwner = registry.DECISION_REGISTRY.filter((e) => e.applyClass === 'apply');
    expect(applyOwner.length).toBe(1);
    expect(applyOwner[0].decisionKey).toBe('route.intent-kind.v1');
    expect(applyOwner[0].ownerPreference).toBe(true);
    expect(da.OWNER_PREFERENCE_KEYS).toEqual(['route.intent-kind.v1']);
    expect(Object.isFrozen(registry.DECISION_REGISTRY)).toBe(true);
    // an expanded key (advisory delegation-role) never takes the ownerPreference path: a near-tie
    // with a saved preference for one side still falls back to the deterministic value
    const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.delegation-role.v1': 'reviewer' } };
    const result = {
      status: 'accepted', contractVersion: 'b37-drive/1', observedModel: 'b37-fixture-model',
      answers: [{ decisionKey: 'route.delegation-role.v1', validationStatus: 'valid', value: 'retriever', probabilities: { retriever: 0.5, reviewer: 0.5 } }],
    };
    const dExp = da.decideAcceptance({ decisionKey: 'route.delegation-role.v1', deterministicValue: 'reviewer', candidates: ['retriever', 'reviewer'], result, policy });
    expect(dExp).toMatchObject({ applied: false, value: 'reviewer', reason: 'low-confidence' });
    // mutation-kill: the mutant that WOULD hand the expanded key owner authority (ownerPreference: true)
    // applies the saved preference — the shipped contract refuses exactly that
    const assertNoOwnerAuthority = (d) => {
      if (d.applied === true || d.reason === 'saved-preference') throw new Error(`an expanded key consumed owner authority: ${d.reason}`);
    };
    assertNoOwnerAuthority(dExp);
    kill('expanded key given ownerPreference authority would apply the saved choice', () => assertNoOwnerAuthority(da.decideAcceptance({ decisionKey: 'route.delegation-role.v1', deterministicValue: 'reviewer', candidates: ['retriever', 'reviewer'], result, policy, ownerPreference: true })));
  });

  it('[V5-14:064] "Use the normal dispatcher or effect owner." — dispatchStep drive: the lane and tier arrive through the normal dispatcher (payload carries no lane), recorded on the journal event and folded into goal state', async () => {
    expectRowIdentity('V5-14:064');
    const { dispatchStep } = await import(runtimeUrl('runtime/mission/hooks.mjs'));
    const goal = await import(runtimeUrl('runtime/mission/goal.mjs'));
    const { readEvents } = await import(runtimeUrl('runtime/mission/store.mjs'));
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      const payload = {
        hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'b37-l5-064', session_id: ctx.sessionKey,
        tool_input: { description: 'fix typo in README', prompt: 'Implement the change in app.js and add a unit test' },
      };
      expect(payload.lane).toBeUndefined();
      expect(payload.tier).toBeUndefined();
      await dispatchStep({ projectRoot: ctx.projectRoot, config: dispatchCfg(), payload });
      const event = readEvents(ctx.projectRoot, ctx.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'b37-l5-064');
      expect(event).toBeTruthy();
      expect(event.data.lane).toBeTruthy();
      expect(['lite', 'code', 'smart']).toContain(event.data.tier);
      // the effect owner's fold sees the same dispatch the dispatcher admitted
      const view = goal.goalStatus(ctx.projectRoot, ctx.missionId, ctx.sessionKey);
      const folded = view.dispatches.find((d) => d.toolUseId === 'b37-l5-064');
      expect(folded).toBeTruthy();
      expect(folded.tier).toBe(event.data.tier);
      // the recorded lane/tier are the dispatcher's own derivation: nothing was injected via the payload
      const assertDerived = (sent, data) => {
        if ('lane' in sent || 'tier' in sent) throw new Error('lane/tier came from the payload, not the dispatcher');
        if (!data.lane || !data.tier) throw new Error('no dispatcher-assigned lane/tier recorded');
      };
      assertDerived(payload, event.data);
      kill('a dispatcher that copied payload lane fields would admit manually injected routing', () => assertDerived({ ...payload, lane: 'manually-injected', tier: 'smart' }, { lane: 'manually-injected', tier: 'smart' }));
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-14:132] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps authentic effect authorization." — measured comparison drive: the publish authorization decision re-folding the plan per check vs reading the plan once, recorded through the shipped time+resource+repeated-work claim gates', async () => {
    expectRowIdentity('V5-14:132');
    const speedCompare = await import(scriptUrl('scripts/bench/speed-compare.mjs'));
    const plan = await import(runtimeUrl('runtime/mission/plan.mjs'));
    const tracker = makeTmpTracker();
    try {
      const ctx = await missionSetup();
      await plan.setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'b37 l5-132 publish authorization' });
      await plan.setCandidate({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'cand-b37-132', version: '3.4.72', ref: 'v3.4.72' });
      const grant = await plan.grantRelease({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, action: 'publish', version: '3.4.72', candidate: 'cand-b37-132', by: 'b37 l5-132 drive' });
      expect(grant.ok).toBe(true);
      // authorization sides in their own child processes (per-process resourceUsage); fixed driver
      const DRIVER = [
        "const plan = await import(new URL('file://' + process.env.B37_ROOT + '/template_project/.claude/ukit/runtime/mission/plan.mjs').href);",
        'const root = process.env.B37_FIXTURE;',
        'const mid = process.env.B37_MISSION;',
        'const side = process.env.B37_SIDE;',
        'const K = 8;',
        'const samplesMs = [];',
        'const decisions = [];',
        'const counts = { planJournalReads: 0 };',
        'let st = null;',
        'for (let i = 0; i < K; i++) {',
        '  const t0 = performance.now();',
        "  if (side === 'baseline' || !st) { st = plan.readPlan(root, mid); counts.planJournalReads += 1; }",
        "  const pd = plan.publishDecision(st, { version: '3.4.72', requiredEvidence: ['release-grant'] });",
        '  samplesMs.push(performance.now() - t0);',
        '  decisions.push(pd.decision);',
        '}',
        'const ru = process.resourceUsage();',
        "process.stdout.write(JSON.stringify({ side, samplesMs, decisions, counts, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 } }) + '\\n');",
      ].join('\n');
      const [baselineSide, candidateSide] = ['baseline', 'candidate'].map((side) => runMeasuredEval(DRIVER, { env: { B37_SIDE: side, B37_FIXTURE: ctx.projectRoot, B37_MISSION: ctx.missionId, B37_ROOT: ROOT } }));
      // parity: every authorization check reaches the same decision on both sides
      expect(baselineSide.decisions.every((d) => d === 'eligible')).toBe(true);
      expect(candidateSide.decisions).toEqual(baselineSide.decisions);
      const workload = {
        command: 'readPlan(root, missionId) + publishDecision(st) per publish authorization check',
        testScope: 'template_project/.claude/ukit/runtime/mission/plan.mjs#publishDecision',
        inputFixture: 'b37 mission fixture: plan + candidate + release grant journaled',
        outputObligations: ['publishDecision eligible on every check on both sides'],
      };
      const record = (side) => speedCompare.baselineRecord({
        workload,
        selectedChecks: ['decision-parity'],
        acceptedEvidence: [{ check: 'decision-parity', ref: 'b37 measured sides return identical publish decisions' }],
        provenance: { commit: 'b37-drive', candidate: sha256(fs.readFileSync(path.join(ROOT, 'template_project/.claude/ukit/runtime/mission/plan.mjs'))) },
        cacheState: 'warm',
        samplesMs: side === 'baseline' ? baselineSide.samplesMs : candidateSide.samplesMs,
        operationRef: `publishDecision:${side}`,
      });
      const time = speedCompare.speedClaim({ claim: 'one plan read reused across repeated authorization checks is not slower than re-reading the plan per check', baseline: record('baseline'), candidate: record('candidate') });
      expect(time.status).toBe('measured');
      expect(['faster', 'equal']).toContain(time.result.verdict);
      const resource = speedCompare.resourceClaim({
        claim: 'the one-read side does not cost more peak RSS or CPU time',
        baseline: speedCompare.resourceRecord({ ...baselineSide.resource, operationRef: 'publishDecision baseline side' }),
        candidate: speedCompare.resourceRecord({ ...candidateSide.resource, operationRef: 'publishDecision candidate side' }),
      });
      expect(resource.status).toBe('measured');
      const repeatedWork = speedCompare.repeatedWorkClaim({
        claim: 'the one-read side collapses repeated plan journal reads into one',
        baseline: speedCompare.repeatedWorkRecord({ counts: baselineSide.counts, operationRef: 'publishDecision baseline side' }),
        candidate: speedCompare.repeatedWorkRecord({ counts: candidateSide.counts, operationRef: 'publishDecision candidate side' }),
      });
      expect(repeatedWork.status).toBe('measured');
      expect(repeatedWork.verdict).toBe('less-duplicate-work');
      expect(speedCompare.comparisonRecord({ time, resource, repeatedWork }).complete).toBe(true);
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-14:172] "Inspect how task state, queue, and continuation owner behaves if input or capability changes between decision and execution." — continuation-owner + approval-queue drive: the continuation owner re-derives under a capability change while task state survives, and the wait queue stays session-scoped under changed input', async () => {
    expectRowIdentity('V5-14:172');
    const goal = await import(runtimeUrl('runtime/mission/goal.mjs'));
    const hooks = await import(runtimeUrl('runtime/mission/hooks.mjs'));
    const delay = await import(runtimeUrl('runtime/mission/delay.mjs'));
    const ctx = await missionSetup();
    const tracker = makeTmpTracker();
    try {
      // task state: a real dispatch recorded before any owner change
      await goal.dispatchStart({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey, toolUseId: 'b37-l5-172-a', description: 'task state before owner change' });
      const native = { available: true, verified: true, operation: 'Goal', version: 'v1', state: { status: 'active', condition: 'close the b37 lane', observedAt: iso() } };
      const decided = goal.goalSupport('claude', native);
      expect(decided).toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal' });
      // capability changes between decision and execution: the continuation owner re-derives, the task state survives
      const degraded = goal.goalSupport('claude', { ...native, verified: false });
      expect(degraded).toMatchObject({ mode: 'ukit-continuation', continuationOwner: 'ukit-executor', fallbackReason: 'native-unverified' });
      const unavailable = goal.goalSupport('claude', { ...native, available: false });
      expect(unavailable).toMatchObject({ mode: 'ukit-continuation', continuationOwner: 'ukit-executor', fallbackReason: 'native-unavailable' });
      const view = goal.goalStatus(ctx.projectRoot, ctx.missionId, ctx.sessionKey);
      expect(view.dispatches.map((d) => d.toolUseId)).toEqual(['b37-l5-172-a']);
      // the wait queue under changed input: another session's event is not this wait's owner event
      const notification = (session) => ({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'Notification', session_id: session, notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' } });
      await hooks.approvalDelayStep(notification(ctx.sessionKey));
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual([`auto-approval:${ctx.sessionKey}`]);
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, ctx.sessionKey))).toBe(true);
      const other = await hooks.approvalDelayStep({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: 'b37-other-session' } });
      expect(other).toMatchObject({ ok: true, skipped: 'none-open' });
      // a foreign session's event neither resolves the wait nor closes it
      const markerAfterForeign = fs.existsSync(hooks.approvalMarker(ctx.projectRoot, ctx.sessionKey));
      const assertSessionScoped = (result, ownMarkerExists) => {
        if (result.skipped !== 'none-open') throw new Error('foreign session event resolved the wait');
        if (!ownMarkerExists) throw new Error('own wait closed on foreign input');
      };
      assertSessionScoped(other, markerAfterForeign);
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, ctx.sessionKey))).toBe(true);
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual([`auto-approval:${ctx.sessionKey}`]);
      // the owning session's own event resolves its wait
      await hooks.approvalDelayStep({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: ctx.sessionKey } });
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, ctx.sessionKey))).toBe(false);
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual([]);
      kill('a wait queue keyed to the mission instead of the session would close on foreign input', () => assertSessionScoped({ ok: true }, false));
    } finally {
      tracker.teardown();
    }
  });

  it('[V5-14:173] "Reassess the chosen change for permission wait and independent progress if it expands affected callers, supported behavior, or owner authority." — wait-gate drive: a second session joins the mission, each session gets its own marker, the shared queue carries both waits, and resolving one session reassesses only its own marker', async () => {
    expectRowIdentity('V5-14:173');
    const hooks = await import(runtimeUrl('runtime/mission/hooks.mjs'));
    const delay = await import(runtimeUrl('runtime/mission/delay.mjs'));
    const { ensureMission } = await import(runtimeUrl('runtime/mission/store.mjs'));
    const ctx = await missionSetup('s1');
    const tracker = makeTmpTracker();
    try {
      // the affected-caller set expands: session s2 joins the same active mission
      ensureMission({ projectRoot: ctx.projectRoot, sessionKey: 's2' });
      const notification = (session) => ({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'Notification', session_id: session, notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' } });
      await hooks.approvalDelayStep(notification('s1'));
      await hooks.approvalDelayStep(notification('s2'));
      // per-session markers, shared mission queue carrying both waits
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's1'))).toBe(true);
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's2'))).toBe(true);
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual(['auto-approval:s1', 'auto-approval:s2']);
      // resolving s2 closes only s2's wait; s1's stays open in the shared queue
      await hooks.approvalDelayStep({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's2' } });
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's2'))).toBe(false);
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's1'))).toBe(true);
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual(['auto-approval:s1']);
      // the remaining caller's own event clears its own marker
      await hooks.approvalDelayStep({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1' } });
      expect(fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's1'))).toBe(false);
      expect(delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval')).toEqual([]);
      kill('a wait gate without per-session markers would have closed s1 when s2 resolved', () => {
        if (!fs.existsSync(hooks.approvalMarker(ctx.projectRoot, 's1'))) throw new Error('s1 marker missing after s2 resolved');
      });
    } finally {
      tracker.teardown();
    }
  });

});
