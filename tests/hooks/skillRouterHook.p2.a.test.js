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
it('touches route-cache only once when reviving a non-last cached route', async () => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/core/applyPlan.js' ? 'tests/core/applyPlan.test.js' : 'tests/core/fileOps.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: targetFile === 'src/core/applyPlan.js' ? 'tests/core/applyPlan.test.js' : 'tests/core/fileOps.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    const writeCountPath = path.join(tmpDir, 'skill-router-route-cache-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-skill-router-route-cache-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  const base = path.basename(String(filePath ?? ''));
  if (base === 'route-cache.json' || base.startsWith('route-cache.json.tmp-')) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await originalWriteFile(counterPath, String(current + 1), 'utf8');
  }
  return originalWriteFile(filePath, ...args);
};

fs.promises.writeFile = fsp.writeFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    runHookSync({
      cwd: tmpDir,
      env,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      env,
      input: {
        prompt: 'Fix this applyPlan bug',
        tool_input: {
          file_path: 'src/core/applyPlan.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      env,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('3');
  });
it('does not resurrect stale cached policy text in Route logs when structured policyMode is explicitly cleared', async () => {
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
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    state.ts = 0;
    await fs.writeFile(statePath, JSON.stringify(state), 'utf8');

    const routeCache = JSON.parse(await fs.readFile(routeCachePath, 'utf8'));
    routeCache.entries[0].routeSummary = {
      ...routeCache.entries[0].routeSummary,
      line: 'task=simple | targets=src/core/fileOps.js | policy=auto-run-targeted | next=yarn test tests/core/fileOps.test.js',
      policyMode: null,
      delegateHint: null,
      nextActionType: null,
      nextActionCommand: null,
      helperHint: null,
    };
    await fs.writeFile(routeCachePath, JSON.stringify(routeCache), 'utf8');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(output).toContain('[ukit-skill-router] Route: task=simple | targets=src/core/fileOps.js');
    expect(output).not.toContain('policy=auto-run-targeted');
    expect(output).not.toContain('yarn test tests/core/fileOps.test.js');
  });
it('stores a resolve-context recommendation when index helpers are available', async () => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ intent, targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: ['src/core/applyPlan.js'],
    sharedAbstractions: [],
    relatedTests: ['tests/core/applyPlan.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [{ filePath: 'src/core/applyPlan.js', reason: 'analog match' }],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/applyPlan.test.js', reason: 'test linked' }],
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

    const rawState = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8');
    const state = JSON.parse(rawState);

    expect(state).not.toHaveProperty('helpers');
    expect(state).not.toHaveProperty('contextRecommendation');
    expect(state.requestKey).toBeTruthy();
    expect(state.requestKey).not.toContain('Fix this writeFileAtomic EACCES bug');
    expect(state.requestKey).not.toContain('"promptText"');
    expect(state.fingerprint).toBeTruthy();
    expect(state.fingerprint).not.toContain('targets=src/core/fileOps.js');
    expect(state.fingerprint).not.toContain('task=simple');
    expect(state.fingerprint).toBe(computeStructuredRouteFingerprint(state));
    expect(state).not.toHaveProperty('indexGeneratedAtMs');
    expect(state.routingContext.lastExplicitUserPromptText).toBe('Fix this writeFileAtomic EACCES bug');
    expect(state.routingContext.executionMode).toBe(state.routeSummary.executionMode);
    expect(state.routingContext).not.toHaveProperty('targetFile');
    expect(state.routingContext).not.toHaveProperty('contextIntent');
    expect(state.activeSkills).toEqual([{ id: 'debugging-toolkit' }]);
    expect(state.activeSkills[0]).not.toHaveProperty('reasons');
    expect(state.activeSkills[0]).not.toHaveProperty('score');
    expect(state.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(state.routeSummary.nextActionCommand).toBeNull();
    expect(state.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(state.routeSummary.approachSelector).toMatchObject({
      executionMode: state.routeSummary.executionMode,
      completionRule: state.routeSummary.executionContract.completionRule,
      verificationPolicy: state.routeSummary.executionContract.verificationPolicy,
    });
    expect(state.routeSummary.continuationState).toMatchObject({
      required: true,
      doneLanguageBlocked: true,
      nextMilestone: 'complete-bounded-context-then-continue',
    });
    expect(state.routeSummary.continuationState.reasons).toContain('pending-bounded-context');
    expect(state.routeSummary.line).not.toContain('next=');
    expect(state.routeSummary.line).not.toContain('helper=');
    expect(state.routeSummary.line).not.toContain('node .claude/ukit/index/resolve-context.mjs');
    expect(state.routeSummary).not.toHaveProperty('skillPaths');
    expect(state.routeSummary).not.toHaveProperty('primaryTargets');
    expect(state.routeSummary).not.toHaveProperty('relatedTests');
    expect(state.routeSummary).not.toHaveProperty('styleFiles');
    expect(state.routeSummary).not.toHaveProperty('nextAction');
    expect(rawState).not.toContain('.claude/skills/debugging-toolkit/SKILL.md');
    expect(rawState).not.toContain('\n  "');
  });
it('writes a compact route audit trail without leaking raw prompt text', async () => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ intent, targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: ['src/core/applyPlan.js'],
    sharedAbstractions: [],
    relatedTests: ['tests/core/applyPlan.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [{ filePath: 'src/core/applyPlan.js', reason: 'analog match' }],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/applyPlan.test.js', reason: 'test linked' }],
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

    const audit = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );

    expect(Array.isArray(audit.entries)).toBe(true);
    expect(audit.entries.length).toBeGreaterThan(0);
    expect(audit.entries[0]).toMatchObject({
      source: 'skill-router',
      adapter: 'claude',
      executionMode: 'find-cause',
      nextActionType: 'pull-indexed-context',
    });
    expect(audit.entries[0].promptFingerprint).toBeTruthy();
    expect(audit.entries[0].candidateModes[0]).toMatchObject({
      mode: 'find-cause',
    });
    expect(JSON.stringify(audit)).not.toContain('Fix this writeFileAtomic EACCES bug');
  });
it('stores a verification recommendation aligned to related tests and risky skill context', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: ['src/core/applyPlan.js'],
    sharedAbstractions: [],
    relatedTests: ['tests/core/applyPlan.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [{ filePath: 'src/core/applyPlan.js', reason: 'analog match' }],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/applyPlan.test.js', reason: 'test linked' }],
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
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this failing writeFileAtomic bug and add coverage',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.helpers.verificationHelperHint).toBe('verify-context.mjs target=src/core/fileOps.js type=simple');
    expect(state).not.toHaveProperty('verificationRecommendation');
    expect(state).not.toHaveProperty('nextAction');
    expect(state.routeSummary.policyMode).toBe('auto-run-targeted');
    expect(state.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(state.routeSummary.nextActionCommand).toBe('yarn test tests/core/applyPlan.test.js');
    expect(state.routeSummary.primaryCommands).toEqual(['yarn test tests/core/applyPlan.test.js']);
    expect(state.routeSummary.fallbackCommands).toEqual(['yarn lint', 'yarn typecheck']);
  });
it('skips lockfile fingerprint probes in the skill-router hook when packageManager is declared in package.json', async () => {
    await createSkill('testing-quality');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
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
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const statCountPath = path.join(tmpDir, 'skill-router-lock-stat-count.txt');
    await fs.writeFile(statCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-skill-router-lock-stat.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const path = require('node:path');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(statCountPath)};
const originalStatSync = fs.statSync.bind(fs);

fs.statSync = function patchedStatSync(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(fs.readFileSync(counterPath, 'utf8'), 10) || 0;
    fs.writeFileSync(counterPath, String(current + 1), 'utf8');
  }
  return originalStatSync(filePath, ...args);
};
      `.trimStart(),
      'utf8',
    );

    runHookSync({
      cwd: tmpDir,
      env: {
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
      },
      input: {
        prompt: 'Fix failing AdminHome test and add coverage',
        tool_input: {
          file_path: 'src/pages/AdminHome.js',
        },
      },
    });

    expect(await fs.readFile(statCountPath, 'utf8')).toBe('0');
  });
it('preserves the last explicit user prompt across later tool-only rerouting', async () => {
    await createSkill('testing-quality');

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Run the full test suite after this auth change',
      },
    });

    runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          command: 'yarn test',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.routingContext.lastExplicitUserPromptText).toBe(
      'Run the full test suite after this auth change',
    );
  });
});
