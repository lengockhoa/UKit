/**
 * agentRuntime/planCompiler.js — decision-first-runtime G4 (DR-06), IR v1+v2.
 *
 * Pure plan compiler: validates a small DAG IR (frozen opcode set: RUN,
 * WAIT_EVENT, BRANCH, COMPLETE, ESCALATE — plus IR v2 wrappers PARALLEL
 * and TIMEOUT, gated behind an explicit opt-in per the V-01 flag contract
 * in compilePlan()) and emits an immutable
 * ValidatedPlan { planVersion, irVersion, nodes, entryNodes, order }.
 *
 * No I/O, no runtimeConfig reads, no imports of vmEngine. The only
 * dependency is the read-only SIDE_EFFECT_CLASSES table from contract.js.
 *
 * SPEC: docs/AI_HANDOFF/SPEC.md §2 G4-FR01/02, §4, §8.
 */

import { createHash } from 'node:crypto';

import { SIDE_EFFECT_CLASSES, IR_VERSIONS, validateNodeQuestion } from './contract.js';

export const PLAN_OPS = Object.freeze([
  'RUN',
  'WAIT_EVENT',
  'BRANCH',
  'COMPLETE',
  'ESCALATE',
  'PARALLEL',
  'TIMEOUT',
]);

/** Ops that require an explicit IR v2 opt-in (V-01 flag gate). */
const V2_OPS = new Set(['PARALLEL', 'TIMEOUT']);

const OP_SET = new Set(PLAN_OPS);
const SIDE_EFFECT_SET = new Set(SIDE_EFFECT_CLASSES);

/** Classes that may auto-retry under bounded attempts (mirrors G1). */
const AUTO_RETRYABLE = new Set(['pure', 'read_only', 'idempotent_write']);

const DEFAULT_MAX_NODES = 8;
const DEFAULT_MAX_ATTEMPTS = 1;
const MAX_ATTEMPTS_CEILING = 3;
const SELECTOR_OPS = new Set(['eq', 'neq', 'in', 'exists']);
const PATH_TRAVERSAL = /(^|\/)\.\.(\/|$)/;
/** Ceiling for TIMEOUT.deadlineMs — bounded deadlines only (IR v2). */
const MAX_DEADLINE_MS = 1_800_000;
const TIMEOUT_POLICIES = new Set(['fail', 'escalate']);
const WRAPPABLE_OPS = new Set(['RUN', 'WAIT_EVENT']);

function err(errors, code, nodeId, detail) {
  errors.push({ code, nodeId, detail });
}

const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const isPositiveFinite = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Canonical serialization for content hashing: keys sorted recursively so
 * identical IR always produces identical bytes.
 */
function canonicalize(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function deepFreeze(value) {
  if (isPlainObject(value) || Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze(value[key]);
    }
  }
  return Object.freeze(value);
}

function validateSelector(selector, nodeId, errors) {
  if (!isPlainObject(selector)) {
    err(errors, 'invalid_selector', nodeId, 'selector must be an object');
    return;
  }
  if (!isNonEmptyString(selector.eventType)) {
    err(errors, 'invalid_selector', nodeId, 'selector.eventType required');
    return;
  }
  if (selector.op !== undefined && !SELECTOR_OPS.has(selector.op)) {
    err(errors, 'invalid_selector', nodeId, `selector.op ${JSON.stringify(selector.op)} unsupported`);
    return;
  }
  if (selector.fields !== undefined) {
    if (!Array.isArray(selector.fields) || selector.fields.some((f) => !isNonEmptyString(f))) {
      err(errors, 'invalid_selector', nodeId, 'selector.fields must be non-empty strings');
    }
  }
}

function validateSpec(spec, nodeId, errors) {
  if (!isPlainObject(spec)) {
    err(errors, 'permission_escalation', nodeId, 'RUN node requires a spec');
    return;
  }
  const declared = Array.isArray(spec.sideEffects) ? spec.sideEffects : [];
  for (const cls of declared) {
    if (!SIDE_EFFECT_SET.has(cls)) {
      err(errors, 'unknown_side_effect_class', nodeId, `spec.sideEffects ${JSON.stringify(cls)}`);
    }
  }
  // Write targets must stay inside declared allowedPaths, if provided.
  const writes = Array.isArray(spec.writes) ? spec.writes : [];
  const allowed = Array.isArray(spec.allowedPaths) ? spec.allowedPaths : null;
  for (const target of writes) {
    if (!isNonEmptyString(target)) {
      err(errors, 'permission_escalation', nodeId, 'spec.writes entries must be paths');
      continue;
    }
    if (PATH_TRAVERSAL.test(target)) {
      err(errors, 'permission_escalation', nodeId, `write ${target} escapes via '..'`);
      continue;
    }
    if (allowed && !allowed.some((prefix) => isNonEmptyString(prefix) && target.startsWith(prefix))) {
      err(errors, 'permission_escalation', nodeId, `write ${target} outside allowedPaths`);
    }
  }
  return declared;
}

function validateRetryPolicy(retry, nodeId, declaredEffects, errors) {
  if (retry === undefined) return undefined;
  if (!isPlainObject(retry)) {
    err(errors, 'invalid_retry', nodeId, 'retry must be an object');
    return undefined;
  }

  const cls = retry.sideEffectClass;
  if (!SIDE_EFFECT_SET.has(cls)) {
    err(errors, 'unknown_side_effect_class', nodeId, `retry.sideEffectClass ${JSON.stringify(cls)}`);
    return undefined;
  }

  // A RUN node may not retry a side-effect class its spec never declared.
  if (Array.isArray(declaredEffects) && !declaredEffects.includes(cls)) {
    err(errors, 'permission_escalation', nodeId, `retry class ${cls} not in spec.sideEffects`);
  }

  const maxAttempts = retry.maxAttempts === undefined ? DEFAULT_MAX_ATTEMPTS : retry.maxAttempts;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    err(errors, 'invalid_retry', nodeId, 'maxAttempts must be an integer >= 1');
    return undefined;
  }
  if (maxAttempts > MAX_ATTEMPTS_CEILING) {
    err(errors, 'invalid_retry', nodeId, `maxAttempts ${maxAttempts} exceeds ceiling 3`);
    return undefined;
  }
  if (maxAttempts > 1 && !AUTO_RETRYABLE.has(cls)) {
    err(errors, 'invalid_retry', nodeId, `class ${cls} is not auto-retryable`);
    return undefined;
  }
  if (retry.backoffMs !== undefined
    && (!Number.isFinite(retry.backoffMs) || retry.backoffMs < 0)) {
    err(errors, 'invalid_retry', nodeId, 'backoffMs must be a finite number >= 0');
    return undefined;
  }

  return { sideEffectClass: cls, maxAttempts, backoffMs: retry.backoffMs ?? 0 };
}

/**
 * compilePlan(ir, opts) — SPEC §4.
 *
 * V-01 gate: IR v2 ops (PARALLEL, TIMEOUT) parse only when the caller opts
 * in — `ir.planVersion: 'v2'`, `opts.irVersion: 'v2'` (how callers forward a
 * non-'off' decisionRuntime.vm stage), or an `opts.allowedOps` list that
 * explicitly names them. v1 plans compile byte-identical under every flag
 * state; their planVersion hash never gets the 'v2:' prefix.
 *
 * @param {object} ir `{ nodes: [...], planVersion?: 'v1'|'v2' }`
 * @param {{maxNodes?:number, allowedOps?:string[], irVersion?:string}} [opts]
 * @returns {{ok:true, plan:object}|{ok:false, errors:object[]}}
 */
export function compilePlan(ir, opts = {}) {
  const errors = [];
  const maxNodes = Number.isInteger(opts.maxNodes) && opts.maxNodes > 0
    ? opts.maxNodes
    : DEFAULT_MAX_NODES;
  const allowedOps = Array.isArray(opts.allowedOps)
    ? new Set(opts.allowedOps)
    : OP_SET;

  // V-01 flag gate (see docstring): BOTH channels are validated ('v1' is an
  // explicit no-op, anything else is a typo that must not widen parsing);
  // v2 enables when EITHER the artifact or the caller opts in — a stage-off
  // caller ('v1') can never veto an artifact's own planVersion:'v2'.
  const declared = [opts.irVersion, ir?.planVersion].filter((v) => v !== undefined);
  for (const v of declared) {
    if (!IR_VERSIONS.includes(v)) {
      err(errors, 'invalid_ir_version', undefined,
        `IR version ${JSON.stringify(v)} must be one of: ${IR_VERSIONS.join(', ')}`);
    }
  }
  const v2Enabled = declared.includes('v2');

  const rawNodes = Array.isArray(ir?.nodes) ? ir.nodes : [];
  if (rawNodes.length === 0) {
    err(errors, 'empty_plan', undefined, 'ir.nodes must be a non-empty array');
    return { ok: false, errors };
  }
  if (rawNodes.length > maxNodes) {
    err(errors, 'too_many_nodes', undefined, `${rawNodes.length} nodes exceeds maxNodes ${maxNodes}`);
  }

  const ids = new Set();
  for (const node of rawNodes) {
    const id = node?.id;
    if (!isNonEmptyString(id) || ids.has(id)) {
      err(errors, 'invalid_node', node?.id, 'node ids must be unique non-empty strings');
      continue;
    }
    ids.add(id);
  }

  const compiled = new Map();

  for (const node of rawNodes) {
    const nodeId = node?.id;
    if (!ids.has(nodeId)) continue;

    const op = node.op;
    if (!OP_SET.has(op) || !allowedOps.has(op)) {
      err(errors, 'unknown_op', nodeId, `op ${JSON.stringify(op)} not allowed`);
      continue;
    }
    // Gate BEFORE other per-node checks so a gated op surfaces exactly one
    // typed error; explicit allowedOps lists are the caller's opt-in.
    if (V2_OPS.has(op) && !v2Enabled && !Array.isArray(opts.allowedOps)) {
      err(errors, 'ir_v2_disabled', nodeId,
        `op ${op} requires IR v2 (ir.planVersion:'v2', opts.irVersion:'v2', or a non-off decisionRuntime.vm stage forwarded by the caller)`);
      continue;
    }

    const deps = node.deps === undefined ? [] : node.deps;
    if (!Array.isArray(deps) || deps.some((d) => !isNonEmptyString(d))) {
      err(errors, 'missing_ref', nodeId, 'deps must be an array of node ids');
      continue;
    }
    for (const dep of deps) {
      if (!ids.has(dep)) {
        err(errors, 'missing_ref', nodeId, `dep ${dep} not in plan`);
      }
      if (dep === nodeId) {
        err(errors, 'cycle', nodeId, 'self-dependency');
      }
    }

    if (node.timeoutMs !== undefined && !isPositiveFinite(node.timeoutMs)) {
      err(errors, 'unbounded_timeout', nodeId, 'timeoutMs must be a finite positive number');
    }

    let declaredEffects;
    if (op === 'RUN') {
      if (!isPositiveFinite(node.timeoutMs)) {
        err(errors, 'unbounded_timeout', nodeId, 'RUN requires finite timeoutMs');
      }
      declaredEffects = validateSpec(node.spec, nodeId, errors);
    }

    if (op === 'WAIT_EVENT') {
      if (!isPositiveFinite(node.timeoutMs)) {
        err(errors, 'unbounded_timeout', nodeId, 'WAIT_EVENT requires finite timeoutMs');
      }
      validateSelector(node.selector, nodeId, errors);
    }

    let branches;
    if (op === 'BRANCH') {
      validateSelector(node.selector, nodeId, errors);
      branches = node.branches;
      if (!isPlainObject(branches) || Object.keys(branches).length === 0) {
        err(errors, 'missing_ref', nodeId, 'BRANCH requires non-empty branches map');
      } else {
        for (const target of Object.values(branches)) {
          if (!ids.has(target)) {
            err(errors, 'missing_ref', nodeId, `branch target ${JSON.stringify(target)} not in plan`);
          }
        }
      }
    }

    let children;
    if (op === 'PARALLEL') {
      children = node.children;
      if (!Array.isArray(children) || children.length === 0) {
        err(errors, 'invalid_children', nodeId, 'PARALLEL requires a non-empty children array');
      } else if (children.some((c) => !isNonEmptyString(c)) || new Set(children).size !== children.length) {
        err(errors, 'invalid_children', nodeId, 'PARALLEL children must be unique node ids');
      } else {
        for (const child of children) {
          if (!ids.has(child)) {
            err(errors, 'missing_ref', nodeId, `child ${JSON.stringify(child)} not in plan`);
          }
          if (child === nodeId) {
            err(errors, 'cycle', nodeId, 'PARALLEL self-reference');
          }
        }
      }
      const join = node.join === undefined ? 'all' : node.join;
      if (join !== 'all') {
        err(errors, 'invalid_children', nodeId, `join ${JSON.stringify(node.join)} unsupported (only 'all')`);
      }
    }

    let wrappedId;
    if (op === 'TIMEOUT') {
      wrappedId = node.node;
      if (!isNonEmptyString(wrappedId)) {
        err(errors, 'missing_ref', nodeId, 'TIMEOUT requires node: <nodeId>');
      } else {
        if (!ids.has(wrappedId)) {
          err(errors, 'missing_ref', nodeId, `timeout target ${JSON.stringify(wrappedId)} not in plan`);
        }
        if (wrappedId === nodeId) {
          err(errors, 'cycle', nodeId, 'TIMEOUT self-reference');
        }
      }
      const deadline = node.deadlineMs;
      if (!Number.isInteger(deadline) || deadline <= 0 || deadline > MAX_DEADLINE_MS) {
        err(errors, 'unbounded_timeout', nodeId,
          `deadlineMs must be an integer in 1..${MAX_DEADLINE_MS} (MAX_DEADLINE_MS)`);
      }
      const onTimeout = node.onTimeout === undefined ? 'fail' : node.onTimeout;
      if (!TIMEOUT_POLICIES.has(onTimeout)) {
        err(errors, 'invalid_timeout', nodeId, `onTimeout ${JSON.stringify(node.onTimeout)} unsupported`);
      }
    }


    if (node.question !== undefined && !validateNodeQuestion(node.question).ok) {
      err(errors, 'malformed_question', nodeId, 'question block fails validateNodeQuestion');
    }

    const retry = validateRetryPolicy(node.retry, nodeId, declaredEffects, errors);

    const compiledNode = {
      id: nodeId,
      op,
      deps: [...deps],
      ...(retry ? { retry } : {}),
      ...(node.question !== undefined ? { question: deepFreeze({ ...node.question }) } : {}),
      ...(node.selector !== undefined ? { selector: deepFreeze({ ...node.selector }) } : {}),
      ...(node.timeoutMs !== undefined ? { timeoutMs: node.timeoutMs } : {}),
      ...(node.spec !== undefined ? { spec: deepFreeze({ ...node.spec }) } : {}),
      ...(Array.isArray(children) ? { children: deepFreeze([...children]) } : {}),
      ...(wrappedId !== undefined ? { node: wrappedId } : {}),
      ...(node.deadlineMs !== undefined ? { deadlineMs: node.deadlineMs } : {}),
      ...(op === 'TIMEOUT' ? { onTimeout: node.onTimeout === undefined ? 'fail' : node.onTimeout } : {}),
      ...(op === 'PARALLEL' ? { join: node.join === undefined ? 'all' : node.join } : {}),
      ...(branches !== undefined ? { branches: deepFreeze({ ...branches }) } : {}),
    };
    compiled.set(nodeId, compiledNode);
  }

  // Topological order (Kahn). Deterministic: process in input order.
  const indegree = new Map();
  const dependents = new Map();
  for (const node of compiled.values()) {
    indegree.set(node.id, node.deps.filter((d) => compiled.has(d)).length);
    for (const dep of node.deps) {
      if (!compiled.has(dep)) continue;
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep).push(node.id);
    }
  }

  // IR v2 wrapper containment (checked after all nodes are compiled):
  // every PARALLEL child / TIMEOUT wrapped node is a RUN/WAIT_EVENT that
  // declares exactly the wrapper as its dep — it can never be an entry
  // node, never activate outside its wrapper, and the deps edge is what
  // keeps the wrapper before it in `order`.
  for (const node of compiled.values()) {
    let ids = null;
    if (node.op === 'PARALLEL') ids = node.children;
    if (node.op === 'TIMEOUT' && isNonEmptyString(node.node)) ids = [node.node];
    if (!ids) continue;
    for (const childId of ids) {
      const child = compiled.get(childId);
      if (!child) continue; // missing_ref already reported
      if (!WRAPPABLE_OPS.has(child.op)) {
        err(errors, 'invalid_children', node.id,
          `${node.op} may only wrap RUN/WAIT_EVENT nodes; ${childId} is ${child.op}`);
      }
      if (!(child.deps.length === 1 && child.deps[0] === node.id)) {
        err(errors, 'missing_ref', childId,
          `wrapped node must declare exactly deps:['${node.id}']`);
      }
    }
  }

  const order = [];
  const queue = rawNodes
    .map((n) => n?.id)
    .filter((id) => compiled.has(id) && indegree.get(id) === 0);
  const entryNodes = [...queue];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const next of dependents.get(id) ?? []) {
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  if (order.length < compiled.size) {
    err(errors, 'cycle', undefined, 'dependency cycle detected');
  }

  // v1 plans hash exactly as before; IR v2 usage switches the canonical
  // input to a 'v2:'-prefixed serialization so v2 planVersions can never
  // collide with (or silently change) v1 hashes.
  const usesV2 = [...compiled.values()].some((n) => V2_OPS.has(n.op));

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const canonical = canonicalize(order.map((id) => compiled.get(id)));
  const planVersion = createHash('sha256')
    .update(usesV2 ? `v2:${canonical}` : canonical, 'utf8')
    .digest('hex')
    .slice(0, 16);

  const nodes = new Map();
  for (const id of order) {
    nodes.set(id, deepFreeze(compiled.get(id)));
  }

  const plan = Object.freeze({
    planVersion,
    // IR version is derived from the ops actually used, not the opt-in
    // label: a 'v2'-declared plan that uses only v1 ops reports 'v1' and
    // hashes as v1.
    irVersion: usesV2 ? 'v2' : 'v1',
    nodes: Object.freeze(nodes),
    entryNodes: Object.freeze(entryNodes),
    order: Object.freeze(order),
  });
  return { ok: true, plan };
}
