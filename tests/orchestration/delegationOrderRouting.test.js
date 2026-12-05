// Live omp run: "...Delegate the implementation to a worker agent, then verify the integrated result
// by running node --test tests/ yourself." resolved to the small-feature fast path (explicit local
// target → subagents suppressed), so the Tier 3 main got no delegation obligation and implemented the
// follow-up edits itself. An explicit delegation order is an opt-in to the orchestrated path; the same
// task WITHOUT the order keeps the lightweight fast path. Also covers the omp harness stamp
// (pi.exec drops its environment option) and the subagent-session lane.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolvePlaybookId, hasDelegationOrder } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import * as canonical from '../../src/index/playbookRegistry.js';
import { buildTierLane } from '../../template_project/.claude/ukit/index/tier-lane.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROMPT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'omp', 'slugify-delegation-prompt.txt'), 'utf8');
const WITHOUT_ORDER = PROMPT.replace('Delegate the implementation to a worker agent, then verify', 'Then verify');
const route = (resolver, promptText) => resolver({ promptText, executionMode: 'local-fix', targetFile: 'src/slug.js', projectRoot: ROOT });

describe('hasDelegationOrder', () => {
  it.each([
    PROMPT,
    'Implement the parser. Delegate this to a subagent and review its diff.',
    'Please use a worker to implement the cache layer, then run the tests yourself.',
    'Use a sub-agent to implement the export and verify afterwards.',
    'hãy giao cho worker làm phần này',
  ])('order: %s', (text) => expect(hasDelegationOrder(text)).toBe(true));

  it.each([
    'Add a worker thread pool to the queue and write tests.',
    'Implement the delegate pattern for the event emitter.',
    "Implement slugify. Don't delegate this, do it yourself.",
    'Add retries; do not use a subagent for this.',
    'Fix the agent loader without delegation.',
    '',
  ])('no order: %s', (text) => expect(hasDelegationOrder(text)).toBe(false));
});

describe('Playbook routing for the real omp prompt', () => {
  it('explicit delegation order → feature-implementation (was small-feature on the fast path)', async () => {
    const r = await route(resolvePlaybookId, PROMPT);
    expect(r).toMatchObject({ playbookId: 'feature-implementation', fastPath: 'none' });
  });

  it('the same task without the order keeps the lightweight small-feature fast path', async () => {
    const r = await route(resolvePlaybookId, WITHOUT_ORDER);
    expect(r).toMatchObject({ playbookId: 'small-feature', fastPath: 'small-feature' });
  });

  it('a delegation word on a trivial non-change ask does not escalate', async () => {
    const r = await resolvePlaybookId({ promptText: 'fix the typo in README heading', executionMode: 'local-fix', projectRoot: ROOT });
    expect(r.playbookId).not.toBe('feature-implementation');
  });

  it('src/ canonical registry and the runtime mirror resolve identically', async () => {
    expect(await route(canonical.resolvePlaybookId, PROMPT)).toMatchObject({ playbookId: 'feature-implementation', fastPath: 'none' });
    expect(await route(canonical.resolvePlaybookId, WITHOUT_ORDER)).toMatchObject({ playbookId: 'small-feature' });
  });
});

describe('buildTierLane — subagent session', () => {
  const BUILD = { modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow-by-default', executionMode: 'local-build', playbookId: 'feature-implementation' };
  it('main session: delegation required; the worker session executes and is never told to delegate onward', () => {
    expect(buildTierLane(BUILD)).toMatchObject({ delegationRequired: true, executorTier: 'code' });
    const child = buildTierLane({ ...BUILD, subagentSession: true });
    expect(child.delegationRequired).toBeUndefined();
    expect(child).toMatchObject({ instruction: null, subagentSession: true, executorTier: 'code' });
  });
});

describe('skill-router hook on omp (real execution)', () => {
  const dirs = [];
  afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

  function project() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-route-'));
    dirs.push(dir);
    fs.cpSync(path.join(ROOT, 'template_project', '.claude'), path.join(dir, '.claude'), { recursive: true });
    // A STALE Claude-side model must not decide the omp main tier (the live symptom).
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ model: 'sonnet' }));
    fs.cpSync(path.join(ROOT, 'template_user', 'playbooks'), path.join(dir, '.ukit', 'playbooks'), { recursive: true });
    const stage = { stage: 'default' };
    fs.mkdirSync(path.join(dir, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ decisionPlane: { stage: 'off' }, routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'cache', 'session-main-model.json'), JSON.stringify({ harness: 'omp', session: 'omp-route', model: 'unic-smart', role: 'slow', selected: true }));
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'slug.js'), 'export const slugify = (s) => s;\n');
    fs.writeFileSync(path.join(dir, 'tests', 'slug.test.js'), "import test from 'node:test';\n");
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node --test tests/' } }));
    return dir;
  }

  // omp's hook children carry no UKIT_HARNESS of their own (the live defect); the harness reaches the
  // router only through the runner's payload stamp, exercised end to end in the last describe.
  function runRouter(dir, { harness = 'omp', extra = {} } = {}) {
    const payload = JSON.stringify({ session_id: 'omp-route', cwd: dir, hook_event_name: 'UserPromptSubmit', prompt: PROMPT, ...extra });
    const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, ANTHROPIC_MODEL: '' };
    delete env.UKIT_HARNESS;
    if (harness) env.UKIT_HARNESS = harness;
    const res = spawnSync('bash', [path.join(dir, '.claude', 'hooks', 'skill-router.sh')], { input: payload, encoding: 'utf8', timeout: 60000, env, cwd: dir });
    const state = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    return { res, state, out: res.stdout };
  }

  it('real prompt: playbook + delegation required, main tier from the omp session record (not .claude/settings.json), omp wording', () => {
    const { res, state, out } = runRouter(project());
    expect(res.status).toBe(0);
    expect(state.routeSummary.playbookId).toBe('feature-implementation');
    expect(state.routeSummary.tierLane).toMatchObject({ mainTier: 'smart', mainTierSource: 'omp-session', delegationRequired: true, executorTier: 'code' });
    expect(out).toMatch(/Tier lane: Feature-implementation playbook: hand the implementation to a code-tier worker/);
    // UKit v4: delegation is guidance only — it never promises or performs a source-edit refusal.
    expect(out).toMatch(/Delegation preferred: dispatch the Tier 2 worker/);
    expect(out).toMatch(/inline writes are not refused/);
    expect(out).not.toMatch(/Delegation gate: source\/test writes/);
  });

  it('per-tool routing retains the original task, Playbook and delegation obligation', () => {
    const dir = project();
    const first = runRouter(dir).state;
    for (const [tool_name, tool_input] of [
      ['Read', { file_path: path.join(dir, 'src/slug.js') }],
      ['Edit', { file_path: path.join(dir, 'src/slug.js'), old_string: 's', new_string: 's.trim()' }],
      ['Bash', { command: 'node --test tests/' }],
    ]) {
      const { res, state } = runRouter(dir, { extra: { hook_event_name: 'PreToolUse', prompt: undefined, tool_name, tool_input } });
      expect(res.status).toBe(0);
      expect(state.taskInstanceId).toBe(first.taskInstanceId);
      expect(state.routeSummary.playbookId).toBe('feature-implementation');
      expect(state.routeSummary.tierLane).toMatchObject({ delegationRequired: true, executorTier: 'code' });
    }
  });

  it('without the harness the stale Claude settings decide the tier (documents the live defect)', () => {
    const { state } = runRouter(project(), { harness: null });
    expect(state.routeSummary.tierLane?.mainTier).not.toBe('smart');
    expect(state.routeSummary.tierLane?.delegationRequired).toBeUndefined();
  });

  it('a subagent session on the same prompt is the executor: no delegation, no onward hand-off', () => {
    const { state, out } = runRouter(project(), { extra: { ukit_subagent_session: true } });
    expect(state.routeSummary.tierLane).toMatchObject({ subagentSession: true, instruction: null });
    expect(state.routeSummary.tierLane.delegationRequired).toBeUndefined();
    expect(out).not.toMatch(/Tier lane:/);
  });

  it('the same task without the order stays lightweight: no delegation obligation', () => {
    const { state } = runRouter(project(), { extra: { prompt: WITHOUT_ORDER } });
    expect(state.routeSummary.playbookId).toBe('small-feature');
    expect(state.routeSummary.tierLane?.delegationRequired).toBeUndefined();
  });

  describe('hook-chain-runner harness stamp', () => {
    const RUNNER = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
    function seen(stamp) {
      const dir = project();
      const out = path.join(dir, 'seen.txt');
      const step = path.join(dir, '.claude', 'hooks', 'probe.sh');
      fs.writeFileSync(step, `#!/bin/bash\ncat >/dev/null\nprintf '%s' "\${UKIT_HARNESS:-unset}" > "${out}"\nexit 0\n`, { mode: 0o755 });
      const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
      delete env.UKIT_HARNESS;
      const payload = { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'x', cwd: dir, ...(stamp === undefined ? {} : { ukit_harness: stamp }) };
      const res = spawnSync('node', [RUNNER, '--emit-verdict', '-', step], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 60000, env, cwd: dir });
      return { status: res.status, harness: fs.readFileSync(out, 'utf8') };
    }
    it('payload ukit_harness reaches the .sh step (pi.exec drops its env option)', () => {
      expect(seen('omp')).toEqual({ status: 0, harness: 'omp' });
    });
    it('no stamp leaves the harness untouched; a malformed stamp is ignored', () => {
      expect(seen(undefined).harness).toBe('unset');
      expect(seen('OMP; echo x').harness).toBe('unset');
    });
  });
});
