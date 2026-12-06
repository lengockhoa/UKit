// OMP bridge gates run as .mjs step modules only (the .sh wrappers are retired): .env edits and
// destructive Bash are still blocked through the same hook-chain-runner path the bridge spawns.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOOK_EVENT_MAP, FAIL_CLOSED_SCRIPTS } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-mjs-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
const chain = (step, payload) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:8`], { input: JSON.stringify(payload), env, encoding: 'utf8' });

describe('omp bridge gates are .mjs only', () => {
  it('no retired .sh gate remains in the bridge chains or fail-closed set', () => {
    const retired = /(protect-files|pre-edit-backup|stale-spec-guard|verification-guard|auto-allow-bash|context-hardcap-gate|block-dangerous)\.sh$/;
    expect(JSON.stringify(HOOK_EVENT_MAP)).not.toMatch(/(protect-files|block-dangerous)\.sh/);
    expect([...FAIL_CLOSED_SCRIPTS].filter((s) => retired.test(s))).toEqual([]);
    expect(FAIL_CLOSED_SCRIPTS.has('protect-files.mjs')).toBe(true);
    expect(FAIL_CLOSED_SCRIPTS.has('block-dangerous.mjs')).toBe(true);
    for (const f of ['protect-files', 'block-dangerous']) expect(fs.existsSync(path.join(ROOT, `template_project/.claude/hooks/${f}.sh`))).toBe(false);
  });

  it('protect-files.mjs blocks an .env edit', () => {
    const r = chain('protect-files.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(PROJ, '.env') } });
    expect(r.stdout).toContain('permissionDecision');
    expect(r.stdout).not.toContain('"permissionDecision":"allow"');
  });

  it('block-dangerous.mjs blocks a recursive-force delete of root', () => {
    const cmd = 'r' + 'm -r' + 'f /';
    const r = chain('block-dangerous.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd } });
    expect(r.stdout).toContain('permissionDecision');
  });

  it('block-dangerous.mjs lets a safe command through', () => {
    const r = chain('block-dangerous.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect(r.stdout).not.toContain('permissionDecision');
  });
});
