import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateTaskFile } from '../../template_project/.claude/ukit/index/task-budget-validator.mjs';
import { inspectPermissions } from '../../src/core/permissionDoctor.js';
import { ensureGitignore } from '../../src/core/ensureGitignore.js';
import { buildInstallPlan } from '../../src/core/buildPlan.js';
import { migrateMarkerStore, STORE_REL } from '../../src/core/markerStoreMigration.js';

const BOM = '﻿';
let tmp;
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r6-')); });
afterEach(async () => {
  await fs.chmod(path.join(tmp, '.gitignore'), 0o644).catch(() => {});
  await fs.rm(tmp, { recursive: true, force: true });
});

const task = (targets, verify) => `## Goal\nShip it.\n\n## Target Files\n${targets}\n\n## Test Cases\n| # | a |\n|---|---|\n| 1 | a |\n\n## Verification Commands\n${verify}\n`;

describe('taskBudgetValidator bullets and comments', () => {
  it('counts * and + bullets under Target Files', () => {
    const r = validateTaskFile(task('* a\n* b\n+ c\n+ d', '```bash\nyarn vitest run a\n```'));
    expect(r.reasons.map((x) => x.criterion)).toContain('target-file-count');
  });

  it('does not charge verification minutes for comment lines in the bash fence', () => {
    const comments = Array.from({ length: 12 }, (_, i) => `# step ${i}`).join('\n');
    const r = validateTaskFile(task('- a', `\`\`\`bash\n${comments}\nyarn vitest run tests/a.test.js\n\`\`\``));
    expect(r.verdict).toBe('ok');
  });
});

describe('permissionDoctor BOM tolerance', () => {
  it('reads a BOM-prefixed runtime config.json as valid', async () => {
    await fs.mkdir(path.join(tmp, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.ukit', 'storage', 'config.json'), `${BOM}{"orchestration":{"permissionMode":"interactive"}}`);
    const r = await inspectPermissions({ projectRoot: tmp });
    expect(r.failures).not.toContain('corrupt-runtime-config');
    expect(r.declared).toBe('interactive');
  });

  it('reads a BOM-prefixed .claude/settings.json as a present permission surface', async () => {
    await fs.mkdir(path.join(tmp, '.claude'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.claude', 'settings.json'), `${BOM}{"permissions":{"deny":[]}}`);
    const r = await inspectPermissions({ projectRoot: tmp });
    expect(r.failures).not.toContain('corrupt-claude-settings');
    expect(r.hosts.claude.present).toBe(true);
  });
});

describe('ensureGitignore unreadable file', () => {
  it.skipIf(process.getuid?.() === 0)('never overwrites an existing but unreadable .gitignore', async () => {
    const p = path.join(tmp, '.gitignore');
    await fs.writeFile(p, 'secret-user-rule\n');
    await fs.chmod(p, 0o000);
    await ensureGitignore(tmp);
    await fs.chmod(p, 0o644);
    expect(await fs.readFile(p, 'utf8')).toBe('secret-user-rule\n');
  });
});

describe('buildInstallPlan auto-discovery of a file item sibling', () => {
  it('an excluded FILE item does not hide unrelated unlisted siblings in its directory', async () => {
    const templatesRoot = path.join(tmp, 'tpl');
    const projectRoot = path.join(tmp, 'proj');
    await fs.mkdir(path.join(templatesRoot, 'd'), { recursive: true });
    await fs.mkdir(projectRoot, { recursive: true });
    await fs.writeFile(path.join(templatesRoot, 'd', 'ghost.md'), 'g');
    await fs.writeFile(path.join(templatesRoot, 'd', 'sibling.md'), 's');
    const plan = await buildInstallPlan({
      manifest: {
        autoDiscoverTemplates: true,
        items: [{ id: 'ghost', type: 'config', sourceTemplate: 'd/ghost.md', targetPath: 'd/ghost.md', mergeStrategy: 'overwrite_with_backup', packs: ['frontend'], requires: [] }],
      },
      stackContext: { detectedPacks: ['core'] },
      templatesRoot, variables: {}, projectRoot, selectedAdapterItemIds: null,
    });
    const ids = plan.entries.map((e) => e.id);
    expect(ids).toContain('auto:d/sibling.md');
    expect(ids).not.toContain('auto:d/ghost.md');
  });
});

describe('migrateMarkerStore corrupt journal', () => {
  it('returns a refusal/result instead of throwing on a truncated journal', async () => {
    const store = path.join(tmp, STORE_REL);
    fsSync.mkdirSync(store, { recursive: true });
    fsSync.writeFileSync(`${store}.migration.json`, '');
    let res;
    let err = null;
    try { res = await migrateMarkerStore({ projectRoot: tmp }); } catch (e) { err = e; }
    expect(err).toBeNull();
    expect(typeof res.ok).toBe('boolean');
  });
});
