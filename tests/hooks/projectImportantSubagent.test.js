import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'yaml';

// Claude Code never runs SessionStart for subagents, so delegated workers started
// without PROJECT_IMPORTANT.md. The SubagentStart chain step must hand every
// subagent the same envelope as additionalContext — and never block a spawn.

const ROOT = path.resolve(import.meta.dirname, '../..');
const STEP = path.join(ROOT, 'template_project/.claude/hooks/project-important-subagent.mjs');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const SETTINGS = path.join(ROOT, 'template_project/.claude/settings.json');
const MANIFEST = path.join(ROOT, 'manifests/platform.full.yaml');
const HEADER = '<ukit_project_important source="PROJECT_IMPORTANT.md"';

let tmp;
function seed({ body } = {}) {
  const dir = path.join(tmp, '.claude/ukit/runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['project-important.mjs', 'sensitive-value-scanner.mjs']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, f), path.join(dir, f));
  }
  if (body !== undefined) fs.writeFileSync(path.join(tmp, 'PROJECT_IMPORTANT.md'), body, 'utf8');
}

beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-sub-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('project-important-subagent.mjs — SubagentStart owner-rules injection', () => {
  it('returns SubagentStart additionalContext carrying the full envelope', async () => {
    seed({ body: 'Owner rule: ship to npm.\n' });
    const { runHook } = await import(STEP);
    const out = await runHook({ projectRoot: tmp, payload: { hook_event_name: 'SubagentStart' } });
    expect(out.code).toBe(0);
    const doc = JSON.parse(out.stdout);
    expect(doc.hookSpecificOutput.hookEventName).toBe('SubagentStart');
    expect(doc.hookSpecificOutput.additionalContext).toContain(HEADER);
    expect(doc.hookSpecificOutput.additionalContext).toContain('Owner rule: ship to npm.');
    expect(doc.hookSpecificOutput.additionalContext).toMatch(/MANDATORY project-owner instructions/);
  });

  it('missing owner file passes the frozen warning; missing runtime fails open silently', async () => {
    seed();
    const { runHook } = await import(STEP);
    const missing = await runHook({ projectRoot: tmp });
    expect(missing.code).toBe(0);
    expect(JSON.parse(missing.stdout).hookSpecificOutput.additionalContext)
      .toContain('PROJECT_IMPORTANT.md was not injected: file is missing');
    // A project that never had the runtime (deleting it here would still hit the module cache).
    const bare = path.join(tmp, 'bare');
    fs.mkdirSync(bare);
    expect(await runHook({ projectRoot: bare })).toEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('runs end to end through the chain runner as one valid JSON document', () => {
    seed({ body: 'Owner rule: multi-engine.\n' });
    fs.mkdirSync(path.join(tmp, '.claude/hooks'), { recursive: true });
    const step = path.join(tmp, '.claude/hooks/project-important-subagent.mjs');
    fs.copyFileSync(STEP, step);
    const res = spawnSync('node', [RUNNER, '--emit-verdict', '-', `${step}:8`], {
      input: JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'bug-debugger', cwd: tmp }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(res.status).toBe(0);
    const doc = JSON.parse(res.stdout);
    expect(doc.hookSpecificOutput.additionalContext).toContain('Owner rule: multi-engine.');
  });

  it('is wired into SubagentStart and shipped by the manifest', () => {
    const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    const cmd = settings.hooks?.SubagentStart?.[0]?.hooks?.[0]?.command ?? '';
    expect(cmd).toContain('hook-chain-runner.mjs');
    expect(cmd).toContain('project-important-subagent.mjs":8');
    const manifest = yaml.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const item = manifest.items.find((e) => e.id === 'hook-project-important-subagent');
    expect(item?.targetPath).toBe('.claude/hooks/project-important-subagent.mjs');
    expect(manifest.items.find((e) => e.id === 'claude-settings-json').requires)
      .toContain('hook-project-important-subagent');
  });
});
