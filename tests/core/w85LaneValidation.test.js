// Wave 8 (N=5): V5-05 default and custom worker lane migration, lane setting validation before dispatch, and host overrides.
// Every case uses its own temp project; nothing reads the real user config (homeDir points at an empty temp dir).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig, inspectRuntimeConfig, loadRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { buildStatusReport } from '../../src/core/status.js';
import { classifyModelTier, resolveMainTier } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { setup, cleanRoots } from '../mission/_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); cleanRoots(); });
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w85-lane-')); dirs.push(d); return d; };
const writeCfg = (dir, obj) => { fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(obj)); };
const errorsFor = (modelTiers) => validateRuntimeConfig(buildDefaultRuntimeConfig({ orchestration: { modelTiers } })).errors;
const quiet = async (fn) => { const w = console.warn; const seen = []; console.warn = (m) => seen.push(String(m)); try { return { value: await fn(), seen }; } finally { console.warn = w; } };
const DEFAULT_TIERS = buildDefaultRuntimeConfig().orchestration.modelTiers;

describe('default and custom lane migration through the real config schema', () => {
  // V5-05 #110 #113
  it('an older config that customised only the code lane keeps it and gains the default lite and smart lanes', () => {
    const c = buildDefaultRuntimeConfig({ orchestration: { modelTiers: { code: { claudeModel: 'team-sonnet' } } } });
    expect(c.orchestration.modelTiers.code).toEqual({ claudeModel: 'team-sonnet', genericModel: 'unic-code', ompRole: 'default' });
    expect(c.orchestration.modelTiers.lite).toEqual(DEFAULT_TIERS.lite);
    expect(c.orchestration.modelTiers.smart).toEqual(DEFAULT_TIERS.smart);
    expect(validateRuntimeConfig(c).errors).toEqual([]);
  });

  // V5-05 #110 #116
  it('a config with no lane section is ready as-is: the default lanes validate and classify to their own tier', () => {
    const c = buildDefaultRuntimeConfig({});
    expect(validateRuntimeConfig(c).valid).toBe(true);
    expect(classifyModelTier('claude-haiku-4-5', c)).toBe('lite');
    expect(classifyModelTier('unic-code', c)).toBe('code');
    expect(classifyModelTier('slow', c)).toBe('smart');
  });

  // V5-05 #113 #114
  it('a migrated custom lane model is classified by its configured lane, not by its name family', () => {
    const c = buildDefaultRuntimeConfig({ orchestration: { modelTiers: { lite: { claudeModel: 'opus-mini' } } } });
    expect(classifyModelTier('opus-mini', c)).toBe('lite');
    expect(classifyModelTier('opus-mini', buildDefaultRuntimeConfig({}))).toBe('smart');
  });

  // V5-05 #116 #222
  it('the installed status entry reads the migrated lanes from the saved file, so the ready state is observable', async () => {
    const p = tmpDir();
    writeCfg(p, { orchestration: { modelTiers: { smart: { claudeModel: 'team-opus' } } } });
    const r = await buildStatusReport(p);
    expect(r.directorTrace.workers.smart).toEqual({ claudeModel: 'team-opus', genericModel: 'unic-smart', ompRole: 'slow' });
    expect(r.directorTrace.workers.code).toEqual(DEFAULT_TIERS.code);
  });
});

describe('lane settings are validated before any dispatch uses them', () => {
  // V5-05 #157
  it('a lane model that is not a non-empty string is rejected with the exact key', () => {
    expect(errorsFor({ code: { claudeModel: 42 } })).toEqual(['orchestration.modelTiers.code.claudeModel must be a non-empty string.']);
    expect(errorsFor({ smart: { ompRole: '  ' } })).toEqual(['orchestration.modelTiers.smart.ompRole must be a non-empty string.']);
  });

  // V5-05 #157
  it('a lane entry that is not an object is rejected instead of silently dropping that lane', () => {
    expect(errorsFor({ lite: 'haiku' })).toEqual(['orchestration.modelTiers.lite must be an object with claudeModel, genericModel and ompRole.']);
  });

  // V5-05 #157 #132
  it('the loader refuses an invalid lane config with a warning and runs on the default lanes', async () => {
    const p = tmpDir(); const home = tmpDir();
    writeCfg(p, { orchestration: { modelTiers: { code: { claudeModel: '' } } } });
    const ins = await inspectRuntimeConfig(p, { homeDir: home });
    expect(ins.valid).toBe(false);
    expect(ins.errors).toContain('orchestration.modelTiers.code.claudeModel must be a non-empty string.');
    const { value, seen } = await quiet(() => loadRuntimeConfig(p, { homeDir: home }));
    expect(value.orchestration.modelTiers.code).toEqual(DEFAULT_TIERS.code);
    expect(seen.join('\n')).toMatch(/Invalid UKit runtime config: .*modelTiers\.code\.claudeModel/);
  });

  // V5-05 #135
  it('legitimate existing lane usage stays valid: one model on every lane and an extra capability tier', () => {
    const one = { claudeModel: 'only-model', genericModel: 'only-model', ompRole: 'default' };
    expect(errorsFor({ lite: one, code: one, smart: one })).toEqual([]);
    expect(errorsFor({ vision: { claudeModel: 'unic-vision', fallbackModel: 'claude-sonnet-5', capabilityTier: true } })).toEqual([]);
  });

  // V5-05 #135
  it('a route fallback that names a custom lane model still validates against the migrated lanes', () => {
    const c = buildDefaultRuntimeConfig({ orchestration: { modelTiers: { lite: { claudeModel: 'team-haiku' } }, routeFallback: { prohibited: ['team-haiku'] } } });
    expect(validateRuntimeConfig(c).errors).toEqual([]);
    const bad = buildDefaultRuntimeConfig({ orchestration: { routeFallback: { prohibited: ['team-haiku'] } } });
    expect(validateRuntimeConfig(bad).errors).toEqual(['orchestration.routeFallback.prohibited entry "team-haiku" does not reference a configured tier, model id or omp role.']);
  });
});

describe('host configuration and overrides that affect worker models', () => {
  // V5-05 #66
  it('Claude Code main tier reads ANTHROPIC_MODEL before settings.local.json before settings.json', () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, '.claude'));
    fs.writeFileSync(path.join(root, '.claude/settings.json'), JSON.stringify({ model: 'claude-haiku-4-5' }));
    expect(resolveMainTier({ rootDir: root, env: {} })).toEqual({ tier: 'lite', source: '.claude/settings.json' });
    fs.writeFileSync(path.join(root, '.claude/settings.local.json'), JSON.stringify({ model: 'claude-opus-5' }));
    expect(resolveMainTier({ rootDir: root, env: {} })).toEqual({ tier: 'smart', source: '.claude/settings.local.json' });
    expect(resolveMainTier({ rootDir: root, env: { ANTHROPIC_MODEL: 'claude-sonnet-5' } })).toEqual({ tier: 'code', source: 'env:ANTHROPIC_MODEL' });
  });

  // V5-05 #66
  it('a host override is classified through the project lanes, so a custom lane model is not mistaken by name', () => {
    const root = tmpDir();
    const config = buildDefaultRuntimeConfig({ orchestration: { modelTiers: { lite: { claudeModel: 'opus-mini' } } } });
    expect(resolveMainTier({ rootDir: root, config, env: { ANTHROPIC_MODEL: 'opus-mini' } }).tier).toBe('lite');
  });

  // V5-05 #262
  it('a Claude Code dispatch records the effective worker lane, effort and the requested model classified by project lanes', async () => {
    const c = await setup();
    const config = { orchestration: { modelTiers: { code: { claudeModel: 'my-sonnet', genericModel: 'my-code', ompRole: 'default' } } } };
    await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', session_id: c.sessionKey, tool_input: { description: 'fix', prompt: 'Fix the crash in `parseRow` in src/parser.js', model: 'my-sonnet' } } });
    const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'w1').data;
    expect(d).toMatchObject({ model: 'my-sonnet', tier: 'code', requestedTier: 'code', effort: 'medium' });
  });
});
