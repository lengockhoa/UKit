// TASK-C89-005 (SO-005, SPEC §6 FR-04 / §11): typed delegation advice — the
// deterministic `deriveDelegationRecommendation` stays the single route owner;
// when `subagentOrchestrator.roleAdvice.stage` != 'off' the route additionally
// carries a typed shadow receipt under routeSummary.delegationAdvice:
//   {delegate, role, contextMode, confidence, reasonCodes, policyVersion,
//    enforcement, stage}
// The optional unic-decision consult is owner-bounded (role shortlist only),
// suggest-only, and every failure (auth reject, timeout, off-shortlist answer)
// degrades to a typed outcome on advice.model — never silent, never mutating
// the deterministic fields. Stage 'off' keeps the route byte-identical.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { deriveTaskRoute } from '../../src/index/taskRouting.js';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

const ROLE_ADVICE_ON = { subagentOrchestrator: { roleAdvice: { stage: 'shadow' } } };
const ROLE_ADVICE_OFF = { subagentOrchestrator: { roleAdvice: { stage: 'off' } } };
// Delegation lane without any skill/index dependency: the plan/batch signal
// resolves to 'subagent-driven-development' on a non-trivial route. (Prompts
// must avoid 'review' vocabulary — a review-release lane maps to the
// 'reviewer' role per SPEC §6.)
const DELEGATE_PROMPT = 'execute this implementation plan in controlled batches';

let workRoot;

async function writeProjectFile(relativePath, contents) {
  const absolutePath = path.join(workRoot, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function writeRoleAdviceConfig(stage) {
  await writeProjectFile(
    '.ukit/storage/config.json',
    JSON.stringify({ subagentOrchestrator: { roleAdvice: { stage } } }),
  );
}

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-role-advice-'));
  await fs.mkdir(path.join(workRoot, '.claude', 'skills'), { recursive: true });
  await writeProjectFile('src/app.js', 'export function app() { return true; }\n');
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

describe('deriveTypedDelegationAdvice via deriveTaskRoute (stage gated)', () => {
  it('emits no delegationAdvice while subagentOrchestrator.roleAdvice.stage is off', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_OFF,
    });

    expect(route.routeSummary.delegationAdvice).toBeUndefined();
    // The pre-existing owner surface is untouched.
    expect(route.routeSummary.delegateHint).toBe('subagent-driven-development');
    expect(route.routeSummary.line).toContain('delegate=subagent-driven-development');
  });

  it('keeps the route identical except for the additive advice field when shadow is on', async () => {
    const [off, shadow] = await Promise.all([
      deriveTaskRoute({
        rootDir: workRoot,
        promptText: DELEGATE_PROMPT,
        runtimeConfig: ROLE_ADVICE_OFF,
      }),
      deriveTaskRoute({
        rootDir: workRoot,
        promptText: DELEGATE_PROMPT,
        runtimeConfig: ROLE_ADVICE_ON,
      }),
    ]);

    expect(shadow.routeSummary.delegationAdvice).toMatchObject({
      delegate: true,
      role: 'reasoner',
      contextMode: 'curated',
      enforcement: 'advisory',
    });
    expect(shadow.routeSummary.delegationAdvice.policyVersion).toEqual(expect.any(String));
    expect(shadow.routeSummary.delegationAdvice.reasonCodes).toEqual(
      expect.arrayContaining(['planned-batch-execution']),
    );
    expect(shadow.routeSummary.delegationAdvice.confidence).toBeGreaterThan(0);
    // Shadow parity: nothing about the existing route moved.
    const { delegationAdvice, ...shadowRest } = shadow.routeSummary;
    expect(shadowRest).toEqual(off.routeSummary);
    expect(shadow.routeSummary.delegateHint).toBe('subagent-driven-development');
  });

  it('trivial task with an explicit target stays local — deterministic fast path', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: 'fix the label typo on the save button',
      targetFile: 'src/app.js',
      runtimeConfig: ROLE_ADVICE_ON,
    });

    expect(route.routingContext.taskType).toBe('trivial');
    expect(route.routeSummary.delegationAdvice).toMatchObject({
      delegate: false,
      role: null,
      contextMode: null,
      enforcement: 'advisory',
    });
    expect(route.routeSummary.delegationAdvice.reasonCodes).toContain('trivial-fast-path');
    // No consult for a local route — an ask seam would never fire.
    const route2 = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: 'fix the label typo on the save button',
      targetFile: 'src/app.js',
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        ask: async () => {
          throw new Error('must not be consulted for a local route');
        },
      },
    });
    expect(route2.routeSummary.delegationAdvice.delegate).toBe(false);
    expect(route2.routeSummary.delegationAdvice.model).toBeUndefined();
  });
});

describe('owner-bounded unic-decision consult (suggest-only)', () => {
  it('auth reject / timeout degrades to a typed unavailable receipt — never silent, route unchanged', async () => {
    const receipts = [];
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        ask: async () => {
          throw new Error('HTTP 401 unauthorized');
        },
        appendReceipt: (receipt) => receipts.push(receipt),
      },
    });

    const advice = route.routeSummary.delegationAdvice;
    expect(advice.delegate).toBe(true);
    expect(advice.role).toBe('reasoner');
    expect(advice.model).toMatchObject({
      status: 'unavailable',
      suggestedRole: null,
    });
    expect(advice.model.fallbackCode).toEqual(expect.any(String));
    expect(route.routeSummary.delegateHint).toBe('subagent-driven-development');
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      boundary: 'role-advice',
      outcomeClass: 'unavailable',
      decisionKeys: ['route.delegation-role.v1'],
    });
  });

  it('an off-shortlist answer is recorded but never moves the deterministic role', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        ask: async () => ({
          status: 'accepted',
          answers: [
            {
              decisionKey: 'route.delegation-role.v1',
              validationStatus: 'valid',
              value: 'reviewer',
            },
          ],
        }),
      },
    });

    const advice = route.routeSummary.delegationAdvice;
    expect(advice.role).toBe('reasoner');
    expect(advice.model?.status).toBe('accepted');
    expect(advice.model?.suggestedRole).toBeNull();
    expect(advice.model?.fallbackCode).toBe('off-shortlist');
  });

  it('an in-shortlist suggestion records agreement without rewriting the deterministic fields', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        ask: async ({ batch }) => {
          expect(batch.questions).toHaveLength(1);
          expect(batch.questions[0].decisionKey).toBe('route.delegation-role.v1');
          expect(batch.questions[0].candidates).toEqual(['reasoner']);
          return {
            status: 'accepted',
            answers: [
              {
                decisionKey: 'route.delegation-role.v1',
                validationStatus: 'valid',
                value: 'reasoner',
              },
            ],
          };
        },
      },
    });

    const advice = route.routeSummary.delegationAdvice;
    expect(advice.role).toBe('reasoner');
    expect(advice.model).toMatchObject({
      status: 'accepted',
      suggestedRole: 'reasoner',
      agreement: 'agree',
    });
  });
});

describe('risk floor and main override', () => {
  it('high-risk route: the floor wins — a delegating suggestion can never mint delegation on a local route', async () => {
    await writeProjectFile('migrations/0042.sql', 'ALTER TABLE sessions ADD COLUMN c timestamptz;\n');
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: 'drop the sessions table',
      targetFile: 'migrations/0042.sql',
      runtimeConfig: {
        ...ROLE_ADVICE_ON,
        routing: { escalation: { stage: 'shadow' } },
      },
      roleAdviceDecision: {
        ask: async () => ({
          status: 'accepted',
          answers: [
            {
              decisionKey: 'route.delegation-role.v1',
              validationStatus: 'valid',
              value: 'reasoner',
            },
          ],
        }),
      },
    });

    expect(route.routeSummary.riskFloor?.floor).toBe('high-risk');
    const advice = route.routeSummary.delegationAdvice;
    // The deterministic owner recommended no delegation — the model answer is
    // never even consulted and can never flip delegate to true.
    expect(advice.delegate).toBe(false);
    expect(advice.model).toBeUndefined();
    expect(advice.enforcement).toBe('advisory');
  });

  it('records a main-agent override verbatim with its reason (enum-bounded, accepted later)', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        ask: async () => ({ status: 'unavailable', fallbackCode: 'timeout', answers: [] }),
        override: { role: 'reviewer', reason: 'human reviewer required before merge' },
      },
    });

    const advice = route.routeSummary.delegationAdvice;
    expect(advice.override).toEqual({ role: 'reviewer', reason: 'human reviewer required before merge' });
    // Deterministic fields stay authoritative; the override is recorded, not applied.
    expect(advice.role).toBe('reasoner');
  });

  it('ignores a malformed or out-of-enum override instead of storing it', async () => {
    const route = await deriveTaskRoute({
      rootDir: workRoot,
      promptText: DELEGATE_PROMPT,
      runtimeConfig: ROLE_ADVICE_ON,
      roleAdviceDecision: {
        override: { role: 'super-admin', reason: 'not a role' },
      },
    });

    expect(route.routeSummary.delegationAdvice.override).toBeUndefined();
  });
});

describe('route-task.mjs twin parity', () => {
  it('emits the identical typed advice on the mirror surface', async () => {
    await writeRoleAdviceConfig('shadow');
    const { routeTask } = await loadRouteTaskModule();

    const [canonical, mirror] = await Promise.all([
      deriveTaskRoute({
        rootDir: workRoot,
        promptText: DELEGATE_PROMPT,
        runtimeConfig: ROLE_ADVICE_ON,
      }),
      routeTask(
        {
          rootDir: workRoot,
          promptText: DELEGATE_PROMPT,
          adapter: 'claude',
          commandNamespace: '.claude',
        },
        { deadlineMs: 20_000 },
      ),
    ]);

    expect(mirror.routeSummary.delegationAdvice).toMatchObject({
      delegate: true,
      role: 'reasoner',
      contextMode: 'curated',
      enforcement: 'advisory',
      stage: 'shadow',
      hint: 'subagent-driven-development',
    });
    expect(mirror.routeSummary.delegationAdvice.policyVersion)
      .toBe(canonical.routeSummary.delegationAdvice.policyVersion);
    expect(mirror.routeSummary.delegateHint).toBe(canonical.routeSummary.delegateHint);
  });

  it('mirror stage-off route carries no delegationAdvice (byte-identical)', async () => {
    await writeRoleAdviceConfig('off');
    const { routeTask } = await loadRouteTaskModule();

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: DELEGATE_PROMPT,
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );

    expect(result.routeSummary.delegationAdvice).toBeUndefined();
    expect(result.routeSummary.delegateHint).toBe('subagent-driven-development');
  });

  it('mirror consult seam degrades identically and emits the typed receipt row', async () => {
    await writeRoleAdviceConfig('shadow');
    const { routeTask } = await loadRouteTaskModule();
    const receipts = [];

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: DELEGATE_PROMPT,
        adapter: 'claude',
        commandNamespace: '.claude',
        roleAdviceDecision: {
          ask: async () => ({ status: 'unavailable', fallbackCode: 'adapter-spawn-failed', answers: [] }),
          appendReceipt: (receipt) => receipts.push(receipt),
        },
      },
      { deadlineMs: 20_000 },
    );

    const advice = result.routeSummary.delegationAdvice;
    expect(advice.delegate).toBe(true);
    expect(advice.role).toBe('reasoner');
    expect(advice.model).toMatchObject({
      status: 'unavailable',
      fallbackCode: 'adapter-spawn-failed',
    });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      boundary: 'role-advice',
      outcomeClass: 'unavailable',
      kind: 'fallback',
      decisionKeys: ['route.delegation-role.v1'],
    });
  });
});
