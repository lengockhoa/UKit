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
 * Live lane (BL-031): `runLivePlan` drives the same engine through the
 * REAL startFn — a `createSupervisor` launch per RUN node rooted at
 * `.ukit/storage/agent-runtime/live/<planId>/`. Only plan specs carrying
 * the supervisor contract (`spec.command` or `spec.argv`) launch;
 * descriptive `spec.cmd` prose is never shelled out — an unlaunchable
 * spec resolves its node 'failed' with the launch code recorded.
 * Supervisor terminal outcomes are relayed back into the engine as
 * selector-matched `operation.completed` events. The lane is gated at
 * `decisionRuntime.vm` canary/default: 'off' → `stage_off`, 'shadow' →
 * `live_stage_required`, both zero-write typed refuses.
 *
 * Replay comparison (BL-031): `buildReplayComparison` pairs VM replay
 * verdicts with archived doc-pipeline outcomes and applies the
 * pre-registered promotion bar verbatim — promote ONLY if the VM catches
 * ≥1 defect the doc pipeline missed OR cuts cycle time ≥25% at equal
 * verdicts. `recordReplayComparison` appends the artifact to the evidence
 * store where `ukit vm evidence` reports it.
 *
 * Never throws: every failure resolves to a typed
 * `{ ok:false, code, reason }` — `stage_off` (decisionRuntime.vm 'off' →
 * zero filesystem writes, G-D1), `live_stage_required`, plan-load error
 * codes verbatim from loadPlan, `malformed_plan`, `unknown_plan_id`,
 * `engine_error`, `unterminated` (bounded-loop guard tripped).
 *
 * Evidence (D-03): each run appends one JSONL record to
 * `.ukit/storage/agent-runtime/evidence/<key>.jsonl`
 * `{planId, irHash, planVersion, planInstanceId, status, lane?, transitions,
 *   wallMs, qualityDelta, wallP95Ratio, costRatio, forbidden, at}` —
 * `lane:'live'` marks records produced by runLivePlan (absent = shadow).
 * qualityDelta/wallP95Ratio/costRatio stay `null` until a measured
 * baseline exists (promotion.js treats missing metrics as non-passing,
 * so shadow evidence can never self-promote). The file rotates to
 * `<key>.jsonl.1` at 256 KiB (single generation, bounded). Callers may
 * pass `evidence:false` to skip the append (tests, dry probing).
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { isTerminal, CONTRACT_VERSION, SIDE_EFFECT_CLASSES } from './contract.js';
import { createVmEngine } from './vmEngine.js';
import { createSupervisor } from './supervisor.js';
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

// --- BL-031: live lane (real startFn) --------------------------------------

// Live runs are the evidence-gated lane: only canary/default stages execute
// real operation launches. 'shadow' is evidence collection via replay only.
const LIVE_STAGES = new Set(['canary', 'default']);

// Poll cadence and a hard wall budget for the live driver loop. A launched
// op can legitimately run for minutes; nodes whose spec cannot produce an
// outcome (parked WAIT_EVENT/BRANCH, lost launches) surface 'unterminated'
// the moment nothing is pending rather than spinning to the deadline.
const LIVE_POLL_MS = 50;
const LIVE_MAX_WALL_MS = 10 * 60 * 1000;

const SIDE_EFFECT_SET = new Set(SIDE_EFFECT_CLASSES);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Translate a plan-node spec into a supervisor launch spec, or null when
 * the spec is not launchable. `spec.cmd` in the plan DSL is descriptive
 * prose — it is never shelled out; only the supervisor contract fields
 * (`spec.command` or `spec.argv`) produce a real child process.
 */
function liveLaunchSpec(pi, nodeId, node, attempt) {
  const spec = node?.spec && typeof node.spec === 'object' ? node.spec : {};
  const argv = Array.isArray(spec.argv) && spec.argv.length > 0
    && spec.argv.every((a) => typeof a === 'string' && a !== '')
    ? spec.argv : null;
  const command = typeof spec.command === 'string' && spec.command !== ''
    ? spec.command : null;
  if (argv == null && command == null) return null;
  const firstClass = Array.isArray(spec.sideEffects) ? spec.sideEffects[0] : null;
  const retryClass = node?.retry?.sideEffectClass;
  const sideEffectClass = SIDE_EFFECT_SET.has(firstClass)
    ? firstClass
    : (SIDE_EFFECT_SET.has(retryClass) ? retryClass : 'write');
  const launch = {
    // one supervisor operation per attempt — a retry must land on a fresh
    // journal, not collide with the previous attempt's seq
    operationId: `${pi}:${nodeId}:a${attempt}`,
    attempt,
    sideEffectClass,
  };
  if (argv != null) launch.argv = argv;
  else launch.command = command;
  if (typeof spec.cwd === 'string' && spec.cwd !== '') launch.cwd = spec.cwd;
  if (spec.env !== null && typeof spec.env === 'object' && !Array.isArray(spec.env)) {
    launch.env = spec.env;
  }
  if (typeof spec.host === 'string' && spec.host !== '') launch.host = spec.host;
  if (Number.isInteger(node?.timeoutMs) && node.timeoutMs > 0) {
    launch.wallTimeoutMs = node.timeoutMs;
  }
  return launch;
}

/** SemanticEvent relaying a supervised terminal outcome into the engine. */
function liveOutcomeEvent(pi, nodeId, node, seq, outcome, observedAt, code) {
  return {
    eventId: `live-${pi}-${nodeId}-${seq}`,
    operationId: `${pi}:${nodeId}`,
    seq,
    eventType: node?.selector?.eventType ?? 'operation.completed',
    observedAt,
    producerVersion: 'ukit-vm-live',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: {
      outcome,
      ...(typeof code === 'string' && code !== '' ? { code } : {}),
    },
  };
}

/**
 * Run one plan through the REAL live path: a real `createVmEngine` (journals
 * under `.ukit/storage/agent-runtime/live/<planId>/`) whose `startFn`
 * launches RUN-node specs through `createSupervisor`, and a driver that
 * relays each supervised terminal outcome back into the engine as a
 * selector-matched outcome event.
 *
 * Stage gate (BL-031): 'off' → `stage_off`; 'shadow' → `live_stage_required`
 * — both typed refuses with zero writes. Execution requires canary/default.
 *
 * A run that reaches a terminal status (incl. 'unterminated' — a real
 * bounded outcome, e.g. a plan parked on a producer-free WAIT_EVENT)
 * appends one evidence record with `lane:'live'`; 'failed' and
 * 'recovery_required' mark the run forbidden. Never throws.
 *
 * @param {string} planId
 * @param {{projectRoot?: string, config?: object, plansDir?: string,
 *   engineDir?: string, supervisorDir?: string, supervisor?: object,
 *   classifyFn?: Function, decisionClient?: object, decider?: object,
 *   evidence?: boolean, maxWallMs?: number, pollMs?: number}} [opts]
 *   `supervisor` passthrough injects createSupervisor opts (spawnImpl etc.)
 *   for tests; `plansDir`/`engineDir`/`supervisorDir` are fixture escapes —
 *   the CLI never passes them.
 * @returns {Promise<object>} frozen result or typed refuse — same shape as
 *   runShadowPlan's contract.
 */
export async function runLivePlan(planId, opts = {}) {
  const { projectRoot, config = null } = opts;
  try {
    const stage = resolveDecisionRuntimeStage(config, 'vm');
    if (stage === 'off') {
      return refuse('stage_off', 'decisionRuntime.vm.stage is off — zero writes');
    }
    if (!LIVE_STAGES.has(stage)) {
      return refuse(
        'live_stage_required',
        `decisionRuntime.vm.stage is ${stage} — live execution requires canary or default`,
      );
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
        ? path.join(runtimeDir(projectRoot), 'live', planId)
        : null);
    if (dir == null) return refuse('invalid_root', 'projectRoot or engineDir required');

    const supDir = typeof opts.supervisorDir === 'string' && opts.supervisorDir !== ''
      ? opts.supervisorDir
      : path.join(dir, 'supervisor');

    // The vm stage is this lane's gate; the supervisor's own
    // decisionRuntime.supervisor.stage kill switch still applies — an
    // operator-set 'off' refuses launches typed and fails the node honestly.
    const supervisor = createSupervisor({
      runtimeDir: supDir,
      config,
      // closeWaitMs is capped low: supervisor.close()'s deadline timer keeps
      // the event loop alive for its full span even when op chains already
      // settled — 250ms still drains terminal journals without parking the
      // CLI for the library default (5s per run).
      limits: { closeWaitMs: 250 },
      ...(opts.supervisor && typeof opts.supervisor === 'object' ? opts.supervisor : {}),
    });

    const inFlight = new Map();   // nodeId -> supervisor start() handle
    const launchErrors = new Map(); // nodeId -> typed code (preflight/launch refuse)
    const attempts = new Map();   // nodeId -> attempt counter (journal-safe opIds)

    // REAL startFn: every activated RUN node launches a supervised child.
    // A spec outside the supervisor contract (descriptive `spec.cmd`) never
    // reaches spawn — its failure code is delivered as a 'failed' outcome.
    const startFn = async (spec, { planInstanceId, nodeId, node }) => {
      const attempt = (attempts.get(nodeId) ?? 0) + 1;
      attempts.set(nodeId, attempt);
      const launchSpec = liveLaunchSpec(planInstanceId, nodeId, node ?? { spec }, attempt);
      if (launchSpec == null) {
        launchErrors.set(nodeId, 'invalid_spec');
        return;
      }
      try {
        const res = await supervisor.start(launchSpec, {});
        if (res?.unsupported) {
          launchErrors.set(nodeId, res.code ?? 'launch_refused');
        } else if (res?.ok === false) {
          launchErrors.set(nodeId, res.code ?? 'launch_failed');
        } else {
          inFlight.set(nodeId, res);
        }
      } catch (err) {
        launchErrors.set(nodeId, err?.code ?? 'launch_error');
      }
    };

    const engine = createVmEngine({
      dir,
      ...(typeof opts.classifyFn === 'function' ? { classifyFn: opts.classifyFn } : {}),
      ...(opts.decisionClient != null ? { decisionClient: opts.decisionClient } : {}),
      ...(opts.decider != null ? { decider: opts.decider } : {}),
      startFn,
      config,
    });

    const started = Date.now();
    const maxWallMs = Number.isInteger(opts.maxWallMs) && opts.maxWallMs > 0
      ? opts.maxWallMs : LIVE_MAX_WALL_MS;
    const pollMs = Number.isInteger(opts.pollMs) && opts.pollMs > 0
      ? opts.pollMs : LIVE_POLL_MS;
    const deadline = started + maxWallMs;

    let pi = null;
    const transitions = [];
    let status = 'running';
    try {
      const startRes = await engine.start(plan);
      if (!startRes || startRes.unsupported || typeof startRes.planInstanceId !== 'string') {
        return refuse('malformed_plan', `${planId}: engine refused start (${startRes?.code ?? 'no instance'})`);
      }
      pi = startRes.planInstanceId;

      while (Date.now() <= deadline) {
        // eslint-disable-next-line no-await-in-loop
        const snapshot = await engine.state(pi);
        status = snapshot.status;
        if (isTerminal(status) || status === 'recovery_required') break;

        let acted = false;
        const seqFor = (nodeId) => (snapshot.cursor?.[nodeId] ?? 0) + 1;
        const observed = () => new Date().toISOString();

        // Deliver preflight/launch failures for nodes still 'running'.
        for (const [nodeId, code] of launchErrors) {
          if (snapshot.nodes[nodeId]?.state === 'running' && !inFlight.has(nodeId)) {
            // eslint-disable-next-line no-await-in-loop
            const res = await engine.deliver(
              liveOutcomeEvent(pi, nodeId, plan.nodes.get(nodeId), seqFor(nodeId), 'failed', observed(), code),
            );
            if (!res.consumed) {
              return refuse('event_not_consumed',
                `${planId}/${nodeId}: deliver rejected (${res.code ?? 'unknown'})`);
            }
            for (const t of res.transitions ?? []) {
              transitions.push({ node: t.node, to: t.to, ...(t.branch !== undefined ? { branch: t.branch } : {}) });
            }
            launchErrors.delete(nodeId);
            acted = true;
            break; // re-snapshot after each delivered event (shadow parity)
          }
        }
        if (acted) continue;

        // Relay terminal supervisor outcomes back into the engine.
        for (const [nodeId, handle] of inFlight) {
          const opState = handle?.currentState;
          if (opState === 'completed' || opState === 'failed' || opState === 'cancelled') {
            // eslint-disable-next-line no-await-in-loop
            const res = await engine.deliver(
              liveOutcomeEvent(pi, nodeId, plan.nodes.get(nodeId), seqFor(nodeId), opState, observed()),
            );
            if (!res.consumed) {
              return refuse('event_not_consumed',
                `${planId}/${nodeId}: deliver rejected (${res.code ?? 'unknown'})`);
            }
            for (const t of res.transitions ?? []) {
              transitions.push({ node: t.node, to: t.to, ...(t.branch !== undefined ? { branch: t.branch } : {}) });
            }
            inFlight.delete(nodeId);
            acted = true;
            break;
          }
        }
        if (acted) continue;

        // Terminate honestly as soon as nothing can still produce an
        // outcome: a running RUN node with neither a live op nor a pending
        // launch failure is a driver fault — never spin it to the wall cap.
        let pending = false;
        let launchlessRun = false;
        for (const [id, rec] of Object.entries(snapshot.nodes)) {
          if (rec.state !== 'running') continue;
          const op = plan.nodes.get(id)?.op;
          if (op === 'RUN') {
            if (inFlight.has(id) || launchErrors.has(id)) pending = true;
            else launchlessRun = true;
          } else if (op === 'WAIT_EVENT' || op === 'BRANCH') {
            pending = true;
          }
        }
        if (launchlessRun) break;
        if (!pending) break;

        // eslint-disable-next-line no-await-in-loop
        await sleep(pollMs);
      }
    } catch (err) {
      return refuse('engine_error', err?.code ?? String(err));
    } finally {
      try { await engine.close(); } catch { /* persist-best-effort; run result stands */ }
      try { await supervisor.close(); } catch { /* kill+drain best-effort */ }
    }

    const final = pi ? await engineStateSafe(engine, pi) : null;
    if (final) status = final.status;
    const wallMs = Date.now() - started;

    const nodeStates = {};
    for (const [id, n] of Object.entries(final?.nodes ?? {})) {
      nodeStates[id] = { state: n.state, attempt: n.attempt };
    }

    const resolved = isTerminal(status) || status === 'recovery_required';
    const result = Object.freeze({
      ok: true,
      code: resolved ? status : 'unterminated',
      planId,
      planInstanceId: pi,
      status: resolved ? status : 'unterminated',
      transitions: Object.freeze(transitions),
      nodeStates: Object.freeze(nodeStates),
      wallMs,
      irHash: loaded.irHash,
      planVersion: loaded.planVersion,
    });

    // D-03 evidence append (caller may opt out with evidence:false). Live
    // rows carry lane:'live'; 'unterminated' is a recorded real outcome,
    // not a refuse — the evidence bar needs it counted honestly.
    if (opts.evidence !== false && typeof projectRoot === 'string' && projectRoot !== '') {
      const append = await appendEvidence(projectRoot, {
        planId,
        irHash: loaded.irHash,
        planVersion: loaded.planVersion,
        planInstanceId: pi,
        status: result.status,
        lane: 'live',
        transitions: transitions.length,
        wallMs,
        qualityDelta: null,
        wallP95Ratio: null,
        costRatio: null,
        // Live failures and recovery ambiguities are forbidden lanes;
        // 'unterminated'/'cancelled' are bounded honest outcomes.
        forbidden: result.status === 'failed' || result.status === 'recovery_required',
        at: new Date().toISOString(),
      }, { key: 'vm' });
      if (!append.ok) {
        return refuse('evidence_write_error', `${planId}: ${append.reason}`);
      }
    }
    return result;
  } catch (err) {
    // Outer never-throws guard — same contract as runShadowPlan.
    return refuse('engine_error', err?.code ?? String(err?.message ?? err));
  }
}

// --- BL-031: replay comparison artifact ------------------------------------

/**
 * The pre-registered BL-031 promotion bar, verbatim (frozen before any
 * comparison exists): the live lane promotes ONLY if the VM catches ≥1
 * defect the doc pipeline missed OR cuts cycle time ≥25% at equal verdicts
 * — otherwise it stays shadow. `promote()` remains the only mechanism that
 * can move a stage; this artifact is recorded evidence, never a write.
 */
export const REPLAY_PROMOTION_BAR = Object.freeze({
  minDefectsCaught: 1,
  minCycleTimeCutRatio: 0.25,
});

const COMPARISON_KIND = 'replay-comparison';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function replayRow(input) {
  const r = input && typeof input === 'object' ? input : {};
  const vm = typeof r.vmVerdict === 'string' ? r.vmVerdict : 'unknown';
  const doc = typeof r.docVerdict === 'string' ? r.docVerdict : 'unknown';
  return {
    planId: typeof r.planId === 'string' ? r.planId : 'unknown',
    vmVerdict: vm,
    docVerdict: doc,
    vmWallMs: isNum(r.vmWallMs) ? r.vmWallMs : null,
    docWallMs: isNum(r.docWallMs) ? r.docWallMs : null,
    equalVerdicts: vm === doc,
    // Asymmetric on purpose: the VM catching what the doc lane called good
    // is evidence FOR promotion; the doc lane catching what the VM missed
    // is evidence AGAINST — never counted as a VM save.
    defectCaught: vm !== doc && doc === 'completed',
  };
}

/**
 * Pair VM replay verdicts with archived doc-pipeline outcomes and apply the
 * pre-registered bar. Pure: no I/O, never throws — missing/malformed fields
 * degrade to 'unknown' verdicts and null timings.
 *
 * Verdict order: defects caught → verdict divergence → ≥25% cycle-time cut
 * (only when EVERY row carries both timings — archived runs with thin
 * telemetry resolve 'insufficient_data:cycle_time', never a fabricated pass)
 * → 'bar_not_met'.
 *
 * @param {object[]} replays [{planId, vmVerdict, docVerdict, vmWallMs?, docWallMs?}]
 * @returns {object} frozen { kind, bar, rows, defectsCaught, divergedRows,
 *   timedRows, timedRatio, verdict, reason }
 */
export function buildReplayComparison(replays = []) {
  const rows = (Array.isArray(replays) ? replays : []).map(replayRow);
  const defectsCaught = rows.filter((r) => r.defectCaught).length;
  const divergedRows = rows.filter((r) => !r.equalVerdicts && !r.defectCaught).length;
  const timedRows = rows.filter((r) => isNum(r.vmWallMs) && isNum(r.docWallMs)).length;
  let timedRatio = null;
  if (rows.length > 0 && timedRows === rows.length) {
    const vmTotal = rows.reduce((s, r) => s + r.vmWallMs, 0);
    const docTotal = rows.reduce((s, r) => s + r.docWallMs, 0);
    if (docTotal > 0) timedRatio = (docTotal - vmTotal) / docTotal;
  }
  const bar = REPLAY_PROMOTION_BAR;
  let verdict = 'no-promote';
  let reason;
  if (defectsCaught >= bar.minDefectsCaught) {
    verdict = 'promote';
    reason = `defects_caught:${defectsCaught}`;
  } else if (divergedRows > 0) {
    reason = `verdicts_diverged:${divergedRows}:doc_better`;
  } else if (timedRatio == null) {
    reason = 'insufficient_data:cycle_time';
  } else if (timedRatio >= bar.minCycleTimeCutRatio) {
    verdict = 'promote';
    reason = `cycle_time_cut:${timedRatio.toFixed(2)}>=${bar.minCycleTimeCutRatio}`;
  } else {
    reason = 'bar_not_met';
  }
  return Object.freeze({
    kind: COMPARISON_KIND,
    bar,
    rows: Object.freeze(rows),
    defectsCaught,
    divergedRows,
    timedRows,
    timedRatio,
    verdict,
    reason,
  });
}

/**
 * Build the comparison artifact and append it to the evidence store as one
 * `kind:'replay-comparison'` record — the surface `ukit vm evidence` reads
 * to report the recorded promote/no-promote verdict.
 *
 * @param {string} projectRoot
 * @param {object[]} replays
 * @param {{key?: string}} [opts]
 * @returns {Promise<{ok:true, record:object, bytes:number}
 *   |{ok:false, code:string, reason:string}>}
 */
export async function recordReplayComparison(projectRoot, replays, { key = 'vm' } = {}) {
  const record = { ...buildReplayComparison(replays), at: new Date().toISOString() };
  const append = await appendEvidence(projectRoot, record, { key });
  if (!append.ok) return append;
  return { ok: true, record: Object.freeze(record), bytes: append.bytes };
}
