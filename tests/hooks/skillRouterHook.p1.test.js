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

  it('routes edit signals on docs files to docs-quality', async () => {
    await createSkill('docs-quality');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          file_path: 'docs/WORKLOG.md',
        },
      },
    });

    expect(output).toContain('.claude/skills/docs-quality/SKILL.md');
  });

  it('loads the hidden duraone skill when DuraOne-specific prompt or file signals appear', async () => {
    await createSkill('duraone');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Làm theo kiểu của thằng duraone cho agreement composable này',
        tool_input: {
          file_path: 'FE_DuraOne/src/composables/useAgreement.js',
        },
      },
    });

    expect(output).toContain('.claude/skills/duraone/SKILL.md');
  });

  it('auto-routes frontend-vue, backend-api, and postgres skills from stack-specific prompt + file signals', async () => {
    await createSkill('frontend-vue');
    await createSkill('backend-api');
    await createSkill('postgres');

    const frontendOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Refactor Nuxt composable này và giữ đúng Vue pattern',
        tool_input: {
          file_path: 'src/composables/useAgreement.js',
        },
      },
    });
    expect(frontendOutput).toContain('.claude/skills/frontend-vue/SKILL.md');

    const backendOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix API endpoint login bug này',
        tool_input: {
          file_path: 'src/api/auth/login.js',
        },
      },
    });
    expect(backendOutput).toContain('.claude/skills/backend-api/SKILL.md');

    const sqlOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Review PostgreSQL view optimization này',
        tool_input: {
          file_path: 'SQL/qas/view/v_agreement.sql',
        },
      },
    });
    expect(sqlOutput).toContain('.claude/skills/postgres/SKILL.md');
  });

  it('auto-routes generic frontend work to frontend and generic implementation work to delivery', async () => {
    await createSkill('frontend');
    await createSkill('delivery');

    const frontendOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Polish this UI component accessibility and responsive layout',
        tool_input: {
          file_path: 'src/components/CheckoutCard.jsx',
        },
      },
    });
    expect(frontendOutput).toContain('.claude/skills/frontend/SKILL.md');

    const deliveryOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Implement invoice export feature end to end',
        tool_input: {
          file_path: 'src/lib/invoiceExport.js',
        },
      },
    });
    expect(deliveryOutput).toContain('.claude/skills/delivery/SKILL.md');
  });

  it('auto-routes docker packaging work from prompt + file signals without needing the user to know a skill name', async () => {
    await createSkill('docker-packaging');
    await createSkill('frontend');
    await createSkill('backend-api');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Package this React app into Docker with a Dockerfile and docker compose setup',
        tool_input: {
          file_path: 'src/components/App.jsx',
        },
      },
    });

    expect(output).toContain('.claude/skills/docker-packaging/SKILL.md');
    expect(output).toContain('.claude/skills/frontend/SKILL.md');
    expect(output).not.toContain('.claude/skills/backend-api/SKILL.md');
  });

  it('auto-routes webapp-testing, systematic-debugging, and research when the prompt clearly asks for them', async () => {
    await createSkill('webapp-testing');
    await createSkill('systematic-debugging');
    await createSkill('research');

    const webappOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Use Playwright to verify the checkout flow in the local webapp and capture a screenshot',
        tool_input: {
          file_path: 'e2e/checkout.spec.ts',
        },
      },
    });
    expect(webappOutput).toContain('.claude/skills/webapp-testing/SKILL.md');

    const rootCauseOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Trace this deep stack trace back to the original trigger and find the root cause',
        tool_input: {
          file_path: 'src/core/session.js',
        },
      },
    });
    expect(rootCauseOutput).toContain('.claude/skills/systematic-debugging/SKILL.md');

    const researchOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Research and compare TanStack Query vs SWR for this frontend stack using real-world examples',
        tool_input: {
          file_path: 'src/components/App.jsx',
        },
      },
    });
    expect(researchOutput).toContain('.claude/skills/research/SKILL.md');
  });

  it('auto-routes sql optimization, uiux design, and static canvas design skills from explicit prompts', async () => {
    await createSkill('sql-optimization-patterns');
    await createSkill('postgres');
    await createSkill('uiux');
    await createSkill('frontend');
    await createSkill('canvas-design');

    const sqlOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Use EXPLAIN ANALYZE to tune this slow Postgres query and eliminate the Seq Scan with better index tuning',
        tool_input: {
          file_path: 'SQL/reporting/slow_orders.sql',
        },
      },
    });
    expect(sqlOutput).toContain('.claude/skills/sql-optimization-patterns/SKILL.md');
    expect(sqlOutput).toContain('.claude/skills/postgres/SKILL.md');

    const frontendOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Build a premium landing page with a pixel-perfect hero, strong visual direction, and design system polish',
        tool_input: {
          file_path: 'src/pages/LandingPage.jsx',
        },
      },
    });
    expect(frontendOutput).toContain('.claude/skills/uiux/SKILL.md');
    expect(frontendOutput).toContain('.claude/skills/frontend/SKILL.md');

    const canvasOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Create a museum-quality poster as a static PNG artwork for this launch campaign',
      },
    });
    expect(canvasOutput).toContain('.claude/skills/canvas-design/SKILL.md');
  });

  it('auto-routes executing-plans, file-organizer, pdf, and pptx from explicit task prompts', async () => {
    await createSkill('executing-plans');
    await createSkill('subagent-driven-development');
    await createSkill('file-organizer');
    await createSkill('pdf');
    await createSkill('pptx');

    const plansOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Execute this plan in controlled batches and report back at review checkpoints',
        tool_input: {
          file_path: 'plans/checkout-rollout.md',
        },
      },
    });
    expect(plansOutput).toContain('.claude/skills/executing-plans/SKILL.md');
    expect(plansOutput).toContain('[ukit-skill-router] Route: task=simple');
    expect(plansOutput).not.toContain('[ukit-skill-router] Next: read-skill-instructions');
    expect(plansOutput).toContain('[ukit-skill-router] Delegate: subagent-driven-development');
    const plansState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(plansState.routeSummary.delegateHint).toBe('subagent-driven-development');

    const organizerOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Help me organize this messy folder and dedupe duplicate files',
      },
    });
    expect(organizerOutput).toContain('.claude/skills/file-organizer/SKILL.md');

    const pdfOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fill this PDF form and extract the tables from the report',
        tool_input: {
          file_path: 'incoming/application.pdf',
        },
      },
    });
    expect(pdfOutput).toContain('.claude/skills/pdf/SKILL.md');
    expect(pdfOutput).not.toContain('[ukit-skill-router] Next: read-skill-instructions');
    expect(pdfOutput).not.toContain('resolve-context.mjs');
    const pdfState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfState.routeSummary.helperHint).toBeNull();
    expect(pdfState).not.toHaveProperty('helpers');

    const pptxOutput = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Update this presentation deck layout and speaker notes in the pptx file',
        tool_input: {
          file_path: 'slides/quarterly-review.pptx',
        },
      },
    });
    expect(pptxOutput).toContain('.claude/skills/pptx/SKILL.md');
  });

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
    expect(state.routeSummary.continuationState).toMatchObject({
      required: true,
      repeatCount: 2,
      stuckRisk: 'elevated',
      rescueMode: 'finish-current-milestone-before-more-reading',
    });
  });

});
