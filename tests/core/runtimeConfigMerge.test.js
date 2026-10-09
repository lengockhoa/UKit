import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';

const tplPath = path.resolve(import.meta.dirname, '../../template_project/ukit/storage/config.json');
const rendered = fs.readFileSync(tplPath, 'utf8').replace('{{ukit.version}}', '3.4.28');
const tpl = JSON.parse(rendered);
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('mergeRuntimeConfigText (U2 ownership migration)', () => {
  it('fresh/default config diffs as unchanged (same-version reinstall)', () => {
    const r = mergeRuntimeConfigText(rendered, rendered);
    expect(r.changed).toBe(false);
    expect(r.report.merged).toBe(true);
  });

  it('upgrade old→new: bumps version, fills new keys, keeps user values', () => {
    const old = clone(tpl);
    old.version = '3.4.27';
    old.autonomy.level = 'free-run';
    old.subagents = { ...old.subagents, smallTaskModel: 'my-custom-model' };
    old.router.defaultModel = 'my-router-model';
    old.modelRoles.code = 'smart';
    delete old.safePatch; // key introduced by the newer template
    const r = mergeRuntimeConfigText(JSON.stringify(old), rendered);
    const out = JSON.parse(r.text);
    expect(r.changed).toBe(true);
    expect(out.version).toBe('3.4.28');
    expect(out.autonomy.level).toBe('free-run');
    expect(out.subagents.smallTaskModel).toBe('my-custom-model');
    expect(out.router.defaultModel).toBe('my-router-model');
    expect(out.modelRoles.code).toBe('smart');
    expect(out.safePatch).toEqual(tpl.safePatch);
  });

  it('keeps unknown keys and user arrays verbatim', () => {
    const cfg = clone(tpl);
    cfg.myTeam = { flag: true, list: [1, 2] };
    cfg.compact.codexContext.preserve = ['only-this'];
    const out = JSON.parse(mergeRuntimeConfigText(JSON.stringify(cfg), rendered).text);
    expect(out.myTeam).toEqual({ flag: true, list: [1, 2] });
    expect(out.compact.codexContext.preserve).toEqual(['only-this']);
  });

  it('keeps custom permission mode', () => {
    const cfg = clone(tpl);
    cfg.orchestration.permissionMode = 'safe-auto';
    const out = JSON.parse(mergeRuntimeConfigText(JSON.stringify(cfg), rendered).text);
    expect(out.orchestration.permissionMode).toBe('safe-auto');
  });

  it('resets the unsafe-eval opt-in to the template default and reports it', () => {
    const cfg = clone(tpl);
    cfg.orchestration.allowUnsafeEval = true;
    const r = mergeRuntimeConfigText(JSON.stringify(cfg), rendered);
    expect(JSON.parse(r.text).orchestration.allowUnsafeEval).toBe(false);
    expect(r.report.resetSecurityKeys).toEqual(['orchestration.allowUnsafeEval']);
  });

  it('migration failure: invalid merged config leaves the user file untouched', () => {
    const cfg = clone(tpl);
    cfg.autonomy.level = 'not-a-level';
    const text = JSON.stringify(cfg);
    const r = mergeRuntimeConfigText(text, rendered);
    expect(r.text).toBe(text);
    expect(r.changed).toBe(false);
    expect(r.report.fallback).toMatch(/left untouched/);
  });

  it('corrupt JSON is replaced by the template (backup is taken by applyPlan)', () => {
    const r = mergeRuntimeConfigText('{ not json', rendered);
    expect(r.text).toBe(rendered);
    expect(r.changed).toBe(true);
    expect(r.report.fallback).toBe('existing-unparseable');
  });

  it('ignores prototype-pollution keys', () => {
    const r = mergeRuntimeConfigText(`${JSON.stringify(tpl).slice(0, -1)},"__proto__":{"polluted":true}}`, rendered);
    expect({}.polluted).toBeUndefined();
    expect(JSON.parse(r.text).polluted).toBeUndefined();
  });
});
