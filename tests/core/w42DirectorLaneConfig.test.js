// Wave 4 (N=2): V5-05 Director binding, saved user/project lane settings and validation from config entry to dispatch.
// config.json (project) layered over ~/.ukit/storage/config.json (user) is the normal entry on Claude Code, Codex and omp.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig, resolveDirector, inspectRuntimeConfig, loadRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { buildStatusReport, formatStatusReport } from '../../src/core/status.js';
import { classifyModelTier } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { resolveSubagentCap } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { routeCooldownMs, DEFAULT_ROUTE_COOLDOWN_MS } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, setup } from '../mission/_wp3-helpers.js';

const root = path.resolve(import.meta.dirname, '../..');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); cleanRoots(); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w42-cfg-')); dirs.push(d); return d; };
const writeCfg = (dir, obj) => { fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), typeof obj === 'string' ? obj : JSON.stringify(obj)); };
const template = () => fs.readFileSync(path.join(root, 'template_project/ukit/storage/config.json'), 'utf8').replace('{{ukit.version}}', '9.9.9');
const quiet = async (fn) => { const w = console.warn; const seen = []; console.warn = (m) => seen.push(String(m)); try { return { value: await fn(), seen }; } finally { console.warn = w; } };
const mkProject = () => { const project = tmp(); const home = tmp(); return { project, home }; };

describe('Director engine and default model', () => {
  // V5-05 #41
  it('the built-in default and the shipped template both bind the Director to claude-code with the host default model', () => {
    expect(buildDefaultRuntimeConfig().orchestration.director).toEqual({ engine: 'claude-code', model: null });
    expect(JSON.parse(template()).orchestration.director).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirector(buildDefaultRuntimeConfig())).toEqual({ engine: 'claude-code', model: null });
  });
  // V5-05 #42
  it('the project config owns Director selection over the user layer', async () => {
    const { project, home } = mkProject();
    writeCfg(home, { orchestration: { director: { engine: 'omp', model: 'user-model' } } });
    writeCfg(project, { orchestration: { director: { engine: 'codex', model: null } } });
    const { value } = await quiet(() => loadRuntimeConfig(project, { homeDir: home }));
    expect(resolveDirector(value)).toEqual({ engine: 'codex', model: null });
    writeCfg(project, { orchestration: {} });
    const { value: v2 } = await quiet(() => loadRuntimeConfig(project, { homeDir: home }));
    expect(resolveDirector(v2)).toEqual({ engine: 'omp', model: 'user-model' }); // user layer applies when the project is silent
  });
  // V5-05 #48
  it('the installed status entry point reports the resolved Director engine and model', async () => {
    const { project } = mkProject();
    writeCfg(project, { orchestration: { director: { engine: 'codex', model: null } } });
    const report = await buildStatusReport(project);
    expect(report.director).toEqual({ engine: 'codex', model: null });
    expect([].concat(formatStatusReport(report)).join('\n')).toMatch(/Director:\s+codex \/ model host default/);
  });
  // V5-05 #49
  it('the real config schema rejects an unsupported Director engine with an exact message', () => {
    const c = buildDefaultRuntimeConfig(); c.orchestration.director = { engine: 'gemini', model: null };
    expect(validateRuntimeConfig(c).errors).toContain('orchestration.director.engine must be one of: claude-code, codex, omp.');
    c.orchestration.director = 'codex';
    expect(validateRuntimeConfig(c).errors).toContain('orchestration.director must be an object.');
  });
  // V5-05 #50
  it('a Director change on disk between two reads is picked up by the next read without a restart', async () => {
    const { project, home } = mkProject();
    writeCfg(project, { orchestration: { director: { engine: 'omp', model: 'm1' } } });
    const a = resolveDirector((await quiet(() => loadRuntimeConfig(project, { homeDir: home }))).value);
    writeCfg(project, { orchestration: { director: { engine: 'claude-code', model: 'claude-opus-5' } } });
    const b = resolveDirector((await quiet(() => loadRuntimeConfig(project, { homeDir: home }))).value);
    expect([a, b]).toEqual([{ engine: 'omp', model: 'm1' }, { engine: 'claude-code', model: 'claude-opus-5' }]);
  });
  // V5-05 #55
  it('the ready condition is a valid inspection: an invalid Director makes inspect invalid and the loader keeps the default', async () => {
    const { project, home } = mkProject();
    writeCfg(project, { orchestration: { director: { engine: 'gemini' } } });
    const insp = await inspectRuntimeConfig(project, { homeDir: home });
    expect(insp.valid).toBe(false);
    expect(insp.errors.join(' ')).toMatch(/director\.engine must be one of/);
    const { value, seen } = await quiet(() => loadRuntimeConfig(project, { homeDir: home }));
    expect(resolveDirector(value)).toEqual({ engine: 'claude-code', model: null });
    expect(seen.join(' ')).toMatch(/Invalid UKit runtime config: .*director\.engine/);
  });
  // V5-05 #56
  it('an older stored config with no Director key stays valid and resolves the default', async () => {
    const { project, home } = mkProject();
    const old = JSON.parse(template()); delete old.orchestration.director;
    writeCfg(project, old);
    const insp = await inspectRuntimeConfig(project, { homeDir: home });
    expect(insp.errors).toEqual([]);
    expect(resolveDirector(insp.config)).toEqual({ engine: 'claude-code', model: null });
  });
  // V5-05 #60
  it('a template update keeps the owner Director binding while template-owned keys move to the new version', () => {
    const stored = JSON.parse(template()); stored.version = '1.0.0'; stored.orchestration.director = { engine: 'omp', model: 'pi-model' };
    const out = mergeRuntimeConfigText(JSON.stringify(stored), template());
    const merged = JSON.parse(out.text);
    expect(merged.orchestration.director).toEqual({ engine: 'omp', model: 'pi-model' });
    expect(merged.version).toBe('9.9.9');
    expect(out.report.merged).toBe(true);
  });
});

describe('default and custom lane settings (user and project layers)', () => {
  // V5-05 #101
  it('a user-level custom lane model applies to every project unless the project sets its own', async () => {
    const { project, home } = mkProject();
    writeCfg(home, { orchestration: { modelTiers: { code: { claudeModel: 'user-sonnet' } } } });
    writeCfg(project, {});
    const a = (await quiet(() => loadRuntimeConfig(project, { homeDir: home }))).value;
    expect(a.orchestration.modelTiers.code).toMatchObject({ claudeModel: 'user-sonnet', genericModel: 'unic-code', ompRole: 'default' });
    writeCfg(project, { orchestration: { modelTiers: { code: { claudeModel: 'proj-sonnet' } } } });
    const b = (await quiet(() => loadRuntimeConfig(project, { homeDir: home }))).value;
    expect(b.orchestration.modelTiers.code.claudeModel).toBe('proj-sonnet');
  });
  // V5-05 #102
  it('the default lanes serialize as lite, code and smart with Claude model, generic alias and omp role', () => {
    const t = buildDefaultRuntimeConfig().orchestration.modelTiers;
    expect(t.lite).toEqual({ claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' });
    expect(t.code).toEqual({ claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' });
    expect(t.smart.genericModel).toBe('unic-smart');
    expect(t.smart.ompRole).toBe('slow');
  });
  // V5-05 #104
  it('custom lane values map to their tier and known default names keep mapping without a migration', () => {
    const cfg = { orchestration: { modelTiers: { lite: { claudeModel: 'acme-mini' }, smart: { ompRole: 'thinker' } } } };
    expect(classifyModelTier('acme-mini', cfg)).toBe('lite');
    expect(classifyModelTier('thinker', cfg)).toBe('smart');
    expect(classifyModelTier('claude-opus-5', cfg)).toBe('smart');
    expect(classifyModelTier('unic-code', null)).toBe('code');
    expect(classifyModelTier('acme-mini', null)).toBeNull(); // an unknown name is not guessed into a tier
  });
  // V5-05 #109
  it('a saved project lane is read by the dispatch hook from config.json when no config is passed', async () => {
    const c = await setup('lane-proj');
    writeCfg(c.projectRoot, { orchestration: { modelTiers: { smart: { claudeModel: 'acme-deep' } } } });
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd1', session_id: c.sessionKey, tool_input: { description: 'x', prompt: 'Implement the change in app.js and add a unit test', model: 'acme-deep' } } });
    const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch').data;
    expect(d.requestedTier).toBe('smart');
  });
  // V5-05 #117
  it('project-managed keys in the user layer never override the project', async () => {
    const { project, home } = mkProject();
    writeCfg(home, { agent: 'omp', version: '0.0.1', orchestration: { maxConcurrentSubagents: 2 } });
    writeCfg(project, { agent: 'codex' });
    const { value } = await quiet(() => loadRuntimeConfig(project, { homeDir: home }));
    expect(value.agent).toBe('codex');
    expect(value.orchestration.maxConcurrentSubagents).toBe(2);
    expect(value.version).not.toBe('0.0.1');
  });
  // V5-05 #118
  it('an unreadable user layer is ignored with its parse error reported while the project lane still applies', async () => {
    const { project, home } = mkProject();
    writeCfg(home, '{ not json');
    writeCfg(project, { orchestration: { modelTiers: { lite: { claudeModel: 'proj-mini' } } } });
    const insp = await inspectRuntimeConfig(project, { homeDir: home });
    expect(insp.user.exists).toBe(true);
    expect(insp.user.parseError).toBeTruthy();
    expect(insp.valid).toBe(true);
    expect(insp.config.orchestration.modelTiers.lite.claudeModel).toBe('proj-mini');
  });
  // V5-05 #119
  it('an unparseable project file keeps the failure visible and the loader falls back to defaults', async () => {
    const { project, home } = mkProject();
    writeCfg(project, '{ broken');
    const insp = await inspectRuntimeConfig(project, { homeDir: home });
    expect(insp).toMatchObject({ exists: true, valid: false });
    expect(insp.errors[0]).toMatch(/^config\.json parse error:/);
    const { value } = await quiet(() => loadRuntimeConfig(project, { homeDir: home }));
    expect(value.orchestration.modelTiers.code.claudeModel).toBe('claude-sonnet-5');
  });
  // V5-05 #115
  it('saved lane customisations survive a template update so another session sees the same lanes', () => {
    const stored = JSON.parse(template()); stored.version = '1.0.0';
    stored.orchestration.modelTiers.code.claudeModel = 'proj-sonnet';
    const merged = JSON.parse(mergeRuntimeConfigText(JSON.stringify(stored), template()).text);
    expect(merged.orchestration.modelTiers.code.claudeModel).toBe('proj-sonnet');
    expect(merged.orchestration.modelTiers.lite.claudeModel).toBe(JSON.parse(template()).orchestration.modelTiers.lite.claudeModel);
  });
});

describe('validation from config entry to dispatch', () => {
  // V5-05 #122
  it('an out-of-range worker cap is reported by validation and clamped at dispatch so no over-cap launch happens', async () => {
    const c = buildDefaultRuntimeConfig(); c.orchestration.maxConcurrentSubagents = 99;
    expect(validateRuntimeConfig(c).errors).toContain('orchestration.maxConcurrentSubagents must be an integer between 1 and 8.');
    expect(resolveSubagentCap(c)).toBe(8);
    const s = await setup('cap-clamp');
    writeCfg(s.projectRoot, { orchestration: { maxConcurrentSubagents: 99 } });
    await dispatchStep({ projectRoot: s.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'z', session_id: s.sessionKey, tool_input: { description: 'x', prompt: 'fix typo' } } });
    expect(readEvents(s.projectRoot, s.missionId).find((e) => e.kind === 'dispatch').data.cap).toBe(8);
  });
  // V5-05 #137
  it('an invalid route cooldown is diagnosed and the runtime keeps the default cooldown', () => {
    const c = buildDefaultRuntimeConfig(); c.orchestration.routeCooldownMs = -5;
    expect(validateRuntimeConfig(c).errors).toContain('orchestration.routeCooldownMs must be a positive number.');
    expect(routeCooldownMs(c)).toBe(DEFAULT_ROUTE_COOLDOWN_MS);
    expect(routeCooldownMs({ orchestration: { routeCooldownMs: 1000 } })).toBe(1000);
  });
  // V5-05 #121
  it('mission disabled in config.json stops the dispatch hook from recording anything', async () => {
    const s = await setup('mission-off');
    writeCfg(s.projectRoot, { mission: { enabled: false } });
    const r = await dispatchStep({ projectRoot: s.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'q', session_id: s.sessionKey, tool_input: { description: 'x', prompt: 'fix typo' } } });
    expect(r).toEqual({ ok: true, skipped: true });
    expect(readEvents(s.projectRoot, s.missionId).some((e) => e.kind === 'dispatch')).toBe(false);
  });
  // V5-05 #133
  it('Claude model ids, generic aliases and omp roles each resolve the same worker tier', () => {
    const cfg = buildDefaultRuntimeConfig();
    for (const [tier, e] of Object.entries(cfg.orchestration.modelTiers).filter(([t]) => ['lite', 'code', 'smart'].includes(t))) {
      expect([e.claudeModel, e.genericModel, e.ompRole].map((m) => classifyModelTier(m, cfg))).toEqual([tier, tier, tier]);
    }
  });
  // V5-05 #134
  it('the update merge owns the written file: template-owned keys and the unsafe-eval switch reset, owner keys kept', () => {
    const stored = JSON.parse(template()); stored.version = '1.0.0'; stored.orchestration.allowUnsafeEval = true; stored.orchestration.maxConcurrentSubagents = 4;
    const out = mergeRuntimeConfigText(JSON.stringify(stored), template());
    const merged = JSON.parse(out.text);
    expect(merged.orchestration.allowUnsafeEval).toBe(false);
    expect(out.report.resetSecurityKeys).toEqual(['orchestration.allowUnsafeEval']);
    expect(merged.orchestration.maxConcurrentSubagents).toBe(4);
    expect(merged.version).toBe('9.9.9');
  });
  // V5-05 #139
  it('an unusable stored file is replaced by the template with the exact fallback reason reported', () => {
    expect(mergeRuntimeConfigText('{ nope', template()).report.fallback).toBe('existing-unparseable');
    expect(mergeRuntimeConfigText('[1,2]', template())).toMatchObject({ changed: true, report: { fallback: 'not-an-object' } });
    const bad = JSON.parse(template()); bad.orchestration.director = { engine: 'gemini' };
    const text = JSON.stringify(bad);
    const out = mergeRuntimeConfigText(text, template());
    expect(out).toMatchObject({ text, changed: false });
    expect(out.report.fallback).toMatch(/^merged-config-invalid \(file left untouched\): .*director\.engine/);
  });
});
