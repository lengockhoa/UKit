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
});
