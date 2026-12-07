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

  it.each([
    'Always remember any bug must be fixed. 修复登录页面',
    'Always remember any bug must be fixed. Почини логин',
    'Luôn nhớ có bug là phải fix. Từ giờ chạy ukit',
    'Luôn nhớ có bug là phải fix. Luôn nhớ lần này là phải fix ngay',
    'Từ giờ chạy ukit, có bug là phải fix ngay',
    'Luôn nhớ có bug là phải fix. Từ giờ tôi chạy ukit là phải fix ngay',
    'Luôn nhớ có bug là phải fix. Quy tắc của tôi lần này là phải fix ngay',
    'Luôn nhớ có bug là phải fix. Đè luôn nhé',
    'Luôn nhớ có bug là phải fix. Lắp ngay nhé',
    'Luôn nhớ có bug là phải fix. Hoàn toàn ngay',
    'Luon nho co bug la phai fix. Va ngay',
    'Luon nho co bug la phai fix ngay. Nen ngay',
  ])('closed-grammar order keeps evidence duties through the real hook: %s', async (prompt) => {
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

  // TASK-027 CTX-01/CTX-04: the injected previous-context block is persisted and re-injected
  // by the PreCompact hook, so its ordering must be a deterministic function of the LOGICAL
  // memory set — never of a volatile field like updatedAt/endedAt. Before the fix the
  // ranking used a Date.now()-scaled recency bonus plus a timestamp tie-break, so the same
  // logical entries injected in a different order when their timestamps changed.
  it('memory recall order is stable under shuffled updatedAt', async () => {
    await createSkill('delivery');

    // Fully deterministic memory fixture: the project entry deliberately matches no query
    // token (score 0, filtered), while three same-scoring session entries compete for the
    // two injected slots. Only the tie-break can order them.
    async function seedTiedSessions(timestamps) {
      await fs.rm(path.join(tmpDir, '.ukit'), { recursive: true, force: true });
      await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'demo-project' }, null, 2) + '\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'config.json'),
        JSON.stringify({ memory: { enabled: true, progressiveRetrieval: true } }, null, 2) + '\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
        JSON.stringify({
          id: 'demo-project',
          name: 'Demo Project',
          decisions: [{ what: 'Use a relational store', why: 'stable choice' }],
          activeRules: ['keep scope tight'],
          updatedAt: 1, // volatile field must never decide order
        }, null, 2) + '\n',
        'utf8',
      );
      const sessions = [
        ['session-a', 'Implement authentication flow alpha', timestamps.a],
        ['session-b', 'Implement authentication flow beta', timestamps.b],
        ['session-c', 'Implement authentication flow gamma', timestamps.c],
      ];
      for (const [id, taskDescription, endedAt] of sessions) {
        await fs.writeFile(
          path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', `${id}.json`),
          JSON.stringify({
            id,
            projectId: 'demo-project',
            taskDescription,
            outcome: 'done',
            keyActions: [],
            nextSteps: [],
            endedAt,
          }, null, 2) + '\n',
          'utf8',
        );
      }
    }

    const prompt = 'Implement authentication flow';

    await seedTiedSessions({ a: 1_700_000_000_000, b: 1_700_000_100_000, c: 1_700_000_200_000 });
    runHookSync({ cwd: tmpDir, input: { prompt } });
    const first = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    // Same logical entries, timestamps shuffled (a later write/re-save) — the injected
    // block must stay byte-identical.
    await seedTiedSessions({ a: 1_700_000_200_000, b: 1_700_000_000_000, c: 1_700_000_100_000 });
    runHookSync({ cwd: tmpDir, input: { prompt } });
    const second = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(second.previousContext?.selectedIds).toEqual(first.previousContext?.selectedIds);
    expect(second.previousContext?.line).toBe(first.previousContext?.line);
  });

  it('hook-path shadow emission: decisions.tsv receipts appended, route output unblocked (case 1)', async () => {
    const markerPath = path.join(tmpDir, 'adapter-called.marker');
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      [
        `import fs from 'node:fs';`,
        `fs.appendFileSync(${JSON.stringify(markerPath)}, 'called\\n');`,
        `process.stdout.write(JSON.stringify({ status: 'accepted', checkpoint: 'ck', latencyClass: 'fast', answers: [] }) + '\\n');`,
      ].join('\n'),
      'utf8',
    );
    await writeDecisionConfig({ decisionPlane: { routeShadow: { enabled: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } });

    await installRouteResolver();
    await createSkill('frontend-vue');

    runHookSync({
      cwd: tmpDir,
      input: { prompt: 'fix the vue save button alignment' },
      env: { UKIT_DECISION_CLI_PATH: fakeCli },
    });
    // Route output/state already landed; the detached child may still be
    // running — receipts are what we wait for, never the child itself.
    // Wait for the whole batch (header + >=2 rows; only baseline-comparable questions are sent):
    // the detached writer appends rows one by one, so polling for the first row raced.
    const rows = await waitForDecisionsRows(
      (r) => r.length >= 3,
      20_000,
    );
    expect(rows).not.toBeNull();
    const dataRows = rows.slice(1);
    expect(dataRows.every((line) => line.includes('route-'))).toBe(true);
    expect(dataRows.some((line) => line.includes('route-shadow'))).toBe(true);
    // One row per question in the batch, all sharing one batchId token.
    const batches = new Set(
      dataRows.map((line) => line.match(/batch=(\S+)/)?.[1]).filter(Boolean),
    );
    expect(batches.size).toBe(1);
    expect(dataRows.length).toBeGreaterThanOrEqual(2);
    // The fake adapter ran on the hook path.
    const marker = await fs.readFile(markerPath, 'utf8');
    expect(marker).toContain('called');
    // Hook output still emitted the route — the shadow never blocks it.
  }, 30_000);

  it('default config (stage default, routeShadow not opted in): zero shadow calls and no decisions rows', async () => {
    const markerPath = path.join(tmpDir, 'adapter-called.marker');
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(markerPath)}, 'called\\n');\nprocess.stdout.write('{}');\n`,
      'utf8',
    );
    await writeDecisionConfig({ decisionPlane: { enabled: true, stage: 'default' } });
    await installRouteResolver();
    await createSkill('frontend-vue');
    const output = runHookSync({
      cwd: tmpDir,
      input: { prompt: 'fix the vue save button alignment' },
      env: { UKIT_DECISION_CLI_PATH: fakeCli },
    });
    expect(output).toContain('[ukit-skill-router] Route:');
    // A detached child would have needed time; give it a generous window to (not) appear.
    // Same 1.5 s window, polled in 100 ms ticks: the marker must stay absent for the whole window (fails as soon as it appears).
    const windowEnd = Date.now() + 1500;
    do {
      await expect(fs.stat(markerPath)).rejects.toThrow();
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < windowEnd);
    await expect(fs.stat(markerPath)).rejects.toThrow();
    const rows = await waitForDecisionsRows((r) => r.length >= 2, 500);
    expect(rows === null || rows.slice(1).every((l) => !l.includes('route-shadow'))).toBe(true);
  }, 30_000);

  it('feature packets stay bounded: no prompt text in decisions.tsv (case 5)', async () => {
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      `process.stdout.write(JSON.stringify({ status: 'accepted', checkpoint: 'ck', latencyClass: 'fast', answers: [] }) + '\\n');\n`,
      'utf8',
    );
    await writeDecisionConfig({ decisionPlane: { routeShadow: { enabled: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } });

    await installRouteResolver();
    await createSkill('frontend-vue');

    runHookSync({
      cwd: tmpDir,
      input: { prompt: 'update the CANARY_SECRET_STRING vue widget settings' },
      env: { UKIT_DECISION_CLI_PATH: fakeCli },
    });

    const rows = await waitForDecisionsRows((r) => r.length >= 2, 20_000);
    expect(rows).not.toBeNull();
    const tsv = rows.join('\n');
    expect(tsv).not.toContain('CANARY_SECRET_STRING');
    expect(tsv).not.toContain('widget settings');
    // Only bounded codes: keys= cells are comma-joined decision keys, not prose.
    const dataRows = rows.slice(1);
    expect(dataRows.every((line) => /keys=[a-z0-9.,\-]+/i.test(line))).toBe(true);
  }, 30_000);

  it('route corpus in-process: every one of 100 prompts reaches the decision adapter once and lands a receipt batch (case 1, bulk)', async () => {
    const { runRouteDecisionShadow } = await import(pathToFileURL(path.join(UKIT_TEMPLATE_DIR, 'index', 'route-task.mjs')).href);
    const corpus = Array.from(
      { length: 100 },
      (_, index) => `handle vue request number ${index} for the ${index % 3 === 0 ? 'database' : index % 3 === 1 ? 'frontend' : 'build'} lane`,
    );
    const config = { decisionPlane: { routeShadow: { enabled: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } };
    let spawns = 0;
    const batches = new Set();
    for (const prompt of corpus) {
      await runRouteDecisionShadow({
        rootDir: tmpDir,
        config,
        routeSummary: { executionMode: 'implement', execution: { rigor: 'R2' } },
        routingContext: { taskType: 'feature', intentMode: 'implement', lastExplicitUserPromptText: prompt },
        spawnImpl: () => { spawns += 1; return { status: 0, stdout: JSON.stringify({ status: 'accepted', checkpoint: 'ck', latencyClass: 'fast', answers: [] }) }; },
        appendDecisionImpl: async (_root, row) => { const id = String(row?.checkpoint ?? '').match(/batch=(route-shadow-\S+)/)?.[1]; if (id) batches.add(id); },
      });
    }
    expect(spawns).toBe(corpus.length);
    expect(batches.size).toBeGreaterThanOrEqual(Math.ceil(corpus.length * 0.9));
  }, 60_000);

  it('hook-path coverage on a route corpus: ≥90% receipts, detached latency (case 1)', async () => {
    const fakeCli = path.join(tmpDir, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      `process.stdout.write(JSON.stringify({ status: 'accepted', checkpoint: 'ck', latencyClass: 'fast', answers: [] }) + '\\n');\n`,
      'utf8',
    );

    // Boundary sample: the real spawned hook (both arms) keeps the hook-path receipt + on/off latency contract.
    // The full 100-prompt corpus runs in-process in the next test (runRouteDecisionShadow is the function the
    // detached `route-task.mjs --decision-shadow` child calls), so no spawn happens inside a 100-iteration loop.
    const corpus = Array.from(
      { length: 12 },
      (_, index) => `handle vue request number ${index} for the ${index % 3 === 0 ? 'database' : index % 3 === 1 ? 'frontend' : 'build'} lane`,
    );

    await installRouteResolver();
    await createSkill('frontend-vue');

    // Interleaved off/on samples: machine load shifts hit both arms of each
    // pair equally (two sequential blocks let a load change between blocks
    // land entirely on the on-minus-off difference). Arm order alternates per
    // pair so neither arm is systematically first. The arms use separate
    // fixture dirs: the route requestKey ignores config, so a shared dir would
    // make the second run of each pair hit the debounce early-exit (no Route,
    // no shadow emission). The on arm lives in tmpDir (where
    // waitForDecisionsRows reads decisions.tsv); the off arm in a copy.
    const offDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-router-off-'));
    try {
      await fs.cp(path.join(tmpDir, '.claude'), path.join(offDir, '.claude'), { recursive: true });
      await writeDecisionConfig({ decisionPlane: { routeShadow: { enabled: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } });
      await fs.mkdir(path.join(offDir, '.ukit', 'storage'), { recursive: true });
      await fs.writeFile(
        path.join(offDir, '.ukit', 'storage', 'config.json'),
        JSON.stringify({ decisionPlane: { enabled: false } }),
        'utf8',
      );

      let routeRuns = 0;
      let routeRetries = 0;
      const timeArm = (arm, prompt) => {
        const started = Date.now();
        // The hook's own 3 s deadline exits 0 with no output; under suite load (~4-5) a single run can cross it
        // and print no Route line. This test measures the on/off latency delta, not deadline behaviour, so both
        // arms get the same generous deadline (symmetric, so the delta is unaffected).
        const deadline = { UKIT_HOOK_DEADLINE_MS: '20000' };
        const runArm = () => (arm === 'on'
          ? runHookSync({ cwd: tmpDir, input: { prompt }, env: { ...deadline, UKIT_DECISION_CLI_PATH: fakeCli } })
          : runHookSync({ cwd: offDir, input: { prompt }, env: deadline }));
        let output = runArm();
        let elapsed = Date.now() - started;
        // Under full-suite load a run has been observed to print nothing (5.0.13 verify, batch 2; 3/3 green in
        // isolation). An empty run commits no route state, so one bounded retry re-measures the same arm cleanly.
        if (!output.includes('[ukit-skill-router] Route:')) {
          routeRetries += 1;
          const retryStart = Date.now();
          output = runArm();
          elapsed = Date.now() - retryStart;
        }
        // A debounced / early-exit run prints no Route and must never be a sample.
        expect(output).toContain('[ukit-skill-router] Route:');
        routeRuns += 1;
        return elapsed;
      };
      const pairDeltas = [];
      for (let index = 0; index < corpus.length; index += 1) {
        const order = index % 2 === 0 ? ['off', 'on'] : ['on', 'off'];
        const timings = {};
        for (const arm of order) timings[arm] = timeArm(arm, corpus[index]);
        pairDeltas.push(timings.on - timings.off);
      }
      expect(routeRuns).toBe(corpus.length * 2);
      // The retry absorbs a rare load flake only; a systematic empty-output regression must still fail.
      expect(routeRetries).toBeLessThanOrEqual(2);

      // Progress-based wait: fail only when no new route-shadow batch lands for
      // 30 s (or after a 5 min hard cap), not when a loaded machine is merely
      // slow. One route emits many rows sharing one batch id, so count
      // distinct batches (= routes), not rows.
      const need = Math.ceil(corpus.length * 0.9);
      const countBatches = (r) => new Set(
        r.slice(1).map((l) => l.match(/batch=(route-shadow-\S+)/)?.[1]).filter(Boolean),
      ).size;
      let best = 0;
      let lastProgress = Date.now();
      const waitStarted = Date.now();
      while (Date.now() - waitStarted < 300_000 && Date.now() - lastProgress < 30_000) {
        const rows = await waitForDecisionsRows((r) => countBatches(r) > best, 2_000);
        if (rows) {
          best = countBatches(rows);
          lastProgress = Date.now();
          if (best >= need) break;
        }
      }
      console.log(`[route-corpus] batches=${best}/${corpus.length} routeRuns=${routeRuns} medianDelta=${[...pairDeltas].sort((a, b) => a - b)[Math.floor(pairDeltas.length / 2)]}ms`);
      expect(best).toBeGreaterThanOrEqual(need);

      const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
      expect(median(pairDeltas)).toBeLessThan(100);
    } finally {
      await fs.rm(offDir, { recursive: true, force: true });
    }
    // 200 synchronous hook runs dominate the wall time (~0.9 s each at load ~40
    // => ~190 s) before the receipt wait (30 s no-progress, 300 s hard cap). The
    // vitest timeout is not an assertion; keep it above the worst case so heavy
    // load ends in an assertion result, never a bare timeout.
  }, 600_000);

});
