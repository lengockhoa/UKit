// Wave 8 (N=5): V5-05 seven seeded presets across the Claude Code and omp adapters, and the real dispatch path
// that classifies the subagent a caller asks for. Every dispatch case runs in its own temp project.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { classifyModelTier, TIER_WORKER_AGENT, SMART_DIRECTION_AGENT } from '../../template_project/.claude/ukit/index/tier-lane.mjs';

afterEach(() => cleanRoots());
const ROOT = path.resolve(__dirname, '../../template_project');
const PRESETS = ['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst'];
const front = (file) => {
  const fm = fs.readFileSync(file, 'utf8').split('---')[1];
  const get = (k) => (fm.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1] || '').replace(/\s+#.*$/, '').replace(/^"|"$/g, '').trim();
  return { name: get('name'), model: get('model'), tools: JSON.parse(get('tools')).map((t) => t.toLowerCase()) };
};
const claude = (n) => front(path.join(ROOT, '.claude/agents', `${n}.md`));
const omp = (n) => front(path.join(ROOT, '.omp/agents', `${n}.md`));
const EDIT = ['edit', 'write', 'ast_edit'];
const cfg = buildDefaultRuntimeConfig();
const AMBIG = 'Implement the cache in src/cache.js; requirements are ambiguous, several interpretations exist';
const pre = (c, id, input, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, config: cfg, payload: { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: id, session_id: c.sessionKey, tool_input: input, ...extra } });
const dispatches = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').map((e) => e.data);

describe('inventory of the seeded presets in each linked adapter', () => {
  // V5-05 #62
  it('exactly the seven seeded presets exist in both the Claude Code and omp adapters under the same names', () => {
    const list = (d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
    expect(list('.claude/agents')).toEqual(PRESETS);
    expect(list('.omp/agents')).toEqual(PRESETS);
    for (const n of PRESETS) expect([claude(n).name, omp(n).name]).toEqual([n, n]);
  });

  // V5-05 #62 #74 #80
  it('each preset Claude model and its omp role classify to the same tier through the real classifier', () => {
    const want = { 'bug-debugger': 'code', 'code-reviewer': 'smart', 'feature-implementer': 'code', 'handoff-planner': 'smart', 'ukit-deep-reasoner': 'smart', 'ukit-small-task-maintainer': 'lite' };
    for (const [n, tier] of Object.entries(want)) {
      expect(classifyModelTier(claude(n).model, cfg)).toBe(tier);
      expect(classifyModelTier(omp(n).model, cfg)).toBe(tier);
    }
  });

  // V5-05 #74
  it('the vision preset is a capability lane in both adapters and is never classified as a cost tier', () => {
    expect(claude('ukit-vision-analyst').model).toBe('unic-vision');
    expect(omp('ukit-vision-analyst').model).toBe('@vision');
    expect(classifyModelTier('unic-vision', cfg)).toBeNull();
    expect(classifyModelTier('@vision', cfg)).toBeNull();
  });

  // V5-05 #62 #73
  it('read-only presets may not edit in either adapter, while the implementer presets can', () => {
    for (const n of ['code-reviewer', 'ukit-deep-reasoner', 'ukit-vision-analyst']) {
      expect(claude(n).tools.filter((t) => EDIT.includes(t))).toEqual([]);
      expect(omp(n).tools.filter((t) => EDIT.includes(t))).toEqual([]);
    }
    for (const n of ['feature-implementer', 'bug-debugger', 'ukit-small-task-maintainer']) {
      expect(claude(n).tools).toContain('edit');
      expect(omp(n).tools).toContain('edit');
    }
  });

  // V5-05 #96 #79
  it('every preset the tier lane names in its instructions exists in both adapters at that tier', () => {
    const named = { ...TIER_WORKER_AGENT, smart: SMART_DIRECTION_AGENT };
    for (const [tier, n] of Object.entries(named)) {
      expect(classifyModelTier(claude(n).model, cfg)).toBe(tier);
      expect(classifyModelTier(omp(n).model, cfg)).toBe(tier);
    }
  });

  // V5-05 #80
  it('the omp role prefix is only notation: @slow, @default and @smol map to the configured ompRole tiers', () => {
    expect(['@smol', '@default', '@slow'].map((r) => classifyModelTier(r, cfg))).toEqual(['lite', 'code', 'smart']);
    const custom = buildDefaultRuntimeConfig({ orchestration: { modelTiers: { lite: { claudeModel: 'x-lite', genericModel: 'g-lite', ompRole: 'tiny' } } } });
    expect(classifyModelTier('@tiny', custom)).toBe('lite');
    expect(classifyModelTier('@', cfg)).toBeNull();
  });
});

describe('the requested preset is classified on the real dispatch path of each engine', () => {
  // V5-05 #93 #74
  it('an omp batch assignment that asks for @smol on an ambiguous task is recorded as a lite request and gets the lane advisory', async () => {
    const c = await setup();
    const r = await pre(c, 'o1', { tasks: [{ agent: 'ukit-small-task-maintainer', name: 'cache', task: AMBIG, model: '@smol' }] }, { ukit_harness: 'omp' });
    expect(dispatches(c)[0]).toMatchObject({ tier: 'smart', requestedTier: 'lite', subagentType: 'ukit-small-task-maintainer' });
    expect(r.verdict.additionalContext).toMatch(/\[lane\] this assignment routes to .* \(smart tier, effort \w+\) but the subagent model is lite tier/);
  });

  // V5-05 #93
  it('the same omp assignment on @slow is recorded as a smart request and gets no lane advisory', async () => {
    const c = await setup();
    const r = await pre(c, 'o2', { tasks: [{ agent: 'ukit-deep-reasoner', name: 'cache', task: AMBIG, model: '@slow' }] }, { ukit_harness: 'omp' });
    expect(dispatches(c)[0]).toMatchObject({ tier: 'smart', requestedTier: 'smart', subagentType: 'ukit-deep-reasoner' });
    expect(r.verdict?.additionalContext || '').not.toContain('[lane]');
  });

  // V5-05 #93 #63
  it('a Claude Code dispatch of code-reviewer on opus is a smart request with no advisory; on haiku it is flagged', async () => {
    const c = await setup();
    const d = await setup('s2');
    const ok = await pre(c, 'c1', { subagent_type: 'code-reviewer', description: 'design', prompt: AMBIG, model: 'opus' });
    const low = await pre(d, 'c2', { subagent_type: 'code-reviewer', description: 'design', prompt: AMBIG, model: 'haiku' });
    const [a] = dispatches(c);
    const [b] = dispatches(d);
    expect(a).toMatchObject({ requestedTier: 'smart', subagentType: 'code-reviewer' });
    expect(b).toMatchObject({ requestedTier: 'lite', subagentType: 'code-reviewer' });
    expect(ok.verdict?.additionalContext || '').not.toContain('[lane]');
    expect(low.verdict.additionalContext).toContain('but the subagent model is lite tier');
  });

  // V5-05 #73 #79
  it('each dispatch records the engine that owns it: the omp bridge stamp, the Codex stamp, or Claude Code by default', async () => {
    const c = await setup();
    await pre(c, 'e1', { subagent_type: 'feature-implementer', description: 'x', prompt: 'fix typo in README' });
    await pre(c, 'e2', { subagent_type: 'feature-implementer', description: 'x', prompt: 'fix typo in docs' }, { ukit_harness: 'codex' });
    await pre(c, 'e3', { tasks: [{ agent: 'feature-implementer', name: 'x', task: 'fix typo in CHANGES' }] }, { ukit_harness: 'omp' });
    await pre(c, 'e4', { subagent_type: 'feature-implementer', description: 'x', prompt: 'fix typo in NOTES' }, { ukit_harness: 'gemini' });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').map((e) => e.engine)).toEqual(['claude', 'codex', 'omp', 'claude']);
  });
});
