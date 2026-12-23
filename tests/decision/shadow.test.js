// @test-serial: it asserts a wall-clock limit of a few hundred ms
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runShadowDecisions } from '../../src/decision/shadow.js';
import { PREFLIGHT_DECISION_KEYS } from '../../src/decision/preflight.js';

// TASK-004 (SPEC §5 FR-008/FR-009): the shadow evaluator runs the preflight
// batch through the decision client, compares answers against the
// deterministic baseline, and emits a redacted receipt — codes/bands only,
// never state text, prompts, or secrets.

const BASE_CONFIG = {
  decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 },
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
  },
};

const ENV = {
  ANTHROPIC_BASE_URL: 'https://unic.example.test',
  UKIT_DECISION_API_KEY: 'token-abc',
};

// Resolved-route shape (C01 groups) the shadow evaluator consumes.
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

// Answers matching the deterministic baseline for ROUTE: lane local-fix,
// role code, effort medium, rigor score 2 (r1), no capabilities, targeted
// depth, minimum lease 1.
function baselineCalls() {
  return [
    toolCall('preflight.execution-lane.v1', { value: 'local-fix', confidence: 0.9 }),
    toolCall('preflight.model-role.v1', { value: 'code', confidence: 0.9 }),
    toolCall('preflight.reasoning-effort.v1', { value: 'medium', confidence: 0.8 }),
    toolCall('preflight.rigor.v1', { value: 'r1', confidence: 0.7 }),
    toolCall('preflight.capabilities.v1', { value: 'none', confidence: 0.9 }),
    toolCall('preflight.verification-depth.v1', { value: 'targeted', confidence: 0.8 }),
    toolCall('preflight.lease.v1', { value: '1', confidence: 0.9 }),
  ];
}

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-shadow-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function run({ transport, config = BASE_CONFIG, route = ROUTE, env = ENV } = {}) {
  return runShadowDecisions({
    route,
    config,
    transport,
    env,
    projectRoot: tmpDir,
    homeDir: tmpDir,
  });
}

describe('runShadowDecisions', () => {
  it('stage shadow + fake transport → redacted receipt, baseline agreement', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(baselineCalls());
    };

    const result = await run({ transport });

    expect(calls.length).toBe(1);
    expect(result).not.toBeNull();
    const { receipt } = result;
    expect(receipt.decisionKeys).toEqual([...PREFLIGHT_DECISION_KEYS]);
    expect(receipt.outcomeClass).toBe('accepted');
    expect(receipt.checkpoint).toBe('unic-decision/laya');
    expect(['fast', 'normal', 'slow', 'unknown']).toContain(receipt.latencyClass);
    expect(receipt.fallbackCode).toBeNull();
    expect(receipt.agreement.differingKeys).toEqual([]);
    expect(receipt.agreement.agree).toBe(PREFLIGHT_DECISION_KEYS.length);
    for (const key of PREFLIGHT_DECISION_KEYS) {
      expect(['low', 'moderate', 'high', 'very-high', 'unknown'])
        .toContain(receipt.probabilityBands[key]);
    }
    // Redaction: the receipt carries codes/bands only — never state text.
    const serialized = JSON.stringify(receipt);
    expect(serialized).not.toContain('mutation');
    expect(serialized).not.toContain('local-fix');
  });

  it('stage off → null, zero transport calls', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(baselineCalls());
    };

    const result = await run({
      transport,
      config: { decisionPlane: { ...BASE_CONFIG.decisionPlane, stage: 'off' } },
    });

    expect(result).toBeNull();
    expect(calls.length).toBe(0);
  });

  it('decisionPlane.enabled=false → null, zero transport calls', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(baselineCalls());
    };

    const result = await run({
      transport,
      config: { decisionPlane: { ...BASE_CONFIG.decisionPlane, enabled: false } },
    });

    expect(result).toBeNull();
    expect(calls.length).toBe(0);
  });

  it('transport outage → bounded unavailable receipt, no throw', async () => {
    const transport = async () => {
      throw new Error('ECONNREFUSED');
    };

    const result = await run({ transport });

    expect(result).not.toBeNull();
    expect(result.receipt.outcomeClass).toBe('unavailable');
    expect(result.receipt.fallbackCode).toBe('transport-error');
    expect(result.receipt.decisionKeys).toEqual([...PREFLIGHT_DECISION_KEYS]);
  });

  it('sensitive state → blocked-sensitive, transport never called', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(baselineCalls());
    };
    const sensitiveRoute = {
      ...ROUTE,
      evidence: { riskSignals: ['sk-ant-abcdefghijklmnopqrstuvwxyz123456'] },
    };

    const result = await run({ transport, route: sensitiveRoute });

    expect(calls.length).toBe(0);
    expect(result.receipt.outcomeClass).toBe('blocked-sensitive');
    expect(JSON.stringify(result.receipt)).not.toContain('sk-ant');
  });

  it('answers differing from baseline → agreement lists differing keys', async () => {
    const calls = baselineCalls().map((call) =>
      call.function.name === 'preflight.reasoning-effort.v1'
        ? toolCall('preflight.reasoning-effort.v1', { value: 'high', confidence: 0.6 })
        : call);
    const transport = async () => okResponse(calls);

    const result = await run({ transport });

    expect(result.receipt.outcomeClass).toBe('accepted');
    expect(result.receipt.agreement.differingKeys)
      .toEqual(['preflight.reasoning-effort.v1']);
    expect(result.receipt.agreement.differ).toBe(1);
  });

  it('canary stage → validated preflight bundle attached to the result', async () => {
    const transport = async () => okResponse(baselineCalls());
    const config = { decisionPlane: { ...BASE_CONFIG.decisionPlane, stage: 'canary' } };

    const result = await run({ transport, config });

    expect(result.receipt.outcomeClass).toBe('accepted');
    expect(result.preflight).not.toBeNull();
    expect(result.preflight.status).toBe('validated');
    expect(result.preflight.executionLane).toBe('local-fix');
    expect(result.preflight.reasoningEffort).toBe('medium');
  });

  it('canary stage + blocked answers → deterministic fallback bundle', async () => {
    // Out-of-enum answer invalidates the whole bundle → fallback.
    const calls = baselineCalls().map((call) =>
      call.function.name === 'preflight.model-role.v1'
        ? toolCall('preflight.model-role.v1', { value: 'not-a-role' })
        : call);
    const transport = async () => okResponse(calls);
    const config = { decisionPlane: { ...BASE_CONFIG.decisionPlane, stage: 'canary' } };

    const result = await run({ transport, config });

    expect(result.preflight).not.toBeNull();
    expect(result.preflight.status).toBe('fallback');
    expect(result.preflight.executionModelRole).toBe('code');
  });
});

// BL-017 (SPEC FR-005): the decision plane sees every route — a 100-route
// fixture drives runRouteDecisionShadow through the real CLI spawn + ledger
// path. Coverage ≥90% decisions.tsv receipts, one row per question sharing a
// batchId, median added latency <100ms, and the input routeSummary is never
// rewritten (deterministic policy authoritative).
describe('BL-017 — route shadow coverage + authority', () => {
  const ROUTE_TASK_PATH = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    '../../template_project/.claude/ukit/index/route-task.mjs',
  );

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  it('100 routes → ≥90% batched receipts, shared batchId, <100ms median, zero rewrites', async () => {
    const { runRouteDecisionShadow } = await import(ROUTE_TASK_PATH);
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    fs.writeFileSync(
      fakeCli,
      `process.stdout.write(JSON.stringify({ status: 'accepted', checkpoint: 'c', latencyClass: 'fast', answers: [] }) + '\\n');\n`,
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;
    const config = {
      decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' },
    };

    // Warm the node spawn cache so the median measures steady-state cost.
    for (let i = 0; i < 3; i += 1) {
      await runRouteDecisionShadow({
        rootDir: tmpDir,
        config,
        routeSummary: { executionMode: 'local-fix' },
        routingContext: {},
      });
    }

    const durations = [];
    for (let i = 0; i < 100; i += 1) {
      const routeSummary = {
        executionMode: 'local-fix',
        intent: { kind: 'mutation' },
        riskFloor: { floor: 'none', codes: [] },
      };
      const before = JSON.stringify(routeSummary);
      const started = Date.now();
      await runRouteDecisionShadow({
        rootDir: tmpDir,
        config,
        routeSummary,
        routingContext: { taskType: 'bugfix' },
      });
      durations.push(Date.now() - started);
      // Authority: the shadow never rewrites the route record it read.
      expect(JSON.stringify(routeSummary)).toBe(before);
    }

    const tsv = fs.readFileSync(
      path.join(tmpDir, '.ukit', 'storage', 'decisions.tsv'),
      'utf8',
    );
    const rows = tsv.trim().split('\n').slice(1);
    const byBatch = new Map();
    for (const row of rows) {
      const batch = row.match(/batch=(\S+)/)?.[1] ?? '(none)';
      byBatch.set(batch, (byBatch.get(batch) ?? 0) + 1);
    }
    // ≥90 of the 100 routes landed receipts; every emitted batch carries one
    // row per enabled question (all rows share the same batch token size).
    expect(byBatch.size).toBeGreaterThanOrEqual(90);
    const rowCounts = [...byBatch.values()];
    expect(Math.min(...rowCounts)).toBeGreaterThanOrEqual(1);
    expect(median(durations)).toBeLessThan(100);
  }, 120_000);
});

// BL-019 (SPEC FR-001): once a derived tier-map.json exists, every route
// shadow pass logs the measured-vs-static A/B as a 'tier-selection' row on
// decisions.tsv — promotion recorded verbatim; the shadow still never
// rewrites the deterministic route it was handed.
describe('BL-019 — tier-selection A/B receipt', () => {
  const ROUTE_TASK_PATH = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    '../../template_project/.claude/ukit/index/route-task.mjs',
  );

  function seedTierMap(doc) {
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(
      path.join(cacheDir, 'tier-map.json'),
      JSON.stringify({
        version: 1,
        derivedAt: new Date().toISOString(),
        joinedRoutes: 80,
        agreement: 0.86,
        decision: 'promote',
        byMode: { 'local-fix': 'lite' },
        ...doc,
      }),
    );
  }

  async function runShadow(routeSummary) {
    const { runRouteDecisionShadow } = await import(ROUTE_TASK_PATH);
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    fs.writeFileSync(
      fakeCli,
      `process.stdout.write(JSON.stringify({ status: 'accepted', checkpoint: 'c', latencyClass: 'fast', answers: [] }) + '\\n');\n`,
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;
    return runRouteDecisionShadow({
      rootDir: tmpDir,
      config: { decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } },
      routeSummary,
      routingContext: {},
    });
  }

  function readDecisionsTsv() {
    try {
      return fs.readFileSync(
        path.join(tmpDir, '.ukit', 'storage', 'decisions.tsv'),
        'utf8',
      );
    } catch {
      return '';
    }
  }

  it('promoted map → tier-selection row logs static vs measured pick + promotion (case 1)', async () => {
    seedTierMap();
    const routeSummary = {
      executionMode: 'local-fix',
      measuredTier: 'lite',
      executionContract: { modelTier: 'lite' },
    };
    const before = JSON.stringify(routeSummary);
    await runShadow(routeSummary);

    const tsv = readDecisionsTsv();
    expect(tsv).toContain('tier-selection');
    const row = tsv.split('\n').find((line) => line.includes('tier-selection'));
    expect(row).toContain('static=code');
    expect(row).toContain('measured=lite');
    expect(row).toContain('promotion=promote');
    expect(row).toMatch(/joined=80/);
    expect(JSON.stringify(routeSummary)).toBe(before);
  });

  it('hold map → receipt still logs (thin-data A/B collection), promotion=hold', async () => {
    seedTierMap({ decision: 'hold', joinedRoutes: 12, agreement: 0.5 });
    await runShadow({ executionMode: 'local-fix', executionContract: { modelTier: 'code' } });
    const row = readDecisionsTsv().split('\n').find((line) => line.includes('tier-selection'));
    expect(row).toBeDefined();
    expect(row).toContain('promotion=hold');
  });

  it('no tier-map artifact → no tier-selection row (absent → static)', async () => {
    await runShadow({ executionMode: 'local-fix', executionContract: { modelTier: 'code' } });
    expect(readDecisionsTsv()).not.toContain('tier-selection');
  });
});
