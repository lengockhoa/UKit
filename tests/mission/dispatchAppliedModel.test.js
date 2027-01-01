// WP-A (C1/C3): a dispatch records the Director binding it ran under, and an escalated/fallback worker tier is applied to the
// Claude Code Agent call through hookSpecificOutput.updatedInput.model only when that is safe; other engines stay advisory.
// Every case uses a temp project; HOME points at an empty temp dir so no real user settings are read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { claudeHostVersion, dispatchStep as dispatchBound } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { hostHasEffortInput, planEffortApplication, planModelApplication } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

// These cases test the permission-gated escalation/effort path of a dispatch that names no model. An inheriting dispatch is bound to
// its lane tier without a permission decision by default (tests/mission/dispatchInheritBind.test.js), so the bind is switched off here.
const dispatchStep = (o) => dispatchBound({ ...o, config: { ...o.config, orchestration: { ...o.config?.orchestration, bindInheritingDispatch: false } } });

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'wpa-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

const FALLBACK = { orchestration: { director: { engine: 'omp', model: 'dir-model' }, routeFallback: { unavailable: { code: 'quota' } } } };
const payload = (c, id, extra = {}, input = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'fix', prompt: 'Fix the crash in `parseRow` in src/parser.js', ...input }, ...extra });
const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;

describe('dispatch event provenance (C1)', () => {
  it('records the Director binding from the config, and the host default when none is configured', async () => {
    const c = await setup();
    await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'd1') });
    expect(dispatchOf(c, 'd1').director).toEqual({ engine: 'omp', model: 'dir-model' });
    await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'd2') });
    expect(dispatchOf(c, 'd2').director).toEqual({ engine: 'claude-code', model: null });
  });
});

describe('planModelApplication (C3 decision)', () => {
  const base = { engine: 'claude', tier: 'smart', fromTier: 'code', permissionMode: 'default' };
  it.each([
    ['upgrade on Claude Code', {}, { applied: 'applied-host-input', model: 'opus' }],
    ['no tier change', { tier: 'code' }, null],
    ['downgrade', { tier: 'lite', fromTier: 'code' }, { applied: 'advisory', why: 'would-downgrade' }],
    ['explicit caller model', { explicitModel: 'sonnet' }, { applied: 'advisory', why: 'explicit-model' }],
    ['caller model already at tier', { requestedTier: 'smart' }, { applied: 'advisory', why: 'already-at-tier' }],
    ['plan mode', { permissionMode: 'plan' }, { applied: 'advisory', why: 'permission-mode-unknown-or-plan' }],
    ['unknown mode', { permissionMode: '' }, { applied: 'advisory', why: 'permission-mode-unknown-or-plan' }],
    ['ask rule', { askCovered: true }, { applied: 'advisory', why: 'ask-rule-would-be-skipped' }],
    ['omp', { engine: 'omp' }, { applied: 'advisory', why: 'omp-bridge-cannot-rewrite-input' }],
    ['codex', { engine: 'codex' }, { applied: 'advisory', why: 'codex-no-hooks' }],
    ['batch', { batch: true }, { applied: 'advisory', why: 'unsupported-shape' }],
    ['caller model below lane, no tier change', { fromTier: null, requestedTier: 'lite' }, { applied: 'advisory', why: 'model-below-lane' }],
    ['caller model at lane, no tier change', { fromTier: null, requestedTier: 'smart' }, null],
  ])('%s', (_n, over, want) => { expect(planModelApplication({ ...base, ...over })).toEqual(want); });
});

describe('dispatch names where its model comes from', () => {
  it('tells an applied model, the caller, an agent file and a host built-in apart', async () => {
    const c = await setup(); const put = (f, model) => { const p = path.join(c.projectRoot, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `---\nname: x\nmodel: ${model}\n---\nbody model: opus\n`); };
    put('.claude/agents/worker-a.md', 'sonnet  # unic-code'); put('.omp/agents/worker-a.md', '"@slow"'); put('.claude/agents/worker-b.md', 'inherit');
    const from = async (id, config, input, extra) => { await dispatchStep({ projectRoot: c.projectRoot, config, payload: payload(c, id, extra, { run_in_background: true, ...input }) }); return dispatchOf(c, id).modelFrom; };
    expect(await from('m1', FALLBACK, { subagent_type: 'worker-a' })).toBe('ukit:opus');
    expect(await from('m2', {}, { subagent_type: 'worker-a', model: 'haiku' })).toBe('caller');
    expect(await from('m3', {}, { subagent_type: 'worker-a' })).toBe('agent-file:code');
    expect(await from('m3o', {}, { subagent_type: 'worker-a' }, { ukit_harness: 'omp' })).toBe('agent-file:smart');
    expect(await from('m3x', {}, { subagent_type: 'worker-a' }, { ukit_harness: 'codex' })).toBe('host-default');
    expect(await from('m4', {}, { subagent_type: 'worker-b' })).toBe('host-default');
    expect(await from('m5', {}, { subagent_type: 'Explore' })).toBe('host-default');
    expect(await from('m6', {}, { subagent_type: '../worker-a' })).toBe('host-default');
  });
});

describe('dispatch applies a fallback tier to the Claude Agent call (C3)', () => {
  it('returns allow + updatedInput.model and records applied-host-input', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'a1') });
    expect(r.verdict).toMatchObject({ permissionDecision: 'allow', updatedInput: { model: 'opus', description: 'fix' } });
    expect(dispatchOf(c, 'a1').modelApplied).toMatchObject({ applied: 'applied-host-input', model: 'opus', effort: 'not-applicable-on-agent-tool' });
  });

  it('keeps an ask rule for Agent: no updatedInput, recorded advisory', async () => {
    const c = await setup();
    fs.mkdirSync(path.join(c.projectRoot, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, '.claude/settings.json'), JSON.stringify({ permissions: { ask: ['Agent'] } }));
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'a2') });
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'a2').modelApplied).toMatchObject({ applied: 'advisory', why: 'ask-rule-would-be-skipped' });
  });

  it('keeps a deny rule for Agent in project or user settings: no allow, no updatedInput, recorded advisory', async () => {
    const c = await setup();
    fs.mkdirSync(path.join(c.projectRoot, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, '.claude/settings.local.json'), JSON.stringify({ permissions: { deny: ['Agent(general-purpose)'] } }));
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'a5'), managedSettings: [] });
    expect(r.verdict?.permissionDecision).toBeUndefined();
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'a5').modelApplied).toMatchObject({ applied: 'advisory', why: 'deny-rule-would-be-skipped' });
    const d = await setup();
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify({ permissions: { ask: ['Task'], deny: ['Task'] } }));
    await dispatchStep({ projectRoot: d.projectRoot, config: FALLBACK, payload: payload(d, 'a6'), managedSettings: [] });
    expect(dispatchOf(d, 'a6').modelApplied).toMatchObject({ applied: 'advisory', why: 'deny-rule-would-be-skipped' });
  });

  it('honours managed policy: an Agent rule there, or an unreadable managed file, keeps the dispatch advisory', async () => {
    const c = await setup();
    const managed = path.join(home, 'managed-settings.json');
    fs.writeFileSync(managed, JSON.stringify({ permissions: { ask: ['Agent'] } }));
    await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'm1'), managedSettings: [managed] });
    expect(dispatchOf(c, 'm1').modelApplied).toMatchObject({ applied: 'advisory', why: 'ask-rule-would-be-skipped' });
    fs.writeFileSync(managed, '{ not json');
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'm2'), managedSettings: [managed] });
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'm2').modelApplied).toMatchObject({ applied: 'advisory', why: 'deny-rule-would-be-skipped' });
    fs.writeFileSync(managed, JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }));
    const e = await setup();
    const ok = await dispatchStep({ projectRoot: e.projectRoot, config: FALLBACK, payload: payload(e, 'm3'), managedSettings: [managed] });
    expect(ok.verdict).toMatchObject({ permissionDecision: 'allow', updatedInput: { model: 'opus' } });
  });

  it('never overrides an explicit caller model', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'a3', {}, { model: 'sonnet' }) });
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'a3').modelApplied).toMatchObject({ applied: 'advisory', why: 'explicit-model' });
  });

  it('omp stays advisory and never emits updatedInput', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: FALLBACK, payload: payload(c, 'a4', { ukit_harness: 'omp' }) });
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'a4').modelApplied).toMatchObject({ applied: 'advisory', why: 'omp-bridge-cannot-rewrite-input' });
  });

  it('a dispatch with no tier change records no modelApplied and returns no updatedInput', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'a5') });
    expect(r.verdict?.updatedInput).toBeUndefined();
    expect(dispatchOf(c, 'a5').modelApplied).toBeUndefined();
  });

  it('records an explicit advisory when the caller model is below the lane tier without a tier change', async () => {
    const c = await setup();
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: payload(c, 'a6', {}, { model: 'haiku', prompt: 'Decide the architecture for the module boundaries; ambiguous trade-offs; compare options.' }) });
    expect(r.verdict?.updatedInput).toBeUndefined();
    const d = dispatchOf(c, 'a6');
    expect(d).toMatchObject({ tier: 'smart', requestedTier: 'lite' });
    expect(d.modelApplied).toMatchObject({ applied: 'advisory', why: 'model-below-lane' });
  });
});

describe('dispatch applies a justified high effort to the Claude Agent call (V5-05 #361)', () => {
  const DECIDE = { prompt: 'Decide the architecture for the module boundaries; ambiguous trade-offs; compare options.' };
  const transcript = (version, extra = []) => {
    const f = path.join(home, `t-${version}.jsonl`);
    fs.writeFileSync(f, [{ type: 'user', version }, ...extra].map((l) => JSON.stringify(l)).join('\n') + '\n');
    return f;
  };
  const run = async (id, { version = '2.1.332', extra = {}, input = {}, config = {}, managed = [] } = {}) => {
    const c = await setup();
    const p = payload(c, id, { transcript_path: transcript(version), ...extra }, { ...DECIDE, ...input });
    const r = await dispatchStep({ projectRoot: c.projectRoot, config, payload: p, managedSettings: managed });
    return { r, d: dispatchOf(c, id) };
  };

  it('sends effort high for the uncertain assignment only, and keeps every other input', async () => {
    const { r, d } = await run('e1');
    expect(d.effort).toBe('high');
    expect(d.effortApplied).toEqual({ applied: 'applied-host-input', effort: 'high' });
    expect(r.verdict).toMatchObject({ permissionDecision: 'allow', updatedInput: { effort: 'high', description: 'fix', prompt: DECIDE.prompt } });
    expect(r.verdict.updatedInput.model).toBeUndefined();
    expect(r.verdict.permissionDecisionReason).toContain('high effort');
    const plain = await run('e2', { input: { prompt: 'Fix the crash in `parseRow` in src/parser.js' } });
    expect(plain.d.effort).toBe('medium');
    expect(plain.d.effortApplied).toBeUndefined();
    expect(plain.r.verdict?.updatedInput).toBeUndefined();
  });

  it('stays advisory with the exact reason when it cannot be applied safely', async () => {
    const ask = path.join(home, 'managed.json');
    fs.writeFileSync(ask, JSON.stringify({ permissions: { ask: ['Agent'] } }));
    for (const [id, opts, why] of [
      ['n1', { version: '2.1.331' }, 'host-effort-input-not-verified'],
      ['n2', { extra: { transcript_path: undefined } }, 'host-effort-input-not-verified'],
      ['n3', { input: { effort: 'low' } }, 'explicit-effort'],
      ['n8', { input: { subagent_type: 'fork' } }, 'fork-runs-at-parent-effort'],
      ['n4', { extra: { permission_mode: 'plan' } }, 'permission-mode-unknown-or-plan'],
      ['n5', { managed: [ask] }, 'ask-rule-would-be-skipped'],
      ['n6', { extra: { ukit_harness: 'omp' } }, 'omp-bridge-cannot-rewrite-input'],
      ['n7', { extra: { ukit_harness: 'codex' } }, 'codex-no-hooks'],
    ]) {
      const { r, d } = await run(id, opts);
      expect(d.effort, id).toBe('high');
      expect(d.effortApplied, id).toEqual({ applied: 'advisory', why });
      expect(r.verdict?.updatedInput, id).toBeUndefined();
    }
  });

  it('reads the host version from the transcript line itself, not from text a tool printed', () => {
    const f = transcript('2.1.300', [{ type: 'user', message: { content: '{"version":"9.9.9"}' }, toolUseResult: { version: '9.9.9' } }]);
    expect(claudeHostVersion({ transcript_path: f })).toBe('2.1.300');
    expect(['2.1.331', '2.1.332', '2.2.0', '3.0.0', '', 'x'].map(hostHasEffortInput)).toEqual([false, true, true, true, false, false]);
    expect(planEffortApplication({ effort: 'medium', hostVersion: '2.1.332', permissionMode: 'default' })).toBeNull();
  });
});
