// Regression: owner typed bare `/sol-review` -> "Unknown command". The bare command must be installed
// (same body as /ukit:sol-review) and the gate must treat command_name 'sol-review' like 'ukit:sol-review'.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const ROOT = path.resolve('.');
const manifest = YAML.parse(fs.readFileSync(path.join(ROOT, 'manifests/platform.full.yaml'), 'utf8'));
const items = manifest.items ?? manifest.files;

describe('bare /sol-review command alias', () => {
  it('manifest installs .claude/commands/sol-review.md from the canonical ukit/sol-review.md', () => {
    const canon = items.find((i) => i.id === 'command-sol-review');
    const alias = items.find((i) => i.targetPath === '.claude/commands/sol-review.md');
    expect(alias).toBeTruthy();
    expect(alias.sourceTemplate).toBe(canon.sourceTemplate);
    expect(alias.packs).toEqual(canon.packs);
    expect(alias.requires).toEqual(canon.requires);
    expect(fs.existsSync(path.join(ROOT, 'template_project', alias.sourceTemplate))).toBe(true);
  });
  it('settings UserPromptExpansion matcher and gate accept both names', () => {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project/.claude/settings.json'), 'utf8'));
    const m = s.hooks.UserPromptExpansion.map((e) => new RegExp(e.matcher || '$^'));
    for (const n of ['sol-review', 'ukit:sol-review']) expect(m.some((r) => r.test(n))).toBe(true);
  });
});

describe('install plan', () => {
  it('writes both command files with identical bodies', async () => {
    const { loadManifest } = await import('../../src/manifest/loadManifest.js');
    const { buildInstallPlan } = await import('../../src/core/buildPlan.js');
    const os = await import('node:os');
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-alias-'));
    try {
      const m = await loadManifest(path.join(ROOT, 'manifests/platform.full.yaml'));
      const { entries: plan } = await buildInstallPlan({ manifest: m, stackContext: { detectedPacks: ['core'] }, templatesRoot: path.join(ROOT, 'template_project'), variables: {}, projectRoot: proj });
      const rel = (e) => path.relative(proj, e.targetPath).split(path.sep).join('/');
      const a = plan.find((e) => rel(e) === '.claude/commands/sol-review.md');
      const b = plan.find((e) => rel(e) === '.claude/commands/ukit/sol-review.md');
      expect(a && b).toBeTruthy();
      expect(a.renderedContent).toBe(b.renderedContent);
    } finally { fs.rmSync(proj, { recursive: true, force: true }); }
  });
});
