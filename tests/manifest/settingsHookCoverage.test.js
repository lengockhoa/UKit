import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// Regression guard for a bug class that no unit test caught: a hook can be wired into
// templates/.claude/settings.json without a matching entry in manifests/platform.full.yaml.
// The repo's own .claude/ tree is a hand-maintained dev mirror, so the hook works locally
// and every test stays green -- but `ukit install` never copies the file, so real users get
// settings.json pointing at a script that does not exist and the feature silently does
// nothing. That is exactly how the 220k context hard cap was about to ship dead in v2.0.2 —
// caught by a scratch-project install, not by the suite.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function readHookRefs(settingsPath) {
  const raw = readFileSync(settingsPath, 'utf8');
  const hooks = JSON.parse(raw).hooks ?? {};
  const refs = new Set();
  for (const match of JSON.stringify(hooks).matchAll(/hooks\/([A-Za-z0-9._-]+\.sh)/g)) {
    refs.add(match[1]);
  }
  return refs;
}

const manifest = yaml.parse(readFileSync(resolve(repoRoot, 'manifests/platform.full.yaml'), 'utf8'));
const templateSettings = resolve(repoRoot, 'templates/.claude/settings.json');
const liveSettings = resolve(repoRoot, '.claude/settings.json');

function readLiveHookRefs() {
  if (!existsSync(liveSettings)) return readHookRefs(templateSettings);
  return readHookRefs(liveSettings);
}

describe('settings.json hook coverage', () => {
  it('gives every hook wired in templates/.claude/settings.json a manifest entry', () => {
    const targets = new Set((manifest.items ?? []).map((item) => item.targetPath));
    const missing = [...readHookRefs(templateSettings)]
      .filter((hook) => !targets.has(`.claude/hooks/${hook}`))
      .sort();

    expect(missing).toEqual([]);
  });

  it('resolves every manifest hook sourceTemplate to a file that exists', () => {
    const missing = (manifest.items ?? [])
      .filter((item) => item.type === 'hook')
      .map((item) => item.sourceTemplate)
      .filter((sourceTemplate) => !existsSync(resolve(repoRoot, 'templates', sourceTemplate)))
      .sort();

    expect(missing).toEqual([]);
  });

  it('keeps the live dev mirror and the template settings.json in agreement on hooks', () => {
    // If these drift, the dev mirror stops representing what users actually install, which is
    // what let the gap above go unnoticed.
    expect([...readLiveHookRefs()].sort()).toEqual([...readHookRefs(templateSettings)].sort());
  });

  it('project-important seed item resolves its sourceTemplate (TASK-040)', () => {
    const item = (manifest.items ?? []).find((entry) => entry.id === 'project-important');
    expect(item).toBeDefined();
    expect(item.mergeStrategy).toBe('skip');
    expect(item.targetPath).toBe('PROJECT_IMPORTANT.md');
    expect(item.packs).toEqual(['core']);
    expect(existsSync(resolve(repoRoot, 'templates', item.sourceTemplate))).toBe(true);
  });

  it('hook-sensitive-data-guard requires ukit-runtime-scripts (fail-closed ordering, TASK-040)', () => {
    const item = (manifest.items ?? []).find((entry) => entry.id === 'hook-sensitive-data-guard');
    expect(item).toBeDefined();
    expect(item.requires).toContain('ukit-runtime-scripts');
  });

  it('manifest ships the worktree provisioner script (TASK-002 case 9)', () => {
    const hit = (manifest.items ?? []).find(
      (item) => item.targetPath === '.claude/ukit/index/provision-worktree.mjs',
    );
    expect(hit).toBeDefined();
    expect(existsSync(resolve(repoRoot, 'templates', hit.sourceTemplate))).toBe(true);
  });
});
