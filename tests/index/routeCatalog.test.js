import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';
import { buildRouteSignalText } from '../../src/index/languageTools.js';

const PROJECT_ROOT = path.resolve(process.cwd());
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml');
const MANUAL_DEFAULT_SKILL_REASONS = {
  'subagent-driven-development': 'Parallel/subagent orchestration should remain deliberate, not auto-triggered.',
  'delegation-routing': 'Main-session delegation judgment (inline vs worker, tier, review), loaded from the core.md trigger list, not a first-route task skill.',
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

// TASK-C94-005: advisor-plan catalog + manifest coupling and prompt routing, resolved through
// the catalog signals alone (same scoring rule as taskRouting.selectActiveSkills).
describe('advisor-plan route entry (TASK-C94-005)', () => {
  const MAX_ACTIVE_ROUTE_SKILLS = 2;

  function scorePrompt(prompt) {
    const raw = prompt.toLowerCase();
    const normalized = buildRouteSignalText(prompt);
    return ROUTE_CATALOG
      .map((entry) => {
        let score = 0;
        for (const signal of entry.signals) {
          if (signal.type !== 'prompt') continue;
          signal.regex.lastIndex = 0;
          const direct = signal.regex.test(raw);
          signal.regex.lastIndex = 0;
          const folded = !direct && signal.regex.test(normalized);
          if (direct) score += signal.score;
          else if (folded) score += Math.max(1, signal.score - 1);
        }
        return { id: entry.id, order: entry.order, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order);
  }

  const activeIds = (prompt) => scorePrompt(prompt).slice(0, MAX_ACTIVE_ROUTE_SKILLS).map((entry) => entry.id);

  it('registers advisor-plan at order 12.15 as a standalone entry', () => {
    const entry = normalizeRouteCatalog(ROUTE_CATALOG).find((item) => item.id === 'advisor-plan');
    expect(entry).toMatchObject({
      id: 'advisor-plan',
      path: '.claude/skills/advisor-plan/SKILL.md',
      order: 12.15,
      contextMode: 'standalone',
    });
    expect(entry.signals.length).toBeGreaterThan(0);
  });

  it('is a default-installed manifest skill and auto-routed, not manual-only', async () => {
    const manifest = YAML.parse(await fs.readFile(MANIFEST_PATH, 'utf8'));
    const item = manifest.items.find((candidate) => candidate.id === 'advisor-plan-skill');
    expect(item).toMatchObject({ type: 'skill', enabledByDefault: true });
    expect(extractDefaultInstalledSkillIds(manifest)).toContain('advisor-plan');
    expect(MANUAL_DEFAULT_SKILL_REASONS['advisor-plan']).toBeUndefined();
    await expect(
      fs.access(path.join(PROJECT_ROOT, 'template_project', item.sourceTemplate)),
    ).resolves.toBeUndefined();
  });

  it('keeps the neighbouring route orders stable', () => {
    const order = Object.fromEntries(ROUTE_CATALOG.map((entry) => [entry.id, entry.order]));
    expect(order['docs-quality']).toBe(12);
    expect(order['next-step']).toBe(12.1);
    expect(order['update-status']).toBe(12.2);
    expect(order['repo-maintenance']).toBe(13);
  });

  it('keeps one catalog: src only re-exports the template file, and skill-router-core.mjs imports it', async () => {
    const [src, router] = await Promise.all([
      fs.readFile(path.join(PROJECT_ROOT, 'src', 'index', 'routeCatalog.js'), 'utf8'),
      fs.readFile(path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'skill-router-core.mjs'), 'utf8'),
    ]);
    expect(src.replace(/^\/\/.*\n/gm, '')).toBe("export * from '../../template_project/.claude/ukit/index/route-catalog.mjs';\n");
    expect(router).toContain('route-catalog.mjs');
    expect(router).not.toContain("id: 'advisor-plan'");
  });

  const shouldRoute = [
    ['en: advisor opinion into a plan', 'Turn this advisor document into a plan for the next cycle'],
    ['en: replan from advisor feedback', 'Replan from the advisor feedback we just received'],
    ['en: roadmap reference to plan', 'Use this roadmap reference document to plan the work'],
    ['en: plan any task on request', 'Plan this task for me, planning only, do not implement'],
    ['en: plan this task with a colon order', 'plan this task for me: add dark mode'],
    ['vi: plan a named task', 'lập kế hoạch cho task thêm dark mode'],
    ['vi: no diacritics plan a named task', 'lap ke hoach cho task them dark mode'],
    ['vi: diacritics tu van', 'Lập kế hoạch theo tài liệu tư vấn của advisor này'],
    ['vi: diacritics replan', 'Lên lại kế hoạch dựa trên tài liệu tham khảo mới'],
    ['vi: no diacritics', 'lap ke hoach theo tai lieu tu van cua advisor'],
    ['vi: no diacritics replan', 'len lai ke hoach tu tai lieu tham khao'],
  ];

  it.each(shouldRoute)('routes %s to advisor-plan first', (_label, prompt) => {
    expect(activeIds(prompt)[0]).toBe('advisor-plan');
  });

  it('caps active route skills at 2 when advisor and docs signals both match', () => {
    const prompt = 'Turn this advisor roadmap document into a plan and update the docs and readme';
    const ids = activeIds(prompt);
    expect(ids.length).toBeLessThanOrEqual(MAX_ACTIVE_ROUTE_SKILLS);
    expect(ids).toContain('advisor-plan');
  });

  const shouldNotRoute = [
    ['advisory lock bug', 'fix advisory lock timeout'],
    ['legal advisor UI label', 'rename the legal advisor label in the settings UI'],
    ['plain bug fix', 'fix the null pointer crash in the login handler'],
    ['replan the SQL index', 'replan the SQL index on the orders table'],
    ['vi: bug fix', 'sửa lỗi crash khi đăng nhập'],
    ['plain status question', 'what is next on the project status'],
    ['implement a feature', 'add dark mode'],
    ['implement a feature with the word plan', 'implement the dark mode toggle in the settings plan page'],
    ['vi: sprint plan', 'lập kế hoạch sprint tuần sau'],
    ['vi: implement a task', 'thêm dark mode cho task manager'],
  ];

  it.each(shouldNotRoute)('does not route %s to advisor-plan', (_label, prompt) => {
    expect(scorePrompt(prompt).map((entry) => entry.id)).not.toContain('advisor-plan');
  });
});
