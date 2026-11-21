import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildCompactThresholds as srcBuildCompactThresholds,
  buildCompactPressureState as srcBuildCompactPressureState,
  registerPromptPressure as srcRegisterPromptPressure,
  registerThresholdCompactPlan as srcRegisterThresholdCompactPlan,
} from '../../src/core/compact/threshold.js';
import {
  buildCompactThresholds as runtimeBuildCompactThresholds,
  buildCompactPressureState as runtimeBuildCompactPressureState,
  registerPromptPressure as runtimeRegisterPromptPressure,
  registerThresholdCompactPlan as runtimeRegisterThresholdCompactPlan,
} from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';

describe('compact runtime parity', () => {
  it('runtime mirror default thresholds match source', async () => {
    const srcResult = await srcBuildCompactThresholds({ projectRoot: '/nonexistent-ukit-parity-root' });
    const runtimeResult = await runtimeBuildCompactThresholds({ projectRoot: '/nonexistent-ukit-parity-root' });

    expect(runtimeResult.softThreshold).toBe(srcResult.softThreshold);
    expect(runtimeResult.hardThreshold).toBe(srcResult.hardThreshold);
    expect(runtimeResult.baselineTokens).toBe(srcResult.baselineTokens);

    // Verify the actual expected values. The mirror hardcodes its fallback (it runs standalone
    // inside an installed project); source reads the same number out of the shipped config, so
    // this pins the two together.
    expect(runtimeResult.softThreshold).toBe(100_000);
    expect(runtimeResult.hardThreshold).toBe(160_000);
    expect(runtimeResult.hardCapTokens).toBe(250_000);
  });

  it('honours a legacy hardCapTokens and never clamps the tiers to contextWindowTokens in both copies', async () => {
    const config = { projectRoot: '/nonexistent-ukit-parity-root', compact: { hardCapTokens: 500_000, contextWindowTokens: 250_000 } };
    expect((await runtimeBuildCompactThresholds(config)).hardCapTokens).toBe(500_000);
    expect((await srcBuildCompactThresholds(config)).hardCapTokens).toBe(500_000);
  });

  it('falls back to a safe hard cap for malformed operator config in both copies', async () => {
    for (const invalidHardCap of [-1, 0, null, 'not-a-number', 12.5, true, '1']) {
      const config = { projectRoot: '/nonexistent-ukit-parity-root', compact: { hardCapTokens: invalidHardCap } };
      expect((await runtimeBuildCompactThresholds(config)).hardCapTokens).toBe(250_000);
      expect((await srcBuildCompactThresholds(config)).hardCapTokens).toBe(250_000);
    }
  });

  it('runtime mirror accumulates session pressure like source', async () => {
    const config = { compact: { tokenThreshold: 600 } };
    const promptText = 'Implement feature in src/core/threshold.js and keep tests green always. '.repeat(6);

    // Feed same prompts to both source and runtime
    let srcState = await srcBuildCompactPressureState(null, config);
    let runtimeState = await runtimeBuildCompactPressureState(null, config);

    // Both start with zero sessionTokens
    expect(runtimeState.sessionTokens).toBe(srcState.sessionTokens);

    // Register a prompt on both
    srcState = await srcRegisterPromptPressure(srcState, { promptText }, config);
    runtimeState = await runtimeRegisterPromptPressure(runtimeState, { promptText }, config);

    // sessionTokens should accumulate the same way
    expect(runtimeState.sessionTokens).toBe(srcState.sessionTokens);
    expect(runtimeState.sessionTokens).toBeGreaterThan(0);

    // Register a second prompt on both
    srcState = await srcRegisterPromptPressure(srcState, { promptText }, config);
    runtimeState = await runtimeRegisterPromptPressure(runtimeState, { promptText }, config);

    // sessionTokens should keep accumulating identically
    expect(runtimeState.sessionTokens).toBe(srcState.sessionTokens);

    // Phase transitions should match
    expect(runtimeState.phase).toBe(srcState.phase);
  });

  it('runtime mirror sessionTokens decays on hard compact plan like source', async () => {
    const config = { compact: { tokenThreshold: 600 } };
    const promptText = 'Implement feature in src/core/threshold.js and keep tests green always always. '.repeat(8);

    let srcState = await srcBuildCompactPressureState(null, config);
    let runtimeState = await runtimeBuildCompactPressureState(null, config);

    // Accumulate enough pressure to reach hard phase
    for (let i = 0; i < 10; i++) {
      srcState = await srcRegisterPromptPressure(srcState, { promptText }, config);
      runtimeState = await runtimeRegisterPromptPressure(runtimeState, { promptText }, config);
    }

    const srcSessionBefore = srcState.sessionTokens;
    const runtimeSessionBefore = runtimeState.sessionTokens;
    expect(runtimeSessionBefore).toBe(srcSessionBefore);

    // Register a hard compact plan on both
    const hardPlan = {
      active: true,
      phase: 'hard',
      estimatedTotalTokens: srcState.estimatedTotalTokens,
      lines: ['- Threshold compact: hard'],
      layers: [],
      tokensBefore: 100,
      tokensAfter: 60,
      savedTokens: 40,
    };

    srcState = await srcRegisterThresholdCompactPlan(srcState, hardPlan, config);
    runtimeState = await runtimeRegisterThresholdCompactPlan(runtimeState, hardPlan, config);

    // sessionTokens should decay identically (reset to recent-window tokens)
    expect(runtimeState.sessionTokens).toBe(srcState.sessionTokens);
  });

  it('runtime mirror surfaced sessionTokens in buildCompactPressureState return value', async () => {
    const config = { compact: { tokenThreshold: 30_000 } };
    const rawState = {
      sessionTokens: 12345,
      recentPrompts: [],
      recentOutputs: [],
    };

    const srcResult = await srcBuildCompactPressureState(rawState, config);
    const runtimeResult = await runtimeBuildCompactPressureState(rawState, config);

    // sessionTokens must be present in both return values
    expect(typeof runtimeResult.sessionTokens).toBe('number');
    expect(runtimeResult.sessionTokens).toBe(srcResult.sessionTokens);
    expect(runtimeResult.sessionTokens).toBe(12345);
  });

  it('clamped thresholds and stale-record handling agree across src and runtime (C92-H-01/H-02)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c92-parity-'));
    try {
      vi.stubEnv('UKIT_CONTEXT_WINDOW_TOKENS', '');
      const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
      await fs.mkdir(cacheDir, { recursive: true });
      await fs.writeFile(
        path.join(cacheDir, 'context-capacity.json'),
        JSON.stringify({ model: 'claude-sonnet-4-5-20250929' }),
        'utf8',
      );

      const shipped = { projectRoot: tmpDir, compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 } };
      const srcThresholds = await srcBuildCompactThresholds(shipped);
      const runtimeThresholds = await runtimeBuildCompactThresholds(shipped);
      expect(runtimeThresholds).toMatchObject({
        softThreshold: srcThresholds.softThreshold,
        hardThreshold: srcThresholds.hardThreshold,
        hardCapTokens: srcThresholds.hardCapTokens,
      });
      expect(srcThresholds.softThreshold).toBeLessThan(srcThresholds.hardCapTokens);
      expect(srcThresholds.hardThreshold).toBeLessThanOrEqual(srcThresholds.hardCapTokens);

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
      const noExplicit = {
        projectRoot: tmpDir,
        sessionId: 'sess-1',
        compact: { hardCapTokens: 500_000 },
      };
      const srcState = await srcBuildCompactPressureState(stale, noExplicit);
      const runtimeState = await runtimeBuildCompactPressureState(stale, noExplicit);
      expect(runtimeState.softThreshold).toBe(srcState.softThreshold);
      expect(runtimeState.hardThreshold).toBe(srcState.hardThreshold);
      expect(runtimeState.phase).toBe(srcState.phase);
      expect(srcState.softThreshold).toBe(150_000);
    } finally {
      vi.unstubAllEnvs();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

});
