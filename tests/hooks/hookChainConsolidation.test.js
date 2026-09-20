// TASK-234 — consolidated settings.json hook groups through hook-chain-runner.
// Covers: per-script `:N` timeout suffix, --emit-verdict stdout/exit semantics,
// fail-closed posture, and settings.json group→runner wiring.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'templates/.claude/ukit/runtime/hook-chain-runner.mjs');
const SETTINGS = path.join(ROOT, 'templates/.claude/settings.json');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'chain-'));
}

function writeScript(dir, name, body) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, input = '{}') {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
  });
}

describe('hook-chain-runner :N per-script timeout suffix', () => {
  it('parses script:N and uses N*1000 as that child budget', () => {
    const dir = tmpDir();
    // Script sleeps 0.3s; with :1 suffix it has 1000ms — plenty. With a tiny
    // budget it would be killed; we assert the suffix path runs to completion.
    const slow = writeScript(dir, 'slow.sh', 'sleep 0.3; echo done');
    const res = runRunner(['{}', `${slow}:1`]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].scriptName).toBe('slow.sh');
    expect(out.results[0].code).toBe(0);
    expect(out.results[0].stdout).toContain('done');
  });

  it('honors a small :N budget by killing an over-running child', () => {
    const dir = tmpDir();
    // :N is seconds; minimum meaningful test uses a script that outlives any
    // budget — assert the timeout path produces failureKind timeout, not a hang.
    const hang = writeScript(dir, 'hang.sh', 'sleep 30');
    const start = Date.now();
    const res = runRunner(['{}', `${hang}:1`]);
    const elapsed = Date.now() - start;
    const out = JSON.parse(res.stdout);
    expect(elapsed).toBeLessThan(15000);
    expect(['timeout', 'signal']).toContain(out.results[0].failureKind);
  });

  it('keeps the env fallback when no suffix is present', () => {
    const dir = tmpDir();
    const ok = writeScript(dir, 'ok.sh', 'echo hi');
    const res = runRunner(['{}', ok]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].code).toBe(0);
  });
});

describe('hook-chain-runner --emit-verdict mode', () => {
  it('replays every script stdout in order and exits 0', () => {
    // Context stdout is replayed, not dropped: SessionStart/UserPromptSubmit
    // hooks emit plain-text context (mandate, routing guidance) that must reach
    // the transcript. Non-decision stdout concatenates in script order.
    const dir = tmpDir();
    const a = writeScript(dir, 'a.sh', 'echo first');
    const b = writeScript(dir, 'b.sh', 'echo second-verdict');
    const res = runRunner(['--emit-verdict', '{}', a, b]);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('first\nsecond-verdict\n');
  });

  it('exit-2 child propagates stderr and exit code 2', () => {
    const dir = tmpDir();
    const blocker = writeScript(dir, 'block-dangerous.sh', 'echo "denied: rm -rf" >&2; exit 2');
    const res = runRunner(['--emit-verdict', '{}', blocker]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('denied: rm -rf');
  });

  it('killed fail-closed script exits 2 (fail closed), not 0', () => {
    const dir = tmpDir();
    const hang = writeScript(dir, 'protect-files.sh', 'sleep 30');
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`], '{}');
    expect(res.status).toBe(2);
  });

  it('killed non-fail-closed script exits 0 (fail open)', () => {
    const dir = tmpDir();
    const hang = writeScript(dir, 'skill-router.sh', 'sleep 30');
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`], '{}');
    expect(res.status).toBe(0);
  });

  it('missing script in chain → fail-closed for gate scripts', () => {
    const res = runRunner(['--emit-verdict', '{}', '/nonexistent/block-dangerous.sh']);
    expect(res.status).toBe(2);
  });
});

describe('settings.json consolidation', () => {
  const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));

  it('every hook group invokes hook-chain-runner exactly once', () => {
    for (const [event, groups] of Object.entries(settings.hooks)) {
      for (const group of groups) {
        const cmds = (group.hooks || []).map((h) => h.command || '');
        const runnerCmds = cmds.filter((c) => c.includes('hook-chain-runner.mjs'));
        expect(runnerCmds.length, `${event}/${group.matcher}`).toBe(1);
        // No bare .sh spawns left in the group.
        const bareSh = cmds.filter((c) => /\.sh"?$/.test(c.trim()) && !c.includes('hook-chain-runner'));
        expect(bareSh, `${event}/${group.matcher}`).toEqual([]);
      }
    }
  });

  it('per-script :N suffixes preserve original timeouts (skill-router keeps 20)', () => {
    const preEdit = settings.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write');
    const cmd = preEdit.hooks[0].command;
    expect(cmd).toContain('skill-router.sh":20');
    expect(cmd).toContain('protect-files.sh":8');
  });

  it('installed .claude/settings.json hooks match the rendered template', () => {
    // The template carries a {{compact.autoCompactWindow}} placeholder; install
    // renders it. Install ALSO injects gateway-resilience env keys
    // (gatewayResilienceEnv.js) when ANTHROPIC_BASE_URL is set, so whole-file
    // byte-identity can never hold — compare the hooks section, which is the
    // consolidation contract this task owns.
    const installed = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
    const rendered = JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS, 'utf8'), {
      compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
    }));
    expect(installed.hooks).toEqual(rendered.hooks);
  });
});
