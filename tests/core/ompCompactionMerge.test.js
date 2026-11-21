import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

const TEMPLATE = fs.readFileSync(path.resolve('template_project/.omp/config.yml'), 'utf8');
const vars = buildTemplateVariables({
  projectContext: { project: { name: 'p', root: '/p' }, runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22' } },
  stackContext: { detectedPacks: ['core'], flags: {} },
  packageVersion: '0.0.0',
  providerContext: {},
});
const RENDERED = renderTemplateString(TEMPLATE, vars);
const compaction = (text) => YAML.parse(text).compaction;

describe('omp project-level compaction defaults', () => {
  it('renders the 170K default with the verified keys', () => {
    expect(compaction(RENDERED)).toEqual({
      enabled: true,
      thresholdTokens: 170000,
      midTurnEnabled: true,
      keepRecentTokens: 20000,
    });
    expect(RENDERED).not.toContain('{{');
  });

  it('mergeOmpConfig alone never rewrites 350000 (migration needs ownership, see ompProjectConfig)', () => {
    const { text, report } = mergeOmpConfig('# mine\nmodelRoles:\n  default: x\ncompaction:\n  thresholdTokens: 350000\n', RENDERED);
    expect(compaction(text).thresholdTokens).toBe(350000);
    expect(report.migratedCompactionKeys).toEqual([]);
  });

  it('keeps a user-chosen threshold and extra keys (160K, thresholdPercent)', () => {
    const existing = 'compaction:\n  thresholdTokens: 160000\n  thresholdPercent: 70\n  custom: 1\n';
    const { text, report } = mergeOmpConfig(existing, RENDERED);
    const c = compaction(text);
    expect(c.thresholdTokens).toBe(160000);
    expect(c.thresholdPercent).toBe(70);
    expect(c.custom).toBe(1);
    expect(c.midTurnEnabled).toBe(true);
    expect(report.preservedCompactionKeys).toContain('thresholdTokens');
  });

  it('keeps user-disabled compaction and a user keepRecentTokens', () => {
    const { text } = mergeOmpConfig('compaction:\n  enabled: false\n  keepRecentTokens: 5000\n', RENDERED);
    expect(compaction(text)).toMatchObject({ enabled: false, keepRecentTokens: 5000, thresholdTokens: 170000 });
  });

  it('adds compaction defaults when the existing file has none, keeping other keys', () => {
    const { text } = mergeOmpConfig('theme:\n  dark: x\nproviders:\n  a: 1\n', RENDERED);
    const parsed = YAML.parse(text);
    expect(parsed.compaction.thresholdTokens).toBe(170000);
    expect(parsed.theme).toEqual({ dark: 'x' });
    expect(parsed.providers).toEqual({ a: 1 });
  });

  it('is idempotent across repeated merges (install, update, reinstall)', () => {
    const first = mergeOmpConfig('compaction:\n  thresholdTokens: 160000\n', RENDERED).text;
    const second = mergeOmpConfig(first, RENDERED);
    expect(second.text).toBe(first);
    const fresh = mergeOmpConfig(RENDERED, RENDERED);
    expect(fresh.text).toBe(RENDERED);
    expect((fresh.text.match(/thresholdTokens:/g) ?? []).length).toBe(1);
  });

  it('never overwrites an unparsable file with user content silently (reports parseError)', () => {
    const { report } = mergeOmpConfig('compaction: [unclosed\n  x: : :', RENDERED);
    expect(report.parseError).toBeTruthy();
  });

  it('threshold is capped by the shared auto-compact window (small-context budgets)', () => {
    const small = buildTemplateVariables({
      projectContext: { project: { name: 'p', root: '/p' }, runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22' } },
      stackContext: { detectedPacks: ['core'], flags: {} },
      packageVersion: '0.0.0',
      providerContext: {},
    });
    expect(Number(small.omp.compactionThresholdTokens)).toBeLessThanOrEqual(Number(small.compact.autoCompactWindow));
  });
});

describe('diffInstallPlan keeps an unparsable .omp/config.yml untouched', () => {
  it('returns unchanged + original content and the parseError report', async () => {
    const fsp = await import('node:fs/promises');
    const os = await import('node:os');
    const { diffInstallPlan } = await import('../../src/core/diffPlan.js');
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-ompbad-'));
    const target = path.join(dir, '.omp', 'config.yml');
    const bad = 'compaction: [oops\n  x: : :\n';
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, bad);
    const [entry] = await diffInstallPlan({ entries: [{ id: 'omp-config', targetPath: target, renderedContent: RENDERED, mergeStrategy: 'overwrite_with_backup' }] });
    expect(entry.action).toBe('unchanged');
    expect(entry.renderedContent).toBe(bad);
    expect(entry.migrationReport.parseError).toBeTruthy();
    expect(await fsp.readFile(target, 'utf8')).toBe(bad);
    await fsp.rm(dir, { recursive: true, force: true });
  });
});
