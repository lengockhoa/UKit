import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compactContextBlock } from '../../src/core/compact/index.js';
import { estimateTokenCount } from '../../src/core/token/index.js';
import {
  buildCompactPressureState,
  buildCompactThresholds,
  buildThresholdCompactPlan,
  registerOutputPressure,
  registerPromptPressure,
  registerThresholdCompactPlan,
  resolveCompactPhase,
  resolveThresholdCompactBudget,
  updateCompactPressureFromPrompt,
} from '../../src/core/compact/threshold.js';

describe('compact threshold planning', () => {
  it('bounds forced anchors when compact context anchor lines are too large', async () => {
    const longAnchor = `Important anchor ${'detail '.repeat(160)}`;
    const result = compactContextBlock([
      'Small useful line',
      `Second anchor ${'context '.repeat(160)}`,
    ], {
      maxTokens: 40,
      maxLines: 5,
      anchorLines: [longAnchor],
      maxAnchors: 1,
    });

    expect(estimateTokenCount(result.text)).toBeLessThanOrEqual(80);
    expect(result.text).toContain('Important anchor');
  });

  it('derives a soft threshold and a 60% higher hard threshold', async () => {
    // No projectRoot would read this repo's ambient context-capacity.json and
    // clamp the pair under the negotiated 100k cap — pin an isolated root so
    // the shipped-tuning path is deterministic (same pattern as the shipped
    // fallback case below).
    expect(await buildCompactThresholds({
      projectRoot: '/nonexistent-ukit-test-root',
      compact: {
        tokenThreshold: 100_000,
      },
    })).toMatchObject({
      softThreshold: 100_000,
      hardThreshold: 160_000,
    });
  });

  it('tracks prompt and output pressure and escalates from soft to hard compact phases', async () => {
    let state = await buildCompactPressureState(null, {
      compact: {
        tokenThreshold: 600,
      },
    });

    state = await registerPromptPressure(state, {
      promptText: 'Implement authentication flow in src/auth/login.js and keep quality-first routing intact. '.repeat(24),
      routingContext: {
        taskType: 'non-trivial',
        targetFile: 'src/auth/login.js',
        lastExplicitUserPromptText: 'Implement authentication flow in src/auth/login.js',
      },
    });

    expect(state.phase).toBe('soft');
    expect(state.taskMode).toBe('coding');
    expect(state.recentPrompts[0]?.summary).toContain('src/auth/login.js');

    state = await registerOutputPressure(state, {
      command: 'npx vitest run tests/auth/login.test.js',
      profile: 'test-runner',
      summary: [
        '- Recent command: npx vitest run tests/auth/login.test.js (exit 1)',
        '- FAIL tests/auth/login.test.js > login flow > should reject invalid token',
        '- Error: invalid token',
        '- at src/auth/login.js:41:13',
      ].join('\n'),
      tokensBefore: 400,
      tokensAfter: 96,
      savedTokens: 304,
      exitCode: 1,
    });

    expect(state.phase).toBe('hard');
    expect(state.recentOutputs[0]?.summary).toContain('invalid token');
    expect(state.estimatedTotalTokens).toBeGreaterThanOrEqual(720);
  });

  it('builds a layered threshold compact plan that preserves critical anchors and flags ask-before-drop', async () => {
    const state = await buildCompactPressureState({
      estimatedTotalTokens: 760,
      taskMode: 'coding',
      recentPrompts: [
        {
          kind: 'prompt',
          timestamp: Date.now(),
          tokens: 340,
          summary: 'Implement authentication flow in src/auth/login.js and keep refresh token follow-up intact.',
        },
        {
          kind: 'prompt',
          timestamp: Date.now() - 1_000,
          tokens: 280,
          summary: 'Review duplicate auth context, keep decisions and rules, skip repeated chatter.',
        },
      ],
      recentOutputs: [
        {
          kind: 'output',
          timestamp: Date.now(),
          command: 'npx vitest run tests/auth/login.test.js',
          profile: 'test-runner',
          tokensBefore: 240,
          tokensAfter: 96,
          savedTokens: 144,
          summary: [
            '- Recent command: npx vitest run tests/auth/login.test.js (exit 1)',
            '- FAIL tests/auth/login.test.js > login flow > should reject invalid token',
            '- Error: invalid token',
            '- at src/auth/login.js:41:13',
          ].join('\n'),
        },
      ],
    }, {
      compact: {
        tokenThreshold: 400,
        askBeforeDrop: true,
      },
    });

    const plan = await buildThresholdCompactPlan({
      state,
      config: {
        compact: {
          tokenThreshold: 400,
          askBeforeDrop: true,
        },
      },
      routeState: {
        routingContext: {
          taskType: 'non-trivial',
          targetFile: 'src/auth/login.js',
          lastExplicitUserPromptText: 'Implement authentication flow in src/auth/login.js',
        },
        routeSummary: {
          line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
        },
        previousContext: {
          line: '[project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow',
        },
      },
      dynamicLines: [
        '- Recent routed lane: task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
        '- Previous context: [project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow',
        '- Recent command output: npx vitest run tests/auth/login.test.js | invalid token | src/auth/login.js:41:13',
        '- Debug noise: progress resolved 214 reused 0 downloaded 126',
      ],
      staticLines: [
        '- Current lane: non-trivial => read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.',
        '- WORKLOG: read only for continuation/debugging.',
      ],
      maxTokens: 240,
    });

    const text = plan.lines.join('\n');

    expect(plan.phase).toBe('hard');
    expect(text).toContain('Threshold compact');
    expect(text).toContain('Recent routed lane');
    expect(text).toContain('Previous context');
    expect(text).toContain('Recent command output');
    expect(text).toContain('Memory bridge');
    expect(text).toContain('Ask-before-drop');
    expect(text).toContain('decision=Use PostgreSQL');
    expect(text).toContain('rule=quality first');
    expect(text).toContain('task=Implement authentication flow');
    expect(text).not.toContain('Memory bridge: [project] Demo Project');
    expect(text).not.toContain('Memory bridge: [project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow');
    expect(text).not.toContain('progress resolved 214');
  });

  it('uses hysteresis so pressure phases do not flap immediately when token pressure dips slightly', async () => {
    const hardState = await buildCompactPressureState({
      softThreshold: 600,
      hardThreshold: 720,
      estimatedTotalTokens: 700,
      phase: 'hard',
      taskMode: 'coding',
      recentPrompts: [
        {
          kind: 'prompt',
          timestamp: Date.now(),
          tokens: 320,
          summary: 'Implement auth flow in src/auth/login.js',
        },
      ],
    });
    const softenedState = await buildCompactPressureState({
      softThreshold: 600,
      hardThreshold: 720,
      estimatedTotalTokens: 650,
      phase: 'hard',
      taskMode: 'coding',
      recentPrompts: [
        {
          kind: 'prompt',
          timestamp: Date.now(),
          tokens: 320,
          summary: 'Implement auth flow in src/auth/login.js',
        },
      ],
    });
    const stickySoftState = await buildCompactPressureState({
      softThreshold: 600,
      hardThreshold: 720,
      estimatedTotalTokens: 560,
      phase: 'soft',
      taskMode: 'coding',
    });
    const releasedState = await buildCompactPressureState({
      softThreshold: 600,
      hardThreshold: 720,
      estimatedTotalTokens: 300,
      phase: 'soft',
      taskMode: 'coding',
    });

    expect(hardState.phase).toBe('hard');
    expect(softenedState.phase).toBe('soft');
    expect(stickySoftState.phase).toBe('soft');
    expect(releasedState.phase).toBe('monitor');
  });

  it('applies cooldown so repeated threshold plans do not over-count compact hits', async () => {
    const now = Date.now();
    const state = await buildCompactPressureState({
      softThreshold: 600,
      hardThreshold: 720,
      estimatedTotalTokens: 760,
      phase: 'hard',
      taskMode: 'coding',
      cooldownUntil: now + 60_000,
      latestPlan: {
        phase: 'hard',
        updatedAt: now - 10_000,
        estimatedTotalTokens: 748,
        fingerprint: 'prev-plan',
        tokensBefore: 200,
        tokensAfter: 120,
        savedTokens: 80,
        summary: [
          '- Threshold compact: hard',
          '- Memory bridge: keep auth decision',
        ].join('\n'),
      },
      stats: {
        thresholdHits: 1,
        softHits: 0,
        hardHits: 1,
      },
    });

    const repeated = await registerThresholdCompactPlan(state, {
      active: true,
      phase: 'hard',
      estimatedTotalTokens: 756,
      lines: [
        '- Threshold compact: hard',
        '- Memory bridge: keep auth decision',
      ],
      layers: [],
      tokensBefore: 200,
      tokensAfter: 120,
      savedTokens: 80,
    });

    const escalated = await registerThresholdCompactPlan(repeated, {
      active: true,
      phase: 'hard',
      estimatedTotalTokens: 860,
      lines: [
        '- Threshold compact: hard',
        '- Memory bridge: keep auth decision',
        '- Layer 2 summary: refresh token follow-up',
      ],
      layers: ['- Layer 2 summary: refresh token follow-up'],
      tokensBefore: 240,
      tokensAfter: 118,
      savedTokens: 122,
    });

    expect(repeated.stats.thresholdHits).toBe(1);
    expect(repeated.stats.hardHits).toBe(1);
    expect(repeated.latestPlan?.reusedCooldown).toBe(true);

    expect(escalated.stats.thresholdHits).toBe(2);
    expect(escalated.stats.hardHits).toBe(2);
    expect(escalated.cooldownUntil).toBeGreaterThan(now);
  });

  it('tightens compaction budgets more aggressively in hard phase than soft phase', async () => {
    const softBudget = resolveThresholdCompactBudget({
      phase: 'soft',
      maxTokens: 300,
      maxLines: 12,
    });
    const hardBudget = resolveThresholdCompactBudget({
      phase: 'hard',
      maxTokens: 300,
      maxLines: 12,
    });

    expect(softBudget.maxTokens).toBeLessThan(300);
    expect(hardBudget.maxTokens).toBeLessThan(softBudget.maxTokens);
    expect(hardBudget.maxLines).toBeLessThan(softBudget.maxLines);
  });

  it('buildCompactThresholds falls back to the shipped soft threshold', async () => {
    const thresholds = await buildCompactThresholds({ projectRoot: '/nonexistent-ukit-test-root' });
    expect(thresholds.softThreshold).toBe(150_000);
    expect(thresholds.hardThreshold).toBe(240_000);
  });

  it('cumulative pressure escalates monitor to soft over many small prompts', async () => {
    // Use a low threshold to verify cumulative sessionTokens drives phase escalation
    const threshold = 1_000;
    let state = await buildCompactPressureState(null, {
      compact: { tokenThreshold: threshold },
    });

    // Each prompt adds ~20 tokens; after 45 prompts sessionTokens > threshold, phase reaches soft
    for (let i = 0; i < 45; i++) {
      state = await registerPromptPressure(state, {
        promptText: `Small feature task ${i}: update handler src/api/handler${i}.js minor change fix bug`,
        routingContext: {
          taskType: 'trivial',
          targetFile: `src/api/handler${i}.js`,
        },
      }, { compact: { tokenThreshold: threshold } });
    }

    expect(state.phase).toBe('soft');
    expect(state.sessionTokens).toBeGreaterThan(0);
  });

  it('accumulated small session yields active compact plan', async () => {
    const threshold = 1_000;
    let state = await buildCompactPressureState(null, {
      compact: { tokenThreshold: threshold },
    });

    for (let i = 0; i < 50; i++) {
      state = await registerPromptPressure(state, {
        promptText: `Feature ${i}: implement login handler src/auth/login${i}.js with token validation fix`,
        routingContext: {
          taskType: 'trivial',
          targetFile: `src/auth/login${i}.js`,
        },
      }, { compact: { tokenThreshold: threshold } });
    }

    const plan = await buildThresholdCompactPlan({
      state,
      config: { compact: { tokenThreshold: threshold } },
      maxTokens: 280,
    });

    expect(plan.active).toBe(true);
  });

  it('sessionTokens decays after hard compact plan registers', async () => {
    const threshold = 1_000;
    let state = await buildCompactPressureState(null, {
      compact: { tokenThreshold: threshold },
    });

    for (let i = 0; i < 50; i++) {
      state = await registerPromptPressure(state, {
        promptText: `Feature ${i}: implement endpoint src/api/route${i}.js with middleware handler`,
        routingContext: {
          taskType: 'trivial',
          targetFile: `src/api/route${i}.js`,
        },
      }, { compact: { tokenThreshold: threshold } });
    }

    const sessionTokensBefore = state.sessionTokens ?? 0;

    // Force hard phase by escalating tokens
    state = await buildCompactPressureState({
      ...state,
      estimatedTotalTokens: state.hardThreshold + 1000,
      phase: 'hard',
    }, { compact: { tokenThreshold: threshold } });

    const afterRegister = await registerThresholdCompactPlan(state, {
      active: true,
      phase: 'hard',
      estimatedTotalTokens: state.estimatedTotalTokens,
      lines: ['- Threshold compact: hard', '- Memory bridge: keep auth decision'],
      layers: [],
      tokensBefore: 200,
      tokensAfter: 80,
      savedTokens: 120,
    }, { compact: { tokenThreshold: threshold } });

    expect(afterRegister.sessionTokens).toBeLessThan(sessionTokensBefore);
  });

  it('explicit config tokenThreshold overrides new default', async () => {
    const thresholds = await buildCompactThresholds({ compact: { tokenThreshold: 600 } });
    expect(thresholds.softThreshold).toBe(600);
  });
});

// ── C92-H-01 / C92-H-02 — negotiated-cap clamps ─────────────────────────────
// Every default install ships compact.tokenThreshold:150000 + hardCapTokens:500000 and
// context-capacity negotiates a ~100k cap for a verified 200k model. Before the fix both
// advisory thresholds sat ABOVE the cap, so the advisory never fired.
describe('compact thresholds under negotiated capacity (C92-H-01/H-02)', () => {
  let tmpDir;

  async function seedCapacityRecord(model = 'claude-sonnet-4-5-20250929') {
    const recordPath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'context-capacity.json');
    await fs.mkdir(path.dirname(recordPath), { recursive: true });
    await fs.writeFile(recordPath, JSON.stringify({ model }), 'utf8');
  }

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c92-threshold-'));
    vi.stubEnv('UKIT_CONTEXT_WINDOW_TOKENS', '');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('keeps shipped thresholds when nothing was negotiated', async () => {
    const thresholds = await buildCompactThresholds({
      projectRoot: tmpDir,
      compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 },
    });
    expect(thresholds.softThreshold).toBe(150_000);
    expect(thresholds.hardThreshold).toBe(240_000);
    expect(thresholds.hardCapTokens).toBe(500_000);
  });

  it('clamps an explicit tokenThreshold under the negotiated cap (C92-H-01)', async () => {
    await seedCapacityRecord();
    const thresholds = await buildCompactThresholds({
      projectRoot: tmpDir,
      compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 },
    });
    expect(thresholds.hardCapTokens).toBe(100_000);
    expect(thresholds.softThreshold).toBeLessThan(thresholds.hardCapTokens);
    expect(thresholds.hardThreshold).toBeLessThanOrEqual(thresholds.hardCapTokens);
    expect(await resolveCompactPhase(100_000, thresholds)).not.toBe('monitor');
  });

  it('escalates at the negotiated cap boundary, never past it', async () => {
    await seedCapacityRecord();
    const config = { projectRoot: tmpDir, compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 } };
    const thresholds = await buildCompactThresholds(config);
    expect(await resolveCompactPhase(thresholds.hardCapTokens, thresholds)).toBe('hard');
    const below = await resolveCompactPhase(thresholds.hardCapTokens - 1, thresholds);
    expect(below).not.toBe('hard');
  });

  it('ignores a stale pressure record that pins thresholds above the cap (C92-H-02)', async () => {
    await seedCapacityRecord();
    const config = {
      projectRoot: tmpDir,
      sessionId: 'sess-1',
      compact: { hardCapTokens: 500_000 },
    };
    const stale = {
      v: 2,
      sessions: {
        'sess-1': {
          softThreshold: 150_000,
          hardThreshold: 240_000,
          estimatedTotalTokens: 117_000,
          updatedAt: Date.now(),
        },
      },
    };

    const state = await buildCompactPressureState(stale, config);
    // Derived from the negotiated 100k cap, not the stale 150k/240k pair.
    expect(state.softThreshold).toBeLessThanOrEqual(30_000);
    expect(state.hardThreshold).toBeLessThanOrEqual(100_000);
    expect(state.phase).toBe('hard');

    const fresh = await buildCompactPressureState({
      v: 2,
      sessions: { 'sess-1': { estimatedTotalTokens: 117_000, updatedAt: Date.now() } },
    }, config);
    expect(state.softThreshold).toBe(fresh.softThreshold);
    expect(state.hardThreshold).toBe(fresh.hardThreshold);
    expect(state.phase).toBe(fresh.phase);
  });

  it('self-heals the persisted record so a second pass agrees with the first', async () => {
    await seedCapacityRecord();
    const config = {
      projectRoot: tmpDir,
      sessionId: 'sess-1',
      compact: { hardCapTokens: 500_000 },
    };
    const pressurePath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json');
    await fs.mkdir(path.dirname(pressurePath), { recursive: true });
    await fs.writeFile(pressurePath, JSON.stringify({
      v: 2,
      sessions: {
        'sess-1': {
          softThreshold: 150_000,
          hardThreshold: 240_000,
          sessionTokens: 117_000,
          updatedAt: 1,
        },
      },
    }), 'utf8');

    await updateCompactPressureFromPrompt(tmpDir, { promptText: 'continue the task', sessionId: 'sess-1' }, config);

    const onDisk = JSON.parse(await fs.readFile(pressurePath, 'utf8'));
    const healed = onDisk.sessions['sess-1'];
    expect(healed.softThreshold).toBeLessThanOrEqual(30_000);
    expect(healed.hardThreshold).toBeLessThanOrEqual(100_000);

    const secondPass = await buildCompactPressureState(onDisk, config);
    expect(secondPass.softThreshold).toBe(healed.softThreshold);
    expect(secondPass.hardThreshold).toBe(healed.hardThreshold);
  });
});
