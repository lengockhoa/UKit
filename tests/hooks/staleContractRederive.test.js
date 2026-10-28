// Regression: a contract this router classified itself (contractOrigin 'classified') is a cache of
// the task's own prompt. After a classifier fix, an in-flight task kept enforcing the stale
// contract (false "missing operation-verification" block). Continuations now re-derive it from
// lastExplicitUserPromptText; genuine contracts and system-carried contracts are untouched.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const READ_ONLY = 'Audit src/auth/login.js and write the findings report into docs/analysis/AUDIT.md. Do not restart any service.';
const MIXED = 'Fix the bug in src/auth/login.js, add regression tests, then restart the service and verify it is healthy';
let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const statePath = () => path.join(root, '.claude/ukit/skill-router-state.json');
const shared = () => JSON.parse(fs.readFileSync(statePath(), 'utf8'));
// These cases model contracts from the pre-versioned engine, not same-version corruption.
// Same-version disagreements are separately required to block with invariant diagnostics.
const tamper = (fn) => { const s = shared(); delete s.semanticIdentity; fn(s); fs.writeFileSync(statePath(), JSON.stringify(s)); };
const toolEvent = (session) => route({ session_id: session, tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' } });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stale-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.cpSync(path.resolve('template_project/.claude/ukit/index'), path.join(root, '.claude/ukit/index'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('stale classified contract is re-derived on continuation', () => {
  it('a stale MIXED contract on a prompt that does not order operations is corrected', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    const first = shared();
    const goodKind = first.routeSummary?.executionContract?.taskKind;
    expect(goodKind).not.toBe('MIXED');
    tamper((s) => { s.routeSummary.executionContract.taskKind = 'MIXED'; s.routeSummary.executionContract.completionEvidence = ['write-evidence', 'operation-verification']; });
    toolEvent('S1');
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routeSummary.executionContract.taskKind).toBe(goodKind);
    expect(after.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });

  it('negative control: a genuine MIXED contract is retained across continuation', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const first = shared();
    const kind = first.routeSummary.executionContract.taskKind;
    const evidence = first.routeSummary.executionContract.completionEvidence;
    toolEvent('S1');
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routeSummary.executionContract.taskKind).toBe(kind);
    expect(after.routeSummary.executionContract.completionEvidence).toEqual(evidence);
  });

  it('system-carried contracts are never re-derived', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    tamper((s) => { s.contractOrigin = 'carried-system'; s.routeSummary.executionContract.taskKind = 'MIXED'; s.routeSummary.executionContract.completionEvidence = ['write-evidence', 'operation-verification']; });
    toolEvent('S1');
    const after = shared();
    expect(after.routeSummary.executionContract.taskKind).toBe('MIXED');
    expect(after.routeSummary.executionContract.completionEvidence).toContain('operation-verification');
  });

  it('a new task prompt is classified on its own, not from the previous contract', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const first = shared();
    route({ session_id: 'S1', prompt: READ_ONLY });
    const next = shared();
    expect(next.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(next.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });

  it('same kind but a stale operationGoal / requiredTargets is corrected (no leaked obligation)', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    const goodKind = shared().routeSummary.executionContract.taskKind;
    tamper((s) => { Object.assign(s.routeSummary.executionContract, { operationGoal: { domain: 'service-runtime', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['baguide'] } }); });
    toolEvent('S1');
    const c = shared().routeSummary.executionContract;
    expect(c.taskKind).toBe(goodKind);
    expect(c.operationGoal).toBeUndefined();
  });

  it('same kind and same obligations: contract object is left untouched (genuine OPERATIONAL kept)', () => {
    route({ session_id: 'S1', prompt: 'restart the BAGuide service and verify it is healthy' });
    const first = shared().routeSummary.executionContract;
    expect(first.taskKind).toBe('OPERATIONAL');
    toolEvent('S1');
    const after = shared().routeSummary.executionContract;
    expect(after.operationGoal).toEqual(first.operationGoal);
    expect(after.completionEvidence).toEqual(first.completionEvidence);
  });

  it('authorized code fix + real npm publish keeps its release obligation; BAGuide prohibition adds none', () => {
    const prompt = 'Fix the bug in src/auth/login.js and add regression tests, then npm publish the package. Prohibitions:\n- do not restart BAGuide\n- do not deploy BAGuide';
    route({ session_id: 'S1', prompt });
    const first = shared().routeSummary.executionContract;
    toolEvent('S1');
    const after = shared().routeSummary.executionContract;
    expect(after.taskKind).toBe(first.taskKind);
    expect(after.completionEvidence).toEqual(first.completionEvidence);
    expect(JSON.stringify(after.operationGoal || {})).not.toMatch(/baguide/i);
  });

  it('status turn then user continuation returns to the original task contract', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const first = shared();
    route({ session_id: 'S1', prompt: 'status?' });
    route({ session_id: 'S1', prompt: 'continue' });
    const back = shared();
    expect(back.taskInstanceId).toBe(first.taskInstanceId);
    expect(back.routeSummary.executionContract.taskKind).toBe(first.routeSummary.executionContract.taskKind);
    expect(back.routeSummary.executionContract.completionEvidence).toEqual(first.routeSummary.executionContract.completionEvidence);
  });

  it('read-only/Bash-only task: the Stop gate reconciles a stale contract itself (router never re-runs without Edit/Write)', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    tamper((s) => { s.routeSummary.executionContract.taskKind = 'MIXED'; s.routeSummary.executionContract.completionEvidence = ['write-evidence', 'operation-verification']; });
    const stop = (id) => JSON.parse(String(spawnSync('node', [path.join(root, '.claude/ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: id }), encoding: 'utf8' }).stdout || '{}').trim().split('\n')[0] || '{}');
    const verdict = stop('S1');
    expect(String(verdict.reason || '')).not.toMatch(/operation-verification/);
  });

  it('negative control at Stop: a genuine MIXED contract still demands operation-verification', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const stop = JSON.parse(String(spawnSync('node', [path.join(root, '.claude/ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'S1' }), encoding: 'utf8' }).stdout || '{}').trim().split('\n')[0] || '{}');
    expect(stop.decision).toBe('block');
    expect(String(stop.reason)).toMatch(/operation-verification/);
  });
});

describe('stale CONFIGURATION/operation evidence does not survive re-derivation to a code task', () => {
  it('in-flight CONFIGURATION/external contract re-derived to CODE_IMPLEMENTATION drops operation-verification', () => {
    route({ session_id: 'S9', prompt: 'Fix the bug in src/auth/login.js and add a regression test.' });
    const good = shared().routeSummary.executionContract.completionEvidence;
    expect(good).not.toContain('operation-verification');
    tamper((s) => { Object.assign(s.routeSummary.executionContract, { taskKind: 'CONFIGURATION', configurationScope: 'external', completionEvidence: ['operation-verification'] }); });
    toolEvent('S9');
    const c = shared().routeSummary.executionContract;
    expect(c.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(c.configurationScope).toBeUndefined();
    expect(c.completionEvidence).toEqual(good);
  });
});

describe('Stop-boundary reconcile resets stale operation evidence', () => {
  it('original pilot comparison prompt reconciles without resetting task identity or counters', async () => {
    const { reconcileStaleContract } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const state = {
      taskInstanceId: 'preserved-pilot-task', opSeq: 7,
      contractOrigin: 'classified',
      routingContext: { lastExplicitUserPromptText: fs.readFileSync(path.resolve('tests/fixtures/p1/pilot-model-config-preflight-prompt.txt'), 'utf8') },
      routeSummary: { executionMode: 'shared-edit', executionContract: { taskKind: 'CONFIGURATION', configurationScope: 'external', completionEvidence: ['operation-verification'] } },
    };
    const out = await reconcileStaleContract(root, state);
    expect(out.taskInstanceId).toBe(state.taskInstanceId);
    expect(out.opSeq).toBe(7);
    expect(out.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(out.routeSummary.executionContract.configurationScope).toBeUndefined();
    expect(out.routeSummary.executionContract.completionEvidence).toContain('write-evidence');
    expect(out.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });
  it('CONFIGURATION/external stored for a plain code prompt reconciles to base code evidence', async () => {
    const { reconcileStaleContract } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const state = {
      contractOrigin: 'classified',
      routingContext: { lastExplicitUserPromptText: 'Fix the bug in src/auth/login.js and add a regression test.' },
      routeSummary: { executionMode: 'local-fix', executionContract: { taskKind: 'CONFIGURATION', configurationScope: 'external', completionEvidence: ['operation-verification'] } },
    };
    const out = await reconcileStaleContract(root, state);
    const c = out.routeSummary.executionContract;
    expect(c.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(c.configurationScope).toBeUndefined();
    expect(c.completionEvidence).not.toContain('operation-verification');
    expect(c.completionEvidence.length).toBeGreaterThan(0);
  });
});
