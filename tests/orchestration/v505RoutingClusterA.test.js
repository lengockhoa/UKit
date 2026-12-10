import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDefaultRuntimeConfig, resolveDirector, validateRuntimeConfig, DEFAULT_DIRECTOR,
} from '../../src/core/runtimeConfig.js';
import { classifyModelTier, buildTierLane } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { resolveModelTier, MODEL_TIER_BY_CONTRACT } from '../../template_project/.claude/ukit/index/execution-contracts.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const tpl = path.join(root, 'template_project');
const cfgWith = (director) => {
  const c = buildDefaultRuntimeConfig();
  if (director === undefined) delete c.orchestration.director;
  else c.orchestration.director = director;
  return c;
};

describe('V5-05 director schema semantics', () => {
  // V5-05 #45: absent, null, inherited and explicit values differ in the supported schema
  it('absent director, null model and explicit model resolve to three distinct outcomes', () => {
    expect(resolveDirector(cfgWith(undefined))).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirector(cfgWith({ engine: 'codex', model: null }))).toEqual({ engine: 'codex', model: null });
    expect(resolveDirector(cfgWith({ engine: 'codex', model: 'gpt-x' }))).toEqual({ engine: 'codex', model: 'gpt-x' });
  });

  // V5-05 #45: a model without a valid engine is not inherited as if it were explicit
  it('a model attached to an unknown or missing engine is dropped, not inherited', () => {
    expect(resolveDirector(cfgWith({ model: 'orphan' })).model).toBeNull();
    expect(resolveDirector(cfgWith({ engine: 'nope', model: 'orphan' }))).toEqual({ engine: 'claude-code', model: null });
  });

  // V5-05 #2 / #47: Director stays on Claude Code with model null by default
  it('default director is Claude Code with a null model and the default object is frozen', () => {
    expect(DEFAULT_DIRECTOR).toEqual({ engine: 'claude-code', model: null });
    expect(Object.isFrozen(DEFAULT_DIRECTOR)).toBe(true);
    expect(resolveDirector(null)).toEqual({ engine: 'claude-code', model: null });
    expect(buildDefaultRuntimeConfig().orchestration.director.model).toBeNull();
  });

  // V5-05 #126: an invalid update leaves the resolver on eligible defaults and does not mutate the saved config
  it('an invalid director update is reported while the resolver keeps eligible defaults', () => {
    const c = cfgWith({ engine: 'claude-code', model: 42 });
    expect(validateRuntimeConfig(c).valid).toBe(false);
    expect(resolveDirector(c)).toEqual({ engine: 'claude-code', model: null });
    expect(c.orchestration.director.model).toBe(42);
  });
});

describe('V5-05 canonical tier keys and classes', () => {
  // V5-05 #83: canonical keys and enum values are preserved
  it('modelTiers keeps the canonical keys and omp role enum', () => {
    const tiers = buildDefaultRuntimeConfig().orchestration.modelTiers;
    expect(Object.keys(tiers)).toEqual(['lite', 'code', 'smart', 'vision']);
    expect(Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, v.ompRole]))).toEqual({
      lite: 'smol', code: 'default', smart: 'slow', vision: 'vision',
    });
    expect(buildDefaultRuntimeConfig().orchestration.escalation.tierOrder).toEqual(['lite', 'code', 'smart']);
  });

  // V5-05 #153: haiku/lite, sonnet/code, opus/smart classes are recognised
  it.each([
    ['claude-haiku-4-5', 'lite'], ['unic-lite', 'lite'], ['smol', 'lite'],
    ['claude-sonnet-5', 'code'], ['unic-code', 'code'], ['default', 'code'],
    ['claude-opus-5', 'smart'], ['unic-smart', 'smart'], ['slow', 'smart'],
  ])('classifies %s as %s', (model, tier) => {
    expect(classifyModelTier(model)).toBe(tier);
  });

  // V5-05 #145: names that merely look like tiers are not assumed capable
  it('unknown names and the vision capability alias are not mapped to a cost tier', () => {
    expect(classifyModelTier('totally-unknown')).toBeNull();
    expect(classifyModelTier('unic-vision', buildDefaultRuntimeConfig())).toBeNull();
    expect(classifyModelTier('')).toBeNull();
  });

  // V5-05 #144: architecture / high-risk migration routes to smart, read-only gathering to lite
  it('review-release (architecture or risky migration) maps to smart and tiny-fix to lite', () => {
    expect(MODEL_TIER_BY_CONTRACT['review-release']).toBe('smart');
    expect(MODEL_TIER_BY_CONTRACT['tiny-fix']).toBe('lite');
    expect(Object.values(MODEL_TIER_BY_CONTRACT).every((t) => ['lite', 'code', 'smart'].includes(t))).toBe(true);
  });
});

describe('V5-05 effort is evidence based', () => {
  // V5-05 #161: effort rises only with complexity evidence, never through risk alone
  it('effort stays at the tier default without evidence and becomes high only with evidence', () => {
    expect(resolveModelTier({ executionMode: 'local-build' }).effort).toBe('medium');
    expect(resolveModelTier({ executionMode: 'local-build', riskFloor: { floor: 'high-risk' } }).effort).toBe('medium');
    expect(resolveModelTier({ executionMode: 'local-build', complexityEvidence: true }).effort).toBe('high');
    expect(resolveModelTier({ executionMode: 'tiny-fix' }).effort).toBe('low');
  });

  // V5-05 #172: capability change between decision and execution is reflected (advisory when the host cannot bind)
  it('binding capability decides advisory-only; unknown modes stay unrouted', () => {
    expect(resolveModelTier({ executionMode: 'local-build' }).advisoryOnly).toBe(true);
    expect(resolveModelTier({ executionMode: 'local-build', hostCapabilities: { canBindModel: true, canBindEffort: true } }).advisoryOnly).toBe(false);
    expect(resolveModelTier({ executionMode: 'local-build', hostCapabilities: { canBindModel: true } }).advisoryOnly).toBe(true);
    expect(resolveModelTier({ executionMode: 'made-up' })).toEqual({ tier: null, effort: null, advisoryOnly: true });
  });

  // V5-05 #161: the dispatch lane carries high effort only as a dispatch parameter
  it('a dispatch lane carries effort high only with complexity evidence', () => {
    const base = { modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'shared-edit' };
    expect(buildTierLane(base).effort).toBeUndefined();
    const high = buildTierLane({ ...base, complexityHigh: true });
    expect(high).toMatchObject({ effort: 'high', effortBinding: 'dispatch-param-only' });
    expect(high.instruction).toMatch(/effort="high"/);
  });
});

describe('V5-05 seven presets are valid and duplicate free', () => {
  const dirs = ['.claude/agents', '.omp/agents'];
  const read = (dir, file) => fs.readFileSync(path.join(tpl, dir, file), 'utf8');

  // V5-05 #92: all seven canonical presets are valid and duplicate-free
  it('each preset declares a frontmatter name equal to its file name, with no duplicates', () => {
    for (const dir of dirs) {
      const files = fs.readdirSync(path.join(tpl, dir)).filter((f) => f.endsWith('.md'));
      const names = files.map((f) => read(dir, f).match(/^name:\s*(\S+)/m)?.[1]);
      expect(names).toEqual(files.map((f) => f.slice(0, -3)));
      expect(new Set(names).size).toBe(7);
    }
  });

  // V5-05 #83: preset keys are canonical (every agent has name, description, model)
  it('every preset has the required frontmatter keys in both hosts', () => {
    for (const dir of dirs) {
      for (const file of fs.readdirSync(path.join(tpl, dir)).filter((f) => f.endsWith('.md'))) {
        const fm = read(dir, file).split('---')[1];
        for (const key of ['name', 'description', 'model']) expect(fm, `${dir}/${file} ${key}`).toMatch(new RegExp(`^${key}:`, 'm'));
      }
    }
  });

  // V5-05 #144: the deep reasoner and reviewer sit on the smart class, the small-task maintainer on lite
  it('judgment presets bind smart, the small-task maintainer binds lite, implementers bind code', () => {
    const model = (n) => read('.claude/agents', `${n}.md`).match(/^model:\s*(\w[\w-]*)/m)[1];
    expect(model('ukit-deep-reasoner')).toBe('opus');
    expect(model('code-reviewer')).toBe('opus');
    expect(model('ukit-small-task-maintainer')).toBe('haiku');
    expect(model('feature-implementer')).toBe('sonnet');
  });
});
