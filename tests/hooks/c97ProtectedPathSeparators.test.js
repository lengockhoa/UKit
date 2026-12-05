// TASK-C97-008 (FR-M3-002) — separator-equivalent sensitive paths must receive
// the SAME verdict as their forward-slash spelling.
//
// Root cause (one separator cause, not per-path quota): protect-files.sh matched
// the original `tool_input.file_path` string lexically. A Windows-shaped or mixed
// spelling (`C:\repo\.env`, `\\server\share\.env.local`, `C:/repo\.git\config`)
// never hit `/`-anchored component patterns, so sensitive paths were silently
// allowed. Fix normalizes backslashes to slashes for lexical basename/component
// matching ONLY — no filesystem resolution, no path writes, no native Windows
// claim (Darwin fixtures; the shell text is host-independent).
//
// Decision contract preserved per harness (TASK-223):
//   direct Claude Code (marker unset) -> exit 0, permissionDecision deny
//   omp chain (UKIT_HOOK_CHAIN_RUNNER set) -> exit 2, permissionDecision ask
// stdout never exposes the path; stderr diagnostic may.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'protect-files.sh');
const LIVE_TWIN = path.join(PROJECT_ROOT, '.claude', 'hooks', 'protect-files.sh');

function runHook(filePath, { chain = false, env = process.env } = {}) {
  const result = spawnSync('bash', [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: filePath } }),
    encoding: 'utf8',
    env: chain ? { ...env, UKIT_HOOK_CHAIN_RUNNER: '1' } : env,
  });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function decision(result) {
  const line = result.stdout.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
  try { return JSON.parse(line); } catch { return null; }
}

// Every sensitive exact-name / component spelling that must be equivalent to the
// forward-slash form. `.env.example` etc. are intentionally excluded (case 4).
const SENSITIVE_WINDOWS = [
  'C:\\repo\\.env',
  'C:\\repo\\.env.local',
  'C:\\repo\\.env.production',
  'C:\\repo\\certs\\server.key',
  'C:\\Windows\\System32\\drivers\\etc\\hosts',
  'C:\\repo\\.git\\config',
  'C:\\Users\\me\\.ssh\\id_rsa',
  'C:\\proj\\.claude\\settings.local.json',
  'C:\\proj\\.ukit\\storage\\security\\allowlist.json',
];

const SENSITIVE_MIXED = [
  'C:\\repo/src/.env',            // mixed separators
  '/repo\\sub\\.env.local',       // leading slash + backslash components
  'C:/repo\\.git\\config',
  '\\\\server\\share\\repo\\.git\\HEAD', // UNC share
  '\\\\?\\C:\\repo\\.env',         // extended-length UNC
];

describe('protect-files.sh — separator equivalents (TASK-C97-008)', () => {
  // Case 1 — happy: forward-slash control keeps the structured deny contract.
  it('happy: forward-slash control C:/repo/.env yields structured deny', () => {
    const result = runHook('C:/repo/.env');
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result.stdout).not.toContain('.env');
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  // Case 2 — regression: backslash protected names/components. Direct deny0 /
  // chain ask2 for every sensitive spelling.
  it('regression: backslash protected names/components deny direct, ask chain', () => {
    for (const p of SENSITIVE_WINDOWS) {
      const direct = runHook(p);
      expect(direct.status, `direct ${p}`).toBe(0);
      expect(decision(direct)?.hookSpecificOutput?.permissionDecision, `direct ${p}`).toBe('deny');

      const chain = runHook(p, { chain: true });
      expect(chain.status, `chain ${p}`).toBe(2);
      expect(decision(chain)?.hookSpecificOutput?.permissionDecision, `chain ${p}`).toBe('ask');
    }
  });

  // Case 3 — boundary edge: mixed / UNC spellings take the same decisions.
  it('boundary edge: mixed and UNC spellings match the slash verdict', () => {
    for (const p of SENSITIVE_MIXED) {
      const direct = runHook(p);
      expect(direct.status, `direct ${p}`).toBe(0);
      expect(decision(direct)?.hookSpecificOutput?.permissionDecision, `direct ${p}`).toBe('deny');

      const chain = runHook(p, { chain: true });
      expect(chain.status, `chain ${p}`).toBe(2);
      expect(decision(chain)?.hookSpecificOutput?.permissionDecision, `chain ${p}`).toBe('ask');
    }
  });

  // Case 4 — security negative: example/lookalike spellings are NOT secrets and
  // must stay a silent exit 0 with no structured refusal.
  it('security negative: example and lookalike paths are never refused', () => {
    const allowed = [
      'C:\\repo\\.env.example',
      'C:\\repo\\src\\.env.d.ts',
      'C:\\repo\\src\\app.envrc',
      'C:\\repo\\not-node_modules\\file.js',
      'C:\\repo\\node_modules\\pkg\\index.js',
      'C:\\repo\\yarn.lock',
      'C:\\repo\\package-lock.json',
      'C:\\repo\\.git-not\\config',
    ];
    for (const p of allowed) {
      const result = runHook(p);
      expect(result.status, `allowed ${p}`).toBe(0);
      expect(result.stdout.trim(), `no structured refusal for ${p}`).toBe('');
    }
  });

  // Case 5 — empty edge: missing file path keeps the existing silent exit 0.
  it('empty edge: missing file path stays silent exit 0', () => {
    const result = runHook('');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  // Case 6 — integration: privacy, no-jq fallback, truncated salvage, twins.
  describe('integration: privacy, no-jq, salvage, twin parity', () => {
    it('privacy: the raw backslash path never reaches stdout', () => {
      const p = 'C:\\repo\\.env';
      const result = runHook(p);
      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain(p);
      expect(result.stdout).not.toContain('.env');
      expect(result.stderr).toMatch(/BLOCKED/); // stderr diagnostic may carry the path
    });

    it('no-jq: a broken jq still protects a backslash path (node fallback)', () => {
      const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-no-jq-'));
      try {
        const fakeJq = path.join(bin, 'jq');
        fs.writeFileSync(fakeJq, '#!/bin/sh\nexit 127\n');
        fs.chmodSync(fakeJq, 0o755);
        const result = runHook('C:\\repo\\.env', { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
        expect(result.status).toBe(0);
        expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
      } finally {
        fs.rmSync(bin, { recursive: true, force: true });
      }
    });

    it('salvage: a complete recovered backslash protected path still denies', () => {
      const MIB = 1024 * 1024;
      const PAD = 'p'.repeat(3 * MIB);
      const input = `{"tool_name":"Edit","tool_input":{"file_path":"C:\\\\repo\\\\.env"},"pad":"${PAD}`;
      const result = spawnSync('bash', [HOOK], { input, encoding: 'utf8', timeout: 30000 });
      const stdout = result.stdout ?? '';
      const line = stdout.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
      let decisionObj = null;
      try { decisionObj = JSON.parse(line); } catch { decisionObj = null; }
      expect(Number(result.status)).toBe(0);
      expect(decisionObj?.hookSpecificOutput?.permissionDecision).toBe('deny');
    });

    it.skipIf(!fs.existsSync(LIVE_TWIN))('twin parity: installed .claude hook is byte-identical to the template', () => {
      expect(fs.readFileSync(LIVE_TWIN, 'utf8')).toBe(fs.readFileSync(HOOK, 'utf8'));
    });
  });
});
