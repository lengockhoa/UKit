// C85 TASK-C85-018 (BL-018 / SPEC FR-006): fix-loop escalation to a deeper
// lane. Same-symptom detection joins on routeFingerprint via
// historySignals.fixLoopCount — never session-wide counters (GAP M12). At
// debugLoopThreshold the route deepens: laneDeepening/verificationDepth
// question → deeper debug + verify lane; live-symptom loops hand off toward
// runtime-forensics (file absent → playbookLoad 'missing'); endpoint down →
// deterministic fallback recorded as fallback:tier-bump; a deeper lane that
// still fails → BLOCKED with a named blocker, never another same-lane retry.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CANONICAL_MODULE = '../../src/index/fixLoopEscalation.js';
const MIRROR_MODULE = '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
const ROUTE_TASK_MODULE = '../../template_project/.claude/ukit/index/route-task.mjs';

const loadCanonical = () => import(CANONICAL_MODULE);
const loadMirror = () => import(MIRROR_MODULE);
const loadRouteTask = () => import(ROUTE_TASK_MODULE);

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fixloop-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fixloop-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeProjectFile(relativePath, contents) {
  const absolutePath = path.join(workRoot, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

// Transcript tail fixture: n prior route markers on the same fingerprint,
// each carrying a failure-valued outcome → fixLoopCount = n.
async function writeLoopingTranscript({ fingerprint, failedAttempts, outcome = 'FAILED' }) {
  const lines = [];
  for (let i = 0; i < failedAttempts; i += 1) {
    lines.push(JSON.stringify({
      type: 'assistant',
      ukit: { routeFingerprint: fingerprint, outcome },
    }));
  }
  const transcriptPath = path.join(workRoot, 'transcript.jsonl');
  await fs.writeFile(transcriptPath, lines.join('\n') + '\n', 'utf8');
  return transcriptPath;
}

const DEFAULTS_ON = {
  routing: { escalation: { stage: 'default' } },
  decisionPlane: { enabled: true, stage: 'default', timeoutMs: 500 },
};

function loopSummary({ fixLoopCount = 2, executionMode = 'local-fix', extra = {} } = {}) {
  return {
    executionMode,
    historySignals: {
      priorAttemptCount: fixLoopCount,
      fixLoopCount,
      sameSymptomReask: true,
      correctionEvents: 0,
      degraded: false,
    },
    ...extra,
  };
}

describe('applyFixLoopEscalation — lane deepening', () => {
  it('case 7 (regression): repeat loop now escalates into a deeper lane instead of a third blind retry', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    const routeSummary = loopSummary({ fixLoopCount: 2, executionMode: 'local-fix' });
    const receipts = [];

    const result = await applyFixLoopEscalation({
      routeSummary,
      config: DEFAULTS_ON,
      appendReceipt: (receipt) => receipts.push(receipt),
    });

    expect(result.action).toBe('escalate');
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalateReason).toContain('fixLoopCount=2');
    expect(routeSummary.escalatedVerificationDepth).toBeTruthy();
    expect(receipts).toHaveLength(1);
    expect(receipts[0].decisionKeys).toContain('lane.deepening.v1');
    expect(receipts[0].decisionKeys).toContain('verification.depth.v1');
  });

  it('model laneDeepening answer wins when it differs from the current lane', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    const routeSummary = loopSummary({ fixLoopCount: 3, executionMode: 'local-fix' });
    const asked = [];

    await applyFixLoopEscalation({
      routeSummary,
      config: DEFAULTS_ON,
      ask: async ({ batch }) => {
        asked.push(batch);
        return {
          status: 'accepted',
          answers: [
            { decisionKey: 'lane.deepening.v1', value: 'map-impact', validationStatus: 'valid' },
            { decisionKey: 'verification.depth.v1', value: 'review-round', validationStatus: 'valid' },
          ],
        };
      },
    });

    expect(routeSummary.escalatedLane).toBe('map-impact');
    expect(routeSummary.escalatedVerificationDepth).toBe('review-round');
    // The batch carries the BL-017 family questions + bounded history counters.
    expect(asked).toHaveLength(1);
    const keys = asked[0].questions.map((q) => q.decisionKey);
    expect(keys).toEqual(['lane.deepening.v1', 'verification.depth.v1']);
    expect(asked[0].statePacket.history.fixLoopCount).toBe(3);
  });

  it('case 2: live-symptom loop hands off toward the runtime-forensics row — playbookLoad missing degrade, lane still deepens', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    const routeSummary = loopSummary({ fixLoopCount: 2, executionMode: 'local-fix' });

    const result = await applyFixLoopEscalation({
      routeSummary,
      routingContext: { promptText: 'the session hangs intermittently, no repro' },
      config: DEFAULTS_ON,
      // runtime-forensics.md does not ship this cycle (BL-023 owns the file).
      runtimeForensicsPresent: false,
    });

    expect(result.action).toBe('escalate');
    expect(routeSummary.playbookId).toBe('runtime-forensics');
    expect(routeSummary.workGroup).toBe('runtime-forensics');
    expect(routeSummary.playbookLoad).toBe('missing');
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalateReason).toContain('runtime-forensics');
  });

  it('natural runtime-forensics resolution also stamps playbookId + missing degrade on escalation', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    const routeSummary = loopSummary({
      fixLoopCount: 2,
      executionMode: 'find-cause',
      extra: { workGroup: 'runtime-forensics', playbookId: null, playbookLoad: 'missing' },
    });

    await applyFixLoopEscalation({
      routeSummary,
      config: DEFAULTS_ON,
      runtimeForensicsPresent: false,
    });

    expect(routeSummary.playbookId).toBe('runtime-forensics');
    expect(routeSummary.playbookLoad).toBe('missing');
    // find-cause is already a deep lane — it widens deterministically.
    expect(routeSummary.escalatedLane).toBe('map-impact');
  });

  it('case 4 (endpoint down): adapter unavailable → deterministic deeper lane + fallback:tier-bump recorded', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    const routeSummary = loopSummary({ fixLoopCount: 2, executionMode: 'local-fix' });
    const receipts = [];

    const result = await applyFixLoopEscalation({
      routeSummary,
      config: DEFAULTS_ON,
      ask: async () => ({ status: 'unavailable', fallbackCode: 'timeout', answers: [] }),
      appendReceipt: (receipt) => receipts.push(receipt),
    });

    expect(result.action).toBe('escalate');
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalateReason).toContain('fallback:tier-bump');
    expect(receipts).toHaveLength(1);
    expect(receipts[0].kind).toBe('fallback');
    expect(receipts[0].fallbackCode).toBe('timeout');
  });

  it('case 6 (exhaustion): deeper lane already escalated and still failing → BLOCKED + named blocker, never another same-lane retry', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    // The escalated lane was find-cause — and it STILL fails on the same
    // fingerprint, so the route re-resolves find-cause (escalatedLane is
    // recorded, never promoted into executionMode: priorLane === currentLane
    // IS the spent-escalation signal).
    const routeSummary = loopSummary({ fixLoopCount: 3, executionMode: 'find-cause' });
    const previousRouteSummary = {
      ...loopSummary({ fixLoopCount: 2, executionMode: 'find-cause' }),
      escalatedLane: 'find-cause',
      escalateReason: 'fix-loop: fixLoopCount=2 threshold=2',
    };
    const receipts = [];
    const askCalled = [];

    const result = await applyFixLoopEscalation({
      routeSummary,
      previousRouteSummary,
      config: DEFAULTS_ON,
      ask: async (args) => { askCalled.push(args); return { status: 'accepted', answers: [] }; },
      appendReceipt: (receipt) => receipts.push(receipt),
    });

    expect(result.action).toBe('blocked');
    expect(routeSummary.escalatedLane).toBe('blocked');
    expect(routeSummary.escalateReason).toContain('fix-loop-exhausted');
    expect(routeSummary.escalateReason).toContain('blocker=');
    expect(routeSummary.escalateReason).toContain('fixLoopCount=3');
    // Exhaustion is terminal — no decision-plane round is even asked.
    expect(askCalled).toHaveLength(0);
    expect(receipts[0].outcomeClass).toBe('blocked');
  });
});

describe('applyFixLoopEscalation — fingerprint join boundary', () => {
  it('case 3 (different fingerprints): failures on other fingerprints never trip the threshold', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    // Session-wide failure noise joined to OTHER fingerprints — the extractor
    // reports fixLoopCount 0 for this route's fingerprint.
    const routeSummary = loopSummary({
      fixLoopCount: 0,
      executionMode: 'local-fix',
      extra: {
        historySignals: {
          priorAttemptCount: 9, // unrelated fingerprints re-asked all session
          fixLoopCount: 0,    // this routeFingerprint: zero failed rounds
          sameSymptomReask: false,
          correctionEvents: 4,
          degraded: false,
        },
      },
    });
    const result = await applyFixLoopEscalation({ routeSummary, config: DEFAULTS_ON });
    expect(result.action).toBe('clear');
    expect(routeSummary.escalatedLane).toBeUndefined();
    expect(routeSummary.escalateReason).toBeUndefined();
  });

  it('case 5 (boundary): threshold-1 stays clean, threshold and beyond escalate', async () => {
    const { applyFixLoopEscalation } = await loadCanonical();
    for (const [count, escalates] of [[1, false], [2, true], [3, true]]) {
      const routeSummary = loopSummary({ fixLoopCount: count, executionMode: 'local-fix' });
      const result = await applyFixLoopEscalation({ routeSummary, config: DEFAULTS_ON });
      expect(result.action === 'escalate').toBe(escalates);
      expect(routeSummary.escalatedLane === 'find-cause').toBe(escalates);
    }
  });
});

describe('fix-loop escalation — twin parity (case 8)', () => {
  it('canonical ↔ mirror: identical exports, identical escalation on the same input', async () => {
    const canonical = await loadCanonical();
    const mirror = await loadMirror();

    for (const name of [
      'FIX_LOOP_LANE_CANDIDATES',
      'FIX_LOOP_LANE_DEEPENING',
      'FIX_LOOP_ESCALATION_QUESTIONS',
      'resolveFixLoopEscalationConfig',
      'isFixLoopEscalationDue',
      'deterministicEscalatedLane',
      'isLiveSymptomRoute',
      'resolveEscalationVerificationDepth',
      'buildFixLoopStatePacket',
      'applyFixLoopEscalation',
    ]) {
      expect(typeof mirror[name] !== 'undefined', `mirror export ${name}`).toBe(true);
    }
    expect(mirror.FIX_LOOP_LANE_CANDIDATES).toEqual(canonical.FIX_LOOP_LANE_CANDIDATES);
    expect(mirror.FIX_LOOP_LANE_DEEPENING).toEqual(canonical.FIX_LOOP_LANE_DEEPENING);
    expect(mirror.FIX_LOOP_ESCALATION_QUESTIONS).toEqual(canonical.FIX_LOOP_ESCALATION_QUESTIONS);

    const canonicalSummary = loopSummary({ fixLoopCount: 2, executionMode: 'local-fix' });
    const mirrorSummary = loopSummary({ fixLoopCount: 2, executionMode: 'local-fix' });
    const canonicalResult = await canonical.applyFixLoopEscalation({
      routeSummary: canonicalSummary,
      config: DEFAULTS_ON,
      now: () => 1700000000000,
    });
    const mirrorResult = await mirror.applyFixLoopEscalation({
      routeSummary: mirrorSummary,
      config: DEFAULTS_ON,
      now: () => 1700000000000,
    });
    expect(mirrorResult.action).toBe(canonicalResult.action);
    expect(mirrorSummary.escalatedLane).toBe(canonicalSummary.escalatedLane);
    expect(mirrorSummary.escalateReason).toBe(canonicalSummary.escalateReason);
    expect(mirrorSummary.escalatedVerificationDepth)
      .toBe(canonicalSummary.escalatedVerificationDepth);
  });
});

describe('routeTask — fix-loop escalation end to end', () => {
  it('case 1/7: two same-fingerprint failures → escalatedLane + laneDeepening receipt on the route record', async () => {
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({
        routing: { escalation: { stage: 'default' } },
        decisionPlane: { enabled: true, stage: 'off' },
      }),
    );
    const fingerprint = 'routefp-test-loop-1';
    const transcriptPath = await writeLoopingTranscript({ fingerprint, failedAttempts: 2 });
    const { routeTask } = await loadRouteTask();

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'fix the save button',
        targetFile: 'src/save.js',
        adapter: 'claude',
        commandNamespace: '.claude',
        transcriptPath,
        routeFingerprint: fingerprint,
      },
      { deadlineMs: 20_000 },
    );

    const summary = result.routeSummary;
    expect(summary.historySignals.fixLoopCount).toBe(2);
    expect(summary.escalatedLane).toBeTruthy();
    expect(summary.escalatedLane).not.toBe(summary.executionMode);
    expect(summary.escalateReason).toContain('fix-loop');
    expect(summary.escalatedVerificationDepth).toBeTruthy();
  });

  it('case 3 (route-level): different fingerprints do not trip — no escalatedLane', async () => {
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({
        routing: { escalation: { stage: 'default' } },
        decisionPlane: { enabled: true, stage: 'off' },
      }),
    );
    // Failures exist in the session but joined to OTHER fingerprints.
    const transcriptPath = await writeLoopingTranscript({
      fingerprint: 'routefp-OTHER-task',
      failedAttempts: 5,
    });
    const { routeTask } = await loadRouteTask();

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'fix the save button',
        targetFile: 'src/save.js',
        adapter: 'claude',
        commandNamespace: '.claude',
        transcriptPath,
        routeFingerprint: 'routefp-this-route',
      },
      { deadlineMs: 20_000 },
    );

    expect(result.routeSummary.historySignals.fixLoopCount).toBe(0);
    expect(result.routeSummary.escalatedLane).toBeUndefined();
  });

  it('no transcript → byte-identical route: no escalation fields at all', async () => {
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { escalation: { stage: 'default' } } }),
    );
    const { routeTask } = await loadRouteTask();
    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'fix the save button',
        targetFile: 'src/save.js',
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );
    expect(result.routeSummary.escalatedLane).toBeUndefined();
    expect(result.routeSummary.escalateReason).toBeUndefined();
  });
});
