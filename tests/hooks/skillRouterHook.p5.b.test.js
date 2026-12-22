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
describe('skill-router hook (5/6)', () => {
  // /.claude/ is gitignored: clean checkouts and worktrees have no live install
  // to compare, so the drift check applies only where one exists.
  const LIVE_SKILL_ROUTER = path.join(PROJECT_ROOT, '.claude', 'hooks', 'skill-router.sh');
  // BL-017 (SPEC FR-005): the hook path now fires a detached
  // `route-task.mjs --decision-shadow` pass per emitted route — receipts land
  // on decisions.tsv without ever blocking route output, and feature packets
  // stay bounded (codes/counters only, never prompt text).
  const UKIT_TEMPLATE_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit');
  // The shared resolver imports lib/index-core + the session-history
  // extractor, which pulls runtime/ token-utils + async-lock — exactly the
  // shipped install tree. Fixtures mirror a real install wholesale rather
  // than hand-picking transitive deps.
  async function installRouteResolver() {
    await fs.cp(
      UKIT_TEMPLATE_DIR,
      path.join(tmpDir, '.claude', 'ukit'),
      { recursive: true },
    );
  }
async function writeDecisionConfig(overrides = {}) {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify(overrides),
      'utf8',
    );
  }
async function waitForDecisionsRows(predicate, deadlineMs = 15_000) {
    const tsvPath = path.join(tmpDir, '.ukit', 'storage', 'decisions.tsv');
    const started = Date.now();
    while (Date.now() - started < deadlineMs) {
      try {
        const tsv = await fs.readFile(tsvPath, 'utf8');
        // A detached writer may be mid-append: only judge snapshots whose last row is complete.
        if (tsv.endsWith('\n')) {
          const rows = tsv.trim().split('\n');
          if (predicate(rows)) return rows;
        }
      } catch { /* file not written yet */ }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return null;
  }
it.each(['Luôn nhớ có bug là phải fix. Lắp ngay nhé'])('closed-grammar order keeps evidence duties through the real hook: %s', async (prompt) => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt, session_id: 'orderR4' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(state.suspendedContract ?? null).toBeNull();
  });
it.each(['Luôn nhớ có bug là phải fix. Hoàn toàn ngay'])('closed-grammar order keeps evidence duties through the real hook: %s', async (prompt) => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt, session_id: 'orderR4' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(state.suspendedContract ?? null).toBeNull();
  });
it.each(['Luon nho co bug la phai fix. Va ngay'])('closed-grammar order keeps evidence duties through the real hook: %s', async (prompt) => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt, session_id: 'orderR4' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(state.suspendedContract ?? null).toBeNull();
  });
it.each(['Luon nho co bug la phai fix ngay. Nen ngay'])('closed-grammar order keeps evidence duties through the real hook: %s', async (prompt) => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt, session_id: 'orderR4' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(state.suspendedContract ?? null).toBeNull();
  });
it('a concrete bug order still routes with full evidence duties', async () => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt: 'Luôn nhớ: có bug ở login thì fix ngay', session_id: 'real' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });
it.skipIf(!existsSync(LIVE_SKILL_ROUTER))('keeps the live and template skill-router hooks byte-identical', async () => {
    const liveHook = LIVE_SKILL_ROUTER;
    expect(await fs.readFile(liveHook, 'utf8')).toBe(await fs.readFile(SKILL_ROUTER_HOOK, 'utf8'));
  });
it('does not carry a prior session route into a new session', async () => {
    await createSkill('debugging-toolkit');
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.writeFile(
      statePath,
      JSON.stringify({
        sessionId: 'session-a',
        requestKey: 'old-request-key',
        source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: 'fix the old bug' },
        routeSummary: {
          line: 'task=local-fix',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }, null, 2) + '\\n',
      'utf8',
    );

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'hello there',
        session_id: 'session-b',
      },
    });

    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(state.sessionId).toBe('session-b');
    expect(state).not.toHaveProperty('routeSummary');
    expect(state).not.toHaveProperty('requestKey');
  });
it('does not rewrite the main route state when the tool call comes from a subagent', async () => {
    await createSkill('debugging-toolkit');
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.writeFile(
      statePath,
      JSON.stringify({
        requestKey: 'main-request-key',
        source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: 'fix the login bug', taskType: 'non-trivial' },
        routeSummary: { line: 'task=non-trivial', executionMode: 'shared-edit' },
      }, null, 2) + '\n',
      'utf8',
    );
    const before = await fs.readFile(statePath, 'utf8');

    // Sidechain tool calls carry agent_id/agent_type (documented marker for "inside a
    // subagent"). A subagent's Edit must not re-key or re-classify the MAIN request's
    // route: that churn changed completionEvidence mid-request and made the main Stop
    // gate demand the wrong evidence.
    runHookSync({
      cwd: tmpDir,
      input: {
        hook_event_name: 'PreToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: 'src/other/file.js' },
        agent_id: 'agent-sidechain-1',
        agent_type: 'bug-debugger',
      },
    });

    expect(await fs.readFile(statePath, 'utf8')).toBe(before);

    // Control: the same tool call WITHOUT the sidechain markers still gets processed by
    // the router — since 2.3.0 a no-route result carries the previous route forward
    // instead of wiping requestKey, so the observable contrast with the sidechain case
    // is that the state file is rewritten at all (fresh fingerprint/ts), not which key it lands on.
    runHookSync({
      cwd: tmpDir,
      input: {
        hook_event_name: 'PreToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: 'src/other/file.js' },
      },
    });

    const after = await fs.readFile(statePath, 'utf8');
    expect(after).not.toBe(before);
  });
});
