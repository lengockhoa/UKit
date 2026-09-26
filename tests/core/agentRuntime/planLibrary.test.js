import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { compilePlan } from '../../../src/core/agentRuntime/planCompiler.js';
import { listPlanIds, loadPlan, loadPlanLibrary, PLAN_PINS }
  from '../../../src/core/agentRuntime/planLibrary.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';

const PLANS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../src/core/agentRuntime/plans',
);

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-planlib-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

/** Semantic event mirroring the vmEngine fixture shape. */
function evt(operationId, overrides = {}) {
  return {
    eventId: `evt-${operationId}`,
    operationId,
    seq: 3, // node journal already holds seq1 starting + seq2 running
    eventType: 'operation.completed',
    observedAt: '2026-09-27T00:00:00.000Z',
    producerVersion: '3.1.9',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { outcome: 'completed' },
    ...overrides,
  };
}

/**
 * Drive a compiled plan to completion by feeding each runnable node its
 * matching event (BRANCH deterministically takes its first declared key).
 * Returns the per-deliver transition records plus per-step state snapshot.
 */
async function runPlan(entry, runDir) {
  const engine = createVmEngine({ dir: runDir, startFn: async () => {} });
  const { planInstanceId: pi } = await engine.start(entry.plan);
  const opId = (nodeId) => `${pi}:${nodeId}`;
  const trace = [];
  for (const nodeId of entry.plan.order) {
    const node = entry.plan.nodes.get(nodeId);
    let r = null;
    if (node.op === 'RUN' || node.op === 'WAIT_EVENT') {
      r = await engine.deliver(evt(opId(nodeId), {
        eventType: node.selector?.eventType ?? 'operation.completed',
        safePayload: { outcome: 'completed' },
      }));
    } else if (node.op === 'BRANCH') {
      const field = node.selector?.field ?? 'branch';
      r = await engine.deliver(evt(opId(nodeId), {
        eventType: 'branch.selected',
        safePayload: { [field]: Object.keys(node.branches)[0] },
      }));
    }
    if (r) {
      trace.push({
        node: nodeId,
        consumed: r.consumed,
        transitions: (r.transitions ?? []).map((t) => ({ node: t.node, to: t.to })),
      });
    }
  }
  const st = await engine.state(pi);
  const finalStates = {};
  for (const [id, s] of Object.entries(st.nodes)) finalStates[id] = s.state;
  await engine.close();
  return { trace, finalStates, status: st.status };
}

describe('planLibrary', () => {
  it('lists the shipped seed plans', () => {
    expect(listPlanIds()).toEqual([
      'bugfix-loop',
      'flag-promotion',
      'handoff-review-batch',
      'release-check',
    ]);
  });

  it('compiles every seed plan into a ValidatedPlan with a stable irHash', () => {
    const catalog = loadPlanLibrary();
    for (const [id, entry] of Object.entries(catalog)) {
      expect(entry.ok, `${id} failed to compile: ${JSON.stringify(entry.errors)}`).toBe(true);
      expect(entry.plan.nodes.size).toBeGreaterThan(0);
      expect(entry.plan.order.length).toBe(entry.plan.nodes.size);
      expect(entry.plan.entryNodes.length).toBeGreaterThan(0);
      expect(entry.planVersion ?? entry.plan.planVersion).toMatch(/^[0-9a-f]{16}$/);
      expect(entry.irHash).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('ships a spec text source with every reference plan', () => {
    const catalog = loadPlanLibrary();
    for (const [id, entry] of Object.entries(catalog)) {
      expect(entry.ok).toBe(true);
      expect(typeof entry.specText, `${id} missing specText`).toBe('string');
      expect(entry.specText.length, `${id} specText is empty`).toBeGreaterThan(0);
      expect(typeof entry.description).toBe('string');
    }
  });

  it('irHash is a hash of the artifact bytes — same bytes, same hash', () => {
    for (const id of listPlanIds()) {
      const raw = fsSync.readFileSync(path.join(PLANS_DIR, `${id}.json`), 'utf8');
      const expected = createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
      const entry = loadPlan(id);
      expect(entry.ok).toBe(true);
      expect(entry.irHash).toBe(expected);
    }
  });

  it('planVersion is input-order independent (canonical IR bytes)', () => {
    const entry = loadPlan('release-check');
    expect(entry.ok).toBe(true);
    const ir = JSON.parse(fsSync.readFileSync(path.join(PLANS_DIR, 'release-check.json'), 'utf8'));
    // Same DAG, nodes listed in reverse — topo order is still forced by the
    // linear chain, so the canonical bytes and planVersion must not change.
    const reordered = { nodes: [...ir.nodes].reverse() };
    const result = compilePlan(reordered);
    expect(result.ok).toBe(true);
    expect(result.plan.planVersion).toBe(entry.plan.planVersion);
  });

  it('irHash is deterministic across loads (replay determinism of the artifact)', () => {
    const a = loadPlan('bugfix-loop');
    const b = loadPlan('bugfix-loop');
    expect(a.ok && b.ok).toBe(true);
    expect(a.irHash).toBe(b.irHash);
    expect(a.plan.planVersion).toBe(b.plan.planVersion);
  });

  it.each(listPlanIds())('replay determinism: %s produces the same transition trace twice', async (id) => {
    const entry = loadPlan(id);
    expect(entry.ok).toBe(true);
    const dirA = path.join(dir, `a-${id}`);
    const dirB = path.join(dir, `b-${id}`);
    const runA = await runPlan(entry, dirA);
    const runB = await runPlan(entry, dirB);
    expect(runA.trace).toEqual(runB.trace);
    expect(runA.finalStates).toEqual(runB.finalStates);
    expect(runA.status).toBe(runB.status);
    // Every node must reach a terminal state (untaken branches end cancelled).
    for (const state of Object.values(runA.finalStates)) {
      expect(['completed', 'cancelled']).toContain(state);
    }
  });

  it('rejects malformed artifacts with ok:false, never throws, no partial plan', async () => {
    await fs.writeFile(path.join(dir, 'bad-json.json'), '{ not json', 'utf8');
    const badJson = loadPlan('bad-json', { plansDir: dir });
    expect(badJson.ok).toBe(false);
    expect(badJson.errors[0].code).toBe('plan_malformed');
    expect(badJson.plan).toBeUndefined();

    await fs.writeFile(path.join(dir, 'bad-ir.json'), JSON.stringify({
      planId: 'bad-ir',
      nodes: [{ id: 'x', op: 'NOPE', deps: [] }],
    }), 'utf8');
    const badIr = loadPlan('bad-ir', { plansDir: dir });
    expect(badIr.ok).toBe(false);
    expect(badIr.errors.length).toBeGreaterThan(0);
    expect(badIr.plan).toBeUndefined();
  });

  it('planVersion pins: shipped plans match PLAN_PINS; drift errors cleanly', async () => {
    // Every shipped plan compiles to its pinned version.
    for (const [id, pinned] of Object.entries(PLAN_PINS)) {
      const entry = loadPlan(id);
      expect(entry.ok, `${id} drifted from pin ${pinned}`).toBe(true);
      expect(entry.plan.planVersion).toBe(pinned);
      expect(entry.planVersion).toBe(pinned);
    }

    // A stale pin against the real artifact -> clean mismatch, not silent pass.
    const drift = loadPlan('bugfix-loop', { pins: { 'bugfix-loop': 'deadbeefdeadbeef' } });
    expect(drift.ok).toBe(false);
    expect(drift.errors[0].code).toBe('plan_version_mismatch');
    expect(drift.errors[0].expected).toBe('deadbeefdeadbeef');
    expect(drift.plan).toBeUndefined();

    // An unpinned plan outside the release catalog still loads fine.
    await fs.writeFile(path.join(dir, 'draft-plan.json'), JSON.stringify({
      planId: 'draft-plan',
      nodes: [
        {
          id: 'step', op: 'RUN', deps: [], timeoutMs: 1000,
          selector: { eventType: 'operation.completed' },
          spec: { cmd: 'noop', sideEffects: ['pure'], writes: [], allowedPaths: [] },
        },
        { id: 'done', op: 'COMPLETE', deps: ['step'] },
      ],
    }), 'utf8');
    const draft = loadPlan('draft-plan', { plansDir: dir });
    expect(draft.ok).toBe(true);
  });

  it('escalate node of handoff-review-batch is terminal-side of the BRANCH', () => {
    const entry = loadPlan('handoff-review-batch');
    expect(entry.ok).toBe(true);
    const gate = entry.plan.nodes.get('gate');
    expect(gate.op).toBe('BRANCH');
    expect(entry.plan.nodes.get('escalate').op).toBe('ESCALATE');
    expect(Object.values(gate.branches)).toContain('escalate');
  });

  it('rejects a bad plan id and a missing plan without throwing', () => {
    expect(loadPlan('../escape')).toEqual({ ok: false, errors: [{ code: 'invalid_plan_id', planId: '../escape' }] });
    const missing = loadPlan('no-such-plan');
    expect(missing.ok).toBe(false);
    expect(missing.errors[0].code).toBe('plan_not_found');
  });
});

describe('planLibrary — IR v2 flag gate (V-01)', () => {
  const v2Plan = () => ({
    planId: 'v2-fan',
    nodes: [
      { id: 'fan', op: 'PARALLEL', deps: [], children: ['a', 'b'] },
      {
        id: 'a', op: 'RUN', deps: ['fan'], timeoutMs: 1000,
        selector: { eventType: 'task.done' },
        spec: { cmd: 'probe', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
      },
      { id: 'b', op: 'WAIT_EVENT', deps: ['fan'], timeoutMs: 1000, selector: { eventType: 'task.done' } },
      { id: 'done', op: 'COMPLETE', deps: ['fan'] },
    ],
  });

  async function writePlanDoc(doc) {
    await fs.writeFile(path.join(dir, `${doc.planId}.json`), JSON.stringify(doc), 'utf8');
  }

  it('vm stage off + undeclared artifact -> ir_v2_disabled; non-off stage enables', async () => {
    await writePlanDoc(v2Plan());
    const off = loadPlan('v2-fan', { plansDir: dir, pins: {} });
    expect(off.ok).toBe(false);
    expect(off.errors.map((e) => e.code)).toContain('ir_v2_disabled');

    // every non-off stage opens v2 parsing
    for (const stage of ['shadow', 'canary', 'default']) {
      const on = loadPlan('v2-fan', {
        plansDir: dir,
        pins: {},
        config: { decisionRuntime: { vm: { stage } } },
      });
      expect(on.ok, `stage=${stage}`).toBe(true);
      expect(on.plan.irVersion).toBe('v2');
    }
  });

  it('artifact planVersion:\'v2\' loads even with the vm stage off', async () => {
    const doc = v2Plan();
    doc.planVersion = 'v2';
    await writePlanDoc(doc);
    const entry = loadPlan('v2-fan', { plansDir: dir, pins: {} });
    expect(entry.ok, JSON.stringify(entry.errors)).toBe(true);
    expect(entry.plan.irVersion).toBe('v2');
  });
});
