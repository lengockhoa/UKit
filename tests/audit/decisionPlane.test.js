import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// TASK-008 audit: decision plane (src/decision/*). Cases 1–4 from the task
// Test Cases table plus one regression test per defect fixed in this audit.

import { encodeBatch, parseBatchResponse } from '../../src/decision/protocol.js';
import { createDecisionClient } from '../../src/decision/client.js';
import {
  createLease,
  consumeLease,
  invalidateLease,
  isLeaseActive,
} from '../../src/decision/lease.js';
import {
  buildPreflightBatch,
  validatePreflightAnswers,
  buildFallbackPreflight,
} from '../../src/decision/preflight.js';
import { buildStatePacket, serializeStatePacket } from '../../src/decision/statePacket.js';
import { createDecisionRegistry, DECISION_REGISTRY } from '../../src/decision/registry.js';
import { runShadowDecisions } from '../../src/decision/shadow.js';

const BASE_CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: {
      default: 'unic-decision/laya-multilingual',
      english: 'unic-decision/laya',
      unknownLanguage: 'unic-decision/auto',
    },
    timeoutMs: 200,
    maxStateTokens: { multilingual: 1024, english: 512 },
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
    leaseChoices: [1, 2, 5, 10],
  },
};

const ENV = {
  ANTHROPIC_BASE_URL: 'https://unic.example.test',
  UKIT_DECISION_API_KEY: 'token-abc',
};

const QUESTIONS = [
  {
    decisionKey: 'route.intent-kind.v1',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['fix', 'feature', 'docs'],
  },
];

const ROUTE = {
  intent: { kind: 'mutation' },
  execution: {
    mode: 'local-fix',
    rigor: 'R1',
    riskFloor: 'none',
    modelTier: 'code',
    effort: 'medium',
  },
  capabilityPolicy: { required: [], recommended: [] },
  evidence: { riskSignals: [] },
};

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}

function okResponse(calls) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: { role: 'assistant', content: null, tool_calls: calls },
        },
      ],
    }),
  };
}

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-audit-decision-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeClient({ transport, config = BASE_CONFIG, now } = {}) {
  return createDecisionClient({
    config,
    transport,
    now,
    projectRoot: tmpDir,
    homeDir: tmpDir,
    env: ENV,
  });
}

function makeBatch(overrides = {}) {
  return {
    batchId: 'b-audit-1',
    boundary: 'preflight',
    statePacket: { stateVersion: 1, taskClass: 'fix' },
    questions: QUESTIONS,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Case 1 — protocol round-trip: encoded batch → parsed response validates.

describe('case 1: protocol round-trip', () => {
  it('a canonical request encodes and its response parses to a valid answer', () => {
    const body = encodeBatch({
      model: 'unic-decision/laya',
      statePacket: { stateVersion: 1, taskClass: 'fix' },
      questions: QUESTIONS,
    });
    expect(body.tools).toHaveLength(1);
    // one combined tool; gateway tool names must match ^[a-zA-Z0-9_-]+$
    expect(body.tools[0].function.name).toBe('decide');
    expect(body.tools[0].function.parameters.required).toEqual(['route.intent-kind.v1']);

    const result = parseBatchResponse(
      {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              tool_calls: [toolCall('route.intent-kind.v1', { value: 'fix' })],
            },
          },
        ],
      },
      QUESTIONS,
    );
    expect(result.status).toBe('accepted');
    expect(result.answers[0].validationStatus).toBe('valid');
    expect(result.answers[0].value).toBe('fix');
  });
});

// ---------------------------------------------------------------------------
// Case 2 — probability/confidence bounds: out-of-range siblings are bounded.

describe('case 2: probability bounds', () => {
  it.each([
    ['confidence', 1.7],
    ['confidence', -0.2],
    ['actProbability', 2],
    ['actProbability', Number.NaN],
  ])('%s=%s is bounded to null, never passed through', (field, raw) => {
    const result = parseBatchResponse(
      {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              tool_calls: [
                toolCall('route.intent-kind.v1', { value: 'fix', [field]: raw }),
              ],
            },
          },
        ],
      },
      QUESTIONS,
    );
    expect(result.answers[0].validationStatus).toBe('valid');
    expect(result.answers[0][field]).toBeNull();
  });

  it('out-of-range probabilities invalidate only their own answer', () => {
    const result = parseBatchResponse(
      {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              tool_calls: [
                toolCall('route.intent-kind.v1', {
                  value: 'fix',
                  probabilities: { fix: 1.4 },
                }),
              ],
            },
          },
        ],
      },
      QUESTIONS,
    );
    expect(result.answers[0].validationStatus).toBe('invalid');
    expect(result.answers[0].fallbackCode).toBe('non-finite-probabilities');
  });
});

// ---------------------------------------------------------------------------
// Case 3 — concurrency: a half-open circuit admits exactly one probe; every
// concurrent caller gets a defined contention result, and a failed probe
// re-opens the circuit instead of leaving it half-open forever.

describe('case 3: half-open probe is single-flight and re-opens on failure', () => {
  it('concurrent requests during half-open → one probe, losers get circuit-open', async () => {
    let now = 1_000;
    let transportCalls = 0;
    let holdProbe = false;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const transport = async () => {
      transportCalls += 1;
      if (holdProbe) await gate; // hold only the half-open probe in flight
      throw new Error('socket hang up');
    };
    const client = makeClient({ transport, now: () => now });

    // Open the circuit with threshold failures.
    for (let i = 0; i < 3; i += 1) {
      await client.requestBatch(makeBatch());
    }
    expect(client.circuitState()).toBe('open');
    const callsAtOpen = transportCalls;

    now += 31_000; // past cooldown → half-open
    holdProbe = true;
    const probe = client.requestBatch(makeBatch());
    // Wait until the probe is actually inside transport, then fire contenders —
    // they must get a defined contention result, never reach the gateway.
    while (transportCalls < callsAtOpen + 1) {
      await new Promise((r) => setTimeout(r, 1));
    }
    const contenders = await Promise.all([
      client.requestBatch(makeBatch()),
      client.requestBatch(makeBatch()),
    ]);
    expect(transportCalls).toBe(callsAtOpen + 1);
    for (const r of contenders) {
      expect(r.status).toBe('unavailable');
      expect(r.fallbackCode).toBe('circuit-open');
    }

    release();
    const probeResult = await probe;
    expect(probeResult.status).toBe('unavailable');
    // Failed probe re-opens the circuit — it must not stay half-open forever.
    expect(client.circuitState()).toBe('open');
    const blocked = await client.requestBatch(makeBatch());
    expect(blocked.fallbackCode).toBe('circuit-open');
    expect(transportCalls).toBe(callsAtOpen + 1);
  });
});

// ---------------------------------------------------------------------------
// Case 4 — malformed input: validation errors name the key, never crash.

describe('case 4: malformed input produces named errors, not crashes', () => {
  it('validatePreflightAnswers names every missing required key', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: {},
      config: BASE_CONFIG,
    });
    const result = validatePreflightAnswers([], {
      candidateMap,
      config: BASE_CONFIG,
      batch,
    });
    expect(result.status).toBe('blocked');
    for (const q of batch.questions) {
      expect(result.errors.some((e) => e.includes(q.decisionKey))).toBe(true);
    }
  });

  it('registry validation names the offending field', () => {
    const registry = createDecisionRegistry([]);
    registry.registerDecision({ decisionKey: 'bad key', family: 'nope' });
    const { valid, errors } = registry.validateRegistry();
    expect(valid).toBe(false);
    expect(errors.some((e) => e.includes('family'))).toBe(true);
    expect(errors.some((e) => e.includes('decisionKey'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Case 5 — per-defect regressions.

describe('defect regressions', () => {
  it('lease: invalidateLease on a malformed record throws the descriptive guard, not a raw TypeError', () => {
    const malformed = { unit: 'generation', granted: 2, remaining: 2 };
    expect(() => invalidateLease(malformed, 'new-input')).toThrow(/lease record/);
    // A record with a well-formed codes array still invalidates normally.
    const ok = invalidateLease({ ...malformed, invalidationCodes: [] }, 'new-input');
    expect(ok.invalidationCodes).toEqual(['new-input']);
    expect(isLeaseActive(ok)).toBe(false);
  });

  it('preflight: malformed leaseChoices fall back to defaults instead of crashing the fallback bundle', () => {
    const badConfig = {
      decisionPlane: { ...BASE_CONFIG.decisionPlane, leaseChoices: ['a', null] },
    };
    // buildPreflightBatch must not emit NaN/'NaN' lease candidates.
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: {},
      config: badConfig,
    });
    expect(candidateMap.lease).toEqual([1, 2, 5, 10]);
    const leaseQ = batch.questions.find((q) => q.decisionKey === 'preflight.lease.v1');
    expect(leaseQ.candidates).toEqual(['1', '2', '5', '10']);
    // The deterministic fallback path must never throw on bad config.
    const fallback = buildFallbackPreflight({
      route: ROUTE,
      hostCapabilities: {},
      config: badConfig,
    });
    expect(fallback.lease.granted).toBe(1);
  });

  it('statePacket: a nested __proto__ key cannot mutate the packet object prototype', () => {
    // Top-level keys are filtered by the C13 allowlist; the pollution path is
    // a nested object inside an allowed field.
    const packet = buildStatePacket({
      constraints: JSON.parse('{"__proto__":{"polluted":true},"cap":"x"}'),
    });
    expect({}.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(packet.constraints)).toBe(Object.prototype);
    // The injected key must not silently vanish into the prototype either —
    // legitimate siblings survive serialization.
    expect(serializeStatePacket(packet)).toContain('"cap":"x"');
    expect(serializeStatePacket(packet)).not.toContain('polluted');
  });

  it('shadow: agreement counts only questions actually asked — dropped questions are not noAnswer', async () => {
    // No host lanes and no execution mode → the lane question is undecidable
    // and dropped from the batch; it must not inflate noAnswer.
    const route = {
      intent: { kind: 'mutation' },
      execution: { mode: null, rigor: 'R1', riskFloor: 'none', modelTier: 'code' },
      capabilityPolicy: { required: [], recommended: [] },
      evidence: { riskSignals: [] },
    };
    const asked = buildPreflightBatch({
      route,
      hostCapabilities: {},
      config: BASE_CONFIG,
    }).batch.questions.map((q) => q.decisionKey);
    const transport = async () =>
      okResponse(
        asked.map((key) =>
          toolCall(key, {
            value:
              key === 'preflight.rigor.v1'
                ? 'r1'
                : key === 'preflight.lease.v1'
                  ? '1'
                  : key === 'preflight.capabilities.v1'
                    ? 'none'
                    : key === 'preflight.verification-depth.v1'
                      ? 'targeted'
                      : key === 'preflight.reasoning-effort.v1'
                        ? 'medium'
                        : 'code',
          }),
        ),
      );
    const result = await runShadowDecisions({
      route,
      config: BASE_CONFIG,
      transport,
      env: ENV,
      projectRoot: tmpDir,
      homeDir: tmpDir,
    });
    const { agreement } = result.receipt;
    expect(agreement.agree + agreement.differ + agreement.noAnswer)
      .toBe(asked.length);
    expect(agreement.noAnswer).toBe(0);
  });

  it('registry: shipped catalog entries are immutable', () => {
    const entry = DECISION_REGISTRY[0];
    expect(Object.isFrozen(entry)).toBe(true);
    expect(Object.isFrozen(entry.hardConstraints)).toBe(true);
    expect(() => {
      entry.owner = 'mutated';
    }).toThrow(TypeError);
  });
});
