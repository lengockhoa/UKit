// TASK-003 (FR-003, BL-005) — hook-chain wiring for the live session-boot
// emit. The SessionStart chain (Claude Code) and the session_start bridge
// chain (omp) must each produce an `execution.started` record in
// .ukit/storage/observability/segments/active.jsonl via the in-proc module
// step `.claude/hooks/observability-emit.mjs` →
// `.claude/ukit/runtime/observability-emit.mjs`.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import * as MIRROR from '../../template_project/.claude/ukit/runtime/observability-emit.mjs';
import { validateSemanticRecord as srcValidate } from '../../src/core/observability/schema/validate.js';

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

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-obs-emit-'));
  tmpRoots.push(dir);
  return dir;
}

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


// TASK-C91-015 review r1: emitOutcomeObserved resolves 'partial' once the
// 250ms emit deadline lapses while the bounded append is still in flight —
// under load the write lands after the status is returned. Status therefore
// proves a write was *attempted*, not finished; durable effects are polled.
async function waitFor(cond, { timeoutMs = 4000, intervalMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (cond()) return;
    } catch {
      // Observation raced a torn write — keep polling.
    }
    if (Date.now() >= deadline) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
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

// TASK-C91-015 — emit-module hardening, exercised in-process against the
// template mirror (the runtime code the installed twin replicates):
//   W3-OB1  denied payload fields match case-insensitively (Prompt /
//           AUTHORIZATION can never bypass the denylist).
//   W3-OB3  corrupt _state.json fails the size-cap gate CLOSED, and every
//           state write is a tmp-file + rename (no torn _state.json).
//   W3-OB2  a malformed sampling config reports CONFIG_INVALID once per
//           process — repeated emits share the process-level latch, not a
//           per-record flag.
describe('observability emit hardening (TASK-C91-015)', () => {
  it('W3-OB1: mixed-case denied fields are stripped from the payload', async () => {
    const root = tmp();
    const written = [];
    const res = await MIRROR.emitOutcomeObserved({
      projectRoot: root,
      record: { payload: { operation: 'task', Prompt: 'LEAK-ME', AUTHORIZATION: 'Bearer sekrit' } },
      deps: { writer: async (r) => { written.push(r); return { ok: true }; } },
    });
    // 'written' or 'partial' (deadline raced the injected writer) both mean
    // the emit was attempted; the writer may still resolve a tick later.
    expect(['written', 'partial']).toContain(res.status);
    await waitFor(() => written.length === 1);
    expect(written.length).toBe(1);
    expect(written[0].payload.operation).toBe('task');
    expect(written[0].payload.Prompt).toBeUndefined();
    expect(written[0].payload.AUTHORIZATION).toBeUndefined();
  });


  it('W3-OB3: corrupt _state.json keeps the cap gate closed; a clean state file re-enables', { timeout: 20000 }, async () => {
    const root = tmp();
    const segDir = path.join(root, '.ukit', 'storage', 'observability', 'segments');
    fs.mkdirSync(segDir, { recursive: true });
    fs.writeFileSync(path.join(segDir, '_state.json'), '{invalid', 'utf8');

    const dropped = await MIRROR.emitOutcomeObserved({
      projectRoot: root,
      record: { payload: { operation: 'corrupt-state' } },
    });
    // Under deadline pressure the status can be 'partial' while the
    // fail-closed verdict is already in-flight; 'dropped':'disabled' is the
    // steady-state outcome. Either way, nothing is appended.
    expect(['dropped', 'partial']).toContain(dropped.status);
    if (dropped.status === 'dropped') {
      expect(dropped.reason).toBe('disabled');
    }
    // Settle past the emit I/O deadline (5s) so a 'partial' verdict cannot
    // still be in flight, then assert the append never happened.
    await new Promise((r) => setTimeout(r, 6000));
    expect(activeRecords(root).some((r) => r.payload && r.payload.operation === 'corrupt-state')).toBe(false);

    // Fail-closed is transient: a valid state file re-opens the gate.
    fs.writeFileSync(path.join(segDir, '_state.json'), JSON.stringify({ disabled: false }), 'utf8');
    const healed = await MIRROR.emitOutcomeObserved({
      projectRoot: root,
      record: { payload: { operation: 'healed' } },
    });
    expect(['written', 'partial']).toContain(healed.status);
    await waitFor(() =>
      activeRecords(root).some((r) => r.payload && r.payload.operation === 'healed'),
    );
    expect(activeRecords(root).some((r) => r.payload && r.payload.operation === 'healed')).toBe(true);
    // The corrupt-state emit must not have landed even after the heal.
    expect(activeRecords(root).some((r) => r.payload && r.payload.operation === 'corrupt-state')).toBe(false);
  });

  it('W3-OB3: _state.json writes are atomic — tmp file renamed over the target', async () => {
    const root = tmp();
    const segDir = path.join(root, '.ukit', 'storage', 'observability', 'segments');
    const statePath = path.join(segDir, '_state.json');
    const writeFileSpy = vi.spyOn(fs.promises, 'writeFile');
    const renameSpy = vi.spyOn(fs.promises, 'rename');
    try {
      const res = await MIRROR.emitOutcomeObserved({
        projectRoot: root,
        record: { payload: { operation: 'atomic-state' } },
      });
      // The emit status is deadline-dependent ('written' vs 'partial'); the
      // durable atomic-write contract is not. Wait for _state.json to land
      // — a 'partial' write resolves after the status is returned.
      expect(['written', 'partial']).toContain(res.status);
      await waitFor(() => fs.existsSync(statePath));
      expect(fs.existsSync(statePath)).toBe(true);
      // No direct write to the state path — the write must hit a tmp sibling…
      const directStateWrites = writeFileSpy.mock.calls.filter(
        (c) => String(c[0]) === statePath,
      );
      expect(directStateWrites.length).toBe(0);
      // …which is then renamed over _state.json.
      const renames = renameSpy.mock.calls.map((c) => [String(c[0]), String(c[1])]);
      const stateRenames = renames.filter(([, to]) => to === statePath);
      expect(stateRenames.length).toBeGreaterThanOrEqual(1);
      expect(stateRenames.every(([from]) => /_state\.json\.tmp-/.test(from))).toBe(true);
      // No tmp litter and the published file parses.
      expect(fs.readdirSync(segDir).some((n) => n.includes('.tmp-'))).toBe(false);
      JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } finally {
      writeFileSpy.mockRestore();
      renameSpy.mockRestore();
    }
  });

  it('W3-OB2: N emits under a malformed sampling config report CONFIG_INVALID once per process', async () => {
    const root = tmp();
    const badConfig = { observability: { stage: 'default', sampling: { rates: 'nope' } } };
    for (let i = 0; i < 3; i++) {
      const res = await MIRROR.emitOutcomeObserved({
        projectRoot: root,
        config: badConfig,
        record: { payload: { operation: `op-${i}` } },
      });
      expect(['written', 'partial']).toContain(res.status);
    }
    // Emits may resolve 'partial' at the deadline while their bounded
    // appends land asynchronously — poll for the full set (3 outcomes +
    // the single CONFIG_INVALID aggregate).
    await waitFor(() => {
      const rs = activeRecords(root);
      return (
        rs.filter((r) => r.semantic_name === 'outcome.observed').length === 3 &&
        rs.some((r) => r.semantic_name === 'telemetry.dropped')
      );
    });
    const records = activeRecords(root);
    const outcomeCount = records.filter((r) => r.semantic_name === 'outcome.observed').length;
    const aggregates = records.filter((r) => r.semantic_name === 'telemetry.dropped');
    expect(outcomeCount).toBe(3);
    expect(aggregates.length).toBe(1);
    expect(aggregates[0].payload.reason_code).toBe('CONFIG_INVALID');
    expect(aggregates[0].payload.dropped_count).toBe(1);
  });
});

// TASK-C98-003 (C98 FR-02/FR-04): the mirror's inline validator cannot import
// package source, so it replicates the src usage_categories rule. Accept and
// reject verdicts must be identical on every fixture — message texts may differ.
describe('usage_categories validator parity — mirror vs src (TASK-C98-003)', () => {
  function envelope(payload, semanticName = 'model.completed') {
    return {
      record_type: 'fact',
      semantic_name: semanticName,
      schema_version: 1,
      record_id: 'rec-parity-0001',
      boot_id: 'boot-parity-0001',
      writer_id: 'writer-parity-0001',
      sequence: 1,
      wall_time_utc: '2026-10-08T00:00:00.000Z',
      importance: 'normal',
      privacy_class: semanticName === 'tool.completed' ? 'sensitive' : 'internal',
      payload,
    };
  }

  const fiveProvider = {
    fresh_input_tokens: { value: 1200, source: 'PROVIDER' },
    cache_read_tokens: { value: 300, source: 'PROVIDER' },
    cache_write_tokens: { value: null, source: 'UNKNOWN' },
    output_tokens: { value: 450, source: 'LOCAL_TOKENIZER' },
    reasoning_tokens: { value: 90, source: 'ESTIMATED' },
  };

  const fixtures = [
    ['valid five-key record', envelope({ operation: 'model.call', usage_categories: fiveProvider }), true],
    ['numeric value with UNKNOWN source', envelope({ usage_categories: { output_tokens: { value: 5, source: 'UNKNOWN' } } }), false],
    ['unknown category key', envelope({ usage_categories: { latency_tokens: { value: 5, source: 'PROVIDER' } } }), false],
    ['negative value', envelope({ usage_categories: { output_tokens: { value: -1, source: 'PROVIDER' } } }), false],
    ['fractional value', envelope({ usage_categories: { output_tokens: { value: 1.5, source: 'PROVIDER' } } }), false],
    ['wrong semantic name', envelope({ operation: 'tool.call', usage_categories: fiveProvider }, 'tool.completed'), false],
  ];

  for (const [name, record, expected] of fixtures) {
    it(`parity: ${name}`, () => {
      const src = srcValidate(record);
      const mirror = MIRROR.validateSemanticRecord(record);
      expect([src.ok, mirror.ok]).toEqual([expected, expected]);
    });
  }
});
