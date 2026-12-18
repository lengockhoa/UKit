import { it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as resolve } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as installedResolve } from '../../.claude/ukit/index/route-resolver.mjs';
import { reconcileStaleContract } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { routeInProcess } from '../helpers/routerInProcess.js';
import { cloneTree } from '../helpers/fastFixture.js';
import { loadHookClassifier } from '../helpers/hookClassifier.mjs';

const embedded = loadHookClassifier().classifyTaskSemantics;
const reviewer = fs.readFileSync('tests/fixtures/p1/round4-final-acceptance-review-owner.txt', 'utf8');
const implementation = 'Implement the parser fix in src/parser.js and verify it.';
const exactImplementation = fs.readFileSync('tests/fixtures/p1/round4-current-task-implementation-owner.txt', 'utf8');
let root;
let golden;
// One golden project (template tree + package.json + git init) per file; every case clones it copy-on-write.
beforeAll(() => {
  golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-readonly-parity-golden-'));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(golden, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(golden, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
  execFileSync('git', ['init', '-q'], { cwd: golden });
});
afterAll(() => fs.rmSync(golden, { recursive: true, force: true }));
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-readonly-parity-'));
  cloneTree(golden, root);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
function hook(name, payload) {
  const result = spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000,
  });
  // completion-gate.sh never reads stdin (its contract); when it exits before the payload is written,
  // spawnSync reports EPIPE on the input write. That is the hook honouring its contract, not a failure.
  if (result.error?.code !== 'EPIPE') expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
// Bulk routing runs the router in-process (the code skill-router.sh executes); routeSpawn is the real-process boundary.
async function route(prompt, session) {
  const r = await routeInProcess({ session_id: session, prompt }, { root });
  expect(r.exitCode).toBe(0);
  const native = { status: r.exitCode, stdout: r.stdout, stderr: r.stderr };
  const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
  return { native, state };
}
function routeSpawn(prompt, session) {
  const native = hook('skill-router.sh', { session_id: session, prompt });
  const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
  return { native, state };
}
it('retains the parked implementation semantic identity across status and Continue', async () => {
  const first = (await route(implementation, 'parked')).state;
  const status = (await route('status?', 'parked')).state;
  expect(status.suspendedContract.semanticIdentity).toEqual(first.semanticIdentity);
  const resumed = (await route('Continue', 'parked')).state;
  expect(resumed.semanticIdentity).toEqual(first.semanticIdentity);
  expect(resumed.taskInstanceId).toBe(first.taskInstanceId);
  expect(resumed.semanticDiagnostic?.status).not.toBe('invariant-violation');
});

it.each(['kind', 'evidence', 'verification'])('records invariant disagreement for %s but self-heals at Stop without blocking on it', async (field) => {
  const routed = await route(implementation, 'invariant');
  const state = routed.state;
  expect(state.semanticIdentity?.engineVersion).toBeTruthy();
  if (field === 'kind') {
    state.routeSummary.executionContract.taskKind = 'READ_ONLY';
    state.routeSummary.executionContract.completionEvidence = ['impact-evidence'];
  } else if (field === 'evidence') {
    state.routeSummary.executionContract.completionEvidence = ['impact-evidence'];
  } else {
    state.routeSummary.executionContract.verificationOnly = true;
  }
  const reconciled = await reconcileStaleContract(root, state);
  expect(reconciled.semanticDiagnostic?.status).toBe('invariant-violation');
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state));
  const resumed = (await route('Continue', 'invariant')).state;
  expect(resumed.semanticDiagnostic?.status).toBe('invariant-violation');
  expect(resumed.routeSummary.executionContract).toEqual(state.routeSummary.executionContract);
  expect(reconciled.routeSummary.executionContract).toEqual(state.routeSummary.executionContract);
  // Re-publish the tampered contract as a coherent committed state (shared slot + session sidecar, one revision):
  // a shared file alone that disagrees with the sidecar is, correctly, an incomplete publication.
  for (const file of [path.join(root, '.claude/ukit/skill-router-state.json'), path.join(root, '.ukit/storage/cache/route-state/invariant.json')]) {
    fs.writeFileSync(file, JSON.stringify(state));
  }
  const native = hook('completion-gate.sh', { session_id: 'invariant', hook_event_name: 'Stop', stop_hook_active: false });
  // v3.9 gate: the stored contract stays intact; Stop may advise or block but never rewrites it
  expect(JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'))).routeSummary.executionContract).toEqual(state.routeSummary.executionContract);
  if (native.stdout.trim()) expect(['block', undefined]).toContain(JSON.parse(native.stdout).decision);
});

it('boundary: the real skill-router.sh process routes a read-only review and an implementation', { boundary: true }, () => {
  routeSpawn(reviewer, 'bnd');
  expect(JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'))).routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  routeSpawn(implementation, 'bnd2');
  expect(JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'))).routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
});

it('Stop blocks an incomplete publication and for a new same-session task', async () => {
  await route('Publish the package.', 'duplicate');
  const stopOnce = () => JSON.parse(hook('completion-gate.sh', { session_id: 'duplicate', hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim() || '{}');
  expect(stopOnce().decision).toBe('block');
  expect(['block', undefined]).toContain(stopOnce().decision); // repeat is finite (handback), never a crash
  await route(implementation, 'duplicate');
  expect(['block', undefined]).toContain(stopOnce().decision);
});

const cases = [
  ['reviewer-authored FP1 findings', fs.readFileSync('tests/fixtures/p1/round4-reviewer-fp1.txt', 'utf8'), 'READ_ONLY'],
  ['reviewer-authored FP3 reproduction', fs.readFileSync('tests/fixtures/p1/round4-reviewer-fp3.txt', 'utf8'), 'READ_ONLY'],
  ['distinction list then source order', 'Distinguish:\n* Publish a real package.\n* Execute real Git operations.\n\nNow implement the parser fix in src/parser.js and verify it.', 'CODE_IMPLEMENTATION'],
  ['H distinction then real publication', 'Distinguish:\n* Publish a real package.\n\nNow publish the package.', 'OPERATIONAL'],
  ['F inspected Git then real command', 'Check Git push/tag, quoted examples and negative lists. Then run git push origin main.', 'OPERATIONAL'],
  ['inspected Git then source edit', 'Check Git push/tag and fix the parser source in src/parser.js.', 'CODE_IMPLEMENTATION'],
  ['exact implementation fresh', exactImplementation, 'CODE_IMPLEMENTATION'],
  ['exact implementation after reviewer', exactImplementation, 'CODE_IMPLEMENTATION', reviewer],
  ['exact review after implementation', reviewer, 'READ_ONLY', exactImplementation],
  ['exact interleaved review', reviewer, 'READ_ONLY', null, exactImplementation],
  ['exact implementation Continue', exactImplementation, 'CODE_IMPLEMENTATION', null, null, true],
  ['A fresh exact reviewer', reviewer, 'READ_ONLY'],
  ['B implementation to reviewer', reviewer, 'READ_ONLY', implementation],
  ['C reviewer to implementation', implementation, 'CODE_IMPLEMENTATION', reviewer],
  ['D interleaved reviewer', reviewer, 'READ_ONLY', null, implementation],
  ['E prohibited Git list', 'Read-only review. No full verifier, no remote distribution, no npm publication, no Git push/tag or GitHub Release.', 'READ_ONLY'],
  ['F genuine Git operation', 'Run git push origin main.', 'OPERATIONAL'],
  ['G genuine source implementation', implementation, 'CODE_IMPLEMENTATION'],
  ['H genuine publication', 'Publish the package.', 'OPERATIONAL'],
  ['I review and scratch tests', 'Read-only review of src/parser.js. Add bounded adversarial replay variants in scratch only. Rerun the targeted tests and produce review evidence.', 'READ_ONLY'],
  ['J review followed by implementation', `${reviewer}\nNow implement the parser fix in src/parser.js and verify it.`, 'CODE_IMPLEMENTATION'],
  ['K owned Continue', reviewer, 'READ_ONLY', null, null, true],
  ['L unchanged Stop reconciliation', reviewer, 'READ_ONLY'],
  ['quoted Git history', 'Read-only review. Historical example: `git push origin main`. Do not run it.', 'READ_ONLY'],
  ['negative operation list', 'Read-only review. Do not git push, tag, deploy production, or publish the package.', 'READ_ONLY'],
  ['genuine runtime operation', 'Restart the api service.', 'OPERATIONAL'],
  ['no findings is not a veto', 'Read-only review context. No bugs were found. Now implement a new parser feature in src/parser.js.', 'CODE_IMPLEMENTATION'],
  ['scratch context then real config edit', 'Read-only review. Create test cases in scratch only. Then modify config.json to enable the parser.', 'CONFIGURATION'],
  ['prohibition followed by real operation', 'Read-only review. No Git push/tag, but run git commit -m fix.', 'OPERATIONAL'],
];
it.each(cases)('%s', async (name, prompt, kind, previous, other, resume) => {
  const session = 'owned';
  if (previous) await route(previous, session);
  const routed = await route(prompt, session);
  const identity = routed.state.taskInstanceId;
  let foreign;
  if (other) {
    const routedForeign = await route(other, 'foreign');
    const native = hook('completion-gate.sh', { session_id: 'foreign', hook_event_name: 'Stop', stop_hook_active: false });
    foreign = { ...routedForeign, native, stop: {} };
    expect(foreign.state.taskInstanceId).not.toBe(identity);
    if (native.stdout.trim()) expect(JSON.parse(native.stdout).decision).toBe('block'); // v3.9 gate: block or release only
  }
  let resumed;
  if (resume) resumed = await route('Continue', session);
  const reconciled = await reconcileStaleContract(root, routed.state);
  const nativeStop = hook('completion-gate.sh', { session_id: session, hook_event_name: 'Stop', stop_hook_active: false });
  const stop = nativeStop.stdout.trim() ? JSON.parse(nativeStop.stdout) : {};
  const semantics = [classifyTaskSemantics({ promptText: prompt }), resolve({ promptText: prompt }), embedded({ promptText: prompt }), installedResolve({ promptText: prompt })];
  const record = { name, prompt, session, task: identity, semantics, routed, foreign, reconciled: reconciled.routeSummary.executionContract, resumed, nativeStop, stop };
  if (process.env.UKIT_PARITY_EVIDENCE) fs.appendFileSync(process.env.UKIT_PARITY_EVIDENCE, `${JSON.stringify(record)}\n`);
  for (const semantic of semantics) expect(semantic.taskKind).toBe(kind);
  const contract = routed.state.routeSummary.executionContract;
  expect(contract.taskKind).toBe(kind);
  expect(reconciled.taskInstanceId).toBe(identity);
  expect(reconciled.routeSummary.executionContract).toEqual(contract);
  if (resume) {
    expect(resumed.state.taskInstanceId).toBe(identity);
    expect(resumed.state.routeFingerprint).toBe(routed.state.routeFingerprint);
    expect(resumed.state.routingContext.lastExplicitUserPromptText).toBe(prompt);
  }
  if (kind === 'READ_ONLY') {
    for (const debt of ['write-evidence', 'operation-verification', 'release-publication']) expect(contract.completionEvidence).not.toContain(debt);
    expect(contract.operationGoal).toBeUndefined();
    expect(stop.reason || '').not.toMatch(/write-evidence|operation-verification|release-publication/);
  } else {
    const debt = ['CODE_IMPLEMENTATION', 'CONFIGURATION'].includes(kind) ? 'write-evidence' : name.startsWith('H') ? 'release-publication' : 'operation-verification';
    expect(contract.completionEvidence).toContain(debt);
    if (kind === 'CODE_IMPLEMENTATION') {
      expect(contract.completionEvidence).toContain('verification-evidence');
      expect(contract.completionEvidence).not.toContain('operation-verification');
      expect(contract.completionEvidence).not.toContain('release-publication');
    }
    if (nativeStop.stdout.trim()) expect(stop.decision).toBe('block'); // v3.9 gate; debt stays in the stored contract
    if (name.startsWith('F')) expect(contract.operationGoal.requiredTargets).toContain('push');
  }
});
