// TASK-001 — in-proc `.mjs` module steps in hook-chain-runner (SPEC §FR-001..003, §8).
// A chain arg ending in `.mjs[:N]` must execute via dynamic import + runHook(ctx)
// with identical order/verdict/timeout/telemetry semantics as `.sh` children.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

// Runner resolves projectRoot as <firstScript>/../.. — lay fixtures out as
// <tmp>/.claude/hooks/<name>.mjs so telemetry lands under <tmp>/.ukit/...
function tmpProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-mjs-'));
  const hooksDir = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  return { root, hooksDir };
}

function writeModule(hooksDir, name, body) {
  const p = path.join(hooksDir, name);
  fs.writeFileSync(p, body);
  return p;
}

function writeScript(hooksDir, name, body) {
  const p = path.join(hooksDir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, input = '{}', env = {}) {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, ...env },
  });
}

describe('hook-chain-runner .mjs module steps', () => {
  it('executes a .mjs step in-proc and returns its verdict (code 0, stdout replayed)', () => {
    const { hooksDir } = tmpProject();
    const mod = writeModule(hooksDir, 'ok-step.mjs', `
      export async function runHook(ctx) {
        return { code: 0, stdout: 'ok-out', stderr: '' };
      }
    `);
    const res = runRunner(['{}', mod]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].scriptName).toBe('ok-step.mjs');
    expect(out.results[0].code).toBe(0);
    expect(out.results[0].stdout).toBe('ok-out');
    expect(out.results[0].failureKind).toBe('ok');

    const emit = runRunner(['--emit-verdict', '{}', mod]);
    expect(emit.status).toBe(0);
    expect(emit.stdout).toBe('ok-out');
  });

  it('scrubs UKIT_HOOK_DEADLINE_MS from the module ctx.env (FR-001)', () => {
    const { hooksDir } = tmpProject();
    const mod = writeModule(hooksDir, 'env-check.mjs', `
      export async function runHook(ctx) {
        const leaked = Object.prototype.hasOwnProperty.call(ctx.env, 'UKIT_HOOK_DEADLINE_MS')
          || Object.prototype.hasOwnProperty.call(process.env, 'UKIT_HOOK_DEADLINE_MS');
        return { code: leaked ? 7 : 0, stdout: leaked ? 'leaked' : 'clean', stderr: '' };
      }
    `);
    const res = runRunner(['{}', mod], '{}', { UKIT_HOOK_DEADLINE_MS: '1234' });
    const out = JSON.parse(res.stdout);
    expect(out.results[0].code).toBe(0);
    expect(out.results[0].stdout).toBe('clean');
  });

  it('maps a throwing module step to failureKind error + code 1 and continues (advisory)', () => {
    const { hooksDir } = tmpProject();
    const boom = writeModule(hooksDir, 'boom.mjs', `
      export async function runHook() { throw new Error('module exploded'); }
    `);
    const after = writeModule(hooksDir, 'after.mjs', `
      export async function runHook() { return { code: 0, stdout: 'after-ran', stderr: '' }; }
    `);
    const res = runRunner(['{}', boom, after]);
    const out = JSON.parse(res.stdout);
    expect(out.results).toHaveLength(2);
    expect(out.results[0].failureKind).toBe('error');
    expect(out.results[0].code).toBe(1);
    expect(out.results[1].code).toBe(0);
    expect(out.results[1].stdout).toBe('after-ran');
  });

  it('kills a module step that outlives its :1 budget (failureKind timeout, killed)', () => {
    const { hooksDir } = tmpProject();
    const hang = writeModule(hooksDir, 'hang-step.mjs', `
      export async function runHook() { await new Promise(() => {}); return { code: 0, stdout: '', stderr: '' }; }
    `);
    const start = Date.now();
    const res = runRunner(['{}', `${hang}:1`]);
    const elapsed = Date.now() - start;
    const out = JSON.parse(res.stdout);
    expect(elapsed).toBeLessThan(15000);
    expect(out.results[0].failureKind).toBe('timeout');
    expect(out.results[0].killed).toBe(true);
  });

  it('mid-chain break before a fail-closed .mjs denies: exit 2 + stderr names the .mjs', () => {
    const { hooksDir } = tmpProject();
    const hang = writeScript(hooksDir, 'hang-advisory.sh', 'sleep 30');
    // Basename is the pinned fail-closed registry entry (FR-002); the fixture
    // would pass if it ran — the deny must come from skippedFailClosed.
    const gate = writeModule(hooksDir, 'sensitive-data-guard.mjs', `
      export const hookFailClosed = true;
      export async function runHook() { return { code: 0, stdout: '', stderr: '' }; }
    `);
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`, gate]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('sensitive-data-guard.mjs');
  });

  it('parses :N on .mjs args and appends a per-step telemetry row (hook=<name>.mjs)', () => {
    const { root, hooksDir } = tmpProject();
    const mod = writeModule(hooksDir, 'telem-step.mjs', `
      export async function runHook() { return { code: 0, stdout: '', stderr: '' }; }
    `);
    const payload = JSON.stringify({
      session_id: 'sess-mjs-1',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'tu-1',
    });
    const res = runRunner([payload, `${mod}:2`]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].code).toBe(0);

    const telemetryFile = path.join(root, '.ukit', 'storage', 'cache', 'hook-latency', 'sess-mjs-1.jsonl');
    expect(fs.existsSync(telemetryFile)).toBe(true);
    const rows = fs.readFileSync(telemetryFile, 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const stepRow = rows.find((r) => r.hook === 'telem-step.mjs');
    expect(stepRow).toBeTruthy();
    expect(stepRow.outcome).toBe('ok');
    expect(stepRow.hookEvent).toBe('PreToolUse');
    expect(stepRow.toolName).toBe('Bash');
    expect(stepRow.toolUseId).toBe('tu-1');
  });
});
