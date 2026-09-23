import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';

const PROJECT_ROOT = path.resolve(process.cwd());
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml');
const MANUAL_DEFAULT_SKILL_REASONS = {
  'subagent-driven-development': 'Parallel/subagent orchestration should remain deliberate, not auto-triggered.',
  'verification-before-completion': 'This is a completion guard skill, not a first-route task skill.',
  'skill-quality': 'Maintainer-only pre-ship pressure-test, deliberately invoked, not a first-route task skill.',
  'project-learning': 'Retrospective pattern detection triggered at task completion, not from initial-prompt signals; not a first-route task skill.',
  // v3 principle-index skills: cited via PRINCIPLE_INDEX in taskRouting.js, not
  // auto-routed — they are decision principles, not task lanes.
  'principle-attack-the-premise': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-boundary-discipline': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-encode-lessons-in-structure': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-fix-root-causes': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-foundational-thinking': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-guard-the-context-window': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-laziness-protocol': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-migrate-callers-then-delete-legacy-apis': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-minimize-reader-load': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-model-the-domain': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-never-block-on-the-human': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-prove-it-works': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-sequence-verifiable-units': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-subtract-before-you-add': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
  'principle-test-behavior-not-implementation': 'Principle-index skill, cited via PRINCIPLE_INDEX not auto-routed.',
};

function normalizeRouteCatalog(catalog) {
  return catalog.map((entry) => ({
    id: entry.id,
    path: entry.path,
    order: entry.order,
    contextMode: entry.contextMode ?? 'indexed',
    signals: entry.signals.map((signal) => ({
      type: signal.type,
      score: signal.score,
      source: signal.regex.source,
      flags: signal.regex.flags,
    })),
  }));
}

function extractDefaultInstalledSkillIds(manifest) {
  return manifest.items
    .filter(
      (item) => item.type === 'skill'
        && item.enabledByDefault === true
        && typeof item.targetPath === 'string'
        && /^\.claude\/skills\/[^/]+(?:\/SKILL\.md)?$/i.test(item.targetPath),
    )
    .map((item) => item.targetPath.split('/')[2])
    .sort();
}

describe('route catalog drift guard', () => {
  it('keeps the installed template route catalog aligned with the source route catalog', async () => {
    const templateModule = await import('../../template_project/.claude/ukit/index/route-catalog.mjs');

    expect(normalizeRouteCatalog(templateModule.ROUTE_CATALOG)).toEqual(
      normalizeRouteCatalog(ROUTE_CATALOG),
    );
  });

  it('does not rely on duplicate route order values for precedence', () => {
    const orderOwners = new Map();
    for (const entry of ROUTE_CATALOG) {
      const existing = orderOwners.get(entry.order) ?? [];
      existing.push(entry.id);
      orderOwners.set(entry.order, existing);
    }

    const duplicates = [...orderOwners.entries()]
      .filter(([, ids]) => ids.length > 1)
      .map(([order, ids]) => ({ order, ids }));

    expect(duplicates).toEqual([]);
  });

  it('ensures every default-installed skill is either auto-routed or explicitly manual', async () => {
    const manifest = YAML.parse(await fs.readFile(MANIFEST_PATH, 'utf8'));
    const defaultSkillIds = extractDefaultInstalledSkillIds(manifest);
    const autoRoutedSkillIds = new Set(ROUTE_CATALOG.map((entry) => entry.id));

    const uncoveredDefaultSkills = defaultSkillIds.filter(
      (skillId) => !autoRoutedSkillIds.has(skillId) && !MANUAL_DEFAULT_SKILL_REASONS[skillId],
    );
    expect(uncoveredDefaultSkills).toEqual([]);

    const staleManualEntries = Object.keys(MANUAL_DEFAULT_SKILL_REASONS)
      .filter((skillId) => !defaultSkillIds.includes(skillId) || autoRoutedSkillIds.has(skillId))
      .sort();
    expect(staleManualEntries).toEqual([]);
  });
});

// case 8 (TASK-007): an .omp/ file signal must score the repo-maintenance lane the same
// way the other adapter roots do.
describe('repo-maintenance file signal — omp (TASK-007)', () => {
  const fileSignal = () => {
    const route = ROUTE_CATALOG.find((entry) => entry.id === 'repo-maintenance');
    return route.signals.find((signal) => signal.type === 'file');
  };

  it('matches .omp/ paths', () => {
    const signal = fileSignal();
    expect(signal.regex.test('.omp/config.yml')).toBe(true);
    expect(signal.regex.test('.omp/agents/code-reviewer.md')).toBe(true);
    expect(signal.score).toBe(1);
  });

  it('still matches the pre-existing adapter roots', () => {
    const signal = fileSignal();
    expect(signal.regex.test('.claude/settings.json')).toBe(true);
    expect(signal.regex.test('.codex/README.md')).toBe(true);
    expect(signal.regex.test('.antigravity/README.md')).toBe(true);
  });

  it('does not match an unrelated source path', () => {
    expect(fileSignal().regex.test('src/core/uninstall.js')).toBe(false);
  });
});
