import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildTierLane } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import * as routeTask from '../../template_project/.claude/ukit/index/route-task.mjs';

// Regression (controlled E2E pilot): on a real Claude Code run the Tier 3 (Opus) main implemented a
// feature-implementation task inline. Cause: the UserPromptSubmit hook never built `tierLane`, and
// `disallow-by-default` (local-build) lets a smart main work inline. A routed feature-implementation
// playbook is Tier 2 work, and the hook must persist `delegationRequired` for the Stop-side acceptance.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROMPT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'pilot-ellipsize-feature-prompt.txt'), 'utf8');
const BUILD = { modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow-by-default', executionMode: 'local-build' };

describe('buildTierLane — feature-implementation playbook', () => {
  it('smart main hands a feature-implementation build to the Tier 2 worker', () => {
    const lane = buildTierLane({ ...BUILD, playbookId: 'feature-implementation' });
    expect(lane).toMatchObject({ delegationRequired: true, executorTier: 'code', defaultLane: false });
    expect(lane.instruction).toMatch(/code-tier worker \(feature-implementer\)/);
    expect(lane.instruction).toMatch(/^Feature-implementation playbook/);
  });

  it('other playbooks and unknown ids keep the inline-by-policy lane', () => {
    for (const playbookId of [null, 'small-feature', 'bug-fix']) {
      const lane = buildTierLane({ ...BUILD, playbookId });
      expect(lane.delegationRequired).toBeUndefined();
      expect(lane.instruction).toMatch(/^Hand this implementation to a code-tier worker/);
    }
  });

  it('a non-smart main is untouched (the playbook never delegates a Tier 2 session to itself)', () => {
    expect(buildTierLane({ ...BUILD, mainTier: 'code', playbookId: 'feature-implementation' }).instruction).toBeNull();
    expect(buildTierLane({ ...BUILD, mainTier: null, playbookId: 'feature-implementation' }).instruction).toBeNull();
  });

  it('route-task keeps re-exporting the lane helpers', () => {
    expect(routeTask.buildTierLane).toBe(buildTierLane);
  });
});

describe('skill-router hook — real execution persists the tier lane', () => {
  const dirs = [];
  afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

  function project(model) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tierlane-'));
    dirs.push(dir);
    fs.cpSync(path.join(ROOT, 'template_project', '.claude'), path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ model }));
    // The playbook file is resolved from the project's own .ukit/playbooks (no dependency on ~/.ukit).
    fs.cpSync(path.join(ROOT, 'template_user', 'playbooks'), path.join(dir, '.ukit', 'playbooks'), { recursive: true });
    const stage = { stage: 'default' };
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'text.js'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(dir, 'test', 'text.test.js'), "import test from 'node:test';\n");
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node --test test/*.test.js' } }));
    return dir;
  }

  function run(dir, event = { hook_event_name: 'UserPromptSubmit', prompt: PROMPT }) {
    const input = JSON.stringify({ session_id: 'tierlane-test', cwd: dir, ...event });
    const res = spawnSync('bash', [path.join(dir, '.claude', 'hooks', 'skill-router.sh')], {
      input, encoding: 'utf8', timeout: 60000, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ANTHROPIC_MODEL: '' },
    });
    const state = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    return { out: res.stdout, state };
  }

  it('Opus main: Tier lane + handback line printed, delegationRequired persisted', () => {
    const { out, state } = run(project('opus'));
    expect(state.routeSummary.playbookId).toBe('feature-implementation');
    expect(state.routeSummary.tierLane).toMatchObject({ mainTier: 'smart', delegationRequired: true, executorTier: 'code' });
    expect(out).toMatch(/Tier lane: Feature-implementation playbook: hand the implementation to a code-tier worker \(feature-implementer\)/);
    expect(out).toContain(`[ukit-task ${state.taskInstanceId}]`);
  });

  it('Sonnet main: no delegation demand and no handback line', () => {
    const { out, state } = run(project('sonnet'));
    expect(state.routeSummary.tierLane?.delegationRequired).toBeUndefined();
    expect(out).not.toMatch(/Tier lane:/);
    expect(out).not.toMatch(/Handback:/);
  });

  // Pilot run 2: the PreToolUse pass routes from the tool call alone, resolved playbookId=null and
  // overwrote the state — the Stop-side acceptance then read NOT_APPLICABLE and lost delegationRequired.
  it('PreToolUse Edit/Bash of the same task keep the task-owned playbook and tier lane', () => {
    const dir = project('opus');
    const first = run(dir).state;
    const second = run(dir, {
      hook_event_name: 'PreToolUse', tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'src', 'text.js'), old_string: 'a', new_string: 'b' },
    }).state;
    const third = run(dir, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'yarn test' } }).state;
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', 'WORKLOG.md'), '# Worklog\n');
    const docs = run(dir, {
      hook_event_name: 'PreToolUse', tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'docs', 'WORKLOG.md'), old_string: '# Worklog', new_string: '# Worklog\n- x' },
    }).state;
    for (const state of [second, third, docs]) {
      expect(state.taskInstanceId).toBe(first.taskInstanceId);
      expect(state.routeSummary.playbookId).toBe('feature-implementation');
      expect(state.routeSummary.tierLane).toMatchObject({ mainTier: 'smart', delegationRequired: true });
    }
  });

  it('a NEW prompt (new task instance) never inherits the previous task playbook', () => {
    const dir = project('opus');
    const first = run(dir).state;
    const second = run(dir, { hook_event_name: 'UserPromptSubmit', prompt: 'fix the typo in README heading' }).state;
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(second.routeSummary.playbookId).not.toBe('feature-implementation');
    expect(second.routeSummary.tierLane?.instruction ?? '').not.toMatch(/Feature-implementation playbook/);
  });
});
