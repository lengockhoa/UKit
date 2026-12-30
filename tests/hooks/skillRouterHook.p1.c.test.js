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
it('auto-routes pdf-processing-pro and sharing-skills from explicit specialist prompts', async () => {
    await createSkill('pdf-processing-pro');
    await createSkill('pdf');
    await createSkill('sharing-skills');

    const pdfProOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Build a production-ready batch OCR pipeline for scanned PDFs with validation and robust error handling',
        tool_input: {
          file_path: 'incoming/scanned-invoices.pdf',
        },
      },
    });
    expect(pdfProOutput).toContain('.claude/skills/pdf-processing-pro/SKILL.md');
    expect(pdfProOutput).toContain('.claude/skills/pdf/SKILL.md');
    expect(pdfProOutput).not.toContain('[ukit-skill-router] Next: read-skill-instructions');
    expect(pdfProOutput).not.toContain('resolve-context.mjs');
    const pdfProState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfProState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfProState).not.toHaveProperty('helpers');

    const sharingOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Contribute this skill upstream, create a branch, push it, and open a PR to share it',
        tool_input: {
          file_path: '.claude/skills/my-skill/SKILL.md',
        },
      },
    });
    expect(sharingOutput).toContain('.claude/skills/sharing-skills/SKILL.md');
  });
it('routes standalone specialist prompts without reading index metadata first', async () => {
    await createSkill('pdf');
    await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
    execFileSync('mkfifo', [path.join(tmpDir, '.cache', 'index', 'files.json')]);

    // The FIFO makes any read of .cache/index/files.json block forever; the spawn timeout is only the hang
    // detector for that defect (a guard-reverted hook never exits: ETIMEDOUT at 1 s, 2 s, 5 s and 10 s alike).
    // It is not a latency budget: a healthy hook needs 0.5-0.9 s at load ~33, so 1 s flaked under load. No
    // assertion or latency threshold changed.
    const output = runHookSyncWithTimeout({
      cwd: tmpDir,
      timeout: 10_000,
      input: {
        prompt: 'Fill this PDF form and extract the tables from the report',
        tool_input: {
          file_path: 'incoming/application.pdf',
        },
      },
    });

    expect(output).toContain('.claude/skills/pdf/SKILL.md');
    expect(output).not.toContain('[ukit-skill-router] Next: read-skill-instructions');
  });
it('routes docker compose specialist prompts without reading index metadata first', async () => {
    await createSkill('docker-packaging');
    await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
    execFileSync('mkfifo', [path.join(tmpDir, '.cache', 'index', 'files.json')]);

    // Hang detector for a FIFO-blocked index read, not a latency budget (see the specialist-prompt test above).
    const output = runHookSyncWithTimeout({
      cwd: tmpDir,
      timeout: 10_000,
      input: {
        prompt: 'Package this app for Docker Compose production deployment',
        tool_input: {
          file_path: 'compose.yaml',
        },
      },
    });

    expect(output).toContain('.claude/skills/docker-packaging/SKILL.md');
    expect(output).not.toContain('[ukit-skill-router] Next: read-skill-instructions');
    expect(output).not.toContain('resolve-context.mjs');
  });
it('keeps indexed context enabled for prompt-only docker work when a code skill is also routed', async () => {
    await createSkill('docker-packaging');
    await createSkill('frontend');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Build a Dockerfile and package this frontend UI into Docker for production deployment',
      },
    });

    expect(output).toContain('.claude/skills/docker-packaging/SKILL.md');
    expect(output).toContain('.claude/skills/frontend/SKILL.md');
    expect(output).not.toContain('[ukit-skill-router] Next: pull-indexed-context');
    expect(output).not.toContain('[ukit-skill-router] Helper: resolve-context.mjs type=simple');
  });
it('suppresses duplicate output for the same routed skills', async () => {
    await createSkill('testing-quality');

    const first = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Write a targeted test for this failing spec',
      },
    });
    const second = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Write a targeted test for this failing spec',
      },
    });

    expect(first).toContain('.claude/skills/testing-quality/SKILL.md');
    expect(second.trim()).toBe('');
  });
it('refreshes routing context on a no-skill prompt while preserving the routed completion context', async () => {
    await createSkill('debugging-toolkit');

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const routedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    const second = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Coordinate hiring budget with finance leadership',
      },
    });

    expect(second.trim()).toBe('');

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.activeSkills).toEqual([]);
    expect(state.routingContext.lastExplicitUserPromptText).toBe('Coordinate hiring budget with finance leadership');
    // A no-route prompt must not disarm the Stop completion gate: the last full route and
    // its request key stay in shared state until a real route replaces them.
    expect(state.routeSummary).toEqual(routedState.routeSummary);
    expect(state.requestKey).toBe(routedState.requestKey);
  });
it('reuses the recent same-input route snapshot without recomputing indexed context', async () => {
    await createSkill('debugging-toolkit');
    const counterPath = path.join(tmpDir, 'resolve-count.txt');
    await createIndexCoreStub(`
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(counterPath)}, String(count + 1), 'utf8');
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
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(await fs.readFile(counterPath, 'utf8')).toBe('1');

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.requestKey).toBeTruthy();
  });
it('reuses a recent non-last routed snapshot from cache when the same task returns later', async () => {
    await createSkill('debugging-toolkit');
    const counterPath = path.join(tmpDir, 'resolve-lru-count.txt');
    await createIndexCoreStub(`
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(counterPath)}, String(count + 1), 'utf8');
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

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this applyPlan bug',
        tool_input: {
          file_path: 'src/core/applyPlan.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(await fs.readFile(counterPath, 'utf8')).toBe('2');

    const routeCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'), 'utf8'),
    );
    expect(Array.isArray(routeCache.entries)).toBe(true);
    expect(routeCache.entries).toHaveLength(2);
    expect(routeCache.entries[0]).not.toHaveProperty('source');
    expect(routeCache.entries[0]).not.toHaveProperty('ts');
    expect(routeCache.entries[0].activeSkills).toEqual([{ id: 'debugging-toolkit' }]);
    expect(routeCache.entries[1].activeSkills).toEqual([{ id: 'debugging-toolkit' }]);

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state).not.toHaveProperty('indexGeneratedAtMs');
    // ae0f4f9b9 (repeat count per task): the same words asked again after another request are a new task — the
    // cached route is reused, but its repeat count starts at one instead of escalating as a failure loop.
    expect(state.routeSummary.continuationState).toMatchObject({
      required: true,
      repeatCount: 1,
      stuckRisk: null,
      rescueMode: null,
    });
  });
});
