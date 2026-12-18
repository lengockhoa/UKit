// @test-size small
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyArtifactClass, doctorRecipeCheck, receiptEvidenceSatisfied, recipeForArtifact,
  validateVerificationMap,
} from '../../template_project/.claude/ukit/index/verification-map.mjs';
import fs from 'node:fs';

const MAP = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../template_user/playbooks/verification-map.json'), 'utf8'));

describe('V5-03 verification and release decisions', () => {
  // V5-03 #161
  it('proof selection: the changed paths pick the artifact class and the recipe names the required evidence class', async () => {
    const ui = await recipeForArtifact({ playbookId: 'bug-fix', artifactClass: classifyArtifactClass(['src/components/Button.tsx', 'README.md']), map: MAP });
    expect(ui.artifactClass).toBe('ui');
    expect(ui.evidenceRequired).toEqual(['render-observation|io-case']);
    expect(ui.harness).toEqual({ packageScript: 'test:ui' });
    expect(ui.playbookId).toBe('bug-fix');
    const cli = await recipeForArtifact({ artifactClass: classifyArtifactClass(['bin/ukit.sh']), map: MAP });
    expect(cli.evidenceRequired).toEqual(['io-case']);
    expect(cli.playbook).toBeNull();
    const docs = await recipeForArtifact({ artifactClass: classifyArtifactClass(['docs/a.md']), map: MAP });
    expect(docs.evidenceRequired).toEqual([]);
  });

  // V5-03 #161
  it('applicable guards: a receipt satisfies the proof only when it attests the required class and succeeded, and a later missing finding revokes it', () => {
    const req = 'render-observation|io-case';
    expect(receiptEvidenceSatisfied(req, { receipts: [] })).toBe(false);
    expect(receiptEvidenceSatisfied(req, { receipts: [{ success: true, evidence: { class: 'io-case' } }] })).toBe(true);
    expect(receiptEvidenceSatisfied(req, { receipts: [{ success: false, evidence: { class: 'io-case' } }] })).toBe(false);
    expect(receiptEvidenceSatisfied(req, { receipts: [{ success: true, evidence: { class: 'doc-render' } }] })).toBe(false);
    const banked = { playbookFindings: { 'render-observation': { status: 'satisfied', ts: 1 } } };
    expect(receiptEvidenceSatisfied(req, banked)).toBe(true);
    const revoked = { playbookFindings: { 'render-observation': { status: 'satisfied', ts: 1 }, 'io-case': { status: 'missing', ts: 2 } } };
    expect(receiptEvidenceSatisfied(req, revoked)).toBe(false);
  });

  // V5-03 #171
  it('the real shipped schema validates and every artifact class row of the real map resolves a recipe', async () => {
    expect(validateVerificationMap(MAP)).toEqual({ ok: true, reason: null });
    for (const cls of ['ui', 'cli', 'docs', 'config']) {
      const r = await recipeForArtifact({ artifactClass: cls, map: MAP });
      expect(r.artifactClass).toBe(cls);
      expect(r.check).toBeTypeOf('string');
      expect(r.fallback).toBeTypeOf('string');
    }
    expect(validateVerificationMap({ ...MAP, version: 2 })).toEqual({ ok: false, reason: 'unsupported-version' });
    expect(validateVerificationMap({ ...MAP, artifactClasses: { audio: {} } })).toEqual({ ok: false, reason: 'unknown-artifact-class:audio' });
  });

  // V5-03 #174
  it('scope: verification is scoped to the actual change so docs-only and config-only diffs need no test run while ui and cli diffs do', () => {
    expect(classifyArtifactClass(['docs/guide.md', 'README.md'])).toBe('docs');
    expect(classifyArtifactClass(['package.json', 'tsconfig.json'])).toBe('config');
    expect(classifyArtifactClass(['docs/guide.md', 'src/app.css'])).toBe('ui');
    expect(classifyArtifactClass(['package.json', 'scripts/run.sh'])).toBe('cli');
    expect(classifyArtifactClass(['.ukit/storage/x.json', 'yarn.lock'])).toBeNull();
    expect(classifyArtifactClass(['docs/guide.md', '.ukit/storage/state.json'])).toBe('docs');
    expect(MAP.artifactClasses.docs.evidenceRequired).toEqual([]);
    expect(MAP.artifactClasses.config.evidenceRequired).toEqual([]);
  });

  // V5-03 #180
  it('supported input and failure semantics: unknown or missing input yields null recipe, a missing harness yields a fallback receipt spec, a broken map is mapAbsent', async () => {
    expect(await recipeForArtifact({ artifactClass: null, map: MAP })).toBeNull();
    expect(await recipeForArtifact({ artifactClass: 'audio', map: MAP })).toBeNull();
    expect(await recipeForArtifact({ artifactClass: 'ui', map: null })).toBeNull();
    expect(classifyArtifactClass(undefined)).toBeNull();
    expect(classifyArtifactClass(['"src/My Widget.jsx"'])).toBe('ui');
    expect(classifyArtifactClass(['old.txt -> src/views/a.js'])).toBe('ui');
    const missing = doctorRecipeCheck({ map: MAP, packageJsonScripts: { 'test:ui': 'x' } });
    expect(missing.checked).toBe(2);
    expect(missing.missing).toHaveLength(1);
    expect(missing.missing[0]).toMatchObject({ artifactClass: 'cli', script: 'test:cli' });
    expect(missing.missing[0].fallback).toContain('io-case');
    expect(doctorRecipeCheck({ map: MAP, packageJsonScripts: { 'test:ui': 'x', 'test:cli': 'y' } }).missing).toEqual([]);
    expect(doctorRecipeCheck({ map: null })).toEqual({ checked: 0, missing: [], mapAbsent: true });
  });
});
