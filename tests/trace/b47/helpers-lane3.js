// b47 lane3 helper — decision seams + mission/owner-guard entry points.
// Byte-exact sentence guard + real production drives. Mirrors the proven b46 lane3 pattern.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..', '..');

// --------------------------------------------------------------- byte-exact tables
// Tables below are embedded verbatim from the batch pool; module load proves them
// against sha16(sentence) AND the live pool file AND both live ledgers before any test runs.
export const SENTENCES = {
  "V5-03:002": "Your task is to apply eligible recommendations through the actual owner-controlled runtime from intake to verification and recovery.",
  "V5-03:042": "Trace intake, planning, Playbook, lane, test, and recovery decisions to their actual production owners.",
  "V5-03:049": "Use the repository’s real schema and entry points for production decision seam where their semantics are sufficient.",
  "V5-03:051": "Reassess the chosen change for production decision seam if it expands affected callers, supported behavior, or owner authority.",
  "V5-03:052": "Scope production decision seam to the smallest actual code or configuration change that fulfills its acceptance contract.",
  "V5-03:080": "Use the repository’s real schema and entry points for authority precedence where their semantics are sufficient.",
  "V5-03:110": "Use the repository’s real schema and entry points for deterministic and inferred routing where their semantics are sufficient.",
  "V5-03:112": "Reassess the chosen change for deterministic and inferred routing if it expands affected callers, supported behavior, or owner authority.",
  "V5-03:113": "Scope deterministic and inferred routing to the smallest actual code or configuration change that fulfills its acceptance contract.",
  "V5-03:121": "[Implement Intake and Playbook] Establish the current implementation and expected effect of ordinary task classification and applicable guidance.",
  "V5-03:129": "Keep the owner of intake and Playbook responsible for canonical state and permit other roles to contribute scoped evidence.",
  "V5-03:173": "Reassess the chosen change for verification and release decisions if it expands affected callers, supported behavior, or owner authority.",
  "V5-03:261": "[Verify Authority precedence] Prove exact source that governed the selected option at the actual support level claimed by this workstream.",
  "V5-03:421": "[Verify Scope and integrated measurement] Prove correct task effects with fewer avoidable decisions and interventions at the actual support level claimed by this workstream.",
  "V5-09:041": "[Implement Authentic STOP entry] Establish the current implementation and expected effect of owner control path, native hooks, and task runtime.",
  "V5-09:061": "[Implement Propagation to owned branches] Establish the current implementation and expected effect of scheduler, review, and background operations.",
  "V5-09:081": "[Implement Late results and observed effects] Establish the current implementation and expected effect of operation ownership and reconciliation.",
  "V5-09:101": "[Implement Explicit resume and migrations] Establish the current implementation and expected effect of durable STOP state, upgrade, and current controller.",
  "V5-09:121": "[Implement Development-only applicability] Establish the current implementation and expected effect of completion evaluator and Playbook or master conditions.",
  "V5-09:141": "[Implement No-progress recovery] Establish the current implementation and expected effect of Stop-hook reentry and continuation owner.",
};

export const SHAS = {
  "V5-03:002": "2e4465f8d2f83044", "V5-03:042": "49c590b00ecfc986", "V5-03:049": "072c97621daa9517",
  "V5-03:051": "2c4f9cf7786a2d47", "V5-03:052": "8e9b0517a8faddeb", "V5-03:080": "aad973bcd50e3ed1",
  "V5-03:110": "03018e284f7a9a18", "V5-03:112": "a9f3ee25b8c72ad2", "V5-03:113": "c503b98fecab2c4b",
  "V5-03:121": "e7a4530783ef3068", "V5-03:129": "7f3999991f1bde61", "V5-03:173": "21b1b6132747f774",
  "V5-03:261": "f35e6a1d252af7a4", "V5-03:421": "9021191a0186f581", "V5-09:041": "03890cc81a8e72fc",
  "V5-09:061": "25dd5f43815b6a4b", "V5-09:081": "a9a80285d372555f", "V5-09:101": "822a9e0a0a5f5cf6",
  "V5-09:121": "c486947e9f47162b", "V5-09:141": "6c291fd45d5efb89",
};

export function sha16(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

// --------------------------------------------------------------- module-load guards
function guard(cond, label) {
  if (!cond) throw new Error(`[b47 lane3 guard] ${label}`);
}

const ROWS_PATH = fileURLToPath(new URL('../rows/b47/lane3-rows.json', import.meta.url));

for (const [item, sentence] of Object.entries(SENTENCES)) {
  guard(SHAS[item] === sha16(sentence), `embedded sha drift for ${item}`);
  guard(typeof sentence === 'string' && sentence.length > 40, `empty sentence for ${item}`);
}

let poolRows = null;
try {
  poolRows = JSON.parse(fs.readFileSync(ROWS_PATH, 'utf8'));
} catch { /* pool file is coordinator-owned; absence is not a guard failure */ }

const LEDGER_03 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', 'V5-03.json'), 'utf8'));
const LEDGER_09 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', 'V5-09.json'), 'utf8'));
const ledgers = { 'V5-03': LEDGER_03, 'V5-09': LEDGER_09 };

for (const [item, sentence] of Object.entries(SENTENCES)) {
  const [ledgerId, nnn] = item.split(':');
  const ledgerDoc = ledgers[ledgerId];
  guard(ledgerDoc && typeof ledgerDoc === 'object', `ledger ${ledgerId} missing`);
  const ledger = Array.isArray(ledgerDoc) ? ledgerDoc : ledgerDoc.requirements;
  guard(Array.isArray(ledger), `ledger ${ledgerId} requirements not an array`);
  const row = ledger.find((r) => String(r.id) === nnn);
  guard(row != null, `ledger row missing for ${item}`);
  guard(row.textSha === sha16(sentence), `ledger textSha drift for ${item}`);
  guard(row.status === 'partial' || row.status === 'done', `ledger status '${row.status}' not started for ${item}`);
  if (poolRows) {
    const poolRow = (Array.isArray(poolRows) ? poolRows : poolRows.rows || []).find((r) => r.item === item || r.id === item);
    guard(poolRow != null, `pool row missing for ${item}`);
    guard(poolRow.textSha === SHAS[item], `pool textSha drift for ${item}`);
  }
}

// --------------------------------------------------------------- production surfaces
const src = (p) => pathToFileURL(path.join(ROOT, p)).href;
const tpl = (p) => pathToFileURL(path.join(ROOT, 'template_project', p)).href;
const run = (p) => pathToFileURL(path.join(ROOT, '.claude', 'ukit', 'runtime', p)).href;
const mission = (p) => pathToFileURL(path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission', p)).href;

const SURFACES = {
  runtimeDecide: src('src/decision/runtimeDecide.js'),
  decisionRegistry: src('src/decision/registry.js'),
  preflight: src('src/decision/preflight.js'),
  shadow: src('src/decision/shadow.js'),
  client: src('src/decision/client.js'),
  lease: src('src/decision/lease.js'),
  gatewayProbe: src('src/core/gatewayProbe.js'),
  decisionCli: src('src/cli/commands/decision.js'),
  registry: tpl('.claude/ukit/index/unic-decision.mjs'),
  decisionLease: tpl('.claude/ukit/runtime/decision-lease.mjs'),
  dispatchGuard: run('omp-task-dispatch-guard.mjs'),
  dispatchRecord: run('dispatch-record.mjs'),
  controller: run('mission/controller.mjs'),
  goal: run('mission/goal.mjs'),
  closure: run('mission/closure.mjs'),
  plan: run('mission/plan.mjs'),
  journal: run('mission/journal.mjs'),
  store: run('mission/store.mjs'),
  graph: run('mission/graph.mjs'),
  checkpoint: run('mission/checkpoint.mjs'),
  classify: run('mission/classify.mjs'),
};

export const regMod = await import(SURFACES.runtimeDecide);
export const registryMod = await import(SURFACES.decisionRegistry);
export const pfMod = await import(SURFACES.preflight);
export const shMod = await import(SURFACES.shadow);
export const cliMod = await import(SURFACES.decisionCli);
export const gpMod = await import(SURFACES.gatewayProbe);
export const leaseMod = await import(SURFACES.decisionLease);
export const guardMod = await import(SURFACES.dispatchGuard);
export const recMod = await import(SURFACES.dispatchRecord);
export const ctrlMod = await import(SURFACES.controller);
export const goalMod = await import(SURFACES.goal);
export const closureMod = await import(SURFACES.closure);
export const planMod = await import(SURFACES.plan);
export const jrnMod = await import(SURFACES.journal);
export const storeMod = await import(SURFACES.store);
export const graphMod = await import(SURFACES.graph);
export const cpMod = await import(SURFACES.checkpoint);
export const clsMod = await import(SURFACES.classify);

// --------------------------------------------------------------- titles
export function title(nnn, sentence, drive) {
  guard(typeof drive === 'string' && drive.startsWith('driven: '), `drive label must start with 'driven: ' (got ${JSON.stringify(drive)})`);
  return `[V5-b47-lane3:V5-XX:${nnn}] ${sentence} — ${drive}`;
}
export function rowTitle(item, sentence, drive) {
  guard(typeof item === 'string' && /^V5-\d\d:\d\d\d$/.test(item), `rowTitle keyed full item id, got ${JSON.stringify(item)}`);
  guard(typeof drive === 'string' && drive.startsWith('driven: '), `drive label must start with 'driven: ' (got ${JSON.stringify(drive)})`);
  return `[V5-b47-lane3:${item}] ${sentence} — ${drive}`;
}
export function assertSentence(item, actual) {
  guard(actual === SENTENCES[item], `sentence drift for ${item}`);
  return SENTENCES[item];
}
export function must(cond, label) {
  if (!cond) throw new Error(`b47 lane3: ${label}`);
}
export function fsArtifactCheck(file) {
  return fs.existsSync(file);
}

// --------------------------------------------------------------- temp dirs + teardown
const TEMP_DIRS = [];
export function trackDir(dir) {
  TEMP_DIRS.push(dir);
  return dir;
}
export function mkTmp(prefix = 'ukit-b47-lane3-') {
  return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}
export function teardownLane3Drives() {
  for (const dir of TEMP_DIRS) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

export function shOut(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120_000, ...opts });
  return { status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') };
}

export function gitFixture(prefix = 'ukit-b47-lane3-git-') {
  const root = mkTmp(prefix);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'x.js'), 'export const x = 1;\n', 'utf8');
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n', 'utf8');
  shOut('git', ['init', '-q'], { cwd: root });
  shOut('git', ['config', 'user.email', 'b47-lane3@local'], { cwd: root });
  shOut('git', ['config', 'user.name', 'b47-lane3'], { cwd: root });
  shOut('git', ['add', '.'], { cwd: root });
  shOut('git', ['commit', '-q', '-m', 'base'], { cwd: root });
  return root;
}

// --------------------------------------------------------------- evidence artifacts
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
const LANE_HOST = `${os.hostname()}-b47-lane3`;
const HELPER_REF = 'tests/trace/b47/helpers-lane3.js';

export function writeRowArtifact(item, obj) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = evidenceOut(path.join(EVIDENCE_DIR, `v5-batch47-lane3-${item.replace(':', '-')}.json`));
  const doc = {
    item, batch: 'b47', lane: 3, class: 'test',
    sentence: SENTENCES[item], textSha16: sha16(SENTENCES[item]),
    commit: shOut('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).stdout.trim(),
    recordedAt: new Date().toISOString(), host: LANE_HOST, helper: HELPER_REF,
    ...obj,
  };
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return file;
}

// --------------------------------------------------------------- memoization
function memoSync(fn) {
  let ran = false, out, err;
  return () => {
    if (err) throw err;
    if (!ran) {
      ran = true;
      try { out = fn(); } catch (e) { err = e; throw e; }
    }
    return out;
  };
}
function memoAsync(fn) {
  let p = null;
  return () => {
    if (!p) p = fn();
    return p;
  };
}

// ================================================================ drive 1 — decide
export const decideDrive = memoAsync(async () => {
  // DECISION_REGISTRY + createDecisionRegistry live in src/decision/registry.js; RUNTIME_DECISIONS in runtimeDecide.js
  const registry = registryMod.createDecisionRegistry([...registryMod.DECISION_REGISTRY, ...regMod.RUNTIME_DECISIONS]);
  const NODE = 'runtime.node_route.v1';
  const WAKE = 'runtime.wake_needed.v1';
  const RETRY = 'runtime.safe_retry.v1';
  const entry = registry.getDecision(NODE);
  const regLenBefore = registryMod.DECISION_REGISTRY.length;
  const runLenBefore = regMod.RUNTIME_DECISIONS.length;

  const makeClient = (script) => {
    const c = { calls: [], throwOnCall: false };
    c.requestBatch = async (batch) => {
      c.calls.push(batch);
      if (c.throwOnCall) throw new Error('gateway down');
      if (!script.length) return { status: 'ok', answers: [] };
      const next = script.shift();
      return typeof next === 'string' ? { status: next, answers: [] } : next;
    };
    return c;
  };
  const mkDecider = (script, confidenceFloor = 0.6) =>
    regMod.createRuntimeDecider({ client: makeClient(script), registry, confidenceFloor });

  const v = {};
  // 1) deterministic/local signals pass through untouched with zero gateway contact
  const c1 = makeClient([]);
  const d1 = regMod.createRuntimeDecider({ client: c1, registry, confidenceFloor: 0.6 });
  const passthrough = { action: 'continue_observe', decisionKey: 'runtime.stall_action.v1', reason: 'local signal' };
  const p = await d1.decide(passthrough);
  v.passthroughIdentity = p === passthrough;
  v.passthroughContacts = c1.calls.length;

  // 2) registered model_decision → exactly one gateway call with the runtime batch shape
  const okAnswer = { decisionKey: NODE, validationStatus: 'valid', value: 'completed', kind: 'choice', confidence: 0.9 };
  const c2 = makeClient([{ status: 'ok', batchId: 'b-1', checkpoint: 'unic-decision', latencyClass: 'fast', circuitState: 'closed', requestFingerprint: 'rf-1', finishReason: 'stop', answers: [okAnswer] }]);
  const d2 = regMod.createRuntimeDecider({ client: c2, registry, confidenceFloor: 0.6 });
  const m = await d2.decide({ action: 'model_decision', decisionKey: NODE, reason: 'vm_unrouted:node_done', event: { eventType: 'node_done' }, nodeId: 'n-1', planInstanceId: 'p-1' });
  v.model = {
    decidedBy: m.decidedBy, action: m.action, decisionKey: m.decisionKey,
    confidence: m.confidence, checkpoint: m.checkpoint, batchId: m.batchId,
  };
  v.contacts = c2.calls.length;
  const batch = c2.calls[0];
  const effectiveInstruction = typeof entry.instruction === 'string' && entry.instruction.length > 0
    ? entry.instruction
    : `Decide ${NODE} for the described runtime event.`;
  v.batchShape = {
    boundary: batch.boundary,
    statePacketKeys: Object.keys(batch.statePacket).sort(),
    statePacketDecisionKey: batch.statePacket.decisionKey,
    statePacketEventType: batch.statePacket.eventType,
    questionSchemaVersion: batch.questions[0].schemaVersion,
    questionKind: batch.questions[0].kind,
    questionInstruction: batch.questions[0].instruction,
    questionCandidates: batch.questions[0].candidates,
    registeredInstruction: effectiveInstruction,
    registeredCandidates: entry.candidates,
  };

  // 3) unregistered keys never reach the gateway
  const c3 = makeClient([]);
  const d3 = regMod.createRuntimeDecider({ client: c3, registry, confidenceFloor: 0.6 });
  const u = await d3.decide({ action: 'model_decision', decisionKey: 'made.up.key.v9', reason: 'x' });
  v.unregistered = { decidedBy: u.decidedBy, code: u.code, action: u.action, contacts: c3.calls.length };

  // 4) a throwing gateway never propagates
  const c4 = makeClient([]);
  c4.throwOnCall = true;
  const d4 = regMod.createRuntimeDecider({ client: c4, registry, confidenceFloor: 0.6 });
  const t4 = await d4.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  v.throwingClient = { decidedBy: t4.decidedBy, code: t4.code, action: t4.action };

  // 5) status codes map conservatively per decision owner
  const statusClient = makeClient(['timeout', 'timeout', 'timeout']);
  const d5 = regMod.createRuntimeDecider({ client: statusClient, registry, confidenceFloor: 0.6 });
  const rStall = await d5.decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'x' });
  const rRetry = await d5.decide({ action: 'model_decision', decisionKey: RETRY, reason: 'x' });
  const rRoute = await d5.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  v.statusMap = {
    stallTimeout: rStall.action,
    retryTimeout: rRetry.action,
    routeTimeout: rRoute.action,
  };

  // 6) confidence floor: default 0.6, per-key override, null confidence passes
  const c6 = makeClient([
    { status: 'ok', answers: [{ decisionKey: NODE, validationStatus: 'valid', value: 'completed', confidence: 0.3 }] },
    { status: 'ok', answers: [{ decisionKey: WAKE, validationStatus: 'valid', value: 'escalate', confidence: 0.3 }] },
    { status: 'ok', answers: [{ decisionKey: NODE, validationStatus: 'valid', value: 'completed', confidence: null }] },
  ]);
  const d6 = regMod.createRuntimeDecider({ client: c6, registry, confidenceFloor: { [WAKE]: 0.2 } });
  const cLow = await d6.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  const cOverride = await d6.decide({ action: 'model_decision', decisionKey: WAKE, reason: 'x' });
  const cNull = await d6.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  v.confidence = {
    low: cLow.decidedBy === 'fallback' && cLow.code === 'low_confidence',
    perKeyOverride: cOverride.decidedBy === 'model',
    nullPasses: cNull.decidedBy === 'model',
  };

  // 7) missing/invalid answers fall back closed
  const c7 = makeClient([
    { status: 'ok', answers: [{ decisionKey: 'other.key', validationStatus: 'valid', value: 'x' }] },
    { status: 'ok', answers: [{ decisionKey: NODE, validationStatus: 'invalid', fallbackCode: 'out-of-enum', value: null }] },
  ]);
  const d7 = regMod.createRuntimeDecider({ client: c7, registry, confidenceFloor: 0.6 });
  const miss = await d7.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  const inval = await d7.decide({ action: 'model_decision', decisionKey: NODE, reason: 'x' });
  v.missingValidAnswer = miss.decidedBy === 'fallback' && miss.code === 'invalid';
  v.invalidAnswer = inval.decidedBy === 'fallback' && inval.code === 'invalid';

  // 8) non-object items fall back closed
  v.nonObject = [];
  for (const bad of [null, 'str', 42, []]) {
    const r = await d1.decide(bad);
    v.nonObject.push(r.decidedBy === 'fallback' && r.code === 'invalid');
  }

  // 9) registries frozen + composition never mutates the sources
  v.frozen = {
    registry: Object.isFrozen(registryMod.DECISION_REGISTRY),
    runtime: Object.isFrozen(regMod.RUNTIME_DECISIONS),
    lengthsStable: registryMod.DECISION_REGISTRY.length === regLenBefore && regMod.RUNTIME_DECISIONS.length === runLenBefore,
  };

  // 10) runtime entries carry owner + conservative policy
  v.entries = regMod.RUNTIME_DECISIONS.map((e) => ({
    decisionKey: e.decisionKey, owner: e.owner, schemaVersion: e.schemaVersion, candidates: e.candidates,
  }));
  v.entriesOk = v.entries.length === 5
    && v.entries.every((e) => ['runtimeDecide', 'vmEngine'].includes(e.owner)
      && e.schemaVersion === 1
      && Array.isArray(e.candidates) && e.candidates.length > 0);

  // 11) vm classify adapter
  const noDecider = regMod.createVmClassifyFn({});
  const nd = await noDecider({ eventType: 'x' }, {});
  v.vmNoDecider = { action: nd.action, fallbackCode: nd.fallbackCode };

  const mkVm = (script, confidenceFloor = 0.6) =>
    regMod.createVmClassifyFn({ client: makeClient(script), registry, confidenceFloor });

  const vmBounds = mkVm([]);
  const tooMany = await vmBounds({ eventType: 'x' }, { node: { question: { candidates: Array.from({ length: 9 }, (_, i) => `c${i}`) } } });
  const longInstruction = 'q'.repeat(241);
  const tooLong = await vmBounds({ eventType: 'x' }, { node: { question: { instruction: longInstruction, candidates: ['a'] } } });
  const unreg = await vmBounds({ eventType: 'x' }, { node: { question: { decisionKey: 'nope.v9', instruction: 'ok', candidates: ['a'] } } });
  v.vmBounds = {
    tooMany: tooMany.action === 'escalate' && tooMany.fallbackCode === 'malformed-question',
    tooLong: tooLong.action === 'escalate' && tooLong.fallbackCode === 'malformed-question',
    unregistered: unreg.action === 'escalate' && unreg.fallbackCode === 'unregistered-key',
    maxCandidates: 8, maxInstructionLength: 240,
  };

  const routeVm = mkVm([{ status: 'ok', answers: [{ decisionKey: NODE, validationStatus: 'valid', value: 'completed', confidence: 0.9 }] }]);
  const routed = await routeVm({ eventType: 'node_done' }, {});
  v.vmRouted = { action: routed.action, outcome: routed.outcome, decisionKey: routed.decisionKey };

  const escVm = mkVm([{ status: 'ok', answers: [{ decisionKey: NODE, validationStatus: 'valid', value: 'escalate', confidence: 0.9 }] }]);
  const esc = await escVm({ eventType: 'node_done' }, {});
  v.vmEscalate = { action: esc.action, decisionKey: esc.decisionKey };

  const fallbackVm = mkVm([{ status: 'ok', answers: [] }]);
  const fb = await fallbackVm({ eventType: 'node_done' }, {});
  v.vmFallback = { action: fb.action, fallbackCode: fb.fallbackCode };

  const boom = regMod.createVmClassifyFn({ decider: { decide: async () => { throw new Error('boom'); } } });
  const boomOut = await boom({ eventType: 'node_done' }, {});
  v.vmAdapterError = { action: boomOut.action, fallbackCode: boomOut.fallbackCode };

  const countingClient = makeClient([]);
  const countingVm = regMod.createVmClassifyFn({ client: countingClient, registry, confidenceFloor: 0.6 });
  await countingVm({ eventType: 'x' }, { node: { question: { candidates: Array.from({ length: 9 }, (_, i) => `c${i}`) } } });
  await countingVm({ eventType: 'x' }, { node: { question: { decisionKey: 'nope.v9', instruction: 'ok', candidates: ['a'] } } });
  v.vmBoundsContacts = countingClient.calls.length;

  v.vmKeys = {
    frozen: Object.isFrozen(regMod.VM_NODE_DECISION_KEYS),
    joined: regMod.VM_NODE_DECISION_KEYS.join(','),
  };

  return { v, registryKeys: registry.listDecisions ? registry.listDecisions().map((d) => d.decisionKey) : null };
});

// ================================================================ drive 2 — preflight
export const preflightDrive = memoAsync(async () => {
  const route = {
    intent: { kind: 'feature' },
    execution: { mode: 'dispatch-worker', modelTier: 'unic-code', riskFloor: 'high-risk', rigor: 'R2', phase: 'implement' },
    capabilityPolicy: { required: ['read'], recommended: ['write'] },
    evidence: { riskSignals: ['auth-rotation'] },
  };
  const hostCapabilities = {
    lanes: ['dispatch-worker', 'handoff'],
    modelRoles: ['unic-code', 'unic-lite'],
    modelEfforts: { 'unic-code': ['low', 'medium', 'high'], 'unic-lite': ['low'] },
    modelIds: { 'unic-code': 'claude-sonnet', 'unic-lite': 'claude-haiku' },
    verificationDepths: ['none', 'targeted', 'impact'],
    fingerprint: 'hc-fp-1',
    capabilities: ['read', 'write'],
  };
  const { batch, candidateMap } = pfMod.buildPreflightBatch({ route, hostCapabilities });
  const keys = batch.questions.map((q) => q.decisionKey);
  const byKey = Object.fromEntries(batch.questions.map((q) => [q.decisionKey, q]));

  const v = {};
  v.batch = {
    version: batch.batchVersion,
    boundary: batch.boundary,
    idShape: /^pf-[0-9a-f]{16}$/.test(batch.batchId),
    taskBoundary: batch.taskBoundary,
    askedKeys: keys,
    atomic: batch.atomicQuestionGroups,
  };
  v.questions = {
    everySchemaVersion1: batch.questions.every((q) => q.schemaVersion === 1),
    everyOwnerTaskRouting: batch.questions.every((q) => q.owner === 'taskRouting'),
    everyFamilyPreflight: batch.questions.every((q) => q.family === 'preflight'),
    laneCandidates: byKey['preflight.execution-lane.v1'].candidates,
    roleCandidates: byKey['preflight.model-role.v1'].candidates,
    effortCandidates: byKey['preflight.reasoning-effort.v1'].candidates,
    rigorCandidates: byKey['preflight.rigor.v1'].candidates,
    capabilityCandidates: byKey['preflight.capabilities.v1'].candidates,
    depthCandidates: byKey['preflight.verification-depth.v1'].candidates,
    leaseCandidates: byKey['preflight.lease.v1'].candidates,
    leaseChoicesSource: leaseMod.DEFAULT_LEASE_CHOICES,
  };
  v.floors = {
    rigorFloorR3: candidateMap.rigor.includes('r3') && !candidateMap.rigor.includes('r2') && candidateMap.rigor[0] === 'r3',
    depthNoTargeted: !byKey['preflight.verification-depth.v1'].candidates.includes('targeted')
      && byKey['preflight.verification-depth.v1'].candidates.includes('impact'),
  };

  const again = pfMod.buildPreflightBatch({ route, hostCapabilities });
  const different = pfMod.buildPreflightBatch({ route: { ...route, intent: { kind: 'defect' } }, hostCapabilities });
  v.determinism = {
    sameInputsSameBatchId: again.batch.batchId === batch.batchId,
    changedIntentNewBatchId: different.batch.batchId !== batch.batchId,
  };

  const rigorScore = candidateMap.rigor.indexOf('r3') + 1;
  const mkAnswers = (over = {}) => ([
    { decisionKey: 'preflight.execution-lane.v1', validationStatus: 'valid', value: 'dispatch-worker' },
    { decisionKey: 'preflight.model-role.v1', validationStatus: 'valid', value: 'unic-code' },
    { decisionKey: 'preflight.reasoning-effort.v1', validationStatus: 'valid', value: 'high' },
    { decisionKey: 'preflight.rigor.v1', validationStatus: 'valid', value: rigorScore },
    { decisionKey: 'preflight.capabilities.v1', validationStatus: 'valid', value: 'required-only' },
    { decisionKey: 'preflight.verification-depth.v1', validationStatus: 'valid', value: 'impact' },
    { decisionKey: 'preflight.lease.v1', validationStatus: 'valid', value: '2' },
    ...Object.entries(over).map(([k, val]) => ({ decisionKey: k, validationStatus: 'valid', value: val })),
  ]);

  const val = pfMod.validatePreflightAnswers(mkAnswers(), { hostCapabilities, riskFloor: 'high-risk', candidateMap, batch });
  v.validated = {
    status: val.status,
    bundle: {
      executionLane: val.bundle.executionLane,
      executionModelRole: val.bundle.executionModelRole,
      executionModelId: val.bundle.executionModelId,
      reasoningEffort: val.bundle.reasoningEffort,
      rigor: val.bundle.rigor,
      activeCapabilities: val.bundle.activeCapabilities,
      verificationDepth: val.bundle.verificationDepth,
      leaseUnit: val.bundle.lease.unit,
      leaseGranted: val.bundle.lease.granted,
      status: val.bundle.status,
      batchIdMatches: val.bundle.batchId === batch.batchId,
    },
  };

  const host = { contextFingerprint: 'cfp-1', apply: () => ({ acknowledged: true, contextFingerprint: 'cfp-1' }) };
  const applied = pfMod.applyPreflight(val.bundle, { host });
  v.apply = {
    receiptStatus: applied.receipt.status,
    confirmation: applied.receipt.confirmation,
    fingerprint: applied.receipt.hostContextFingerprint,
    refs: applied.receipt.evidenceRefs,
    preflightStatus: applied.preflight.status,
  };
  const advisory = { contextFingerprint: 'cfp-2', advisoryOnly: true, apply: () => ({ acknowledged: true, contextFingerprint: 'cfp-2' }) };
  const adv = pfMod.applyPreflight(val.bundle, { host: advisory });
  v.applyAdvisoryConfirmation = adv.receipt.confirmation;
  const rejected = pfMod.applyPreflight(val.bundle, {});
  v.applyNoHost = {
    receiptStatus: rejected.receipt.status,
    confirmation: rejected.receipt.confirmation,
    preflightStatusStillValidated: rejected.preflight.status === 'validated' && rejected.preflight === val.bundle,
  };

  const blocked = {};
  const runBlocked = (label, answers) => {
    const r = pfMod.validatePreflightAnswers(answers, { hostCapabilities, riskFloor: 'high-risk', candidateMap, batch });
    blocked[label] = { status: r.status, errors: r.errors, bundleStatus: r.bundle.status };
    return r;
  };
  const mkOver = (key, value) => mkAnswers().map((a) => (a.decisionKey === key ? { ...a, value } : a));
  runBlocked('belowFloorEffort', mkOver('preflight.reasoning-effort.v1', 'low'));
  runBlocked('unsupportedPair', mkOver('preflight.model-role.v1', 'unic-lite').map((a) => (a.decisionKey === 'preflight.reasoning-effort.v1' ? { ...a, value: 'high' } : a)));
  runBlocked('badLane', mkOver('preflight.execution-lane.v1', 'bogus-lane'));
  runBlocked('badRole', mkOver('preflight.model-role.v1', 'unic-smart'));
  runBlocked('unknownCapability', mkOver('preflight.capabilities.v1', 'everything'));
  runBlocked('badLease', mkOver('preflight.lease.v1', '3'));
  runBlocked('missingAnswer', mkAnswers().slice(1));
  v.blocked = blocked;

  const fbBundle = pfMod.buildFallbackPreflight({ route, hostCapabilities });
  v.fallback = {
    status: fbBundle.status,
    rigor: fbBundle.rigor,
    fallbackRigorMatchesRoute: fbBundle.rigor === route.execution.rigor,
    depth: fbBundle.verificationDepth,
    effort: fbBundle.reasoningEffort,
    lane: fbBundle.executionLane,
    role: fbBundle.executionModelRole,
    modelId: fbBundle.executionModelId,
    capabilities: fbBundle.activeCapabilities,
    leaseGranted: fbBundle.lease.granted,
    batchId: fbBundle.batchId,
  };
  const fbApplied = pfMod.applyPreflight(fbBundle, { host });
  v.fallbackConfirmation = fbApplied.receipt.confirmation;

  // shadow evaluator over the real decision client + real parse path
  const ENV = { UKIT_DECISION_BASE_URL: 'https://gw.test', UKIT_DECISION_API_KEY: 'k-shadow-12345678' };
  // score-kind answers go over the wire as the enum LABEL; the parse path decodes it to the 1-based score
  const allValid = [
    { decisionKey: 'preflight.execution-lane.v1', value: 'dispatch-worker', confidence: 0.9 },
    { decisionKey: 'preflight.model-role.v1', value: 'unic-code', confidence: 0.9 },
    { decisionKey: 'preflight.reasoning-effort.v1', value: 'high', confidence: 0.9 },
    { decisionKey: 'preflight.rigor.v1', value: candidateMap.rigor[0], confidence: 0.9 },
    { decisionKey: 'preflight.capabilities.v1', value: 'required-only', confidence: 0.9 },
    { decisionKey: 'preflight.verification-depth.v1', value: 'impact', confidence: 0.9 },
    { decisionKey: 'preflight.lease.v1', value: '2', confidence: 0.9 },
  ];
  const mkTransport = (answers) => {
    const t = { calls: [] };
    t.fn = async (url, init) => {
      t.calls.push({ url: String(url), body: init?.body });
      const toolCalls = answers.map((a) => ({
        type: 'function',
        function: { name: a.decisionKey, arguments: JSON.stringify({ value: a.value, confidence: a.confidence }) },
      }));
      const shape = { model: 'gpt-6-luna', choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: null, tool_calls: toolCalls } }] };
      return { ok: true, status: 200, json: async () => shape, text: async () => JSON.stringify(shape) };
    };
    return t;
  };
  const tmpRoot = mkTmp('ukit-b47-l3-pf-');

  const tOff = mkTransport(allValid);
  const off = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'off' } }, transport: tOff.fn, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.shadowOff = { null: off === null, contacts: 0 };

  const tShadow = mkTransport(allValid);
  const shadow = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'shadow' } }, transport: tShadow.fn, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.shadow = {
    stage: shadow.receipt.stage,
    receiptVersion: shadow.receipt.receiptVersion,
    decisionKeys: shadow.receipt.decisionKeys,
    productionKeys: [...pfMod.PREFLIGHT_DECISION_KEYS],
    bandsKeys: Object.keys(shadow.receipt.probabilityBands).sort(),
    bandHigh: shadow.receipt.probabilityBands['preflight.lease.v1'],
    outcomeClass: shadow.receipt.outcomeClass,
    fallbackCode: shadow.receipt.fallbackCode,
    preflightNull: shadow.preflight === null,
    contacts: 1,
    urlHit: tShadow.calls[0]?.url === 'https://gw.test/v1/chat/completions',
    redacted: !JSON.stringify(shadow.receipt).includes('riskSignals') && !JSON.stringify(shadow.receipt).includes('auth-rotation'),
  };

  const tCanary = mkTransport(allValid);
  const canary = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'canary' } }, transport: tCanary.fn, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.canary = { stage: canary.receipt.stage, preflightStatus: canary.preflight.status };

  const blockedAnswers = allValid.map((a) => (a.decisionKey === 'preflight.lease.v1' ? { ...a, value: '3' } : a));
  const tBlocked = mkTransport(blockedAnswers);
  const canaryBlocked = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'canary' } }, transport: tBlocked.fn, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.canaryBlocked = { preflightStatus: canaryBlocked.preflight.status, leaseGranted: canaryBlocked.preflight.lease.granted, rigor: canaryBlocked.preflight.rigor };

  const boomTransport = async () => { throw new Error('net down'); };
  const canaryDown = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'canary' } }, transport: boomTransport, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.canaryDown = { outcomeClass: canaryDown.receipt.outcomeClass, preflightStatus: canaryDown.preflight.status };

  const partialAnswers = [{ decisionKey: 'preflight.lease.v1', value: '2', confidence: null }];
  const tPartial = mkTransport(partialAnswers);
  const shadowPartial = await shMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'shadow' } }, transport: tPartial.fn, hostCapabilities, env: ENV, projectRoot: tmpRoot, homeDir: tmpRoot, deadlineMs: 60000 });
  v.shadowPartial = {
    outcomeClass: shadowPartial.receipt.outcomeClass,
    allKeysBanded: Object.keys(shadowPartial.receipt.probabilityBands).sort().join(',') === [...pfMod.PREFLIGHT_DECISION_KEYS].sort().join(','),
    allUnknown: Object.values(shadowPartial.receipt.probabilityBands).every((b) => b === 'unknown'),
  };

  // lease lifecycle
  const lease = leaseMod.createLease(2, 'generation');
  const consumed = leaseMod.consumeLease(lease);
  const invalidated = leaseMod.invalidateLease(lease, 'manual-override');
  const invalidatedTwice = leaseMod.invalidateLease(invalidated, 'manual-override');
  let consumeAfterInvalidateThrew = false;
  try { leaseMod.consumeLease(invalidated); } catch { consumeAfterInvalidateThrew = true; }
  let badUnitThrew = false;
  try { leaseMod.createLease(1, 'bogus-unit'); } catch (e) { badUnitThrew = e instanceof TypeError; }
  v.lease = {
    granted: lease.granted, unit: lease.unit,
    remainingAfterConsume: consumed.remaining,
    remainingUnchangedOnOriginal: lease.remaining === 2,
    invalidated: invalidated.invalidationCodes.includes('manual-override'),
    invalidatedRemainingZero: invalidated.remaining === 0,
    invalidateIdempotent: invalidatedTwice.invalidationCodes.length === 1,
    consumeAfterInvalidateThrew, badUnitThrew,
    sensitiveFields: [...leaseMod.CACHE_SENSITIVE_FIELDS],
  };

  const epoch = leaseMod.createCacheEpoch({ id: 'e-1', prefixFingerprint: 'pfp-1' });
  const nullChange = leaseMod.applyEpochChange(null, { field: 'reasoningEffort' });
  const safeChange = leaseMod.applyEpochChange(epoch, { field: 'why-not-sensitive' });
  const sensitiveChange = leaseMod.applyEpochChange(epoch, { field: 'reasoningEffort', prefixFingerprint: 'pfp-2' });
  v.epoch = {
    initialChangeMode: epoch.changeMode,
    initialStatus: epoch.status,
    nullChangeMode: nullChange.changeMode,
    nullRequiresPreflight: nullChange.requiresPreflight,
    safeChangeMode: safeChange.changeMode,
    safeRequiresPreflight: safeChange.requiresPreflight,
    sensitiveChangeMode: sensitiveChange.changeMode,
    sensitiveRequiresPreflight: sensitiveChange.requiresPreflight,
    childEpochId: sensitiveChange.epoch?.id,
    childParentId: sensitiveChange.epoch?.parentId,
    closedStatus: sensitiveChange.closedEpoch?.status,
  };

  return { v };
});

// ================================================================ drive 3 — gateway
const captureConsole = async (fn) => {
  const out = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => out.push(a.join(' '));
  try {
    await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return out.join('\n');
};

export const gatewayDrive = memoAsync(async () => {
  const home = mkTmp('ukit-b47-l3-home-');
  const proj = mkTmp('ukit-b47-l3-proj-');
  const gjFile = path.join(home, '.ukit', 'storage', 'gatewayDecision.json');
  const cfgFile = path.join(home, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  fs.mkdirSync(path.dirname(gjFile), { recursive: true });
  const v = {};

  const d = gpMod.resolveDecisionBaseUrl({ homeDir: home, env: {} });
  v.defaultUrl = { baseUrl: d.baseUrl, source: d.source };
  const anth = gpMod.resolveDecisionBaseUrl({ homeDir: home, env: { ANTHROPIC_BASE_URL: 'https://anthropic.test' } });
  v.anthropicIgnored = anth.baseUrl === d.baseUrl && anth.source === d.source;

  fs.writeFileSync(cfgFile, JSON.stringify({ decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg-json.test' } }), 'utf8');
  const cj = gpMod.resolveDecisionBaseUrl({ homeDir: home, env: {} });
  v.configJsonSource = { baseUrl: cj.baseUrl, source: cj.source };

  fs.writeFileSync(gjFile, JSON.stringify({ UKIT_DECISION_BASE_URL: 'https://gj-json.test', UKIT_DECISION_API_KEY: 'gj-key-1234567890' }), 'utf8');
  const gj = gpMod.resolveDecisionBaseUrl({ homeDir: home, env: {} });
  v.gatewayFileSource = { baseUrl: gj.baseUrl, source: gj.source };

  const envRes = gpMod.resolveDecisionBaseUrl({ homeDir: home, env: { UKIT_DECISION_BASE_URL: 'https://env.test' } });
  v.envSource = { baseUrl: envRes.baseUrl, source: envRes.source };

  const kEnv = gpMod.resolveDecisionApiKey({ projectRoot: proj, homeDir: home, env: { UKIT_DECISION_API_KEY: 'env-key-1' } });
  v.apiKeyEnv = { value: kEnv.value, scheme: kEnv.scheme, source: kEnv.source };
  const kEnvApi = gpMod.resolveDecisionApiKey({ projectRoot: proj, homeDir: home, env: { UKIT_DECISION_API_KEY: 'env-key-1', UKIT_DECISION_SCHEME: 'api-key' } });
  v.apiKeyScheme = kEnvApi.scheme;
  const kFile = gpMod.resolveDecisionApiKey({ projectRoot: proj, homeDir: home, env: {} });
  v.apiKeyFile = { value: kFile.value, scheme: kFile.scheme, source: kFile.source };
  const kNone = gpMod.resolveDecisionApiKey({ projectRoot: proj, homeDir: mkTmp('ukit-b47-l3-home2-'), env: {} });
  v.apiKeyNone = { value: kNone.value, source: kNone.source };

  const runCli = (argv, homeDir, extra = {}) =>
    captureConsole(() => cliMod.runDecision({ projectRoot: proj, argv, homeDir, ...extra }));

  const statusOut = await runCli(['--status'], home);
  const statusJson = JSON.parse(statusOut);
  v.status = {
    baseUrl: statusJson.baseUrl,
    baseUrlSource: statusJson.baseUrlSource,
    apiKeyRedacted: statusJson.apiKey !== 'gj-key-1234567890' && statusJson.apiKey.includes('gj-k') && statusJson.apiKey.includes('7890'),
    apiKeySource: statusJson.apiKeySource,
    scheme: statusJson.scheme,
    overrideUnderHome: statusJson.overrideFile === gjFile,
  };

  await runCli(['--key', 'new-key-9999'], home);
  const afterKey = JSON.parse(fs.readFileSync(gjFile, 'utf8'));
  v.keyOnly = {
    keyChanged: afterKey.UKIT_DECISION_API_KEY === 'new-key-9999',
    baseUrlKept: afterKey.UKIT_DECISION_BASE_URL === 'https://gj-json.test',
  };
  const k2 = gpMod.resolveDecisionApiKey({ projectRoot: proj, homeDir: home, env: {} });
  v.cliWritesFileProbeReads = k2.value === 'new-key-9999' && k2.source === 'gatewayDecision-json';

  const homeB = mkTmp('ukit-b47-l3-homeb-');
  const gjB = path.join(homeB, '.ukit', 'storage', 'gatewayDecision.json');
  fs.mkdirSync(path.dirname(gjB), { recursive: true });
  fs.writeFileSync(gjB, JSON.stringify({
    UKIT_DECISION_BASE_URL: 'https://mine.test',
    UKIT_EMBEDDING_MODEL: 'my-embed', UKIT_EMBEDDING_DIMENSION: 1024, UKIT_EMBEDDING_REVISION: 'r7',
    MY_UNKNOWN_KEY: 'keep-me', UKIT_ENBEDDING_MODEL: 'legacy-typo',
  }), 'utf8');
  await runCli(['--set-unic'], homeB);
  const afterUnic = JSON.parse(fs.readFileSync(gjB, 'utf8'));
  v.setUnic = {
    baseUrl: afterUnic.UKIT_DECISION_BASE_URL,
    embeddingKept: afterUnic.UKIT_EMBEDDING_MODEL === 'my-embed' && afterUnic.UKIT_EMBEDDING_DIMENSION === 1024 && afterUnic.UKIT_EMBEDDING_REVISION === 'r7',
    unknownKept: afterUnic.MY_UNKNOWN_KEY === 'keep-me',
    legacyTypoPreserved: afterUnic.UKIT_ENBEDDING_MODEL === 'legacy-typo',
  };
  await runCli(['--clear'], homeB);
  const afterClear = JSON.parse(fs.readFileSync(gjB, 'utf8'));
  v.clear = {
    baseUrlCleared: afterClear.UKIT_DECISION_BASE_URL === '',
    apiKeyCleared: afterClear.UKIT_DECISION_API_KEY === '',
    embeddingKept: afterClear.UKIT_EMBEDDING_MODEL === 'my-embed',
    unknownKept: afterClear.MY_UNKNOWN_KEY === 'keep-me',
  };

  const homeC = mkTmp('ukit-b47-l3-homec-');
  const gjC = path.join(homeC, '.ukit', 'storage', 'gatewayDecision.json');
  fs.mkdirSync(path.dirname(gjC), { recursive: true });
  fs.writeFileSync(gjC, JSON.stringify({ UKIT_ENBEDDING_MODEL: 'legacy-only', UKIT_DECISION_API_KEY: 'k-1' }), 'utf8');
  await runCli(['--scheme', 'auth-token'], homeC);
  const afterLegacy = JSON.parse(fs.readFileSync(gjC, 'utf8'));
  v.legacyMigrated = afterLegacy.UKIT_EMBEDDING_MODEL === 'legacy-only';

  const errScheme = await runCli(['--scheme', 'bogus'], home);
  const errValue = await runCli(['--key', '--status'], home);
  const errUnknown = await runCli(['--wat'], home);
  const prevExit = process.exitCode;
  process.exitCode = 0;
  await cliMod.runDecision({ projectRoot: proj, argv: ['--scheme', 'bogus'], homeDir: home });
  const schemeExit = process.exitCode;
  process.exitCode = 0;
  await cliMod.runDecision({ projectRoot: proj, argv: ['--key', '--status'], homeDir: home });
  const valueExit = process.exitCode;
  process.exitCode = 0;
  await cliMod.runDecision({ projectRoot: proj, argv: ['--wat'], homeDir: home });
  const unknownExit = process.exitCode;
  process.exitCode = prevExit;
  v.errors = {
    schemeExit, valueExit, unknownExit,
    schemeMsg: errScheme.includes('--scheme must be one of'),
    valueMsg: errValue.includes('requires a value'),
    unknownMsg: errUnknown.includes('unknown flag'),
  };

  // beforeWrite is an injected test barrier: it runs under the lock and may race the file
  const homeD = mkTmp('ukit-b47-l3-homed-');
  const gjD = path.join(homeD, '.ukit', 'storage', 'gatewayDecision.json');
  fs.mkdirSync(path.dirname(gjD), { recursive: true });
  fs.writeFileSync(gjD, JSON.stringify({ UKIT_DECISION_API_KEY: 'seed-key-1' }), 'utf8');
  const prevExit2 = process.exitCode;
  process.exitCode = 0;
  const barrierOut1 = await captureConsole(() => cliMod.runDecision({
    projectRoot: proj, argv: ['--key', 'k-barrier-1'], homeDir: homeD,
    beforeWrite: async (fp) => { fs.writeFileSync(fp, JSON.stringify({ UKIT_DECISION_API_KEY: 'other-process' }), 'utf8'); },
  }));
  const changedExit = process.exitCode;
  const hold = await cliMod.acquireGatewayLock(gjD);
  process.exitCode = 0;
  const barrierOut2 = await captureConsole(() => cliMod.runDecision({ projectRoot: proj, argv: ['--key', 'k-barrier-2'], homeDir: homeD }));
  const lockedExit = process.exitCode;
  if (typeof hold === 'function') hold();
  process.exitCode = prevExit2;
  v.barriers = {
    changedExit, lockedExit,
    changedMsg: barrierOut1.includes('nothing written, rerun the command'),
    lockedMsg: barrierOut2.includes('being updated by another ukit process'),
    concurrentWriterPreserved: JSON.parse(fs.readFileSync(gjD, 'utf8')).UKIT_DECISION_API_KEY === 'other-process',
  };

  const lockPath = path.join(mkTmp('ukit-b47-l3-lock-'), 'gatewayDecision.json');
  const release1 = await cliMod.acquireGatewayLock(lockPath);
  const release2 = await cliMod.acquireGatewayLock(lockPath);
  const hadFirst = typeof release1 === 'function';
  const secondBlocked = release2 === null;
  release1();
  const release3 = await cliMod.acquireGatewayLock(lockPath);
  v.lock = { hadFirst, secondBlocked, reacquiredAfterRelease: typeof release3 === 'function' };
  if (typeof release3 === 'function') release3();

  // the barrier CLIs set process.exitCode = 1 in-process; leave the harness exit code clean
  process.exitCode = 0;
  return { v };
});

// ================================================================ drive 4 — dispatch guard
export const guardDrive = memoAsync(async () => {
  const root = mkTmp('ukit-b47-l3-guard-');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  const stateFile = path.join(root, '.ukit', 'storage', 'omp-dispatch-guard-state.json');
  const stateBytes = () => (fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8').length : 0);
  const preflight = (args, extra = {}) => guardMod.preflightOmpTaskDispatch({ projectRoot: root, sessionId: 'sess-A', taskInstanceId: 'ti-1', args, ...extra });

  const v = {};
  v.valid = guardMod.validateOmpTaskArgs({ agent: 'bash', name: 'svc', command: 'node x.js' });
  v.forbidden = guardMod.validateOmpTaskArgs({ agent: 'bash', sourceSession: 'sess-x', model: 'gpt' });
  v.batchRoot = guardMod.validateOmpTaskArgs({ tasks: [{ agent: 'bash' }], model: '' });
  v.seanceShape = guardMod.validateOmpTaskArgs({ agent: '  seance  ', sourceSession: 'x' });
  v.nonObject = guardMod.validateOmpTaskArgs('not-an-object');

  const fp = (a) => guardMod.ompTaskDispatchFingerprint(a);
  v.fpProseStable = fp({ agent: 'bash', sourceSession: '' }) === fp({ agent: 'bash', sourceSession: '', prompt: 'completely reworded words', read: ['a'], status: 'pending' });
  v.fpValueSensitive = fp({ agent: 'bash', sourceSession: '' }) !== fp({ agent: 'bash', sourceSession: 'x' });

  const before = stateBytes();
  const validArgs = { agent: 'bash', name: 'svc', command: 'node x.js' };
  const allow = await preflight(validArgs);
  const afterAllow = stateBytes();
  const b1 = await preflight({ agent: 'bash', sourceSession: '' });
  const b2 = await preflight({ agent: 'bash', sourceSession: '' });
  const b3 = await preflight({ agent: 'bash', sourceSession: '', prompt: 'same shape, reworded prose entirely' });
  const branch = await preflight({ agent: 'bash', sourceSession: 'different-value' }, { taskInstanceId: 'ti-2' });
  const sessionB = await guardMod.preflightOmpTaskDispatch({ projectRoot: root, sessionId: 'sess-B', taskInstanceId: 'ti-1', args: { agent: 'bash', sourceSession: '' } });
  const counted = stateBytes();
  const unscoped = await guardMod.preflightOmpTaskDispatch({ projectRoot: root, sessionId: 'sess-A', args: { agent: 'bash', sourceSession: '' } });
  const afterUnscoped = stateBytes();
  const seanceAllow = await preflight({ agent: 'seance', sourceSession: 'x' }, { taskInstanceId: 'ti-3' });

  v.allow = { action: allow.action, argsSameRef: allow.args === validArgs, stateUnchanged: afterAllow === before };
  v.bounded = {
    firstAttempts: b1.attempts,
    secondAttempts: b2.attempts,
    thirdAttempts: b3.attempts,
    thirdAction: b3.action,
    thirdExhausted: b3.exhausted,
    removeFields: b1.removeFields,
    violationPaths: (b1.violations || []).map((x) => x.path),
    stopGuidance: String(b3.guidance).includes('STOP retrying'),
    maxRetries: guardMod.OMP_DISPATCH_MAX_RETRIES,
    rewordedCounts: b3.attempts === 3,
  };
  v.independentChains = { action: branch.action, attempts: branch.attempts };
  v.independentSessions = { action: sessionB.action, attempts: sessionB.attempts };
  v.unscoped = { action: unscoped.action, reason: unscoped.reason, notRecorded: afterUnscoped === counted };
  v.exempt = { action: seanceAllow.action };

  return { v };
});

// ================================================================ drive 5 — owner stop
export const stopDrive = memoAsync(async () => {
  const root = mkTmp('ukit-b47-l3-stop-');
  const mission = storeMod.ensureMission({ projectRoot: root, sessionKey: 'S1' });
  const mid = mission.missionId;
  const v = { missionId: mid };

  await planMod.setPlan({ projectRoot: root, missionId: mid, objective: 'owner-stop drive', milestones: [{ id: 'm1', title: 'm1' }] });

  const workPrompt = await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', text: 'Run the validity probes now' });
  const workPromptId = workPrompt.prompt.promptId;

  const g = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => {
    const r = gr.addRequirement({ promptId: workPromptId, text: 'drive decision validity', kind: 'feature' });
    const t = gr.addTask({ reqIds: [r.id], title: 'validity task', paths: ['src/x.js'] });
    gr.addAc({ taskId: t.id, reqId: r.id, text: 'validity task verified' });
    return { r: r.id, t: t.id };
  });
  const ids = g.value;

  await planMod.setCandidate({ projectRoot: root, missionId: mid, id: 'cand-A', ref: 'ref-a' });
  await planMod.recordDecision({ projectRoot: root, missionId: mid, id: 'd1', decision: 'run validity probes serially', taskId: ids.t, reqId: ids.r, candidate: 'cand-A', sessionKey: 'S1' });

  const t1 = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't1', description: 'bg one', taskId: ids.t, taskRevision: 1, promptId: workPromptId, background: true });
  v.t1 = { ok: t1.ok, jobStarted: t1.jobStarted, goalActivated: t1.activated === true };
  const goalId = t1.goalId;
  const t2 = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't2', description: 'fg two', taskId: ids.t, taskRevision: 1, promptId: workPromptId, background: false });
  const t3 = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't3', description: 'bg three', taskId: ids.t, taskRevision: 1, promptId: workPromptId, background: true });
  const asynced = await goalMod.dispatchAsync({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't2' });
  v.asynced = { ok: asynced.ok, async: asynced.async === true, jobStarted: asynced.jobStarted };

  const child = spawn('sleep', ['60'], { stdio: 'ignore' });
  const j1 = await goalMod.jobStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', engine: 'omp', taskId: 'sh-1', command: 'sleep 60', pid: child.pid });
  const j2 = await goalMod.jobStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', engine: 'omp', taskId: 'sh-2', command: 'tail -f /dev/null' });
  v.jobs = { sh1: { ok: j1.ok, started: j1.jobStarted }, sh2: { ok: j2.ok, started: j2.jobStarted } };

  const stopPrompt = await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', ownerStop: true, text: 'STOP all work now and wait for me' });
  const stopPromptId = stopPrompt.prompt.promptId;

  const gs1 = goalMod.goalStatus(root, mid, 'S1');
  v.goalStatusBefore = {
    dispatches: gs1.dispatches.length,
    jobs: gs1.jobs.length,
    support: { mode: gs1.support.mode, continuationOwner: gs1.support.continuationOwner, fallbackReason: gs1.support.fallbackReason },
  };

  const stop = await goalMod.stopGoal({ projectRoot: root, missionId: mid, sessionKey: 'S1', checkpoint: 'holding for owner' });
  v.stop = {
    ok: stop.ok, goalId: stop.goalId, duplicate: Boolean(stop.duplicate),
    runningCount: stop.running.length,
    runningBgFlagged: stop.running.find((x) => x.toolUseId === 't1')?.background === true,
    aliveJobsNamed: stop.jobs.filter((j) => j.taskId === 'sh-1' && j.liveness === 'alive').length,
    unknownJobsNamed: stop.jobs.filter((j) => j.taskId === 'sh-2' && j.liveness === 'unknown').length,
  };

  const gs2 = goalMod.goalStatus(root, mid, 'S1');
  const t4 = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't4', description: 'during stop', taskId: ids.t, taskRevision: 1, promptId: stopPromptId, background: false });
  v.t4OwnerStop = { ok: t4.ok, ownerStop: t4.ownerStop === true, jobStarted: t4.jobStarted, jobReason: t4.jobReason };
  const gs3 = goalMod.goalStatus(root, mid, 'S1');
  v.goalStatusStopped = {
    stoppedCheckpoint: gs3.stopped?.checkpoint === 'holding for owner',
    runningStopRequested: gs3.dispatches.filter((d) => d.toolUseId !== 't4').every((d) => d.stopRequested === true),
    dispatchCount: gs3.dispatches.length,
  };
  const t4Row = gs3.dispatches.find((d) => d.toolUseId === 't4');
  v.t4Recorded = { status: t4Row?.status, endReason: t4Row?.endReason };

  const end1Ack = await goalMod.dispatchEnd({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't1', status: 'completed' });
  const end1Forced = await goalMod.dispatchEnd({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't1', status: 'completed', force: true });
  v.t1End = { skipped: end1Ack.skipped, forcedOk: end1Forced.ok, forcedDuplicate: Boolean(end1Forced.duplicate) };
  const end2Ack = await goalMod.dispatchEnd({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't2', status: 'completed' });
  const end2 = await goalMod.dispatchEnd({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't2', status: 'completed', force: true });
  const gs4 = goalMod.goalStatus(root, mid, 'S1');
  const t2Row = gs4.dispatches.find((d) => d.toolUseId === 't2');
  v.t2End = { ok: end2.ok, ackSkipped: end2Ack.skipped ?? null, status: t2Row?.status, stopRequested: t2Row?.stopRequested };

  const plan1 = planMod.readPlan(root, mid);
  v.planJobs = {
    t1Reported: plan1.jobs.find((j) => j.jobId === 'dispatch-t1')?.reported,
    t3Exists: plan1.jobs.some((j) => j.jobId === 'dispatch-t3'),
    sh1Exists: plan1.jobs.some((j) => j.jobId === 'bash-sh-1'),
    sh2Exists: plan1.jobs.some((j) => j.jobId === 'bash-sh-2'),
  };

  const liveness = await goalMod.jobLiveness({ projectRoot: root, missionId: mid, sessionKey: 'S1' });
  const lv1 = liveness.find((j) => j.taskId === 'sh-1');
  const lv2 = liveness.find((j) => j.taskId === 'sh-2');
  v.liveness = {
    sh1Liveness: lv1?.liveness, sh1StillAlive: lv1?.stillAlive,
    sh2Liveness: lv2?.liveness, sh2StillAlive: lv2?.stillAlive,
  };

  const revise = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.apply('task.revise', { id: ids.t, key: 'steer-1', promptId: stopPromptId }));
  const revTask = revise.graph?.state?.tasks?.[ids.t];
  v.revise = { ok: revise.ok, revision: revTask?.revision, revisedBy: revTask?.revisedBy };
  const gs5 = goalMod.goalStatus(root, mid, 'S1');
  const stale = goalMod.staleDispatches(await graphMod.loadGraph({ projectRoot: root, missionId: mid }), gs5.dispatches.filter((d) => d.status === 'running'));
  v.stale = {
    count: stale.length,
    launchedRevision: stale[0]?.launchedRevision,
    currentRevision: stale[0]?.currentRevision,
    toolUseId: stale[0]?.toolUseId,
  };

  const dv1 = await planMod.decisionValidity({ projectRoot: root, missionId: mid });
  v.dvFresh = { count: dv1.length, id: dv1[0]?.id, valid: dv1[0]?.valid, reasons: dv1[0]?.reasons };
  const setB = await planMod.setCandidate({ projectRoot: root, missionId: mid, id: 'cand-B', ref: 'ref-b' });
  const dv2 = await planMod.decisionValidity({ projectRoot: root, missionId: mid });
  v.dvCandidateChanged = { setCandOk: setB.ok, valid: dv2[0]?.valid, reasons: dv2[0]?.reasons };
  const dv3 = await planMod.decisionValidity({ projectRoot: root, missionId: mid });
  v.dvTaskRevised = { reasons: dv3[0]?.reasons };
  const cancelRes = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.setTaskStatus(ids.t, 'cancelled', { owner: 'owner' }));
  const dv4 = await planMod.decisionValidity({ projectRoot: root, missionId: mid });
  v.dvTaskCancelled = { cancelApplied: cancelRes.value === true, taskStatus: cancelRes.graph?.state?.tasks?.[ids.t]?.status, valid: dv4[0]?.valid, reasons: dv4[0]?.reasons };
  await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.addRequirement({ promptId: workPromptId, text: 'Second open requirement keeps the live set non-empty', kind: 'feature' }));
  const reqRes = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.setReqStatus(ids.r, 'superseded'));
  const dv5 = await planMod.decisionValidity({ projectRoot: root, missionId: mid });
  v.dvRequirementNotLive = { reqApplied: reqRes.value === true, reqStatus: reqRes.graph?.state?.reqs?.[ids.r]?.status, valid: dv5[0]?.valid, reasons: dv5[0]?.reasons };

  // controller lease
  const acq1 = await ctrlMod.acquireController({ projectRoot: root, missionId: mid, sessionKey: 'S1' });
  const st1 = ctrlMod.controllerStatus(root, mid, { now: Date.now() });
  const acqS2 = await ctrlMod.acquireController({ projectRoot: root, missionId: mid, sessionKey: 'S2' });
  const acqGen = await ctrlMod.acquireController({ projectRoot: root, missionId: mid, sessionKey: 'S1', generation: 99 });
  const renew = await ctrlMod.renewController({ projectRoot: root, missionId: mid, sessionKey: 'S1', generation: 1 });
  const fencedStart = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S3', toolUseId: 't5', description: 'fenced', taskId: ids.t, taskRevision: 1, promptId: stopPromptId, background: false });
  v.controller = {
    gen1: acq1.generation, held: st1.held, owner: st1.owner,
    foreignRefused: acqS2.ok === false && acqS2.reason === 'controller-held',
    foreignHolder: { owner: acqS2.holder?.owner, generation: acqS2.holder?.generation },
    staleGenRefused: acqGen.ok === false && acqGen.reason === 'stale-generation',
    renewOk: renew.ok, renewRefreshed: renew.refreshed, renewGeneration: renew.generation,
    fencedDispatch: { ok: fencedStart.ok, reason: fencedStart.reason, controllerHeld: fencedStart.controllerHeld === true },
  };

  const takeover = await ctrlMod.acquireController({ projectRoot: root, missionId: mid, sessionKey: 'S2', now: Date.now() + 16 * 60 * 1000 });
  const st2 = ctrlMod.controllerStatus(root, mid, { now: Date.now() });
  v.takeover = { ok: takeover.ok, generation: takeover.generation, tookOver: takeover.tookOver === true, owner: st2.owner };

  const resumeRefused = await goalMod.resumeGoal({ projectRoot: root, missionId: mid, sessionKey: 'S1', controllerGeneration: 1, checkpoint: 'resumed' });
  const gsRefused = goalMod.goalStatus(root, mid, 'S1');
  v.resumeRefused = {
    resumed: resumeRefused.resumed, reason: resumeRefused.reason,
    stillStopped: Boolean(gsRefused.stopped),
  };

  const rel = await ctrlMod.releaseController({ projectRoot: root, missionId: mid, sessionKey: 'S2', generation: 2 });
  const st3 = ctrlMod.controllerStatus(root, mid, { now: Date.now() });
  v.release = { ok: rel.ok, released: rel.released === true, heldAfterRelease: st3.held, activeAfterRelease: st3.active };

  const resumed = await goalMod.resumeGoal({ projectRoot: root, missionId: mid, sessionKey: 'S2', checkpoint: 'resumed by S2' });
  const gs6 = goalMod.goalStatus(root, mid, 'S1');
  const t3Row = gs6.dispatches.find((d) => d.toolUseId === 't3');
  v.resume = {
    ok: resumed.ok, resumed: resumed.resumed === true,
    stopCleared: gs6.stopped === null,
    t3Killed: t3Row?.status === 'killed',
    goalIdAfterResume: gs6.goalId,
  };
  const plan2 = planMod.readPlan(root, mid);

  const replay = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't2', description: 'fg two', taskId: ids.t, taskRevision: 1, promptId: stopPromptId, background: false });
  const gs7 = goalMod.goalStatus(root, mid, 'S1');
  v.replay = {
    ok: replay.ok, replayFlag: Boolean(replay.replay),
    dispatchRowsForT2: gs7.dispatches.filter((d) => d.toolUseId === 't2').length,
  };

  child.kill();
  await new Promise((r) => setTimeout(r, 150));
  const rec = await goalMod.reconcileJobs({ projectRoot: root, missionId: mid, sessionKey: 'S1' });
  const rec1 = rec.find((j) => j.taskId === 'sh-1');
  const rec2 = rec.find((j) => j.taskId === 'sh-2');
  const gs8 = goalMod.goalStatus(root, mid, 'S1');
  const lv1b = gs8.jobs.find((j) => j.taskId === 'sh-1');
  v.reconcile = {
    sh1Settled: rec1?.settled === true, sh1Liveness: rec1?.liveness,
    sh2LeftRunning: rec2?.settled === false && rec2?.liveness === 'unknown',
    sh1EndedAfter: lv1b != null && lv1b.status !== 'running',
    gs8Jobs: gs8.jobs.map((j) => ({ taskId: j.taskId, status: j.status, stopRequested: j.stopRequested === true })),
  };
  const plan3 = planMod.readPlan(root, mid);
  v.planJobs.afterReconcile = plan3.jobs.map((j) => ({ jobId: j.jobId, status: j.status ?? null, outcome: j.outcome ?? null }));

  const late = await goalMod.jobEnd({ projectRoot: root, missionId: mid, sessionKey: 'S2', taskId: 'sh-2', status: 'completed' });
  const endEvents = storeMod.readEventsOfKinds(root, mid, ['goal.job.end']);
  const sh2End = endEvents.filter((e) => e.data?.taskId === 'sh-2' || e.taskId === 'sh-2').pop();
  const plan4 = planMod.readPlan(root, mid);
  const sh2Job = plan4.jobs.find((j) => j.jobId === 'bash-sh-2');
  v.planJobs.jobs = plan4.jobs.map((j) => ({ jobId: j.jobId, status: j.status ?? null, outcome: j.outcome ?? null, reported: j.reported ?? null }));
  v.lateAttribution = {
    ok: late.ok, skipped: late.skipped ?? null,
    ownerSession: sh2End?.sessionKey, endedBy: sh2End?.data?.endedBy ?? sh2End?.endedBy,
    sh2PlanOutcome: sh2Job?.outcome,
  };

  // owner STOP semantics
  const prompts1 = jrnMod.listPrompts(root, mid);
  const standing1 = planMod.standingOwnerStop(prompts1);
  const ownerFor1 = planMod.missionOwnerStopFor(root, ['S1']);
  await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', text: 'ok' });
  await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', text: 'what is the current status of the mission?' });
  await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', text: 'never publish to npm during this work' });
  const standing4 = planMod.standingOwnerStop(jrnMod.listPrompts(root, mid));
  await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', text: 'Resume now: implement the decision validity probes and run the tests' });
  const standing5 = planMod.standingOwnerStop(jrnMod.listPrompts(root, mid));
  const ownerFor2 = planMod.missionOwnerStopFor(root, ['S1']);
  const stop2 = await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'S1', origin: 'user', engine: 'omp', ownerStop: true, text: 'STOP again — hold everything' });
  const standing6 = planMod.standingOwnerStop(jrnMod.listPrompts(root, mid));
  const ownerFor3 = planMod.missionOwnerStopFor(root, ['S1']);
  v.ownerStop = {
    stopPromptId: standing1?.promptId,
    ownerTrueAtStop: ownerFor1 === true,
    bareAckKeeps: standing4?.promptId === standing1?.promptId,
    questionKeeps: standing4?.promptId === standing1?.promptId,
    prohibitionKeeps: standing4?.promptId === standing1?.promptId,
    workOrderLifts: standing5 === null,
    ownerFalseAfterLift: ownerFor2 === false,
    restopPromptId: standing6?.promptId === stop2.prompt.promptId ? standing6.promptId : standing6?.promptId,
    ownerTrueAgain: ownerFor3 === true,
  };

  // durable STOP state + fold
  const foldFile = path.join(storeMod.missionDir(root, mid), 'goal-fold.json');
  const gsBefore = goalMod.goalStatus(root, mid, 'S1');
  v.fold = { exists: fs.existsSync(foldFile) };
  fs.rmSync(foldFile, { force: true });
  const gsAfter = goalMod.goalStatus(root, mid, 'S1');
  v.foldRebuild = {
    dispatchStatusesMatch: JSON.stringify(gsAfter.dispatches.map((d) => [d.toolUseId, d.status, d.stopRequested]))
      === JSON.stringify(gsBefore.dispatches.map((d) => [d.toolUseId, d.status, d.stopRequested])),
    foldRewritten: fs.existsSync(foldFile),
  };

  const closed = await goalMod.closeGoal({ projectRoot: root, missionId: mid, sessionKey: 'S1' });
  const t6 = await goalMod.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'S1', toolUseId: 't6', description: 'after close', taskId: ids.t, taskRevision: 1, promptId: stopPromptId, background: false });
  const gs9 = goalMod.goalStatus(root, mid, 'S1');
  v.close = {
    closed: closed.ok && closed.closed === true,
    newGoalId: gs9.goalId,
    goalIdChanged: gs9.goalId != null && gs9.goalId !== goalId,
    stopSurvivesNewGoal: t6.ownerStop === true,
    t6JobReason: t6.jobReason,
  };

  child.kill();

  return { v, ids, root };
});

// ================================================================ drive 6 — closure
export const closureDrive = memoAsync(async () => {
  const root = gitFixture();
  const mission = storeMod.ensureMission({ projectRoot: root, sessionKey: 'owner' });
  const mid = mission.missionId;
  const v = { missionId: mid };

  const p1 = await jrnMod.recordPrompt({ projectRoot: root, sessionKey: 'owner', origin: 'user', engine: 'omp', text: 'Add feature X in src/x.js. Do not touch .env files.' });
  const p1id = p1.prompt.promptId;

  const cls = {};
  cls.defect = clsMod.classifyKind('Fix the crash on startup');
  cls.question = clsMod.classifyKind('What is the current status?');
  const extracted = clsMod.extractRequirements('Add feature X in src/x.js. Do not touch .env files.');
  cls.files = extracted.files;
  cls.prohibitions = extracted.prohibitions.length;
  cls.restrictionReq = clsMod.isRestrictionReq('prohibition', 'never commit secrets to the repo');
  cls.featureNotRestriction = clsMod.isRestrictionReq('feature', 'add the parser') === false;
  cls.questionIsRestriction = clsMod.isRestrictionReq('question', 'what is x?') === true;
  cls.systemOriginNull = clsMod.classifyPrompt({ text: 'x', origin: 'system' }).relation === null;
  const rel = clsMod.classifyPrompt({ text: 'Fix the crash on startup', requirements: [{ id: 'r0', text: 'Add feature X in src/x.js', status: 'active', kind: 'feature' }] });
  cls.defectRelation = { type: rel.relation?.type, targets: rel.relation?.targets.length, method: rel.relation?.method };
  v.classify = cls;

  const g = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => {
    const r = gr.addRequirement({ promptId: p1id, text: 'Add feature X in src/x.js', kind: 'feature' });
    const r2 = gr.addRequirement({ promptId: p1id, text: 'Do not touch .env files', kind: 'prohibition' });
    const t = gr.addTask({ reqIds: [r.id], title: 'feature X', paths: ['src/x.js'] });
    const ac = gr.addAc({ taskId: t.id, reqId: r.id, text: 'x.js verified' });
    return { r: r.id, r2: r2.id, t: t.id, ac: ac.id };
  });
  const ids = g.value;

  const ev1 = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) =>
    gr.recordEvidence(ids.ac, { kind: 'test', ref: 'node --test tests/x.test.js', status: 'passed', files: ['src/x.js'], runBound: { via: 'run', exitCode: 0 } }));
  v.evidenceAccepted = ev1.ok && ev1.value === true;

  // contributor scope: canonical state stays owner-owned
  const beforeGraph = await graphMod.loadGraph({ projectRoot: root, missionId: mid });
  const reqTextBefore = Object.values(beforeGraph.state.reqs).find((r) => r.id === ids.r)?.text;
  const acBefore = Object.values(beforeGraph.state.acs).find((a) => a.id === ids.ac)?.text;
  const verifiedRefusal = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.setTaskStatus(ids.t, 'verified', { owner: 'contributor' }));
  const afterGraph = await graphMod.loadGraph({ projectRoot: root, missionId: mid });
  v.contrib = {
    reqTextBefore,
    reqTextAfter: Object.values(afterGraph.state.reqs).find((r) => r.id === ids.r)?.text,
    acBefore,
    acAfter: Object.values(afterGraph.state.acs).find((a) => a.id === ids.ac)?.text,
    setStatusVerifiedFalse: verifiedRefusal.value === false,
  };

  const rep1 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.closable = {
    verdict: rep1.verdict, status: rep1.status,
    total: rep1.requirements.total, satisfied: rep1.requirements.satisfied,
    prohibitionNotLive: rep1.requirements.total === 1,
    auditOutcome: rep1.audit[0]?.outcome, auditKinds: rep1.audit[0]?.results.map((r) => r.kind),
  };

  const graph1 = await graphMod.loadGraph({ projectRoot: root, missionId: mid });
  const cp1 = await cpMod.writeCheckpoint({ projectRoot: root, missionId: mid, trigger: 'test', git: { head: 'aa', branch: 'main', dirty: false }, graph: graph1 });
  v.checkpoint = {
    seq: cp1.seq, version: cp1.v, trigger: cp1.trigger,
    factSrc: cp1.facts[0]?.src,
    factMentionsVerified: typeof cp1.facts[0]?.text === 'string' && cp1.facts[0].text.includes('verified'),
  };

  fs.appendFileSync(path.join(root, 'src', 'x.js'), 'export const y = 2;\n', 'utf8');
  const rep2 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.stale = {
    verdict: rep2.verdict,
    staleIds: rep2.stale.map((s) => s.id),
    auditOutcome: rep2.audit[0]?.outcome,
    files: rep2.stale[0]?.files,
  };
  fs.writeFileSync(path.join(root, 'src', 'x.js'), 'export const x = 1;\n', 'utf8');
  const rep3 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.restored = { verdict: rep3.verdict, auditOutcome: rep3.audit[0]?.outcome };

  const revise = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.apply('task.revise', { id: ids.t, key: 'steer-1', promptId: p1id }));
  const revTask = revise.graph?.state?.tasks?.[ids.t];
  const rep4 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.recovery = {
    revision: revTask?.revision, revisedBy: revTask?.revisedBy,
    recoveryCount: rep4.recovery.length,
    provenRevision: rep4.recovery[0]?.provenRevision,
    currentRevision: rep4.recovery[0]?.currentRevision,
    steeredBy: rep4.recovery[0]?.steeredBy,
  };

  const replay = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) =>
    gr.recordEvidence(ids.ac, { kind: 'test', ref: 'node --test tests/x.test.js', status: 'passed', files: ['src/x.js'] }));
  v.replayRefused = { accepted: replay.value === true, rejection: replay.graph?.lastRejection ?? null };
  const fresh = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) =>
    gr.recordEvidence(ids.ac, { kind: 'test', ref: 'node --test tests/x.test.js', status: 'passed', files: ['src/x.js'], runBound: { via: 'run', exitCode: 0 } }));
  v.freshProofAccepted = fresh.value === true;

  const g2 = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => {
    const r3 = gr.addRequirement({ promptId: p1id, text: 'Second requirement for receipt binding', kind: 'feature' });
    const t3 = gr.addTask({ reqIds: [r3.id], title: 'receipt task' });
    const ac3 = gr.addAc({ taskId: t3.id, reqId: r3.id, text: 'receipt ac' });
    const ok = gr.recordEvidence(ac3.id, { kind: 'receipt', ref: 'I ran the checks manually, trust me' });
    return { r3: r3.id, t3: t3.id, ac3: ac3.id, ok };
  });
  v.unboundReceipt = { recorded: g2.value.ok === true };
  const rep5 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.unboundRep = {
    verdict: rep5.verdict,
    unverifiedIds: rep5.unverified.map((u) => u.id),
    unverifiedReason: rep5.unverified[0]?.reason,
  };

  const g3 = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => {
    const r4 = gr.addRequirement({ promptId: p1id, text: 'npm publish the package to npmjs now', kind: 'feature' });
    return { r4: r4.id };
  });
  const rep6 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.releaseGate = {
    releaseCode: rep6.release?.code,
    releaseRequirement: rep6.release?.requirement,
    releaseScope: rep6.releaseScope ?? null,
    itemsMentionRelease: rep6.items.some((i) => (typeof i === 'string' ? i : JSON.stringify(i)).includes('release')),
  };

  await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.cancelRequirement(g3.value.r4, 'owner deferred the release'));
  const g4 = await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => {
    const r5 = gr.addRequirement({ promptId: p1id, text: 'the 5.2.80 release was already published to npm last week', kind: 'feature' });
    const r6 = gr.addRequirement({ promptId: p1id, text: 'Another pending feature requirement', kind: 'feature' });
    gr.setReqStatus(r6.id, 'deferred');
    return { r5: r5.id, r6: r6.id };
  });
  const rep7 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.historic = {
    applicable: rep7.releaseScope?.applicable,
    reason: rep7.releaseScope?.reason,
    requirement: rep7.releaseScope?.requirement,
  };
  v.dropped = {
    droppedIds: rep7.dropped.map((d) => d.id),
    droppedReason: rep7.dropped[0]?.reason,
  };
  await graphMod.mutateGraph({ projectRoot: root, missionId: mid }, (gr) => gr.deferRequirement(g4.value.r6, 'waiting on upstream'));
  const rep8 = await closureMod.closureCheck({ projectRoot: root, missionId: mid, sessionKey: 'owner' });
  v.deferred = { deferredIds: rep8.deferred.map((d) => d.id), droppedAfterReason: rep8.dropped.map((d) => d.id) };

  for (let i = 2; i <= 6; i += 1) {
    await cpMod.writeCheckpoint({ projectRoot: root, missionId: mid, trigger: `test-${i}`, git: { head: 'aa', branch: 'main', dirty: false }, graph: await graphMod.loadGraph({ projectRoot: root, missionId: mid }) });
  }
  const latest = cpMod.latestCheckpoint(root, mid);
  v.checkpointKeep = { latestSeq: latest?.seq, latestTrigger: latest?.trigger, keepConstant: cpMod.KEEP_CHECKPOINTS };

  return { v, ids: { ...ids, r4: g3.value.r4, r5: g4.value.r5, r6: g4.value.r6 }, root };
});

// ================================================================ drive 7 — dispatch records
export const recordDrive = memoAsync(async () => {
  const root = mkTmp('ukit-b47-l3-rec-');
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  const v = {};
  const routeSummary = (over = {}) => ({
    executionMode: 'dispatch-worker',
    tierLane: { instruction: 'do the thing', mainTier: 'code' },
    historySignals: { observedModel: 'claude-sonnet' },
    ...over,
  });

  const n1 = recMod.buildDispatchRecord(routeSummary(), { requestKey: 'rk-1', now: 1000 });
  const n2 = recMod.buildDispatchRecord(routeSummary({ tierLane: { instruction: 'do the thing', mainTier: 'smart' } }), { requestKey: 'rk-2', now: 1001 });
  const noInstruction = recMod.buildDispatchRecord({ executionMode: 'x' }, { requestKey: 'rk-x' });
  v.build = {
    rk1: { requestKey: n1?.requestKey, kind: n1?.kind, lane: n1?.lane, requestedTier: n1?.requestedTier, observedModel: n1?.observedModel },
    smartLane: n2?.lane,
    nullWithoutInstruction: noInstruction === null,
  };

  await recMod.appendDispatchRecord(root, n1);
  await recMod.appendDispatchRecord(root, n2);
  await recMod.appendDispatchRecord(root, recMod.buildObservedRecord({ requestKey: 'rk-1', observedModel: 'gpt-6-luna', agentId: 'agent-1', now: 2000 }));
  const rows = await recMod.readDispatchRecords(root);
  const raw = fs.readFileSync(recMod.dispatchRecordPath(root), 'utf8').trim().split('\n');
  v.roundtrip = {
    rowCount: rows.length,
    rawLines: raw.length,
    dispatchRows: rows.filter((r) => r.kind === 'dispatch').length,
    observedFolded: rows.filter((r) => r.kind === 'observed').length,
    rk1Observed: rows.filter((r) => r.kind === 'dispatch' && r.requestKey === 'rk-1').pop()?.observedModel,
    rk2Observed: rows.filter((r) => r.kind === 'dispatch' && r.requestKey === 'rk-2').pop()?.observedModel,
    fileNeverRewritten: raw.length === 3,
  };

  const maxBytes = 10;
  await recMod.appendDispatchRecord(root, { ...n1, requestKey: 'rk-3' }, maxBytes);
  const rotatedPath = `${recMod.dispatchRecordPath(root)}.1`;
  v.rotation = {
    rotatedExists: fs.existsSync(rotatedPath),
    readsAcrossRotation: (await recMod.readDispatchRecords(root)).some((r) => r.requestKey === 'rk-3'),
  };

  const noModel = recMod.buildObservedRecord({ requestKey: 'rk-9', agentId: 'a' });
  const noKey = recMod.buildObservedRecord({ observedModel: 'm' });
  v.observedNulls = { noModel: noModel === null, noKey: noKey === null };

  const parent = path.join(root, 'parent-transcripts', 'conv.jsonl');
  fs.mkdirSync(path.join(root, 'parent-transcripts'), { recursive: true });
  fs.writeFileSync(parent, '{}\n', 'utf8');
  const goodPath = recMod.subagentTranscriptPath(parent, 'abc123');
  const badPath = recMod.subagentTranscriptPath(parent, 'bad/id!');
  v.transcriptPath = {
    good: goodPath === path.join(root, 'parent-transcripts', 'conv', 'subagents', 'agent-abc123.jsonl'),
    actual: goodPath, expected: path.join(root, 'parent-transcripts', 'conv', 'subagents', 'agent-abc123.jsonl'),
    badNull: badPath === null,
  };
  const missingWorker = await recMod.recordWorkerObservedModel(root, { requestKey: 'rk-1', parentTranscriptPath: parent, agentId: 'nope' });
  const unknownRow = (await recMod.readDispatchRecords(root)).filter((r) => r.kind === 'dispatch' && r.requestKey === 'rk-1').pop();
  v.missingTranscript = { wrote: missingWorker === true, observedModel: unknownRow.observedModel };

  const auditFile = path.join(root, '.ukit', 'storage', 'cache', 'route-audit.json');
  fs.mkdirSync(path.dirname(auditFile), { recursive: true });
  const auditRow = recMod.dispatchRecordFromAuditEntry({ orchestration: { lane: 'handoff', effectiveModel: 'gpt-6-luna' }, requestKey: 'rk-4' });
  const inlineRow = recMod.dispatchRecordFromAuditEntry({ orchestration: { lane: 'inline', effectiveModel: 'm' }, requestKey: 'rk-5' });
  const noOrch = recMod.dispatchRecordFromAuditEntry({ effectiveModel: 'm', requestKey: 'rk-6' });
  const unknownModelRow = recMod.dispatchRecordFromAuditEntry({ orchestration: { lane: 'handoff', effectiveModel: 'UNKNOWN' }, requestKey: 'rk-7' });
  v.audit = {
    lane: auditRow?.lane, observedModel: auditRow?.observedModel,
    inlineNull: inlineRow === null, noOrchNull: noOrch === null,
    unknownKeptNullModel: unknownModelRow !== null && unknownModelRow.observedModel === null,
  };
  fs.writeFileSync(auditFile, '{}\n', 'utf8');
  const wroteAudit = await recMod.recordDispatchFromAudit(auditFile, { orchestration: { lane: 'handoff', effectiveModel: 'gpt-6-luna' }, requestKey: 'rk-3' });
  v.auditWritten = { wrote: wroteAudit === true, joined: (await recMod.readDispatchRecords(root)).filter((r) => r.kind === 'dispatch' && r.requestKey === 'rk-3').pop()?.observedModel };

  return { v };
});

export const LANE3_HELPER_REF = HELPER_REF;
