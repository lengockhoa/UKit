// Inheriting dispatches (no model; built-in general-purpose/claude/absent type, or an agent file with model inherit) run on their
// lane tier through updatedInput.model alone (no permissionDecision). Explicit models, fork/Explore/Plan, plugin types, batch,
// omp/codex and the toggle `orchestration.bindInheritingDispatch: false` keep the old behaviour.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { agentInheritsModel, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { planModelApplication } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'inh-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

describe('planModelApplication inherit bind (decision)', () => {
  const base = { engine: 'claude', tier: 'lite', inherits: true };
  it.each([
    ['smart -> lite (downgrade)', { tier: 'lite', fromTier: 'smart' }, { applied: 'applied-host-input', model: 'haiku', bind: 'inherit' }],
    ['no fromTier -> code', { tier: 'code' }, { applied: 'applied-host-input', model: 'sonnet', bind: 'inherit' }],
    ['smart lane', { tier: 'smart' }, { applied: 'applied-host-input', model: 'opus', bind: 'inherit' }],
    ['explicit model not overridden', { explicitModel: 'opus' }, null],
    ['batch not bound', { batch: true }, null],
    ['omp not bound', { engine: 'omp' }, null],
    ['codex not bound', { engine: 'codex' }, null],
    ['toggle off', { bindInherit: false }, null],
    ['not inheriting', { inherits: false }, null],
    ['plan mode still binds (no allow needed)', { permissionMode: 'plan', tier: 'code' }, { applied: 'applied-host-input', model: 'sonnet', bind: 'inherit' }],
  ])('%s', (_n, over, want) => { expect(planModelApplication({ ...base, ...over })).toEqual(want); });
  it('existing upgrade path is unchanged (no bind marker)', () => {
    expect(planModelApplication({ engine: 'claude', tier: 'smart', fromTier: 'code', permissionMode: 'default' })).toEqual({ applied: 'applied-host-input', model: 'opus' });
    expect(planModelApplication({ engine: 'claude', tier: 'lite', fromTier: 'code', permissionMode: 'default' })).toEqual({ applied: 'advisory', why: 'would-downgrade' });
  });
});

describe('agentInheritsModel', () => {
  const agentFile = (root, name, body) => { fs.mkdirSync(path.join(root, '.claude', 'agents'), { recursive: true }); fs.writeFileSync(path.join(root, '.claude', 'agents', `${name}.md`), body); };
  it('built-ins inherit; fork/Explore/Plan/plugin types do not', async () => {
    const c = await setup();
    for (const a of ['', 'general-purpose', 'claude']) expect(agentInheritsModel(c.projectRoot, a)).toBe(true);
    for (const a of ['fork', 'Explore', 'Plan', 'claude-code-guide', 'statusline-setup', 'plug:agent']) expect(agentInheritsModel(c.projectRoot, a)).toBe(false);
  });
  it('project agent files follow their model field', async () => {
    const c = await setup();
    agentFile(c.projectRoot, 'pinned', '---\nname: pinned\nmodel: sonnet\n---\nbody');
    agentFile(c.projectRoot, 'loose', '---\nname: loose\nmodel: inherit\n---\nbody');
    agentFile(c.projectRoot, 'none', '---\nname: none\n---\nbody');
    agentFile(c.projectRoot, 'general-purpose', '---\nname: general-purpose\nmodel: haiku\n---\nbody');
    expect(agentInheritsModel(c.projectRoot, 'pinned')).toBe(false);
    expect(agentInheritsModel(c.projectRoot, 'loose')).toBe(true);
    expect(agentInheritsModel(c.projectRoot, 'none')).toBe(true);
    expect(agentInheritsModel(c.projectRoot, 'general-purpose')).toBe(false);
  });
});

describe('dispatchStep inherit bind (verdict)', () => {
  const payload = (c, id, input = {}, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'fix', prompt: 'Fix the crash in `parseRow` in src/parser.js', ...input }, ...extra });
  const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;
  const ALIAS = { lite: 'haiku', code: 'sonnet', smart: 'opus' };

  it('binds the lane tier via updatedInput.model without a permissionDecision', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i1', { subagent_type: 'general-purpose' }) });
    const d = dispatchOf(c, 'i1');
    expect(r.verdict.updatedInput.model).toBe(ALIAS[d.tier]);
    expect(r.verdict.updatedInput.prompt).toContain('parseRow');
    expect(r.verdict).not.toHaveProperty('permissionDecision');
    expect(r.verdict).not.toHaveProperty('permissionDecisionReason');
    expect(r.verdict.additionalContext).toContain(`[lane] UKit bound this dispatch to the ${d.tier} tier (${ALIAS[d.tier]})`);
    expect(d.modelFrom).toBe(`ukit:${ALIAS[d.tier]}`);
  });
  it.each([
    'Commit all current changes with a clear message and push to origin',
    'Sync the branch with origin: pull then push',
    'Commit and push',
    'Commit all current changes and push',
    'git add -A, git commit -m "wip", git push',
    'Pull latest from origin main',
    'Stage everything, commit with message fix: x, push',
    'Push the branch to origin',
    'Commit the staged changes',
  ])('plain git sync/commit/push runs on haiku: %s', async (prompt) => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'g1', { subagent_type: 'general-purpose', description: 'd', prompt }) });
    expect(dispatchOf(c, 'g1').tier).toBe('lite');
    expect(r.verdict.updatedInput.model).toBe('haiku');
    expect(r.verdict).not.toHaveProperty('permissionDecision');
  });
  it.each([
    ['Fix the null check in src/a.js then commit and push', 'code'],
    ['Force push and reset --hard origin', null],
    ['Publish the release to npm and push the tag', null],
    ['git push origin :main', null],
    ['git push -d origin main', null],
    ['git branch -D main and push', null],
    ['commit with message wip force push to main', null],
    ['git commit -n and push', null],
  ])('a git brief that is not a plain chore is not lite: %s', async (prompt, tier) => {
    const c = await setup();
    await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'g2', { subagent_type: 'general-purpose', description: 'd', prompt }) });
    const d = dispatchOf(c, 'g2');
    expect(d.tier).not.toBe('lite');
    if (tier) expect(d.tier).toBe(tier);
  });
  it('a missing subagent_type binds too', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i2') });
    expect(r.verdict?.updatedInput?.model).toBeTruthy();
  });
  it('an explicit model is never overridden', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i3', { subagent_type: 'general-purpose', model: 'opus' }) });
    expect(r.verdict?.updatedInput?.model ?? 'opus').toBe('opus');
    expect(dispatchOf(c, 'i3').modelFrom).toBe('caller');
  });
  it.each(['fork', 'Explore', 'Plan'])('%s is not bound', async (type) => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i4', { subagent_type: type }) });
    expect(r.verdict?.updatedInput?.model).toBeUndefined();
  });
  it.each(['omp', 'codex'])('%s engine is not bound', async (h) => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i5', { subagent_type: 'general-purpose' }, { ukit_harness: h }) });
    expect(r.verdict?.updatedInput?.model).toBeUndefined();
  });
  it('the toggle false disables the bind', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: { orchestration: { bindInheritingDispatch: false } }, payload: payload(c, 'i6', { subagent_type: 'general-purpose' }) });
    expect(r.verdict?.updatedInput?.model).toBeUndefined();
  });
  it('a justified high effort together with the bind keeps the allow path and carries both model and effort', async () => {
    const c = await setup();
    const tf = path.join(home, 't.jsonl'); fs.writeFileSync(tf, `${JSON.stringify({ type: 'user', version: '2.1.332' })}\n`);
    const prompt = 'Decide the architecture for the module boundaries; ambiguous trade-offs; compare options.';
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'i7', { subagent_type: 'general-purpose', prompt }, { transcript_path: tf }) });
    const d = dispatchOf(c, 'i7');
    expect(d.effortApplied).toEqual({ applied: 'applied-host-input', effort: 'high' });
    expect(r.verdict).toMatchObject({ permissionDecision: 'allow', updatedInput: { effort: 'high', model: ALIAS[d.tier], prompt } });
  });
  it('a non-boolean toggle is a config error', () => {
    const v = validateRuntimeConfig({ orchestration: { bindInheritingDispatch: 'no' } });
    expect(JSON.stringify(v)).toContain('orchestration.bindInheritingDispatch');
  });
});
