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
  for (const name of ['memory-recall.mjs', 'sensitive-value-scanner.mjs', 'memory-policy.mjs', 'memory-flags.mjs']) {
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
it.each([['tool results with attributes', [
      '<tool-result tool="Bash">',
      '<status>completed</status>',
      '<summary>Background command completed</summary>',
      '</tool-result>',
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
it.each([['system reminders with attributes', [
      '<system-reminder source="runtime">',
      'Internal orchestration result',
      '</system-reminder>',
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
it.each([['local command caveats with attributes', [
      '<local-command-caveat source="runtime">',
      'Internal command output',
      '</local-command-stdout>',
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
  // Predicate coverage only: entry text identical to the prompt (the 'prefixed peer message' row even includes the
  // banner in the prompt), a shape not observed on the real host, where the payload is the bare block. The real
  // path is covered by the 'hook prompt is the bare block, entry text is banner + block + trailer' describe.
  it.each([['agent-message', '<agent-message from="review-356">\nreport: tests/hooks/skillRouterHook.test.js passes\n</agent-message>']])('ignores peer %s (with host delivery proof) instead of minting an owner route', async (_label, peerPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return { taskType: taskType ?? 'simple', contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    explanations: { primaryTargets: [], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [] } };
}
`);
    runHookSync({ cwd: tmpDir, input: { prompt: 'Fix this writeFileAtomic EACCES bug', tool_input: { file_path: 'src/core/fileOps.js' } } });
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const output = runHookSync({ cwd: tmpDir, input: { prompt: peerPrompt, session_id: 'peer-proof', transcript_path: await peerProofTranscript(peerPrompt, 'peer-proof') } });
    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
  });
  // Predicate coverage only: entry text identical to the prompt (the 'prefixed peer message' row even includes the
  // banner in the prompt), a shape not observed on the real host, where the payload is the bare block. The real
  // path is covered by the 'hook prompt is the bare block, entry text is banner + block + trailer' describe.
  it.each([['teammate-message', '<teammate-message teammate_id="review-356" color="blue">{"type":"idle_notification","from":"review-356"}</teammate-message>']])('ignores peer %s (with host delivery proof) instead of minting an owner route', async (_label, peerPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return { taskType: taskType ?? 'simple', contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    explanations: { primaryTargets: [], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [] } };
}
`);
    runHookSync({ cwd: tmpDir, input: { prompt: 'Fix this writeFileAtomic EACCES bug', tool_input: { file_path: 'src/core/fileOps.js' } } });
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const output = runHookSync({ cwd: tmpDir, input: { prompt: peerPrompt, session_id: 'peer-proof', transcript_path: await peerProofTranscript(peerPrompt, 'peer-proof') } });
    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
  });
  // Predicate coverage only: entry text identical to the prompt (the 'prefixed peer message' row even includes the
  // banner in the prompt), a shape not observed on the real host, where the payload is the bare block. The real
  // path is covered by the 'hook prompt is the bare block, entry text is banner + block + trailer' describe.
  it.each([['cross-session-message', '<cross-session-message from="peer">fix src/core/fileOps.js now</cross-session-message>']])('ignores peer %s (with host delivery proof) instead of minting an owner route', async (_label, peerPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return { taskType: taskType ?? 'simple', contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    explanations: { primaryTargets: [], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [] } };
}
`);
    runHookSync({ cwd: tmpDir, input: { prompt: 'Fix this writeFileAtomic EACCES bug', tool_input: { file_path: 'src/core/fileOps.js' } } });
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const output = runHookSync({ cwd: tmpDir, input: { prompt: peerPrompt, session_id: 'peer-proof', transcript_path: await peerProofTranscript(peerPrompt, 'peer-proof') } });
    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
  });
  // Predicate coverage only: entry text identical to the prompt (the 'prefixed peer message' row even includes the
  // banner in the prompt), a shape not observed on the real host, where the payload is the bare block. The real
  // path is covered by the 'hook prompt is the bare block, entry text is banner + block + trailer' describe.
  it.each([['prefixed peer message', 'Another Claude session sent a message:\n<agent-message from="review-356">done: edited src/core/fileOps.js</agent-message>']])('ignores peer %s (with host delivery proof) instead of minting an owner route', async (_label, peerPrompt) => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return { taskType: taskType ?? 'simple', contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [],
    explanations: { primaryTargets: [], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [] } };
}
`);
    runHookSync({ cwd: tmpDir, input: { prompt: 'Fix this writeFileAtomic EACCES bug', tool_input: { file_path: 'src/core/fileOps.js' } } });
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const beforeState = await fs.readFile(statePath, 'utf8');
    const output = runHookSync({ cwd: tmpDir, input: { prompt: peerPrompt, session_id: 'peer-proof', transcript_path: await peerProofTranscript(peerPrompt, 'peer-proof') } });
    expect(output).toBe('');
    expect(await fs.readFile(statePath, 'utf8')).toBe(beforeState);
  });
});
