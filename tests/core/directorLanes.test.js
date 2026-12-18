import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  buildDefaultRuntimeConfig, validateRuntimeConfig, resolveDirector, loadRuntimeConfig, inspectRuntimeConfig,
  MODEL_ROLE_TIERS,
} from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { resolveModelTier, MODEL_TIER_BY_CONTRACT } from '../../template_project/.claude/ukit/index/execution-contracts.mjs';
import { applyEscalationToRouteSummary } from '../../template_project/.claude/ukit/index/route-task.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const clone = (o) => JSON.parse(JSON.stringify(o));
const withOrch = (patch) => {
  const c = buildDefaultRuntimeConfig();
  c.orchestration = { ...c.orchestration, ...patch };
  return c;
};

describe('Director binding', () => {
  it('defaults to claude-code with host-default (null) model', () => {
    const c = buildDefaultRuntimeConfig();
    expect(c.orchestration.director).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirector(c)).toEqual({ engine: 'claude-code', model: null });
    expect(validateRuntimeConfig(c).valid).toBe(true);
  });

  it('preserves saved valid choices incl. codex/omp adapters', () => {
    for (const engine of ['claude-code', 'codex', 'omp']) {
      const c = buildDefaultRuntimeConfig({ orchestration: { director: { engine, model: 'my-model' } } });
      expect(validateRuntimeConfig(c).valid).toBe(true);
      expect(resolveDirector(c)).toEqual({ engine, model: 'my-model' });
    }
  });

  it('rejects unknown engine and falls back to default in the resolver', () => {
    const c = withOrch({ director: { engine: 'gemini', model: null } });
    const v = validateRuntimeConfig(c);
    expect(v.valid).toBe(false);
    expect(v.errors.join(' ')).toMatch(/director\.engine/);
    expect(resolveDirector(c)).toEqual({ engine: 'claude-code', model: null });
  });

  it('rejects non-string / empty director model', () => {
    for (const model of [5, '', {}]) {
      expect(validateRuntimeConfig(withOrch({ director: { engine: 'codex', model } })).errors.join(' ')).toMatch(/director\.model/);
    }
  });

  it('rejects out-of-range or non-integer maxConcurrentSubagents', () => {
    for (const v of [0, 9, 2.5, '4']) {
      expect(validateRuntimeConfig(withOrch({ maxConcurrentSubagents: v })).errors.join(' ')).toMatch(/maxConcurrentSubagents/);
    }
    expect(validateRuntimeConfig(withOrch({ maxConcurrentSubagents: 8 })).valid).toBe(true);
  });

  it('rejects unknown tier names in modelRoles values', () => {
    const c = buildDefaultRuntimeConfig();
    c.modelRoles = { ...c.modelRoles, code: 'turbo' };
    expect(validateRuntimeConfig(c).errors.join(' ')).toMatch(/modelRoles\.code/);
  });

  it('invalid director in config.json: doctor path reports it and runtime loads defaults', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'director-'));
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    const cfg = clone(buildDefaultRuntimeConfig());
    cfg.orchestration.director = { engine: 'bogus', model: null };
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(cfg));
    const insp = await inspectRuntimeConfig(dir, { homeDir: dir });
    expect(insp.valid).toBe(false);
    expect(insp.errors.join(' ')).toMatch(/director\.engine/);
    const warn = console.warn; console.warn = () => {};
    try {
      const loaded = await loadRuntimeConfig(dir, { homeDir: dir });
      expect(loaded.orchestration.director).toEqual({ engine: 'claude-code', model: null });
    } finally { console.warn = warn; }
  });
});

describe('seven seeded lane presets', () => {
  const agents = ['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner',
    'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst'];
  const claudeToTier = { haiku: 'lite', sonnet: 'code', opus: 'smart', 'unic-vision': 'vision' };
  const ompRoleToTier = { '@smol': 'lite', '@default': 'code', '@slow': 'smart', '@vision': 'vision' };
  const model = (file) => fs.readFileSync(file, 'utf8').match(/^model:\s*"?([^"\s#]+)/m)?.[1];
  const tpl = path.join(root, 'template_project');

  it('ships exactly these seven definitions in .claude and .omp', () => {
    for (const dir of ['.claude/agents', '.omp/agents']) {
      const names = fs.readdirSync(path.join(tpl, dir)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
      expect(names).toEqual(agents);
    }
  });

  it.each(agents)('%s declares a model mapping to a known tier (claude and omp agree)', (name) => {
    const claudeTier = claudeToTier[model(path.join(tpl, '.claude/agents', `${name}.md`))];
    const ompTier = ompRoleToTier[model(path.join(tpl, '.omp/agents', `${name}.md`))];
    expect(MODEL_ROLE_TIERS.has(claudeTier)).toBe(true);
    expect(ompTier).toBe(claudeTier);
  });

  it('omp roles in modelTiers cover the omp agent models', () => {
    const tiers = buildDefaultRuntimeConfig().orchestration.modelTiers;
    expect(Object.values(tiers).map((t) => `@${t.ompRole}`).sort()).toEqual(Object.keys(ompRoleToTier).sort());
  });
});

describe('workload tiering and escalation', () => {
  it.each([
    ['read and summarize file X / gather evidence', 'tiny-fix', 'lite'],
    ['implement function Y and add a unit test', 'local-build', 'code'],
    ['redesign cross-module architecture / security-sensitive migration', 'review-release', 'smart'],
  ])('%s -> %s -> %s', (_text, mode, tier) => {
    expect(MODEL_TIER_BY_CONTRACT[mode]).toBe(tier);
    expect(resolveModelTier({ executionMode: mode }).tier).toBe(tier);
  });

  it('same failure repeated debugLoopThreshold times escalates exactly one tier', () => {
    const cfg = buildDefaultRuntimeConfig();
    const threshold = cfg.orchestration.escalation.debugLoopThreshold;
    const mk = (n) => ({ executionContract: { modelTier: 'code' }, continuationState: { repeatCount: n } });
    expect(applyEscalationToRouteSummary(mk(threshold - 1), { config: cfg }).escalatedTier).toBeUndefined();
    expect(applyEscalationToRouteSummary(mk(threshold), { config: cfg }).escalatedTier).toBe('smart');
  });
});

describe('update path', () => {
  it('keeps an owner-saved director and modelRoles across a template merge', () => {
    const tpl = fs.readFileSync(path.join(root, 'template_project/ukit/storage/config.json'), 'utf8').replace('{{ukit.version}}', '9.9.9');
    const old = JSON.parse(tpl);
    old.version = '9.9.8';
    old.orchestration.director = { engine: 'omp', model: 'custom-m' };
    old.modelRoles.code = 'smart';
    const out = JSON.parse(mergeRuntimeConfigText(JSON.stringify(old), tpl).text);
    expect(out.orchestration.director).toEqual({ engine: 'omp', model: 'custom-m' });
    expect(out.modelRoles.code).toBe('smart');
    delete old.orchestration.director;
    expect(JSON.parse(mergeRuntimeConfigText(JSON.stringify(old), tpl).text).orchestration.director)
      .toEqual({ engine: 'claude-code', model: null });
  });
});
