/**
 * agentRuntime/shadowRun.js — agent-VM live-path driver (D-02/D-03).
 *
 * The shadow driver makes `decisionRuntime.vm` ≥ 'shadow' actually produce
 * evidence: it loads a pinned reference plan via `planLibrary.loadPlan`,
 * runs it inside a real `createVmEngine` rooted at
 * `.ukit/storage/agent-runtime/shadow/<planId>/`, and feeds each activated
 * node a deterministic synthetic event:
 *
 *   RUN / WAIT_EVENT  → <node.selector.eventType> (default
 *                       'operation.completed') with
 *                       safePayload { outcome:'completed', ...selector.fields }
 *   BRANCH            → <node.selector.eventType> (default 'branch.selected')
 *                       with safePayload { [selector.field]: <first declared
 *                       choice> }
 *   COMPLETE          → resolved by the engine itself (no external event)
 *
 * `startFn` is a noop — shadow runs measure VM/decision-plane behaviour
 * (journals, continuations, classify verdicts on unclassifiable events),
 * never real operation side effects. The run is deterministic modulo the
 * decision model: selector-matched events never call classifyFn; an
 * unroutable node degrades to the deterministic escalation lane
 * (recovery_required) exactly as the V-05 contract requires.
 *
 * Never throws: every failure resolves to a typed
 * `{ ok:false, code, reason }` — `stage_off` (decisionRuntime.vm 'off' →
 * zero filesystem writes, G-D1), plan-load error codes verbatim from
 * loadPlan, `malformed_plan`, `unknown_plan_id`, `engine_error`,
 * `unterminated` (bounded-loop guard tripped).
 *
 * Evidence (D-03): each run appends one JSONL record to
 * `.ukit/storage/agent-runtime/evidence/<key>.jsonl`
 * `{planId, irHash, planVersion, planInstanceId, status, transitions,
 *   wallMs, qualityDelta, wallP95Ratio, costRatio, forbidden, at}` —
 * qualityDelta/wallP95Ratio/costRatio stay `null` until a measured
 * baseline exists (promotion.js treats missing metrics as non-passing,
 * so shadow evidence can never self-promote). The file rotates to
 * `<key>.jsonl.1` at 256 KiB (single generation, bounded). Callers may
 * pass `evidence:false` to skip the append (tests, dry probing).
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { isTerminal, CONTRACT_VERSION } from './contract.js';
import { createVmEngine } from './vmEngine.js';
import { loadPlan } from './planLibrary.js';

const RUNTIME_REL = path.join('.ukit', 'storage', 'agent-runtime');
const EVIDENCE_REL = path.join('evidence');
const EVIDENCE_MAX_BYTES = 256 * 1024;

/** Bounded driver loop: every step delivers ≥1 event, so a correct engine
 * always terminates well inside this bound — tripping it means a driver or
 * engine fault, surfaced as `unterminated` rather than an infinite await. */
const maxSteps = (nodeCount) => nodeCount * 8 + 16;

const KEY_RE = /^[a-z0-9][a-z0-9-]*$/;

function refuse(code, reason) {
  return Object.freeze({ ok: false, code, reason });
}

function runtimeDir(projectRoot) {
  return path.join(projectRoot, RUNTIME_REL);
}

export function evidenceFilePath(projectRoot, key = 'vm') {
  return path.join(runtimeDir(projectRoot), EVIDENCE_REL, `${key}.jsonl`);
}

/**
 * Append one evidence record (single JSON line) to the bounded store.
 * Rotation: one generation (`<key>.jsonl.1`), renamed aside before append
 * when the file would exceed EVIDENCE_MAX_BYTES. Never throws.
 *
 * @param {string} projectRoot
 * @param {object} record JSON-serializable run record
 * @param {{key?: string}} [opts]
 * @returns {Promise<{ok:true, bytes:number}|{ok:false, code:string, reason:string}>}
 */
export async function appendEvidence(projectRoot, record, { key = 'vm' } = {}) {
  if (typeof projectRoot !== 'string' || projectRoot === '') {
    return refuse('invalid_root', 'projectRoot required');
  }
  if (!KEY_RE.test(key)) return refuse('invalid_key', `evidence key ${JSON.stringify(key)}`);
  if (record === null || typeof record !== 'object') {
    return refuse('malformed_record', 'record must be an object');
  }
  let line;
  try {
    line = `${JSON.stringify(record)}\n`;
  } catch {
    return refuse('malformed_record', 'record is not JSON-serializable');
  }
  const file = evidenceFilePath(projectRoot, key);
  try {
    let size = 0;
    try {
      size = (await fs.stat(file)).size;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    if (size > 0 && size + Buffer.byteLength(line, 'utf8') > EVIDENCE_MAX_BYTES) {
      await fs.rename(file, `${file}.1`).catch((err) => {
        if (err?.code !== 'ENOENT') throw err;
      });
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    const fh = await fs.open(file, 'a');
    try {
      await fh.writeFile(line, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    return { ok: true, bytes: Buffer.byteLength(line, 'utf8') };
  } catch (err) {
    return refuse('evidence_write_error', err?.code ?? String(err));
  }
}

/**
 * Read evidence runs for one family key. Missing file → zero runs; a
 * crash-torn final line is dropped; malformed mid-file lines are dropped
 * too (evidence is advisory — one bad row must not break the read).
 *
 * @param {string} projectRoot
 * @param {{key?: string}} [opts]
 * @returns {Promise<{ok:true, key:string, runs:object[], dropped:number}
 *   |{ok:false, code:string, reason:string}>}
 */
export async function readEvidence(projectRoot, { key = 'vm' } = {}) {
  if (typeof projectRoot !== 'string' || projectRoot === '') {
    return refuse('invalid_root', 'projectRoot required');
  }
  if (!KEY_RE.test(key)) return refuse('invalid_key', `evidence key ${JSON.stringify(key)}`);
  const file = evidenceFilePath(projectRoot, key);
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, key, runs: [], dropped: 0 };
    return refuse('evidence_read_error', err?.code ?? String(err));
  }
  const runs = [];
  let dropped = 0;
  for (const line of raw.split('\n')) {
    if (line === '') continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        runs.push(parsed);
      } else {
        dropped += 1;
      }
    } catch {
      dropped += 1;
    }
  }
  return { ok: true, key, runs, dropped };
}

/** Synthetic SemanticEvent for one running node (deterministic payload). */
function syntheticEvent(planInstanceId, node, seq, observedAt) {
  // selector.fields is validated as a name-list by the compiler; only a
  // caller-supplied object (test fixtures) is merged into the payload.
  const payload = (node.selector?.fields !== null && typeof node.selector?.fields === 'object'
    && !Array.isArray(node.selector.fields)) ? { ...node.selector.fields } : {};
  let eventType = node.selector?.eventType;
  if (node.op === 'BRANCH') {
    const choice = Object.keys(node.branches ?? {})[0];
    const field = node.selector?.field ?? 'branch';
    payload[field] = choice;
    eventType = eventType ?? 'branch.selected';
    return {
      choice: { field, value: choice, target: node.branches?.[choice] },
      record: {
        eventId: `shadow-${planInstanceId}-${node.id}-${seq}`,
        operationId: `${planInstanceId}:${node.id}`,
        seq,
        eventType,
        observedAt,
        producerVersion: 'ukit-vm-shadow',
        contractVersion: CONTRACT_VERSION,
        privacyClass: 'internal',
        artifactRefs: [],
        safePayload: payload,
      },
    };
  }
  payload.outcome = 'completed';
  eventType = eventType ?? 'operation.completed';
  return {
    choice: null,
    record: {
      eventId: `shadow-${planInstanceId}-${node.id}-${seq}`,
      operationId: `${planInstanceId}:${node.id}`,
      seq,
      eventType,
      observedAt,
      producerVersion: 'ukit-vm-shadow',
      contractVersion: CONTRACT_VERSION,
      privacyClass: 'internal',
      artifactRefs: [],
      safePayload: payload,
    },
  };
}

/**
 * Run one reference plan under a shadow engine and return its transition
 * ledger. Deterministic: RUN/WAIT_EVENT resolve 'completed' on their first
 * delivery; BRANCH takes its first declared choice; the loop stops as soon
 * as the plan reaches a terminal status.
 *
 * @param {string} planId
 * @param {{projectRoot?: string, config?: object, plansDir?: string,
 *   engineDir?: string, now?: () => Date, classifyFn?: Function,
 *   decisionClient?: object, decider?: object, evidence?: boolean,
 *   maxTransitions?: number}} [opts]
 *   `plansDir`/`engineDir` exist for tests and non-repo fixtures; the CLI
 *   never passes them. `classifyFn`/`decisionClient`/`decider` are
 *   forwarded to createVmEngine (test fault injection — the live path
 *   leaves them unset so the V-05 stage-gated adapter applies).
 * @returns {Promise<object>} frozen result — see module header.
 */
export async function runShadowPlan(planId, opts = {}) {
  const { projectRoot, config = null } = opts;
  try {
    if (resolveDecisionRuntimeStage(config, 'vm') === 'off') {
      return refuse('stage_off', 'decisionRuntime.vm.stage is off — zero writes');
    }

    const loaded = loadPlan(planId, {
      ...(opts.plansDir ? { plansDir: opts.plansDir } : {}),
      config,
    });
    if (!loaded.ok) {
      const first = loaded.errors?.[0] ?? {};
      return refuse(
        typeof first.code === 'string' ? first.code : 'plan_not_found',
        `${planId}: ${JSON.stringify(first)}`,
      );
    }
    const plan = loaded.plan;
    if (!plan || !(plan.nodes instanceof Map) || plan.nodes.size === 0) {
      return refuse('malformed_plan', `${planId}: compiled plan has no nodes`);
    }

    const dir = typeof opts.engineDir === 'string' && opts.engineDir !== ''
      ? opts.engineDir
      : (typeof projectRoot === 'string' && projectRoot !== ''
        ? path.join(runtimeDir(projectRoot), 'shadow', planId)
        : null);
    if (dir == null) return refuse('invalid_root', 'projectRoot or engineDir required');

    const started = Date.now();
    const engine = createVmEngine({
      dir,
      ...(typeof opts.now === 'function' ? { now: opts.now } : {}),
      ...(typeof opts.classifyFn === 'function' ? { classifyFn: opts.classifyFn } : {}),
      ...(opts.decisionClient != null ? { decisionClient: opts.decisionClient } : {}),
      ...(opts.decider != null ? { decider: opts.decider } : {}),
      startFn: async () => {}, // stub: shadow runs measure the VM, not real ops
      config,
    });

    let startRes;
    try {
      startRes = await engine.start(plan);
    } catch (err) {
      return refuse('engine_error', err?.code ?? String(err));
    }
    if (!startRes || startRes.unsupported || typeof startRes.planInstanceId !== 'string') {
      return refuse('malformed_plan', `${planId}: engine refused start (${startRes?.code ?? 'no instance'})`);
    }
    const pi = startRes.planInstanceId;

    const transitions = [];
    let status = 'running';
    let steps = 0;
    try {
      const bound = maxSteps(plan.nodes.size);
      while (steps < bound) {
        const snapshot = await engine.state(pi);
        status = snapshot.status;
        if (isTerminal(status)) break;
        const nodeId = plan.order.find(
          (id) => snapshot.nodes[id]?.state === 'running'
            && ['RUN', 'WAIT_EVENT', 'BRANCH'].includes(plan.nodes.get(id)?.op),
        );
        if (nodeId == null) {
          // Nothing the driver can feed (e.g. only wrapper/non-terminal
          // leftovers) — report honestly rather than spinning.
          break;
        }
        const node = plan.nodes.get(nodeId);
        const seq = (snapshot.cursor?.[nodeId] ?? 0) + 1;
        const { record, choice } = syntheticEvent(
          pi, node, seq, (typeof opts.now === 'function' ? opts.now() : new Date()).toISOString(),
        );
        const res = await engine.deliver(record);
        steps += 1;
        for (const t of res.transitions ?? []) {
          transitions.push(
            choice != null && t.node === nodeId && t.branch !== undefined
              ? { node: t.node, to: t.to, branch: t.branch }
              : { node: t.node, to: t.to },
          );
        }
        if (!res.consumed) {
          return refuse('event_not_consumed',
            `${planId}/${nodeId}: deliver rejected (${res.code ?? 'unknown'})`);
        }
      }
    } catch (err) {
      return refuse('engine_error', err?.code ?? String(err));
    } finally {
      try { await engine.close(); } catch { /* persist-best-effort; run result stands */ }
    }

    const final = await engineStateSafe(engine, pi);
    if (final) status = final.status;
    const wallMs = Date.now() - started;
    if (!isTerminal(status)) {
      return refuse('unterminated', `${planId}: no terminal status after ${steps} deliveries`);
    }

    const nodeStates = {};
    for (const [id, n] of Object.entries(final?.nodes ?? {})) {
      nodeStates[id] = { state: n.state, attempt: n.attempt };
    }
    const result = Object.freeze({
      ok: true,
      code: status,
      planId,
      planInstanceId: pi,
      status,
      transitions: Object.freeze(transitions),
      nodeStates: Object.freeze(nodeStates),
      wallMs,
      irHash: loaded.irHash,
      planVersion: loaded.planVersion,
    });

    // D-03 evidence append (caller may opt out with evidence:false).
    if (opts.evidence !== false && typeof projectRoot === 'string' && projectRoot !== '') {
      const append = await appendEvidence(projectRoot, {
        planId,
        irHash: loaded.irHash,
        planVersion: loaded.planVersion,
        planInstanceId: pi,
        status,
        transitions: transitions.length,
        wallMs,
        qualityDelta: null,
        wallP95Ratio: null,
        costRatio: null,
        // 'cancelled' is a normal terminal for plans whose untaken BRANCH
        // path cancels dependents — only real failure lanes are forbidden.
        forbidden: status === 'failed',
        at: new Date().toISOString(),
      }, { key: 'vm' });
      if (!append.ok) {
        return refuse('evidence_write_error', `${planId}: ${append.reason}`);
      }
    }
    return result;
  } catch (err) {
    // Outer never-throws guard: an unexpected fault (e.g. engine internals
    // throwing a non-typed error) still resolves to a typed refuse.
    return refuse('engine_error', err?.code ?? String(err?.message ?? err));
  }
}

async function engineStateSafe(engine, pi) {
  try {
    return await engine.state(pi);
  } catch {
    return null;
  }
}
