// TASK-003 (FR-003, BL-005) — hook-chain wiring for the live session-boot
// emit. The SessionStart chain (Claude Code) and the session_start bridge
// chain (omp) must each produce an `execution.started` record in
// .ukit/storage/observability/segments/active.jsonl via the in-proc module
// step `.claude/hooks/observability-emit.mjs` →
// `.claude/ukit/runtime/observability-emit.mjs`.

import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNNER = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
const TEMPLATE_HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'observability-emit.mjs');
const TEMPLATE_EMIT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'observability-emit.mjs');
const TEMPLATE_SCANNER = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'sensitive-value-scanner.mjs');

const tmpRoots = [];

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

// A fixture project: the real hook step + real runtime emit module copied
// under <tmp>/.claude so the runner's projectRoot derivation lands on <tmp>.
function fixtureProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-obs-emit-'));
  tmpRoots.push(root);
  const hooksDir = path.join(root, '.claude', 'hooks');
  const runtimeDir = path.join(root, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(TEMPLATE_HOOK, path.join(hooksDir, 'observability-emit.mjs'));
  fs.copyFileSync(TEMPLATE_EMIT, path.join(runtimeDir, 'observability-emit.mjs'));
  fs.copyFileSync(TEMPLATE_SCANNER, path.join(runtimeDir, 'sensitive-value-scanner.mjs'));
  return root;
}

function activeRecords(root) {
  const file = path.join(root, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

describe('observability emit chain wiring (FR-003)', () => {
  it('template settings.json SessionStart chain includes the emit step', () => {
    const settings = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'),
    );
    const command = settings.hooks.SessionStart.flatMap((entry) =>
      entry.hooks.map((h) => h.command),
    ).join(' ');
    expect(command).toContain('hooks/observability-emit.mjs');
  });

  it('omp HOOK_EVENT_MAP session_start includes the emit step', () => {
    expect(HOOK_EVENT_MAP.session_start).toContain('observability-emit.mjs');
  });

  it('case 5 (regression): Claude Code SessionStart chain emits execution.started', () => {
    const root = fixtureProject();
    const payload = JSON.stringify({
      hook_event_name: 'SessionStart',
      session_id: 'sess-chain-cc',
      cwd: root,
    });
    const proc = spawnSync(
      'node',
      [RUNNER, '--emit-verdict', '-', `${path.join(root, '.claude', 'hooks', 'observability-emit.mjs')}:8`],
      {
        input: payload,
        encoding: 'utf8',
        timeout: 60000,
        env: { ...process.env, UKIT_HARNESS: 'claude-code' },
      },
    );
    expect(proc.error).toBeUndefined();
    expect(proc.status).toBe(0);
    const records = activeRecords(root);
    expect(records.length).toBeGreaterThanOrEqual(1);
    const started = records.find((r) => r.semantic_name === 'execution.started');
    expect(started).toBeTruthy();
    expect(started.payload.engine).toBe('claude-code');
    expect(started.payload.sessionId).toBe('sess-chain-cc');
    expect(started.session_id).toBe('sess-chain-cc');
  });

  it('case 5 (regression): omp session_start chain emits execution.started', () => {
    const root = fixtureProject();
    const payload = JSON.stringify({
      hook_event_name: 'SessionStart',
      session_id: 'sess-chain-omp',
      cwd: root,
    });
    const proc = spawnSync(
      'node',
      [RUNNER, payload, `${path.join(root, '.claude', 'hooks', 'observability-emit.mjs')}:8`],
      {
        encoding: 'utf8',
        timeout: 60000,
        env: { ...process.env, UKIT_HARNESS: 'omp' },
      },
    );
    expect(proc.error).toBeUndefined();
    expect(proc.status).toBe(0);
    const aggregate = JSON.parse(proc.stdout);
    const step = aggregate.results.find((r) => r.scriptName === 'observability-emit.mjs');
    expect(step).toBeTruthy();
    expect(step.code).toBe(0);
    const records = activeRecords(root);
    const started = records.find((r) => r.semantic_name === 'execution.started');
    expect(started).toBeTruthy();
    expect(started.payload.engine).toBe('omp');
  });
});
