/**
 * agentRuntime/vmEngine.js — decision-first-runtime G4 (DR-06), VM vertical
 * slice, omp-scoped, off-rollout (`decisionRuntime.vm` gates the V-05
 * decision-plane classifyFn default below; deterministic escalation stays
 * the default lane regardless of the flag).
 *
 * Executes a compiled ValidatedPlan (SPEC §4 frozen shape — literal nodes
 * Map, entryNodes, topological order) purely against G1 durable
 * primitives. IR v2 adds wrapper opcodes: PARALLEL fans out to RUN/
 * WAIT_EVENT children through the same activation path and folds when
 * every child is terminal; TIMEOUT wraps one node and resolves on child
 * terminal state or an elapsed deadline swept by deliver()/resume():
 *
 * - cursor + continuations are registered BEFORE the first node activation
 *   (register-before-start is structural; no "start without register" path)
 * - `deliver` consumes continuations idempotently via `consumptionKey` and
 *   applies a deterministic per-node transition table — routine transitions
 *   for known nodes need ZERO classifyFn calls (no external poll)
 * - `resume` replays journals to rebuild state (journal is source of truth;
 *   the plan state file is a rebuildable cache) and marks ambiguous crash
 *   windows `recovery_required` — never auto-replays non-idempotent nodes
 *
 * Journal layout (per node, operationId = `<planInstanceId>:<nodeId>`):
 *   seq1 'operation.transition' {to:'starting'}  — activation record
 *   seq2 'operation.transition' {to:'running'}
 *   seqN delivered SemanticEvent (producer seq, kept verbatim)
 *   seqN+1..  'operation.transition' records {to:'completed'|...}
 * Engine transition records use strictly increasing seq after the delivered
 * event, so the journal stays gap-free and the activation record suppresses
 * any second `startFn` side-effect on replay.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  CONTRACT_VERSION,
  OPERATION_STATES,
  isTerminal,
  validateTransition,
  validateSemanticEvent,
  validateRetry,
  validateClassifyVerdict,
} from './contract.js';
import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { createDecisionClient } from '../../decision/client.js';
import { createVmClassifyFn } from '../../decision/runtimeDecide.js';
import {
  registerContinuation,
  consumeContinuation,
  appendEvent,
  readJournal,
} from './eventStore.js';

const STATE_SET = new Set(OPERATION_STATES);
const PLANS_DIR = 'plans';
const FENCING = { fencingEpoch: 0 };

/** Outcomes that resolve a RUN/WAIT_EVENT node. Undeclared -> recovery_required. */
const NODE_OUTCOMES = Object.freeze({
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
});

export class VmEngineError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'VmEngineError';
    this.code = code;
  }
}

async function pathExists(p) {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function writeFileAtomic(target, data) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  const fh = await fs.open(tmp, 'w');
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(tmp, target);
}


/**
 * Migration contract (decision plane): `classifyFn` is invoked only when the
 * IR itself cannot route an event (see deliver()). It may only consult the
 * decision plane (unic-decision / createDecisionClient registry keys) for a
 * bounded route/escalate answer — never a general LLM call.
 *
 * V-05 default: when no `classifyFn` is injected AND
 * `decisionRuntime.vm.stage` resolves non-'off', the engine installs the
 * bounded runtimeDecide adapter (runtime.node_route.v1 /
 * runtime.node_classify.v1 through `decisionClient` — or the default
 * createDecisionClient when none is injected). Stage 'off' (absent or
 * malformed) leaves `classifyFn` unset → zero decision calls, byte-identical
 * behaviour to the deterministic escalation lane.
 *
 * @param {{dir:string, now?:()=>Date, classifyFn?:Function, startFn?:Function,
 *         hooks?:object, config?:object, decisionClient?:object,
 *         decider?:object}} opts
 */
export function createVmEngine({
  dir,
  now,
  classifyFn,
  startFn,
  hooks,
  config,
  decisionClient,
  decider,
} = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new VmEngineError('malformed_opts', 'dir required');
  }
  // The injected classifyFn always wins; the decision-plane adapter is a
  // stage-gated default for embedders that opt in via runtime config.
  const classify =
    classifyFn
    ?? (resolveDecisionRuntimeStage(config ?? null, 'vm') === 'off'
      ? undefined
      : createVmClassifyFn({
          decider,
          client: decisionClient ?? createDecisionClient({ config }),
        }));
  const clock = typeof now === 'function' ? now : () => new Date();
  const fire = typeof startFn === 'function' ? startFn : async () => {};
  const instances = new Map(); // planInstanceId -> instance
  let closed = false;

  const planPath = (pi) => path.join(dir, PLANS_DIR, `${pi}.json`);
  const opId = (pi, nodeId) => `${pi}:${nodeId}`;
  const obs = () => clock().toISOString();

  function transitionRecord(nodeId, to, seq, extra = {}) {
    return {
      eventId: `vm-${nodeId}-${to}-${seq}-${Math.random().toString(36).slice(2, 10)}`,
      operationId: opId(extra.pi ?? '', nodeId),
      seq,
      eventType: 'operation.transition',
      observedAt: obs(),
      producerVersion: 'ukit-vm',
      contractVersion: CONTRACT_VERSION,
      privacyClass: 'internal',
      artifactRefs: [],
      safePayload: { to, ...(extra.payload ?? {}) },
    };
  }

  async function appendTransition(inst, nodeId, to, payload) {
    // seq allocation follows the JOURNAL cursor (journalSeq), not the
    // deliver-check cursor: a rehydrated instance's deliver cursor is
    // deliberately un-replayed, but transitions must number after the last
    // committed journal record
    const seq = (inst.journalSeq[nodeId] ?? inst.cursors[nodeId].lastSeq) + 1;
    inst.journalSeq[nodeId] = seq;
    inst.cursors[nodeId].lastSeq = Math.max(inst.cursors[nodeId].lastSeq, seq);
    const event = transitionRecord(nodeId, to, seq, { pi: inst.planInstanceId, payload });
    await appendEvent(dir, event, { hooks: { afterAppend: hooks?.afterEventAppend } });
    return event;
  }

  function setNodeState(inst, nodeId, next) {
    const prev = inst.nodes[nodeId].state;
    if (prev === next) return;
    const check = validateTransition(prev, next, FENCING);
    if (!check.ok) {
      throw new VmEngineError(check.code, `${nodeId}: ${prev} -> ${next} rejected (${check.code})`);
    }
    inst.nodes[nodeId].state = next;
  }

  async function moveNode(inst, nodeId, to, payload) {
    setNodeState(inst, nodeId, to);
    await appendTransition(inst, nodeId, to, payload);
  }

  function planStatus(inst) {
    const states = Object.values(inst.nodes).map((n) => n.state);
    if (states.some((s) => s === 'recovery_required')) return 'recovery_required';
    if (!states.every((s) => isTerminal(s))) {
      return states.some((s) => s === 'failed') ? 'failed' : 'running';
    }
    if (states.some((s) => s === 'failed')) return 'failed';
    if (states.some((s) => s === 'cancelled')) return 'cancelled';
    return 'completed';
  }

  async function persist(inst) {
    const nodes = {};
    for (const [id, n] of Object.entries(inst.nodes)) {
      nodes[id] = { state: n.state, attempt: n.attempt, lastEventSeq: n.lastEventSeq };
    }
    const cursor = {};
    for (const [id, c] of Object.entries(inst.cursors)) cursor[id] = c.lastSeq;
    // compiled nodes are persisted so a fresh engine (post-crash process)
    // can rehydrate the instance from disk and replay journals — the plan
    // file is still a cache: journal replay remains authoritative.
    const payload = {
      planInstanceId: inst.planInstanceId,
      planVersion: inst.planVersion,
      status: planStatus(inst),
      nodes,
      cursor,
      recoveryReason: inst.recoveryReason ?? null,
      plan: { nodes: Object.fromEntries(inst.nodeMap), entryNodes: inst.entryNodes },
      contractVersion: CONTRACT_VERSION,
    };
    await hooks?.beforePlanWrite?.(inst.planInstanceId);
    await writeFileAtomic(planPath(inst.planInstanceId), `${JSON.stringify(payload)}\n`);
  }

  function nodeMap(plan) {
    if (plan?.nodes instanceof Map) return plan.nodes;
    if (plan?.nodes && typeof plan.nodes === 'object') return new Map(Object.entries(plan.nodes));
    return new Map();
  }

  function depsSatisfied(inst, node) {
    return (node.deps ?? []).every((d) => inst.nodes[d]?.state === 'completed');
  }

  async function markRecoveryRequired(inst, nodeId, reason) {
    if (nodeId != null && inst.nodes[nodeId] && !isTerminal(inst.nodes[nodeId].state)) {
      await moveNode(inst, nodeId, 'recovery_required', { reason });
    }
    inst.recoveryReason = reason;
    inst.forcedStatus = 'recovery_required';
    // fail closed: dependents never start
    for (const [id, node] of inst.nodeMap) {
      if (id !== nodeId && inst.nodes[id].state === 'queued'
        && (node.deps ?? []).includes(nodeId)) {
        inst.nodes[id].state = 'cancelled';
      }
    }
    // a wrapped child needing recovery is an ambiguous window for the
    // wrapper too — propagate so the wrapper never joins over a child
    // whose side effects cannot be proven
    const wrapperId = nodeId != null ? wrapperOf(inst, nodeId) : null;
    if (wrapperId != null
      && inst.nodes[wrapperId].state !== 'recovery_required'
      && !isTerminal(inst.nodes[wrapperId].state)) {
      await moveNode(inst, wrapperId, 'recovery_required', { reason });
    }
  }

  async function cancelDependents(inst, nodeId) {
    for (const [id, node] of inst.nodeMap) {
      if (inst.nodes[id].state === 'queued' && (node.deps ?? []).includes(nodeId)) {
        inst.nodes[id].state = 'cancelled';
        await cancelDependents(inst, id);
      }
    }
  }

  /** Activate a queued node whose deps are satisfied. */
  async function activate(inst, nodeId, { suppressStart = false } = {}) {
    const node = inst.nodeMap.get(nodeId);
    if (!node || !STATE_SET.has(inst.nodes[nodeId].state)) return;
    if (inst.nodes[nodeId].state !== 'queued') return;

    // activation record lands in the journal BEFORE any side effect so that
    // journal replay never fires startFn twice
    inst.nodes[nodeId].attempt += 1;
    setNodeState(inst, nodeId, 'starting');
    await appendTransition(inst, nodeId, 'starting');

    switch (node.op) {
      case 'RUN': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        if (!suppressStart) {
          await fire(node.spec ?? {}, { planInstanceId: inst.planInstanceId, nodeId, node });
          await hooks?.afterStart?.(nodeId);
        }
        break;
      }
      case 'WAIT_EVENT': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        break;
      }
      case 'BRANCH': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        break;
      }
      case 'COMPLETE': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        await moveNode(inst, nodeId, 'completed');
        await activateDependents(inst, nodeId);
        break;
      }
      case 'ESCALATE': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        await moveNode(inst, nodeId, 'completed', { escalated: true });
        inst.recoveryReason = 'escalated';
        inst.forcedStatus = 'recovery_required';
        break;
      }
      case 'PARALLEL': {
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        // bounded fan-out: children are contained RUN/WAIT_EVENT nodes
        // (deps === [this node] per compilePlan) — each takes the normal
        // register-before-start activation path, deterministically in
        // declared order, so a crash mid fan-out replays child-by-child
        for (const childId of node.children ?? []) {
          await activate(inst, childId, { suppressStart });
        }
        await resolveParallel(inst, nodeId);
        break;
      }
      case 'TIMEOUT': {
        setNodeState(inst, nodeId, 'running');
        inst.nodes[nodeId].startedAt = clock().getTime();
        await appendTransition(inst, nodeId, 'running');
        await activate(inst, node.node, { suppressStart });
        await resolveTimeout(inst, nodeId);
        break;
      }
      default:
        throw new VmEngineError('unknown_opcode', `${nodeId}: ${node.op}`);
    }
  }

  async function activateDependents(inst, nodeId, { suppressStart = false } = {}) {
    for (const [id, node] of inst.nodeMap) {
      if (inst.nodes[id].state === 'queued' && depsSatisfied(inst, inst.nodeMap.get(id))) {
        await activate(inst, id, { suppressStart });
      }
    }
  }

  /** The IR v2 wrapper (PARALLEL parent or TIMEOUT owner) containing nodeId. */
  function wrapperOf(inst, nodeId) {
    for (const [id, node] of inst.nodeMap) {
      if (node.op === 'PARALLEL' && node.children?.includes(nodeId)) return id;
      if (node.op === 'TIMEOUT' && node.node === nodeId) return id;
    }
    return null;
  }

  /**
   * Fold a PARALLEL wrapper once every child is terminal (join: 'all').
   * All-completed -> completed (and dependents activate); any failure wins
   * over cancellation. Deterministic: the first failure/cancellation in
   * declared child order decides the propagated reason.
   */
  async function resolveParallel(inst, nodeId, { suppressStart = false } = {}) {
    const node = inst.nodeMap.get(nodeId);
    if (!node || node.op !== 'PARALLEL') return null;
    if (inst.nodes[nodeId].state !== 'running') return null;
    const children = node.children ?? [];
    if (!children.every((c) => isTerminal(inst.nodes[c]?.state))) return null;

    const failed = children.find((c) => inst.nodes[c].state === 'failed');
    const cancelled = children.find((c) => inst.nodes[c].state === 'cancelled');
    if (failed) {
      await moveNode(inst, nodeId, 'failed', { reason: `child_failed:${failed}` });
      inst.recoveryReason = inst.recoveryReason ?? `parallel_child_failed:${failed}`;
      return { node: nodeId, to: 'failed' };
    }
    if (cancelled) {
      // mirror the RUN cancel path: running -> cancel_pending -> cancelled
      setNodeState(inst, nodeId, 'cancel_pending');
      await appendTransition(inst, nodeId, 'cancel_pending');
      await moveNode(inst, nodeId, 'cancelled', { reason: `child_cancelled:${cancelled}` });
      await cancelDependents(inst, nodeId);
      return { node: nodeId, to: 'cancelled' };
    }
    await moveNode(inst, nodeId, 'completed');
    await activateDependents(inst, nodeId, { suppressStart });
    return { node: nodeId, to: 'completed' };
  }

  /**
   * Resolve a TIMEOUT wrapper when its wrapped node is terminal — the
   * wrapper mirrors the child's terminal state, never inventing an outcome.
   */
  async function resolveTimeout(inst, nodeId, { suppressStart = false } = {}) {
    const node = inst.nodeMap.get(nodeId);
    if (!node || node.op !== 'TIMEOUT') return null;
    const wstate = inst.nodes[nodeId].state;
    if (wstate !== 'running') return null;
    const childId = node.node;
    const cstate = inst.nodes[childId]?.state;
    if (!isTerminal(cstate)) return null;

    if (cstate === 'completed') {
      await moveNode(inst, nodeId, 'completed');
      await activateDependents(inst, nodeId, { suppressStart });
      return { node: nodeId, to: 'completed' };
    }
    if (cstate === 'cancelled') {
      setNodeState(inst, nodeId, 'cancel_pending');
      await appendTransition(inst, nodeId, 'cancel_pending');
      await moveNode(inst, nodeId, 'cancelled', { reason: `child_cancelled:${childId}` });
      await cancelDependents(inst, nodeId);
      return { node: nodeId, to: 'cancelled' };
    }
    await moveNode(inst, nodeId, 'failed', { reason: `child_failed:${childId}` });
    inst.recoveryReason = inst.recoveryReason ?? `timeout_child_failed:${childId}`;
    return { node: nodeId, to: 'failed' };
  }

  /**
   * Fire a TIMEOUT whose deadline elapsed while the wrapped node is still
   * non-terminal. 'fail' marks the wrapped node failed with
   * 'deadline_exceeded' (a non-terminal, non-running wrapped node fails
   * closed to recovery_required — the activation window is ambiguous);
   * 'escalate' routes to ESCALATE semantics (wrapper completes escalated,
   * plan forced recovery_required, wrapped node parked recovery_required).
   */
  async function fireTimeout(inst, nodeId) {
    const node = inst.nodeMap.get(nodeId);
    const childId = node.node;
    const cstate = inst.nodes[childId]?.state;

    if (node.onTimeout === 'escalate') {
      if (!isTerminal(cstate)) {
        await moveNode(inst, childId, 'recovery_required', { reason: 'deadline_exceeded' });
      }
      await moveNode(inst, nodeId, 'completed', { escalated: true, reason: 'deadline_exceeded' });
      inst.recoveryReason = 'escalated';
      inst.forcedStatus = 'recovery_required';
      return { node: nodeId, to: 'completed', escalated: true };
    }
    if (cstate === 'running') {
      await moveNode(inst, childId, 'failed', { reason: 'deadline_exceeded' });
    } else if (!isTerminal(cstate)) {
      await moveNode(inst, childId, 'recovery_required', { reason: 'deadline_exceeded' });
    }
    await moveNode(inst, nodeId, 'failed', { reason: 'deadline_exceeded' });
    inst.recoveryReason = inst.recoveryReason ?? `deadline_exceeded:${childId}`;
    return { node: nodeId, to: 'failed' };
  }

  /**
   * Every TIMEOUT whose deadline elapsed while it is still running fires
   * now — deterministic against the engine clock, journal-first like any
   * other transition. Called from deliver() (before the delivered event is
   * evaluated, so a deadline wins a same-instant race) and resume().
   */
  async function sweepTimeouts(inst, { suppressStart = false } = {}) {
    const nowMs = clock().getTime();
    const results = [];
    for (const [id, node] of inst.nodeMap) {
      if (node.op !== 'TIMEOUT') continue;
      const rec = inst.nodes[id];
      if (rec.state !== 'running' || rec.startedAt == null) continue;
      if (nowMs - rec.startedAt < node.deadlineMs) continue;
      const childState = inst.nodes[node.node]?.state;
      results.push(isTerminal(childState)
        ? await resolveTimeout(inst, id, { suppressStart })
        : await fireTimeout(inst, id));
    }
    return results.filter(Boolean);
  }

  /** A wrapped child resolved — fold its wrapper (no-op when none exists). */
  async function onChildResolved(inst, nodeId, { suppressStart = false } = {}) {
    const wrapperId = wrapperOf(inst, nodeId);
    if (wrapperId == null) return null;
    const wrapper = inst.nodeMap.get(wrapperId);
    return wrapper.op === 'TIMEOUT'
      ? resolveTimeout(inst, wrapperId, { suppressStart })
      : resolveParallel(inst, wrapperId, { suppressStart });
  }

  function findWaiting(inst, event) {
    const nodeId = event.operationId.slice(inst.planInstanceId.length + 1);
    const node = inst.nodeMap.get(nodeId);
    if (!node) return { nodeId, node: null, matched: false };
    const sel = node.selector;
    const matched = inst.nodes[nodeId]?.state === 'running'
      && sel && sel.eventType === event.eventType
      && (!sel.fields || Object.entries(sel.fields).every(([k, v]) => event.safePayload?.[k] === v));
    return { nodeId, node, matched };
  }

  /** One continuation is consumed once, so each attempt of a node needs its own. */
  async function armContinuation(inst, nodeId, node, attempt = 1) {
    const suffix = attempt > 1 ? `:${attempt}` : '';
    const rec = await registerContinuation(dir, {
      continuationId: `cont-${inst.planInstanceId}-${nodeId}${suffix}`,
      planVersion: inst.planVersion,
      nodeId,
      operationId: opId(inst.planInstanceId, nodeId),
      afterSeq: 0,
      selector: node.selector,
      consumptionKey: `${inst.planInstanceId}:${nodeId}${suffix}`,
    });
    inst.continuations[nodeId] = rec.continuationId;
  }

  /** Apply the deterministic per-node transition table for a consumed event. */
  async function applyOutcome(inst, nodeId, node, outcome, event, { suppressStart = false } = {}) {
    const rec = inst.nodes[nodeId];
    rec.lastEventSeq = event.seq;

    if (node.op === 'BRANCH') {
      const field = node.selector?.field ?? 'branch';
      const value = event.safePayload?.[field];
      const target = node.branches?.[value];
      if (target == null || !inst.nodeMap.has(target)) {
        await markRecoveryRequired(inst, nodeId, `unknown_branch:${String(value)}`);
        return { node: nodeId, to: 'recovery_required' };
      }
      await moveNode(inst, nodeId, 'completed', { branch: value, target });
      for (const other of Object.values(node.branches ?? {})) {
        if (other !== target && inst.nodes[other]?.state === 'queued') {
          inst.nodes[other].state = 'cancelled';
          await cancelDependents(inst, other);
        }
      }
      await activate(inst, target, { suppressStart });
      return { node: nodeId, to: 'completed', branch: value };
    }

    // PARALLEL/TIMEOUT consume no external events — a classified route to a
    // wrapper fails closed instead of silently completing it (wrappers only
    // resolve from their contained nodes' states)
    if (node.op === 'PARALLEL' || node.op === 'TIMEOUT') {
      await markRecoveryRequired(inst, nodeId, `unroutable_event:${node.op}`);
      return { node: nodeId, to: 'recovery_required' };
    }

    // RUN / WAIT_EVENT
    const to = NODE_OUTCOMES[outcome];
    if (to == null) {
      await markRecoveryRequired(inst, nodeId, `undeclared_outcome:${String(outcome)}`);
      return { node: nodeId, to: 'recovery_required' };
    }
    if (to === 'cancelled') {
      // node can't self-transition to cancelled from running per G1 table;
      // route through cancel_pending
      setNodeState(inst, nodeId, 'cancel_pending');
      await appendTransition(inst, nodeId, 'cancel_pending');
      await moveNode(inst, nodeId, 'cancelled');
      await cancelDependents(inst, nodeId);
      await onChildResolved(inst, nodeId, { suppressStart });
      return { node: nodeId, to: 'cancelled' };
    }
    if (to === 'completed') {
      await moveNode(inst, nodeId, 'completed');
      await activateDependents(inst, nodeId, { suppressStart });
      await onChildResolved(inst, nodeId, { suppressStart });
    } else {
      // 'failed': bounded auto-retry only for AUTO_RETRYABLE classes per
      // validateRetry — the retry edge is running->retry_pending->running,
      // so it must be attempted BEFORE the terminal 'failed' transition
      const cls = node.retry?.sideEffectClass ?? 'write';
      const policy = { maxAttempts: node.retry?.maxAttempts ?? 1 };
      const retry = validateRetry(cls, rec.attempt + 1, policy);
      if (retry.ok) {
        // the first attempt consumed the node's continuation; without a new
        // one the retry's outcome is refused as a duplicate
        if (inst.continuations[nodeId] != null) {
          await armContinuation(inst, nodeId, node, rec.attempt + 1);
        }
        setNodeState(inst, nodeId, 'retry_pending');
        await appendTransition(inst, nodeId, 'retry_pending');
        setNodeState(inst, nodeId, 'running');
        await appendTransition(inst, nodeId, 'running');
        rec.attempt += 1;
        if (!suppressStart) await fire(node.spec ?? {}, { planInstanceId: inst.planInstanceId, nodeId, node });
        return { node: nodeId, to: 'running' };
      }
      await moveNode(inst, nodeId, 'failed', { reason: retry.code });
      inst.recoveryReason = inst.recoveryReason ?? `node_failed:${nodeId}:${retry.code}`;
      await onChildResolved(inst, nodeId, { suppressStart });
    }
    return { node: nodeId, to };
  }

  async function escalateUnclassified(inst, event) {
    inst.recoveryReason = `unclassifiable:${event.eventId}`;
    inst.forcedStatus = 'recovery_required';
    // terminal-record in the plan's own operation journal space: mark every
    // still-waiting node recovery_required so resume folds identically
    for (const [id] of inst.nodeMap) {
      if (!isTerminal(inst.nodes[id].state) && inst.nodes[id].state !== 'queued') {
        await moveNode(inst, id, 'recovery_required', { reason: 'unclassifiable_event' });
        break;
      }
    }
    await persist(inst);
    return { consumed: false, code: 'escalated' };
  }

  // ----------------------------------------------------------------- API

  async function start(plan, opts = {}) {
    if (closed) throw new VmEngineError('engine_closed', 'close() called');
    const nodes = nodeMap(plan);
    if (nodes.size === 0 || !Array.isArray(plan?.entryNodes) || plan.entryNodes.length === 0) {
      return { unsupported: true, code: 'malformed_plan' };
    }

    const planInstanceId = `pi-${clock().getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const inst = {
      planInstanceId,
      planVersion: plan.planVersion,
      nodeMap: nodes,
      entryNodes: plan.entryNodes,
      nodes: {},
      cursors: {},
      journalSeq: {},
      continuations: {},
      recoveryReason: null,
      forcedStatus: null,
    };
    for (const [id] of nodes) {
      inst.nodes[id] = { state: 'queued', attempt: 0, lastEventSeq: 0, startedAt: null };
      inst.cursors[id] = { lastSeq: 0, seenEventIds: new Set() };
      inst.journalSeq[id] = 0;
    }
    instances.set(planInstanceId, inst);

    // 1) cursor + continuations registered BEFORE any node activation
    for (const [id, node] of nodes) {
      if (node.selector) {
        await armContinuation(inst, id, node);
      }
    }
    await persist(inst);

    // 2) activate entry nodes (first startFn call happens only now)
    for (const id of plan.entryNodes) {
      await activate(inst, id);
    }
    await persist(inst);
    return { planInstanceId };
  }

  /**
   * Rehydrate an instance from the persisted plan file after the owning
   * process dropped (real crash). The file seeds nodeMap/continuations/
   * bookkeeping only — journal replay in `resume` stays authoritative.
   */
  async function ensureInst(planInstanceId) {
    let inst = instances.get(planInstanceId);
    if (inst) return inst;
    const file = planPath(planInstanceId);
    if (!(await pathExists(file))) return null;
    let raw;
    try {
      raw = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      // corrupt plan file — rehydration impossible; deliver degrades to
      // 'unroutable' and resume/state surface 'unknown_plan'
      return null;
    }
    const nodeMap = new Map(Object.entries(raw.plan?.nodes ?? {}));
    if (nodeMap.size === 0) return null;
    inst = {
      planInstanceId,
      planVersion: raw.planVersion,
      nodeMap,
      entryNodes: raw.plan?.entryNodes ?? [],
      nodes: {},
      cursors: {},
      journalSeq: {},
      continuations: {},
      recoveryReason: raw.recoveryReason ?? null,
      forcedStatus: null,
    };
    for (const [id] of nodeMap) {
      const seed = raw.nodes?.[id] ?? {};
      inst.nodes[id] = {
        state: seed.state ?? 'queued',
        attempt: seed.attempt ?? 0,
        lastEventSeq: seed.lastEventSeq ?? 0,
        startedAt: null, // journal-derived below; never trusted from the cache
      };
      inst.cursors[id] = { lastSeq: 0, seenEventIds: new Set() };
      inst.journalSeq[id] = 0;
    }
    // Seed transition seq allocation from the journal tail (journal is truth):
    // the deliver-check cursor stays memory-only — replaying it would break
    // journaled-but-unconsumed redelivery — but appendTransition MUST continue
    // numbering where the journal ended or every post-crash transition lands
    // on an already-committed seq
    for (const [id] of nodeMap) {
      for await (const ev of readJournal(dir, opId(planInstanceId, id))) {
        inst.journalSeq[id] = ev.seq;
        // a TIMEOUT deadline is anchored to the FIRST activation record's
        // journal timestamp — replay must land on the same deadline
        if (ev.eventType === 'operation.transition' && ev.safePayload?.to === 'starting'
          && inst.nodes[id].startedAt == null) {
          inst.nodes[id].startedAt = Date.parse(ev.observedAt) || null;
        }
      }
    }
    // continuation registration survived the crash on disk — recover the ids
    try {
      const lines = (await fs.readFile(path.join(dir, 'continuations.jsonl'), 'utf8'))
        .split('\n').filter(Boolean);
      for (const line of lines) {
        let c;
        // one torn line must not drop every recovered continuation
        try { c = JSON.parse(line); } catch { continue; }
        const nid = c.operationId?.startsWith(`${planInstanceId}:`)
          ? c.operationId.slice(planInstanceId.length + 1) : null;
        if (nid && inst.nodeMap.has(nid)) inst.continuations[nid] = c.continuationId;
      }
    } catch (err) {
      // ENOENT == never registered — hydrate with zero continuations. Any
      // other fs fault (EACCES/EMFILE/corrupt read) must surface: swallowing
      // it would silently drop every durable registration and chain into the
      // journal/consume divergence below
      if (err?.code !== 'ENOENT') throw err;
    }
    instances.set(planInstanceId, inst);
    return inst;
  }

  async function deliver(event) {
    if (closed) throw new VmEngineError('engine_closed', 'close() called');
    const shape = validateSemanticEvent(event);
    if (!shape.ok) return { consumed: false, code: shape.code };

    const sep = event.operationId.indexOf(':');
    const pi = sep > 0 ? event.operationId.slice(0, sep) : null;
    const inst = pi ? await ensureInst(pi) : null;
    if (!inst) return { consumed: false, code: 'unroutable' };

    // fire elapsed TIMEOUT deadlines before the delivered event is
    // evaluated: a deadline wins the same-instant race (deterministic),
    // and journaled wrapper folds replay identically on resume
    const swept = await sweepTimeouts(inst);
    const { nodeId, node, matched } = findWaiting(inst, event);
    const cursor = inst.cursors[nodeId] ?? { lastSeq: 0, seenEventIds: new Set() };

    // ordering: known eventId -> duplicate; seq <= cursor -> out_of_order;
    // anything else is checked for causality vs the journal on append
    if (cursor.seenEventIds.has(event.eventId)) {
      return { consumed: false, code: 'duplicate' };
    }
    if (event.seq <= cursor.lastSeq) {
      return { consumed: false, code: 'out_of_order' };
    }

    // classify only when the IR itself cannot route the event (G4-FR05);
    // classifyFn may consult the decision plane for bounded route/escalate
    // answers only — never a general LLM call (see createVmEngine opts). A
    // throwing classifyFn or a malformed verdict is an unclassifiable event,
    // never a hard failure (V-05 never-throws contract).
    let outcome = event.safePayload?.outcome;
    let targetMatched = matched;
    if (!targetMatched) {
      if (typeof classify !== 'function') {
        return escalateUnclassified(inst, event);
      }
      let verdict = null;
      try {
        verdict = await classify(event, { planInstanceId: pi, nodeId, node });
      } catch {
        verdict = null;
      }
      if (validateClassifyVerdict(verdict).ok && verdict.action === 'route') {
        outcome = verdict.outcome;
        targetMatched = node != null && inst.nodes[nodeId]?.state === 'running';
      } else {
        return escalateUnclassified(inst, event);
      }
    }
    if (!targetMatched) return escalateUnclassified(inst, event);
    // routed-but-unregistered node: escalating BEFORE appendEvent keeps the
    // journal honest — a journaled event whose continuation lookup then throws
    // leaves disk claiming a delivery memory rejected (divergence on resume)
    if (inst.continuations[nodeId] == null) return escalateUnclassified(inst, event);

    // journal the delivered event BEFORE consumption record: a crash between
    // the two leaves a journal event replay will re-apply idempotently;
    // a second delivery of the same eventId is still a consume no-op
    try {
      await appendEvent(dir, event, { hooks: { afterAppend: hooks?.afterEventAppend } });
    } catch (err) {
      if (err?.code === 'out_of_order') return { consumed: false, code: 'out_of_order' };
      throw err;
    }
    cursor.lastSeq = event.seq;
    cursor.seenEventIds.add(event.eventId);
    inst.journalSeq[nodeId] = event.seq; // committed delivered event is also the journal tail

    const cont = await consumeContinuation(dir, inst.continuations[nodeId], event);
    if (!cont.consumed && cont.duplicate) {
      return { consumed: false, code: 'duplicate' };
    }

    const transitions = [...swept, await applyOutcome(inst, nodeId, node, outcome, event)];
    await persist(inst);
    return { consumed: true, transitions };
  }

  /**
   * Rebuild instance state by replaying journals (journal is truth). Already-
   * journaled activations suppress startFn; non-idempotent nodes caught in a
   * crash window resolve to recovery_required — never auto-replayed.
   */
  async function resume(planInstanceId) {
    const inst = await ensureInst(planInstanceId);
    if (!inst) throw new VmEngineError('unknown_plan', planInstanceId);
    const report = { planInstanceId, replayedEvents: 0, recovered: [], recoveryRequired: [] };

    for (const [nodeId, node] of inst.nodeMap) {
      const cursor = inst.cursors[nodeId];
      let derived = null;
      let delivered = [];
      for await (const ev of readJournal(dir, opId(planInstanceId, nodeId))) {
        report.replayedEvents += 1;
        cursor.lastSeq = ev.seq;
        cursor.seenEventIds.add(ev.eventId);
        if (ev.eventType === 'operation.transition' && ev.safePayload?.to) {
          derived = ev.safePayload.to;
          // deadline anchor for TIMEOUT wrappers: the journaled activation
          // timestamp, identical across replay (never the resume clock)
          if (ev.safePayload.to === 'starting' && inst.nodes[nodeId].startedAt == null) {
            inst.nodes[nodeId].startedAt = Date.parse(ev.observedAt) || null;
          }
        } else {
          delivered.push(ev);
        }
      }
      if (derived != null) inst.nodes[nodeId].state = derived;

      const state = inst.nodes[nodeId].state;
      if (isTerminal(state)) continue;

      // crash window: running/starting node with non-idempotent side effects
      // cannot prove whether its side effect landed
      const cls = node.retry?.sideEffectClass ?? 'write';
      const retryable = validateRetry(cls, 2, { maxAttempts: node.retry?.maxAttempts ?? 1 }).ok;
      if (!retryable && (state === 'starting' || state === 'running') && delivered.length === 0 && node.op === 'RUN') {
        // only ambiguous if its activation record exists but no outcome yet —
        // that is exactly "side effect may have fired"
        await markRecoveryRequired(inst, nodeId, `crash_window:${cls}`);
        report.recoveryRequired.push(nodeId);
        continue;
      }
      // re-apply pending delivered events not yet folded into a transition
      for (const ev of delivered) {
        const outcome = ev.safePayload?.outcome;
        await applyOutcome(inst, nodeId, node, outcome, ev, { suppressStart: true });
        report.recovered.push(nodeId);
      }
      if (inst.nodes[nodeId].state === 'queued' && depsSatisfied(inst, node)) {
        await activate(inst, nodeId, { suppressStart: true });
      }
    }

    // IR v2 wrapper post-pass: wrappers replay no journal of their own
    // outcome — they join/resolve deterministically from child states.
    // A crash between fan-out and join is folded here: completed children
    // are never re-activated (their journals are terminal), queued children
    // of an already-started wrapper re-arm via the suppressed activation
    // path, and a non-idempotent child still mid-flight already resolved
    // to recovery_required in the main loop above (propagated to the
    // wrapper by markRecoveryRequired).
    for (const [nodeId, node] of inst.nodeMap) {
      const wstate = inst.nodes[nodeId].state;
      if (node.op === 'PARALLEL' && (wstate === 'starting' || wstate === 'running')) {
        if (wstate === 'starting') await moveNode(inst, nodeId, 'running');
        // a crash between the child's recovery record and the wrapper
        // propagation leaves the join hanging — propagate on replay
        if ((node.children ?? []).some((c) => inst.nodes[c]?.state === 'recovery_required')) {
          await moveNode(inst, nodeId, 'recovery_required', { reason: 'child_recovery' });
          continue;
        }
        for (const childId of node.children ?? []) {
          if (inst.nodes[childId].state === 'queued') {
            await activate(inst, childId, { suppressStart: true });
          }
        }
        const folded = await resolveParallel(inst, nodeId);
        if (folded) report.recovered.push(nodeId);
      }
      if (node.op === 'TIMEOUT' && (wstate === 'starting' || wstate === 'running')) {
        if (wstate === 'starting') await moveNode(inst, nodeId, 'running');
        if (inst.nodes[node.node]?.state === 'queued') {
          await activate(inst, node.node, { suppressStart: true });
        }
        const resolved = isTerminal(inst.nodes[node.node]?.state)
          ? await resolveTimeout(inst, nodeId)
          : (await sweepTimeouts(inst)).length > 0;
        if (resolved) report.recovered.push(nodeId);
      }
    }
    await persist(inst);
    report.status = inst.forcedStatus ?? planStatus(inst);
    return report;
  }

  async function state(planInstanceId) {
    const inst = instances.get(planInstanceId);
    if (!inst) {
      const file = planPath(planInstanceId);
      if (await pathExists(file)) {
        try {
          const raw = JSON.parse(await fs.readFile(file, 'utf8'));
          if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) return raw;
        } catch { /* corrupt plan file — same surface as missing file */ }
      }
      throw new VmEngineError('unknown_plan', planInstanceId);
    }
    const nodes = {};
    for (const [id, n] of Object.entries(inst.nodes)) {
      nodes[id] = { state: n.state, attempt: n.attempt, lastEventSeq: n.lastEventSeq };
    }
    const cursor = {};
    for (const [id, c] of Object.entries(inst.cursors)) cursor[id] = c.lastSeq;
    const status = inst.forcedStatus ?? planStatus(inst);
    return {
      planInstanceId,
      planVersion: inst.planVersion,
      status,
      nodes,
      cursor,
      ...(inst.recoveryReason ? { recoveryReason: inst.recoveryReason } : {}),
    };
  }

  async function close() {
    closed = true;
    for (const inst of instances.values()) {
      await persist(inst);
    }
  }

  return { start, deliver, resume, state, close };
}
