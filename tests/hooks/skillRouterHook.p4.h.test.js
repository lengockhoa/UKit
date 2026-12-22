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

describe('skill-router hook (4/6)', () => {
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


  it('a standing bug policy parks the in-flight contract, mints no bug-fix floor, and "continue" restores it', async () => {
    await createSkill('debugging-toolkit');
    const P1 = 'LUÔN NHỚ. Có bug là phải fix ngay lập tức. Fix trên ukit không phải chỉ để pass thôi đâu. Ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác. NO BUG luôn là tiêu chí của tôi';
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const read = async () => JSON.parse(await fs.readFile(statePath, 'utf8'));
    runHookSync({ cwd: tmpDir, input: { prompt: 'Fix this writeFileAtomic EACCES bug in src/core/fileOps.js', session_id: 'pol' } });
    const task = await read();
    expect(task.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    runHookSync({ cwd: tmpDir, input: { prompt: P1, session_id: 'pol' } });
    const policy = await read();
    expect(policy.routeSummary?.playbookId ?? null).toBeNull();
    expect(policy.routeSummary?.executionContract?.completionEvidence ?? []).toEqual([]);
    expect(policy.suspendedContract.taskInstanceId).toBe(task.taskInstanceId);
    runHookSync({ cwd: tmpDir, input: { prompt: 'continue', session_id: 'pol' } });
    const resumed = await read();
    expect(resumed.taskInstanceId).toBe(task.taskInstanceId);
    expect(resumed.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });

  it('policy plus a plain-noun order (A) keeps full evidence duties through the real hook', async () => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt: 'Luôn nhớ: có bug là phải fix, fix cái login đi', session_id: 'orderA' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });

  it.each([
    'Luôn nhớ có bug là phải fix ngay. UKit có bug.',
    'Luôn nhớ: gặp lỗi là phải sửa ngay. Tôi gặp lỗi.',
    'luon nho co loi thi sua, gio co loi',
    'always remember: any bug must be fixed immediately. fix it now',
    'always remember: any bug must be fixed. fix them now',
  ])('policy plus existential/imperative order keeps evidence duties and parks nothing: %s', async (prompt) => {
    await createSkill('debugging-toolkit');
    runHookSync({ cwd: tmpDir, input: { prompt, session_id: 'orderF' } });
    const state = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(state.suspendedContract ?? null).toBeNull();
  });

});
