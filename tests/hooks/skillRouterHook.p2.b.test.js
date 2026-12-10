// @test-size large
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { classifyOwnerControl, isPeerMessagePrompt } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const CACHE_UTILS_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'cache-utils.mjs',
);
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);
let tmpDir;
function computeStructuredRouteFingerprint(state) {
  const payload = {
    skills: (state.activeSkills ?? []).map((item) => item.id),
    taskType: state.routingContext?.taskType ?? null,
    executionMode: state.routeSummary?.executionMode ?? null,
    approachRiskLevel: state.routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: state.routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: state.routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: state.routeSummary?.approachSelector?.completionRule ?? null,
    continuationRequired: state.routeSummary?.continuationState?.required ?? null,
    continuationReasons: [...new Set((state.routeSummary?.continuationState?.reasons ?? []).filter(Boolean))],
    continuationMilestone: state.routeSummary?.continuationState?.nextMilestone ?? null,
    continuationRepeatCount: state.routeSummary?.continuationState?.repeatCount ?? null,
    continuationStuckRisk: state.routeSummary?.continuationState?.stuckRisk ?? null,
    continuationRescueMode: state.routeSummary?.continuationState?.rescueMode ?? null,
    previousContextLine: state.previousContext?.line ?? null,
    previousContextIds: [...new Set((state.previousContext?.selectedIds ?? []).filter(Boolean))],
    policyMode: state.routeSummary?.policyMode ?? null,
    delegateHint: state.routeSummary?.delegateHint ?? null,
    nextActionType: state.routeSummary?.nextActionType ?? null,
    nextActionCommand: state.routeSummary?.nextActionCommand ?? null,
    helperHint: state.routeSummary?.helperHint ?? null,
    completionRule: state.routeSummary?.executionContract?.completionRule ?? null,
    completionMissingEvidence: [...new Set((state.routeSummary?.completionState?.missingEvidence ?? []).filter(Boolean))],
    primaryCommands: [...new Set((state.routeSummary?.primaryCommands ?? []).filter(Boolean))],
    fallbackCommands: [...new Set((state.routeSummary?.fallbackCommands ?? []).filter(Boolean))],
    preferredOrder: [...new Set((state.routeSummary?.preferredOrder ?? []).filter(Boolean))],
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `routefp-v3:${digest}`;
}
function runHookSync({ cwd, input, env = {} }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
      ...env,
    },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}
function runHookSyncWithTimeout({ cwd, input, timeout, env = {} }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
      ...env,
    },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout,
  });
}
async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}
async function createIndexCoreStub(contents) {
  const libDir = path.join(tmpDir, '.claude', 'ukit', 'index', 'lib');
  const indexDir = path.join(tmpDir, '.claude', 'ukit', 'index');
  await fs.mkdir(libDir, { recursive: true });
  await fs.writeFile(path.join(libDir, 'index-core.mjs'), contents, 'utf8');
  await fs.copyFile(CACHE_UTILS_TEMPLATE, path.join(indexDir, 'cache-utils.mjs'));
  // cache-utils imports its locked/atomic writeJson from the runtime sibling — ship the
  // pair exactly like installs do. token-utils in turn imports async-lock.mjs for its
  // drop journal (TASK-004), so the lock module ships too.
  const runtimeDir = path.join(tmpDir, '.claude', 'ukit', 'runtime');
  await fs.mkdir(runtimeDir, { recursive: true });
  await fs.copyFile(
    path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', 'token-utils.mjs'),
    path.join(runtimeDir, 'token-utils.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', 'async-lock.mjs'),
    path.join(runtimeDir, 'async-lock.mjs'),
  );
}
async function seedSharedMemory({
  projectId = 'demo-project',
  projectDecision = 'Use PostgreSQL',
  projectRule = 'quality first',
  sessionId = 'auth-flow',
  sessionTask = 'Implement authentication flow',
  sessionAction = 'added login endpoint',
  sessionNextStep = 'add refresh token flow',
  projectUpdatedAt = Date.now(),
  sessionEndedAt = Date.now(),
} = {}) {
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({ name: projectId }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({
      memory: { enabled: true, progressiveRetrieval: true },
    }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', `${projectId}.json`),
    JSON.stringify({
      id: projectId,
      name: 'Demo Project',
      decisions: [{ what: projectDecision, why: 'Need reliable persistence' }],
      activeRules: [projectRule],
      updatedAt: projectUpdatedAt,
    }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', `${sessionId}.json`),
    JSON.stringify({
      id: sessionId,
      projectId,
      taskDescription: sessionTask,
      outcome: 'done',
      keyActions: [sessionAction],
      nextSteps: [sessionNextStep],
      endedAt: sessionEndedAt,
    }, null, 2) + '\n',
    'utf8',
  );
}
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-router-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(
    ROUTE_CATALOG_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
    path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  );
  // 3.5.1: the previous-context lane ranks through the shared recall engine and its
  // policy/flag siblings in the installed runtime dir — ship them exactly like installs do.
  const runtimeDir = path.join(tmpDir, '.claude', 'ukit', 'runtime');
  await fs.mkdir(runtimeDir, { recursive: true });
  for (const name of ['memory-recall.mjs', 'memory-policy.mjs', 'memory-flags.mjs']) {
    await fs.copyFile(path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', name), path.join(runtimeDir, name));
  }
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});
describe('skill-router hook (2/6)', () => {
  // The envelope text is never proof (a human can paste it). The only host-authored record present at hook time
  // for an idle-session peer delivery (host 2.1.322, observed in a real transcript) is ONE meta user entry:
  // isMeta true, promptSource 'system', turnOrigin 'peer', origin.kind 'peer', same session. On the real host
  // the hook payload prompt is the BARE envelope block and this entry's text is banner + block + trailer; this
  // helper writes whatever entry text the caller passes (the 'bare block' tests pass the real banner + block +
  // trailer, the older rows pass the prompt itself). A human paste is origin.kind 'human' / promptSource 'typed'.
  async function peerProofTranscript(prompt, sessionId, entryOverrides = {}) {
    const file = path.join(tmpDir, `peer-proof-${Math.random().toString(16).slice(2)}.jsonl`);
    const entries = [
      { type: 'user', uuid: 'owner1', isSidechain: false, sessionId, promptSource: 'typed', turnOrigin: 'human', origin: { kind: 'human' }, message: { role: 'user', content: 'Fix this writeFileAtomic EACCES bug' } },
      { type: 'user', uuid: 'peer1', isSidechain: false, isMeta: true, sessionId, promptSource: 'system', turnOrigin: 'peer', origin: { kind: 'peer', from: 'sem-fast' }, message: { role: 'user', content: prompt }, ...entryOverrides },
    ];
    await fs.writeFile(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
    return file;
  }
// G22: confirm-first is the owner's conservative opt-in; the default (balanced) runs the broad check itself.
it.each([['conservative', true], ['balanced', false]])('broad risky verification with no related tests under %s autonomy: ask=%s', async (level, ask) => {
    await createSkill('discover-security');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'non-trivial',
    contextBudget: { minFiles: 4, maxFiles: 8, taskType: taskType ?? 'non-trivial' },
    primaryTargets: [targetFile || 'src/auth/tokenStore.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/auth/tokenStore.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}
`);
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    if (level === 'conservative') {
      await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
      await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ autonomy: { level } }), 'utf8');
    }

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Review auth token permission flow',
        tool_input: {
          file_path: 'src/auth/tokenStore.js',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state).not.toHaveProperty('verificationRecommendation');
    if (ask) {
      expect(state).not.toHaveProperty('helpers');
      expect(state.routeSummary.helperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
      expect(state.routeSummary.policyMode).toBe('confirm-then-broad');
      expect(state.routeSummary.nextActionType).toBe('ask-user-confirmation');
      expect(state.routeSummary.nextActionCommand).toBeNull();
    } else {
      expect(state.routeSummary.policyMode).toBe('auto-run-primary');
      expect(state.routeSummary.nextActionType).not.toBe('ask-user-confirmation');
      expect(state.routeSummary.nextActionCommand).toBe('yarn test');
      expect(state.helpers.verificationHelperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
    }
    expect(state.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(state.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });
it('routes release verification continuations as review-only and ignores legacy cache contracts', async () => {
    await createSkill('testing-quality');
    await createSkill('code-review');
    await createIndexCoreStub(`
export async function resolveContext() {
  return {
    taskType: 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: 'simple' },
    primaryTargets: ['src/core/runInstallPipeline.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: 'src/core/runInstallPipeline.js', reason: 'release path' }],
      analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    },
  };
}
`);
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest' } }),
      'utf8',
    );
    const prompt = 'Continue the Wave-5 freeze-class release: handle the pending diff-review result, fix any verified issue with tests if necessary; otherwise commit/tag/publish/push the standing-authorized 2.3.9 release, self-install, verify consistency, update status, and report exact results.';
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const cachePath = path.join(tmpDir, '.claude', 'ukit', 'route-cache.json');

    runHookSync({ cwd: tmpDir, input: { prompt } });
    const freshState = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(freshState.routeSummary.executionMode).toBe('review-release');
    expect(freshState.routeSummary.executionContract.completionEvidence).toEqual(['verification-evidence']);
    const pending = freshState.routeSummary.executionContract.conditionalObligations;
    expect(new Set(pending.map(action => action.category))).toEqual(new Set(['source', 'git', 'publication']));
    expect(pending.every(action => action.activation === 'pending' && action.authorization === 'not-evaluated')).toBe(true);
    expect(freshState.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
    expect(freshState.routeSummary.continuationState.reasons).not.toContain('missing-impact-evidence');
    expect(freshState.routeSummary.approachSelector.riskLevel).toBe('release');

    const legacyRequestKey = freshState.requestKey.replace('route-v3:', 'route-v2:');
    const legacyState = {
      ...freshState,
      requestKey: legacyRequestKey,
      ts: 0,
      routeSummary: {
        ...freshState.routeSummary,
        executionMode: 'map-impact',
        executionContract: { completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'] },
        completionState: { missingEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'] },
        continuationState: { required: true, reasons: ['missing-impact-evidence', 'missing-write-evidence', 'missing-verification-evidence'] },
      },
    };
    await fs.writeFile(statePath, JSON.stringify(legacyState), 'utf8');
    await fs.writeFile(cachePath, JSON.stringify({
      requestKey: legacyRequestKey,
      updatedAt: Date.now(),
      entries: [legacyState],
    }), 'utf8');

    runHookSync({ cwd: tmpDir, input: { prompt } });
    const reroutedState = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(reroutedState.requestKey).toMatch(/^route-v3:/);
    expect(reroutedState.routeSummary.executionMode).toBe('review-release');
  });
it('routes Vietnamese delivery-only requests without fabricated mutation debt', async () => {
    await createSkill('repo-maintenance');
    await createIndexCoreStub(`
export async function resolveContext() {
  return {
    taskType: 'simple',
    contextBudget: { minFiles: 1, maxFiles: 3, taskType: 'simple' },
    primaryTargets: [],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    },
  };
}
`);
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest' } }),
      'utf8',
    );
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    // Seed the state an in-flight find-cause contract would leave behind, bound to the
    // same session, so the delivery prompt must actively drop it rather than inherit it.
    await fs.writeFile(statePath, JSON.stringify({
      sessionId: 'sess-delivery',
      requestKey: 'route-v3:seeded-find-cause',
      ts: Date.now() - 1000,
      source: 'skill-router',
      activeSkills: [{ id: 'debugging-toolkit' }],
      routingContext: { lastExplicitUserPromptText: 'why does it crash', taskType: 'simple', intentMode: 'debug-specific', executionMode: 'find-cause' },
      routeSummary: {
        executionMode: 'find-cause',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        completionState: { missingEvidence: ['write-evidence', 'verification-evidence'] },
        continuationState: { required: true, reasons: ['missing-write-evidence', 'missing-verification-evidence'] },
      },
    }), 'utf8');

    runHookSync({ cwd: tmpDir, input: { session_id: 'sess-delivery', prompt: 'đẩy bộ này lên git đi' } });
    const routeState = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(routeState.routingContext.executionMode).toBe('informational');
    expect(routeState.routeSummary).toBeUndefined();
    expect(routeState.requestKey).toBeUndefined();
  });
  // 2026-09-10 stall regression: indexed context runs under the host's short hook timeout.
  // If it hangs, the router process is killed; its completion contract must already exist
  // so the Stop gate can continue/report rather than silently releasing the session.
  it('persists a provisional completion contract before indexed-context resolution can time out', async () => {
    await createSkill('delivery');
    await createIndexCoreStub(`
export function buildRouteSignalText(...values) {
  return values.map((value) => String(value || '').trim()).filter(Boolean).join('\\n').toLowerCase();
}
export async function resolveContext() {
  const keepAlive = setInterval(() => {}, 50);
  globalThis.__stopKeepAlive = () => clearInterval(keepAlive);
  await new Promise(() => {});
}
`);

    // Wait on the condition, not on a clock: spawn the hook, poll for the provisional state it must write
    // before indexed resolution, then kill the still-running process (the host's hook timeout). The poll
    // limit is only a hang detector, well under the hook's own 3 s self-deadline; it is not a latency budget
    // (the provisional write needs 0.25-0.9 s depending on machine load). It fails if the hook exits by itself
    // before writing the provisional state, or never writes it.
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const child = spawn(SKILL_ROUTER_HOOK, [], {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    let exitedBy = null;
    child.on('exit', (code, signal) => { exitedBy = { code, signal }; });
    child.stdin.end(JSON.stringify({
      session_id: 'timeout-route-session',
      prompt: 'Implement a new billing export feature end to end',
      tool_input: { file_path: 'src/lib/billingExport.js' },
    }));
    let provisionalSeen = false;
    const pollUntil = Date.now() + 2500;
    while (Date.now() < pollUntil && exitedBy === null) {
      try {
        const polled = JSON.parse(await fs.readFile(statePath, 'utf8'));
        if (polled.source === 'skill-router-provisional') { provisionalSeen = true; break; }
      } catch { /* not written yet */ }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    // The hung index resolution keeps the process alive: it must still be running when we kill it.
    const exitedOnItsOwn = exitedBy !== null;
    const exitedBeforeKill = exitedBy; // snapshot: our own SIGKILL below would overwrite exitedBy
    child.kill('SIGKILL');
    if (!exitedOnItsOwn) await new Promise((resolve) => child.once('exit', resolve));
    // Same two expectations as before; the evidence (exit code/signal of a self-exit, child stdout/stderr)
    // is part of the assertion message so a failure explains itself.
    const evidence = {
      exitedBeforeKill, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000),
    };
    const why = JSON.stringify({ provisionalSeen, exitedOnItsOwn, ...evidence });
    expect(provisionalSeen, why).toBe(true);
    expect(exitedOnItsOwn, why).toBe(false);
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(state).toMatchObject({
      sessionId: 'timeout-route-session',
      source: 'skill-router-provisional',
    });
    expect(state.requestKey).toBeTruthy();
    // Canonical implementation semantics require both mutation and verification,
    // even before indexed context finishes. A provisional route cannot weaken it.
    expect(state.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });
it('reports router failures instead of silently exiting with no diagnostic', async () => {
    await createIndexCoreStub(`
export function buildRouteSignalText() {
  throw new Error('router signal failure');
}
`);

    const result = spawnSync(SKILL_ROUTER_HOOK, [], {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({ prompt: 'route this prompt' }),
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('[ukit-skill-router]');
    expect(result.stderr).toContain('router signal failure');
  });
it.each([['task notifications', [
      '<task-notification>',
      '<task-id>background-task-1</task-id>',
      '<status>completed</status>',
      '<summary>Background command completed</summary>',
      '</task-notification>',
    ].join('\\n')]])('ignores internal %s instead of replacing the active route', async (_label, internalPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/core/fileOps.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/fileOps.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const routeCachePath = path.join(tmpDir, '.claude', 'ukit', 'route-cache.json');
    const routeAuditPath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const beforeCache = await fs.readFile(routeCachePath, 'utf8');
    const beforeAudit = await fs.readFile(routeAuditPath, 'utf8');

    const output = runHookSync({
      cwd: tmpDir,
      input: { prompt: internalPrompt },
    });

    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
    expect(await fs.readFile(routeCachePath, 'utf8')).toBe(beforeCache);
    expect(await fs.readFile(routeAuditPath, 'utf8')).toBe(beforeAudit);
  });
it.each([['task notifications with attributes', [
      '<task-notification source="agent">',
      '<task-id>background-task-1</task-id>',
      '<status>completed</status>',
      '<summary>Background command completed</summary>',
      '</task-notification>',
    ].join('\\n')]])('ignores internal %s instead of replacing the active route', async (_label, internalPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/core/fileOps.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/fileOps.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const routeCachePath = path.join(tmpDir, '.claude', 'ukit', 'route-cache.json');
    const routeAuditPath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const beforeCache = await fs.readFile(routeCachePath, 'utf8');
    const beforeAudit = await fs.readFile(routeAuditPath, 'utf8');

    const output = runHookSync({
      cwd: tmpDir,
      input: { prompt: internalPrompt },
    });

    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
    expect(await fs.readFile(routeCachePath, 'utf8')).toBe(beforeCache);
    expect(await fs.readFile(routeAuditPath, 'utf8')).toBe(beforeAudit);
  });
});
