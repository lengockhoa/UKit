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
describe('skill-router hook (1/6)', () => {
it('tracks prompt pressure into shared compact state for threshold-based compaction', async () => {
    await createSkill('delivery');
    await seedSharedMemory();
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true, tokenThreshold: 600, askBeforeDrop: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Implement authentication flow in src/auth/login.js and keep the existing PostgreSQL decision, quality-first rule, and refresh token follow-up intact. '.repeat(11),
      },
    });

    const pressureState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'), 'utf8'),
    );

    expect(pressureState.phase).toBe('soft');
    expect(pressureState.taskMode).toBe('coding');
    expect(pressureState.recentPrompts[0]?.summary).toContain('src/auth/login.js');
    expect(pressureState.recentPrompts[0]?.summary).toContain('authentication flow');
  });
it('routes prompt signals to the smallest matching installed skill set', async () => {
    await createSkill('code-review');
    await createSkill('discover-security');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Review this auth token validation change for regressions',
      },
    });

    expect(output).toContain('.claude/skills/code-review/SKILL.md');
    expect(output).toContain('.claude/skills/discover-security/SKILL.md');
  });
it('routes Vietnamese review and security prompts through normalized route signals', async () => {
    await createSkill('code-review');
    await createSkill('discover-security');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Kiểm tra thay đổi xác thực đăng nhập và quyền truy cập',
      },
    });

    expect(output).toContain('.claude/skills/code-review/SKILL.md');
    expect(output).toContain('.claude/skills/discover-security/SKILL.md');
  });
it('routes a Vietnamese concrete bug prompt to the debug lane in shared route state', async () => {
    // Regression for 2.2.14: ASCII-only \b made `\b(lỗi|sửa|đăng nhập)\b` unmatchable, so
    // the hook never classified concrete Vietnamese bug reports as a debug lane.
    await createSkill('debugging-toolkit');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'app bị lỗi khi đăng nhập, sửa giúp tôi',
      },
    });

    expect(output).toContain('.claude/skills/debugging-toolkit/SKILL.md');

    const routeState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(routeState.routingContext?.executionMode).toBe('find-cause');
    expect(routeState.routingContext?.intentMode).toBe('debug-specific');
  });
it('routes tool signals from triage commands to debugging-toolkit', async () => {
    await createSkill('debugging-toolkit');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          command: 'node .claude/ukit/index/triage.mjs "writeFileAtomic EACCES"',
        },
      },
    });

    expect(output).toContain('.claude/skills/debugging-toolkit/SKILL.md');
  });
it('stores compact previous context in shared route state for Claude prompts automatically', async () => {
    await createSkill('delivery');
    await seedSharedMemory();

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Implement PostgreSQL authentication flow',
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.previousContext?.line).toContain('Use PostgreSQL');
    expect(state.previousContext?.line).toContain('Implement authentication flow');
    expect(state.previousContext?.selectedIds).toContain('project:demo-project');
    expect(state.previousContext?.selectedIds).toContain('session:auth-flow');
  });
it('invalidates Claude skill-router reuse when shared previous context changes for the same prompt', async () => {
    await createSkill('delivery');
    await seedSharedMemory({
      projectDecision: 'Use PostgreSQL',
      sessionNextStep: 'add refresh token flow',
      projectUpdatedAt: 1_700_000_000_000,
      sessionEndedAt: 1_700_000_100_000,
    });

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Implement PostgreSQL authentication flow',
      },
    });

    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const firstState = JSON.parse(await fs.readFile(statePath, 'utf8'));

    await seedSharedMemory({
      projectDecision: 'Use Supabase Postgres',
      sessionNextStep: 'add MFA flow',
      projectUpdatedAt: 1_700_000_200_000,
      sessionEndedAt: 1_700_000_300_000,
    });

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Implement PostgreSQL authentication flow',
      },
    });

    const secondState = JSON.parse(await fs.readFile(statePath, 'utf8'));

    expect(secondState.requestKey).not.toBe(firstState.requestKey);
    expect(secondState.fingerprint).not.toBe(firstState.fingerprint);
    expect(secondState.previousContext?.line).not.toBe(firstState.previousContext?.line);
    expect(secondState.previousContext?.line).toContain('add MFA flow');
  });
it('skips previous-context memory injection for simple direct-target Claude routes', async () => {
    await createSkill('testing-quality');
    await seedSharedMemory({
      projectDecision: 'Keep AdminHome tests stable',
      sessionTask: 'Fix failing AdminHome test',
      sessionAction: 'updated AdminHome assertions',
      sessionNextStep: 'add coverage',
    });

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix failing AdminHome test and add coverage',
        tool_input: {
          file_path: 'src/pages/AdminHome.js',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.routingContext?.taskType).toBe('simple');
    expect(state).not.toHaveProperty('previousContext');
  });
});
