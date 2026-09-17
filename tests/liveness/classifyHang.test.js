import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  classifyHang,
  HANG_CLASSES,
  UNKNOWN_CLASS,
  EVIDENCE_KINDS,
  C19_LANE_MAP,
} from '../../src/diagnostics/classifyHang.js';

// TASK-032 — evidence-only hang classifier (C19 final-wave gate).
//
// The classifier turns an evidence bundle into ONE of the declared stall classes, or
// `unknown` when the evidence cannot support any of them. Two contracts are load
// bearing and are asserted directly rather than through prose:
//   * the `upstream` row: stream idle with NO hook active classifies
//     `gateway-stream-idle` and never blames a UKit hook;
//   * `unknown` when evidence is insufficient — a deadline that already reaped its
//     tree is NOT a process-tree leak, and a non-zero hook exit is a verdict, not a hang.
//
// The classifier is clock-free by design: every rule is a pure function of the bundle,
// so identical evidence always yields identical output (no Date.now() anywhere in it).

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const SHAPE_KEYS = ['class', 'confidence', 'evidenceIds', 'recommendedNextCheck'];

function expectShape(result) {
  expect(Object.keys(result).sort()).toEqual([...SHAPE_KEYS].sort());
  expect(
    HANG_CLASSES.includes(result.class) || result.class === UNKNOWN_CLASS,
    `class must be a declared lane or ${UNKNOWN_CLASS}, got ${result.class}`,
  ).toBe(true);
  expect(Array.isArray(result.evidenceIds)).toBe(true);
  for (const id of result.evidenceIds) {
    expect(typeof id, `evidence id must be a string, got ${JSON.stringify(id)}`).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  }
  expect(typeof result.recommendedNextCheck).toBe('string');
  expect(result.recommendedNextCheck.length).toBeGreaterThan(0);
  expect(typeof result.confidence).toBe('string');
}

describe('classifyHang contract (TASK-032)', () => {
  it('exports the classifier interface and declares every stall lane', () => {
    expect(typeof classifyHang).toBe('function');
    expect(Array.isArray(HANG_CLASSES)).toBe(true);
    for (const lane of [
      'hook-overrun',
      'process-tree-leak',
      'index-deadline',
      'lock-contention',
      'context-capacity',
      'gateway-stream-idle',
    ]) {
      expect(HANG_CLASSES, `missing stall lane ${lane}`).toContain(lane);
    }
    // The upstream lane is distinct from the unknown fallback — a caller can tell
    // "proven upstream stall" from "not enough evidence".
    expect(UNKNOWN_CLASS).toBe('unknown');
    expect(HANG_CLASSES).not.toContain(UNKNOWN_CLASS);
    expect(EVIDENCE_KINDS).toContain('stream-idle');
  });

  it('returns exactly the four contract fields for every lane', () => {
    for (const lane of HANG_CLASSES) {
      const result = classifyHang(fixtureForClass(lane));
      expect(result.class, `fixture for ${lane} must classify ${lane}`).toBe(lane);
      expectShape(result);
    }
  });

  it('is deterministic: identical evidence yields byte-identical output', () => {
    const bundle = {
      hookTelemetry: [{ hook: 'task-watchdog.sh', outcome: 'timeout', elapsedMs: 4100, deadlineMs: 4000 }],
      stream: { idleMs: 900_000, idleTimeoutMs: 120_000 },
    };
    expect(classifyHang(bundle)).toEqual(classifyHang(bundle));
  });
});

// ─── upstream row ───────────────────────────────────────────────────────────

describe('classifyHang upstream lane (TASK-032 §Test Cases row: upstream)', () => {
  it('no hook active + stream idle → gateway-stream-idle, never a UKit hook', () => {
    const result = classifyHang({
      stream: { idleMs: 300_000, idleTimeoutMs: 120_000, bytesSinceLastEvent: 0 },
    });

    expect(result.class).toBe('gateway-stream-idle');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toContain('stream-idle');
    // The whole point of the lane: with no hook evidence, no hook may be blamed.
    expect(result.evidenceIds.filter((id) => id.startsWith('hook'))).toEqual([]);
    expect(result.recommendedNextCheck).toMatch(/idle/i);
  });

  it('stream idle BELOW the negotiated timeout is not yet a stall', () => {
    const result = classifyHang({
      stream: { idleMs: 5_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });

  it('a hook that was active during the idle window is never classified upstream', () => {
    const result = classifyHang({
      hookActive: { hook: 'context-window-guard.sh', activeMs: 900 },
      stream: { idleMs: 300_000, idleTimeoutMs: 120_000 },
    });

    expect(result.class).not.toBe('gateway-stream-idle');
    // It considered the conflicting evidence and refused to guess.
    expect(result.class).toBe(UNKNOWN_CLASS);
    expect(result.evidenceIds).toContain('hook-active');
  });

  it('a hook failure outranks an idle stream instead of blaming the gateway', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'hook-chain-runner', outcome: 'timeout', elapsedMs: 4100, deadlineMs: 4000 }],
      stream: { idleMs: 300_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).toBe('hook-overrun');
  });
});

// ─── hook lane ──────────────────────────────────────────────────────────────

describe('classifyHang hook lane (TASK-032 §Test Cases: hook/process-tree)', () => {
  it('a killed hook row citing its budget classifies hook-overrun with the row evidence id', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'vision-router.sh', outcome: 'timeout', elapsedMs: 6_100, deadlineMs: 3_000 }],
    });

    expect(result.class).toBe('hook-overrun');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toEqual(['hook-telemetry[0]']);
    expect(result.recommendedNextCheck).toMatch(/hook/i);
  });

  it('output overflow is a hook-lane finding, not a timeout misreport', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'hook-chain-runner', outcome: 'output-overflow', elapsedMs: 18 }],
    });
    expect(result.class).toBe('hook-overrun');
  });

  it('a non-zero hook exit that finished inside its budget is a verdict, not a hang', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'protect-files.sh', outcome: 'exit-code', elapsedMs: 40, deadlineMs: 3_000 }],
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
    expect(result.confidence).toBe('none');
  });

  it('an ok hook row is never a stall', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'sensitive-data-guard.sh', outcome: 'ok', elapsedMs: 12 }],
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });

  it('cites only the failing row when earlier rows succeeded', () => {
    const result = classifyHang({
      hookTelemetry: [
        { hook: 'a.sh', outcome: 'ok', elapsedMs: 10 },
        { hook: 'b.sh', outcome: 'timeout', elapsedMs: 4_200, deadlineMs: 4_000 },
        { hook: 'c.sh', outcome: 'ok', elapsedMs: 9 },
      ],
    });
    expect(result.class).toBe('hook-overrun');
    expect(result.evidenceIds).toEqual(['hook-telemetry[1]']);
  });
});

// ─── process-tree lane ──────────────────────────────────────────────────────

describe('classifyHang process-tree lane (TASK-032 §Test Cases row: edge / grandchild ignores TERM)', () => {
  it('deadline escalation WITH survivors classifies process-tree-leak', () => {
    const result = classifyHang({
      processResult: {
        failureKind: 'deadline',
        signal: 'SIGKILL',
        code: null,
        elapsedMs: 900,
        survivors: [4242, 4243],
      },
    });

    expect(result.class).toBe('process-tree-leak');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toEqual(['process-result']);
    expect(result.recommendedNextCheck).toMatch(/process|kill/i);
  });

  it('deadline escalation with ZERO survivors is not a leak — the classifier refuses to guess', () => {
    const result = classifyHang({
      processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900, survivors: [] },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
    expect(result.confidence).toBe('none');
  });

  it('a missing survivors field is unknown evidence, not an assumed leak', () => {
    const result = classifyHang({
      processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900 },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });

  it('a natural exit is never a process-tree leak', () => {
    const result = classifyHang({
      processResult: { failureKind: 'none', code: 0, signal: null, elapsedMs: 12, survivors: [] },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });

  // Regression (R4.5 review of TASK-032): `failureKind: 'signal'` is documented by the
  // process runner (hook-process.mjs: failureKind contract) as "the child died from a
  // signal this runner did not send". Survivors alongside an EXTERNAL signal therefore do
  // NOT prove a TERM→KILL escalation, and naming `process-tree-leak` would fabricate a
  // diagnosis the evidence cannot support — exactly the failure mode C19 hardening forbids.
  it('an externally-sent signal with survivors is NOT a runner escalation → never a leak', () => {
    const result = classifyHang({
      processResult: {
        failureKind: 'signal',
        signal: 'SIGTERM',
        code: null,
        elapsedMs: 120,
        survivors: [5150],
      },
    });

    expect(result.class).toBe(UNKNOWN_CLASS);
    expect(result.confidence).toBe('none');
    // It considered the process evidence rather than pretending nothing was reported.
    expect(result.evidenceIds).toContain('process-result');
  });

  it('an external SIGKILL with survivors is likewise not a proven escalation', () => {
    const result = classifyHang({
      processResult: {
        failureKind: 'signal',
        signal: 'SIGKILL',
        code: null,
        elapsedMs: 90,
        survivors: [5151, 5152],
      },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });

  it('survivors beside an external signal never fabricate a leak lane', () => {
    // The invariant the finding is about: survivors alone are not a lane. Whatever else the
    // bundle proves (here: an idle stream), the leak lane must not appear off this evidence.
    const result = classifyHang({
      processResult: { failureKind: 'signal', signal: 'SIGTERM', code: null, elapsedMs: 60, survivors: [99] },
      stream: { idleMs: 300_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).not.toBe('process-tree-leak');
    expectShape(result);
  });

  it('the deadline kill is the escalation proof, so deadline + survivors still names the leak', () => {
    // Guard against over-correcting: removing the false positive must not create a false
    // negative for the one failureKind that really does prove runner escalation.
    const result = classifyHang({
      processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900, survivors: [4242] },
    });
    expect(result.class).toBe('process-tree-leak');
    expect(result.confidence).toBe('high');
  });
});

// ─── index lane ─────────────────────────────────────────────────────────────

describe('classifyHang index lane (TASK-032 §Test Cases row: edge / hung Git)', () => {
  it('a typed discovery timeout classifies index-deadline', () => {
    const result = classifyHang({
      indexError: {
        name: 'IndexDiscoveryTimeoutError',
        code: 'INDEX_DISCOVERY_TIMEOUT',
        phase: 'git',
        deadlineMs: 1_500,
        elapsedMs: 1_512,
      },
    });

    expect(result.class).toBe('index-deadline');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toEqual(['index-error']);
  });

  it('a non-typed index error is unknown — only the typed liveness failure is proof', () => {
    const result = classifyHang({
      indexError: { name: 'SyntaxError', message: 'unexpected token' },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });
});

// ─── lock / Stop lane ───────────────────────────────────────────────────────

describe('classifyHang lock lane (TASK-032 §Test Cases row: state / concurrent Stop', () => {
  it('an exhausted lock budget classifies lock-contention', () => {
    const result = classifyHang({
      lockOutcome: { ok: false, reason: 'busy', waitedMs: 620, budgetMs: 600 },
    });

    expect(result.class).toBe('lock-contention');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toEqual(['lock-outcome']);
  });

  it('an abort that never ran the callback also classifies lock-contention', () => {
    const result = classifyHang({
      lockOutcome: { ok: false, reason: 'aborted', waitedMs: 120, budgetMs: 600 },
    });
    expect(result.class).toBe('lock-contention');
  });

  it('a successful lock is never contention', () => {
    const result = classifyHang({
      lockOutcome: { ok: true, waitedMs: 3 },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });
});

// ─── context lane ───────────────────────────────────────────────────────────

describe('classifyHang context lane (TASK-032 §Test Cases row: context / large transcript)', () => {
  it('an estimate at or above the negotiated cap classifies context-capacity', () => {
    const result = classifyHang({
      context: {
        capTokens: 100_000,
        estimatedTokens: 104_000,
        capacitySource: 'model',
        transcriptBytesRead: 65_536,
        maxBytes: 65_536,
        truncated: true,
      },
    });

    expect(result.class).toBe('context-capacity');
    expect(result.confidence).toBe('high');
    expect(result.evidenceIds).toEqual(['context-capacity']);
  });

  it('an estimate below the negotiated cap is not a context stall', () => {
    const result = classifyHang({
      context: { capTokens: 100_000, estimatedTokens: 12_000, capacitySource: 'model' },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });
});

// ─── unknown / robustness ───────────────────────────────────────────────────

describe('classifyHang unknown lane (TASK-032 Acceptance: never guesses)', () => {
  it('an empty bundle is unknown with no evidence and a concrete next check', () => {
    const result = classifyHang({});

    expect(result.class).toBe(UNKNOWN_CLASS);
    expect(result.confidence).toBe('none');
    expect(result.evidenceIds).toEqual([]);
    expect(result.recommendedNextCheck.length).toBeGreaterThan(0);
    expectShape(result);
  });

  it('null / undefined / garbage bundles never throw', () => {
    for (const bundle of [undefined, null, 0, 'nope', [], { hookTelemetry: 'not-an-array' }, { stream: 7 }]) {
      const result = classifyHang(bundle);
      expectShape(result);
      expect(result.class).toBe(UNKNOWN_CLASS);
    }
  });

  it('explains which evidence it is missing when nothing matched', () => {
    const result = classifyHang({});
    expect(result.recommendedNextCheck).toMatch(/telemetry|evidence|collect/i);
  });
});

// ─── precedence ─────────────────────────────────────────────────────────────

describe('classifyHang precedence (TASK-032: deterministic lane ownership)', () => {
  it('every bundle resolves to exactly one lane', () => {
    const result = classifyHang({
      hookTelemetry: [{ hook: 'a.sh', outcome: 'ok', elapsedMs: 5 }],
      processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900, survivors: [99] },
      indexError: { name: 'IndexDiscoveryTimeoutError', code: 'INDEX_DISCOVERY_TIMEOUT' },
      lockOutcome: { ok: false, reason: 'busy', waitedMs: 620, budgetMs: 600 },
      context: { capTokens: 1_000, estimatedTokens: 5_000 },
      stream: { idleMs: 900_000, idleTimeoutMs: 120_000 },
    });
    expect(HANG_CLASSES).toContain(result.class);
  });

  it('process-tree leak outranks a stream stall (a leaked child can idle the stream)', () => {
    const result = classifyHang({
      processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900, survivors: [99] },
      stream: { idleMs: 900_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).toBe('process-tree-leak');
  });

  it('a typed index deadline outranks the upstream lane', () => {
    const result = classifyHang({
      indexError: { name: 'IndexDiscoveryTimeoutError', code: 'INDEX_DISCOVERY_TIMEOUT' },
      stream: { idleMs: 900_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).toBe('index-deadline');
  });

  it('the upstream lane needs the stream to actually exceed its timeout', () => {
    // Hook evidence that is inconclusive MUST NOT be upgraded into a gateway claim.
    const result = classifyHang({
      hookTelemetry: [{ hook: 'a.sh', outcome: 'ok', elapsedMs: 5 }],
      lockOutcome: { ok: true, waitedMs: 1 },
      stream: { idleMs: 1_000, idleTimeoutMs: 120_000 },
    });
    expect(result.class).toBe(UNKNOWN_CLASS);
  });
});

// ─── C19 lane coverage ──────────────────────────────────────────────────────

describe('classifyHang C19 lane coverage (TASK-032 Acceptance)', () => {
  it('declares the classifier module inside the task Target Files', () => {
    expect(fs.existsSync(path.join(PROJECT_ROOT, 'src', 'diagnostics', 'classifyHang.js'))).toBe(true);
  });

  it('every declared lane has exactly one reachable fixture (no dead lane)', () => {
    for (const lane of HANG_CLASSES) {
      const fixture = C19_FIXTURES[lane];
      expect(typeof fixture, `lane ${lane} has no matrix fixture`).toBe('function');
      expect(classifyHang(fixture()).class).toBe(lane);
    }
    expect(Object.keys(C19_FIXTURES).sort()).toEqual([...HANG_CLASSES].sort());
  });

  it('maps every finding the cycle addressed to a reachable lane', () => {
    expect(Array.isArray(C19_LANE_MAP)).toBe(true);
    const lanes = new Set();
    const findings = [];
    for (const row of C19_LANE_MAP) {
      expect(row.findings.length).toBeGreaterThan(0);
      expect(HANG_CLASSES, `${row.lane} must be a declared lane`).toContain(row.lane);
      expect(classifyHang(C19_FIXTURES[row.lane]()).class).toBe(row.lane);
      lanes.add(row.lane);
      findings.push(...row.findings);
    }
    // Every declared lane is covered, and each finding appears exactly once.
    expect([...lanes].sort()).toEqual([...HANG_CLASSES].sort());
    expect(new Set(findings).size).toBe(findings.length);
  });
});

// One bundle per declared lane: the smallest evidence that PROVES it. Shared by the
// shape, dead-lane, and C19-map tests so a lane cannot silently lose its evidence.
const C19_FIXTURES = {
  'hook-overrun': () => ({
    hookTelemetry: [{ hook: 'vision-router.sh', outcome: 'timeout', elapsedMs: 6_100, deadlineMs: 3_000 }],
  }),
  'process-tree-leak': () => ({
    processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 900, survivors: [4242] },
  }),
  'index-deadline': () => ({
    indexError: { name: 'IndexDiscoveryTimeoutError', code: 'INDEX_DISCOVERY_TIMEOUT', phase: 'git' },
  }),
  'lock-contention': () => ({
    lockOutcome: { ok: false, reason: 'busy', waitedMs: 620, budgetMs: 600 },
  }),
  'context-capacity': () => ({
    context: { capTokens: 100_000, estimatedTokens: 104_000, capacitySource: 'model' },
  }),
  'gateway-stream-idle': () => ({
    stream: { idleMs: 300_000, idleTimeoutMs: 120_000 },
  }),
};

function fixtureForClass(lane) {
  return C19_FIXTURES[lane]();
}
