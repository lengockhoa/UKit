import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeBatch, encodeQuestion, parseBatchResponse } from '../../src/decision/protocol.js';
import { createDecisionClient } from '../../src/decision/client.js';
import * as adapter from '../../template_project/.claude/ukit/index/unic-decision.mjs';
import * as escMjs from '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
import * as escSrc from '../../src/index/fixLoopEscalation.js';
import { runRouteDecisionShadow } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { runReviewVerdict, runFixture } from '../../template_project/.claude/ukit/index/review-verdict.mjs';

const response = calls => ({ choices: [{ message: { tool_calls: calls }, finish_reason: 'tool_calls' }] });
const call = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });

describe('P1 lossless ordinal contract', () => {
  for (const api of [{ encodeQuestion, parseBatchResponse }, adapter]) {
    for (const n of [3, 5]) {
      it(`round trips every ${n}-level ordinal as explicit choice`, () => {
        const q = { decisionKey: `score.${n}`, kind: 'score', instruction: 'Select depth', candidates: Array.from({ length: n }, (_, i) => `depth-${i}`) };
        expect(api.encodeQuestion(q).function.parameters.properties.value.enum).toEqual(q.candidates);
        q.candidates.forEach((label, i) => {
          const result = api.parseBatchResponse(response([call(q.decisionKey, { choice: label })]), [q]);
          expect(result.answers[0].value).toBe(i + 1);
          expect(result.answers[0].kind).toBe('score');
        });
        for (const value of [0, 1, 2, 0.5, 'unknown']) {
          expect(api.parseBatchResponse(response([call(q.decisionKey, { score: value })]), [q]).answers[0].validationStatus).toBe('invalid');
        }
        expect(api.parseBatchResponse(response([]), [q]).status).toBe('abstained');
        expect(api.parseBatchResponse(response([call(q.decisionKey, { choice: q.candidates[0] }), call(q.decisionKey, { choice: q.candidates[1] })]), [q]).status).toBe('invalid');
        expect(() => api.encodeQuestion({ ...q, candidates: ['same', 'same'] })).toThrow();
      });
    }
  }
});

describe('P1 configured request limits', () => {
  for (const config of [{ maxBatchQuestions: 1 }, { maxEnumLabels: 1 }]) {
    it(`fails closed without transport ${JSON.stringify(config)}`, async () => {
      let calls = 0;
      const transport = () => { calls++; throw new Error('network prohibited'); };
      const batch = { statePacket: {}, questions: [1, 2].map(i => ({ decisionKey: `q${i}`, kind: 'choice', candidates: ['yes', 'no'] })) };
      const source = createDecisionClient({ config: { decisionPlane: config }, transport });
      for (const result of [await source.requestBatch(batch), await adapter.requestBatch(batch, { config: { decisionPlane: config }, transport })]) {
        expect(result.status).toBe('unsupported');
        expect(result.answers).toEqual([]);
      }
      expect(calls).toBe(0);
    });
  }
});

it('critical full finding cannot be approved or dismissed', () => {
  const findings = [{ id: 'critical-1', severity: 'critical', summary: 'Unsafe change' }];
  const built = runFixture({ findings });
  const result = runFixture({ findings, response: response(built.questions.map(q => call(q.decisionKey, { value: q.candidates.includes('APPROVED') ? 'APPROVED' : 'Dismissed' }))) });
  expect(result.verdict).toBe('CHANGES-REQUESTED');
  expect(result.buckets[0].bucket).toBe('Act on');
});

const answers = (lane, depth) => ({ status: 'accepted', answers: [
  { decisionKey: 'lane.deepening.v1', value: lane, validationStatus: 'valid' },
  { decisionKey: 'verification.depth.v1', value: depth, validationStatus: 'valid' },
] });
const loop = () => ({ executionMode: 'local-fix', historySignals: { priorAttemptCount: 2, fixLoopCount: 2, sameSymptomReask: true, correctionEvents: 0, degraded: false } });

describe('P1 escalation floors across off/shadow/canary/default', () => {
  for (const [name, mod] of [['template', escMjs], ['src', escSrc]]) {
    for (const stage of ['off', 'shadow', 'canary', 'default']) {
      const config = { routing: { escalation: { stage: 'default' } }, decisionPlane: { enabled: stage !== 'off', stage, timeoutMs: 500 } };
      it(`${name}/${stage}: model cannot lower depth or swap lane`, async () => {
        const floor = mod.resolveEscalationVerificationDepth({ routeSummary: loop(), config });
        for (const reply of [answers('map-impact', 'none'), answers('find-cause', 'none'), { status: 'unavailable', answers: [] }]) {
          const summary = loop();
          let asked = 0;
          await mod.applyFixLoopEscalation({ routeSummary: summary, config, ask: async () => { asked++; return reply; } });
          expect(summary.escalatedLane).toBe('find-cause');
          expect(summary.escalatedVerificationDepth).toBe(floor);
          expect(asked).toBe(stage === 'off' ? 0 : 1);
        }
      });
      it(`${name}/${stage}: model may only raise depth, never in off/shadow`, async () => {
        const summary = loop();
        await mod.applyFixLoopEscalation({ routeSummary: summary, config, ask: async () => answers('find-cause', 'escalate') });
        const floor = mod.resolveEscalationVerificationDepth({ routeSummary: loop(), config });
        expect(summary.escalatedVerificationDepth).toBe(stage === 'canary' || stage === 'default' ? 'escalate' : floor);
      });
    }
  }
});

describe('P1 review floors', () => {
  const run = (findings, verdict, bucket) => {
    const built = runFixture({ findings });
    return runFixture({ findings, response: response(built.questions.map(q => call(q.decisionKey, { value: q.candidates.includes('APPROVED') ? verdict : bucket }))) });
  };
  for (const severity of ['critical', 'important']) {
    it(`${severity} finding: APPROVED/Dismissed cannot win`, () => {
      const r = run([{ id: 'f1', severity, summary: 'x' }], 'APPROVED', 'Dismissed');
      expect(r.verdict).not.toBe('APPROVED');
      if (severity === 'critical') expect(r.verdict).toBe('CHANGES-REQUESTED');
      expect(r.buckets[0].bucket).toBe('Act on');
    });
  }
  it('minor-only finding: model APPROVED-WITH-MINOR is accepted (floor is not over-strict)', () => {
    const r = run([{ id: 'f1', severity: 'minor', summary: 'x' }], 'APPROVED-WITH-MINOR', 'Noted');
    expect(r.verdict).toBe('APPROVED-WITH-MINOR');
  });
  it('shadow stage is observation-only: deterministic verdict stays authoritative', () => {
    const findings = [{ id: 'f1', severity: 'critical', summary: 'x' }];
    const built = runFixture({ findings });
    const r = runFixture({ findings, stage: 'shadow', response: response(built.questions.map(q => call(q.decisionKey, { value: q.candidates.includes('APPROVED') ? 'APPROVED' : 'Dismissed' }))) });
    expect(r.verdict).not.toBe('APPROVED');
  });
});

describe('P1 route shadow honours request caps without an extra call', () => {
  it('sends one batch within 8 questions / 11 labels and reports skipped keys', async () => {
    const sent = [];
    const spawnImpl = (_node, _args, opts) => {
      sent.push(JSON.parse(opts.input));
      return { status: 0, stdout: JSON.stringify({ status: 'accepted', answers: [] }) };
    };
    const receipt = await runRouteDecisionShadow({
      rootDir: process.cwd(), spawnImpl, appendDecisionImpl: async () => {},
      config: { decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } },
      routeSummary: { intent: { kind: 'bugfix' }, execution: { rigor: 'standard' }, nextActionType: 'implement', executionMode: 'direct', measuredTier: 'code' }, routingContext: {},
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].questions.length).toBeLessThanOrEqual(8);
    expect(sent[0].questions.every(q => (q.candidates?.length ?? 0) <= 11)).toBe(true);
    expect(receipt.skippedDecisionKeys).toContain('playbook.select.v1');
    expect(receipt.skippedDecisions).toContainEqual({ decisionKey: 'playbook.select.v1', reason: 'enum-cap' });
    expect(receipt.skippedDecisions).toContainEqual({ decisionKey: 'verification.depth.v1', reason: 'redundant' });
    // Questions with no deterministic baseline cannot be scored, so they are not sent.
    expect(receipt.skippedDecisions.some(d => d.reason === 'no-baseline')).toBe(true);
    expect(sent[0].questions.every(q => !receipt.skippedDecisionKeys.includes(q.decisionKey))).toBe(true);
    expect(receipt.coverage.asked).toBe(sent[0].questions.length);
    expect(receipt.coverage.complete).toBe(false);
    expect(receipt.outcomeClass).toBe('partial');
    expect(sent[0].questions.some(q => q.decisionKey === 'playbook.select.v1')).toBe(false);
  });
});

describe('route shadow labels adapter failures by cause (real child processes)', () => {
  // A killed-on-timeout child used to be reported as 'adapter-spawn-failed' —
  // the decision log claimed the adapter could not start when it ran too long.
  const labelFor = async (stubSource) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-shadow-label-'));
    const previous = process.env.UKIT_DECISION_CLI_PATH;
    try {
      const cli = path.join(dir, 'stub.mjs');
      if (stubSource !== null) fs.writeFileSync(cli, stubSource);
      process.env.UKIT_DECISION_CLI_PATH = cli;
      const rows = [];
      await runRouteDecisionShadow({
        rootDir: dir,
        config: { decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } },
        routeSummary: { intent: { kind: 'bugfix' }, execution: { rigor: 'standard' }, nextActionType: 'implement', executionMode: 'direct', measuredTier: 'code' }, routingContext: {},
        timeoutCapMs: 300,
        appendDecisionImpl: async (_root, row) => { rows.push(row); },
      });
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map(r => r.fallbackCode)).size).toBe(1);
      expect(rows.every(r => r.outcomeClass === 'unavailable' && r.kind === 'fallback')).toBe(true);
      return rows[0].fallbackCode;
    } finally {
      if (previous === undefined) delete process.env.UKIT_DECISION_CLI_PATH;
      else process.env.UKIT_DECISION_CLI_PATH = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('a child that outlives the timeout is deadline-exceeded', async () => {
    expect(await labelFor('setTimeout(() => {}, 8000);\n')).toBe('deadline-exceeded');
  }, 20_000);

  it('a child that exits non-zero stays adapter-spawn-failed', async () => {
    expect(await labelFor('process.exit(1);\n')).toBe('adapter-spawn-failed');
  });

  it('a missing adapter path stays adapter-spawn-failed', async () => {
    expect(await labelFor(null)).toBe('adapter-spawn-failed');
  });
});

describe('P1 unsupported/timeout fallbacks stay deterministic', () => {
  it('review: oversize batch and transport failure keep the deterministic verdict', async () => {
    const findings = Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, severity: i === 0 ? 'critical' : 'minor', summary: 's' }));
    const built = runFixture({ findings });
    expect(built.questions.length).toBeGreaterThan(8);
    const r = await adapter.requestBatch({ statePacket: {}, questions: built.questions }, { transport: () => { throw new Error('network prohibited'); } });
    expect(r.status).toBe('unsupported');
    expect(r.answers).toEqual([]);
  });
});

// Offline server translator (read-only use of the Laya checkout; no server import,
// no network). Skipped when the checkout/venv is absent; UKIT_LAYA_ROOT overrides.
const layaRoot = process.env.UKIT_LAYA_ROOT || '/Volumes/KHOA_EXTENAL/DOCKER_CREATE/LAYA_DECISION';
const py = path.join(layaRoot, 'laya-mlx/.venv/bin/python');
const harness = path.join(layaRoot, 'laya-mlx/tests/ukit_server_contract_offline.py');
describe.skipIf(!fs.existsSync(py) || !fs.existsSync(harness))('P1 score round trip through the Laya server translator (offline)', () => {
  const choice = { decisionKey: 'choice', kind: 'choice', instruction: 'pick', candidates: ['a', 'b'] };
  const noul = { decisionKey: 'noul', kind: 'noul', instruction: 'p' };
  for (const n of [3, 5]) {
    it(`${n}-level ordinal survives as labels; choice and noul unchanged`, (ctx) => {
      const labels = Array.from({ length: n }, (_, i) => `r${i}`);
      const score = { decisionKey: 'score', kind: 'score', instruction: 'Select rigor', candidates: labels };
      const wire = encodeBatch({ model: 'offline-only', statePacket: { synthetic: true }, questions: [choice, noul, score] });
      labels.forEach((label, i) => {
        const run = spawnSync(py, ['-I', harness], { input: JSON.stringify({ wire, answers: { choice: { choice: 'b' }, noul: { noul: 0.75 }, score: { choice: label } } }), encoding: 'utf8', timeout: 30000 });
        // The external harness executes only a subset of server.py's top-level nodes. A NameError raised while it
        // loads those nodes (traceback inside the harness's own exec, before any UKit input is read) means the harness
        // is stale against its own server.py - external, input-independent, outside UKit's control: skip loudly.
        // Any other harness failure (wrong mapping, bad status, other exception) still fails the round trip.
        if (run.status !== 0 && /ukit_server_contract_offline\.py", line \d+, in <module>[\s\S]*NameError: name '\w+' is not defined/.test(run.stderr || '')) {
          console.warn(`[integrationP1] SKIPPED: Laya offline harness is stale against its server.py (${(run.stderr.match(/NameError: .*/) || [''])[0]}); fix it in the LAYA_DECISION checkout`);
          ctx.skip();
        }
        expect(run.status, run.stderr).toBe(0);
        const mapped = JSON.parse(run.stdout);
        expect(mapped.questions.score.criteria).toEqual(labels);
        expect(mapped.questions.score.instructions).toMatch(/Ordered ordinal rubric/);
        const parsed = parseBatchResponse(mapped.response, [choice, noul, score]);
        expect(parsed.answers.map(a => a.value)).toEqual(['b', 0.75, i + 1]);
      });
    });
  }
});

describe('P1 review partial evaluation under the batch cap (single call)', () => {
  const many = () => [
    { id: 'C1', severity: 'critical', summary: 'unsafe' },
    { id: 'I1', severity: 'important', summary: 'bug' },
    ...Array.from({ length: 12 }, (_, i) => ({ id: `M${i}`, severity: 'minor', summary: `nit ${i}` })),
  ];
  const cfg = { decisionPlane: { enabled: true, stage: 'default' } };
  const KEY_ENV = { UKIT_DECISION_API_KEY: 'test-only-decision-key' };
  const approveAll = (batch) => response(batch.questions.map(q => call(q.decisionKey, { value: q.candidates.includes('APPROVED') ? 'APPROVED' : 'Dismissed' })));

  it('asks verdict + semantically changeable findings in ONE batch of at most 8; skipped keep deterministic buckets', async () => {
    const sent = [];
    const transport = async (_url, init) => {
      const wire = JSON.parse(init.body);
      sent.push(wire);
      // Multi-question batches arrive as one combined `decide` tool: one field per question.
      const props = wire.tools[0].function.parameters.properties;
      const args = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v.enum.includes('APPROVED') ? 'APPROVED' : 'Dismissed']));
      const body = response([call(wire.tools[0].function.name, args)]);
      return { ok: true, status: 200, text: async () => JSON.stringify(body) };
    };
    const r = await runReviewVerdict({ findings: many(), config: cfg, transport, env: KEY_ENV });
    expect(sent).toHaveLength(1);
    expect(sent[0].tools).toHaveLength(1);
    expect(Object.keys(sent[0].tools[0].function.parameters.properties).length).toBeLessThanOrEqual(8);
    expect(r.coverage).toMatchObject({ asked: 7, total: 14, reason: 'batch-cap', complete: false });
    expect(r.outcomeClass).not.toBe('accepted');
    // Safety floor sees ALL findings, including ones never sent.
    expect(r.verdict).toBe('CHANGES-REQUESTED');
    const bucket = id => r.buckets.find(b => b.findingId === id);
    expect(bucket('C1').bucket).toBe('Act on');
    expect(bucket('I1').bucket).toBe('Act on');
    expect(r.coverage.skippedFindingIds).toEqual(expect.arrayContaining(['C1', 'I1']));
    expect(bucket('C1').bucketStatus).toBe('deterministic:not-asked');
  });

  it('transport failure keeps the deterministic verdict; only the client\'s existing single retry, same batch', async () => {
    const bodies = [];
    const r = await runReviewVerdict({ findings: many(), config: cfg, env: KEY_ENV, transport: async (_u, init) => { bodies.push(init.body); throw new Error('network prohibited'); } });
    expect(bodies.length).toBeLessThanOrEqual(2);
    expect(new Set(bodies).size).toBe(1);
    expect(r.verdict).toBe('CHANGES-REQUESTED');
    expect(r.verdictSource).toBe('deterministic');
  });
});
