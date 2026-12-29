import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(__dirname, '../../template_project/ukit/storage/config.json');
const ACTIVE_PATH = path.resolve(__dirname, '../../.ukit/storage/config.json');

describe('compact tier defaults are 150k / 180k / 210k / 240k', () => {
  it('runtimeConfig default compact.tokenThreshold matches the shipped template', async () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.compact).toMatchObject({
      bestTokens: 150_000, okTokens: 180_000, mandatoryTokens: 210_000, stopTokens: 240_000,
    });
  });

  it('user-provided compact.tokenThreshold overrides default', async () => {
    const userValue = 50_000;
    const config = buildDefaultRuntimeConfig({ compact: { tokenThreshold: userValue } });

    expect(config.compact.tokenThreshold).toBe(userValue);
  });

  it('template config json parses and carries the same tiers', async () => {
    const raw = readFileSync(TEMPLATE_PATH, 'utf8');
    const templateConfig = JSON.parse(raw);

    expect(templateConfig.compact).toMatchObject({
      bestTokens: 150_000, okTokens: 180_000, mandatoryTokens: 210_000, stopTokens: 240_000,
    });
  });

  // The advisory soft threshold and the absolute cap are deliberately decoupled
  // (buildCompactThresholds never derives one from the other), so a raise to either must
  // still leave the cap strictly above the derived hard phase.
  it('the derived hard phase stays below the absolute cap', async () => {
    const template = JSON.parse(readFileSync(TEMPLATE_PATH, 'utf8'));
    // The hard phase is anchored at the mandatory tier (compact-threshold.mjs): best * 1.6 would reach the 240k cap.
    const derivedHardPhase = Math.min(template.compact.mandatoryTokens, Math.round(template.compact.bestTokens * 1.6));

    expect(derivedHardPhase).toBeLessThan(template.compact.stopTokens);
  });
});

describe('omp compact target — two-copy sync (TASK-007)', () => {
  const readConfig = (configPath) => JSON.parse(readFileSync(configPath, 'utf8'));

  // case 11: configDocsSync.test.js compares only the `handoff` subtree, so the `compact`
  // subtree can drift between the two copies with every test in the repo still green --
  // and a drifted template ships an install with no omp target at all.
  it('both config.json copies carry deep-equal compact targets and _help', async () => {
    const active = readConfig(ACTIVE_PATH);
    const template = readConfig(TEMPLATE_PATH);

    expect(active.compact.agentContext.targets).toEqual(template.compact.agentContext.targets);
    expect(active._help.compact.agentContext.targets).toEqual(
      template._help.compact.agentContext.targets,
    );
    expect(template.compact.agentContext.targets.omp).toEqual({
      autoCompact: true,
      mode: 'precompact-reinject',
      preserveExistingHooks: true,
    });
  });

  // case 12: the _help tree is Vietnamese and documents every key of every sibling target.
  // The non-ASCII assertion exists because the failure mode is an English placeholder.
  it('_help documents every omp key in Vietnamese, in both copies', async () => {
    for (const configPath of [ACTIVE_PATH, TEMPLATE_PATH]) {
      const config = readConfig(configPath);
      const target = config.compact.agentContext.targets.omp;
      const help = config._help.compact.agentContext.targets.omp;

      expect(Object.keys(help).sort()).toEqual(Object.keys(target).sort());
      for (const key of Object.keys(target)) {
        expect(typeof help[key]).toBe('string');
        expect(help[key].trim()).not.toBe('');
        expect(help[key]).toMatch(/[^\x00-\x7F]/);
      }
    }
  });

  // The sibling blocks must not be restyled while adding omp.
  it('leaves the claude/codex _help blocks untouched', async () => {
    const help = readConfig(TEMPLATE_PATH)._help.compact.agentContext.targets;

    expect(help.claude).toEqual({
      autoCompact: 'Giữ compact lane của Claude bật.',
      mode: 'precompact-reinject nghĩa là Claude được bơm context quan trọng trước/sau compact.',
      preserveExistingHooks: 'Nên giữ true để không gỡ PreCompact/reinject của Claude.',
    });
    expect(Object.keys(help.codex).sort()).toEqual([
      'autoCompact',
      'compactTarget',
      'compactTargetMax',
      'compactTargetRecommendedRange',
      'compactTargetUnit',
      'mode',
    ]);
  });
});
