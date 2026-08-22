import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(__dirname, '../../templates/ukit/storage/config.json');
const ACTIVE_PATH = path.resolve(__dirname, '../../.ukit/storage/config.json');

describe('compact.tokenThreshold default tightened to 50,000', () => {
  it('runtimeConfig default compact.tokenThreshold is tightened', () => {
    const config = buildDefaultRuntimeConfig();

    expect(config.compact.tokenThreshold).toBeLessThan(100_000);
    expect(config.compact.tokenThreshold).toBe(50_000);
  });

  it('user-provided compact.tokenThreshold overrides default', () => {
    const userValue = 50_000;
    const config = buildDefaultRuntimeConfig({ compact: { tokenThreshold: userValue } });

    expect(config.compact.tokenThreshold).toBe(userValue);
  });

  it('template config json parses and carries new threshold', () => {
    const raw = readFileSync(TEMPLATE_PATH, 'utf8');
    const templateConfig = JSON.parse(raw);

    expect(templateConfig.compact.tokenThreshold).toBe(50_000);
  });
});

describe('omp compact target — two-copy sync (TASK-007)', () => {
  const readConfig = (configPath) => JSON.parse(readFileSync(configPath, 'utf8'));

  // case 11: configDocsSync.test.js compares only the `handoff` subtree, so the `compact`
  // subtree can drift between the two copies with every test in the repo still green --
  // and a drifted template ships an install with no omp target at all.
  it('both config.json copies carry deep-equal compact targets and _help', () => {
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
  it('_help documents every omp key in Vietnamese, in both copies', () => {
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
  it('leaves the claude/opencode/codex _help blocks untouched', () => {
    const help = readConfig(TEMPLATE_PATH)._help.compact.agentContext.targets;

    expect(help.claude).toEqual({
      autoCompact: 'Giữ compact lane của Claude bật.',
      mode: 'precompact-reinject nghĩa là Claude được bơm context quan trọng trước/sau compact.',
      preserveExistingHooks: 'Nên giữ true để không gỡ PreCompact/reinject của Claude.',
    });
    expect(help.opencode).toEqual({
      autoCompact: 'Giữ compact lane của OpenCode bật.',
      mode: 'native-auto-prune nghĩa là OpenCode dùng compaction.auto/prune native.',
      preserveExistingCompaction: 'Nên giữ true để không gỡ compact native của OpenCode.',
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
