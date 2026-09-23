// TASK-007 (O4, SPEC §FR-010) — pin the consolidated chain-row shape the runner
// emits into `.ukit/storage/cache/hook-latency/*.jsonl`.
//
// Why this suite exists: the row is written by a raw `appendTelemetryRow`
// passthrough (NOT `buildTimingRow`), so nothing else pins its keys. Every
// telemetry consumer named in SPEC §5 FR-010 — `src/core/hookChainDoctor.js`,
// `scripts/perf/audit-perf.mjs`, `tests/hooks/hookTelemetry.test.js`,
// `tests/liveness/laneBBounds.test.js` — reads these rows, and TASK-001 added an
// additive `failClosed` boolean to each `scripts[]` entry. The assertion here is
// therefore a SUBSET assertion on the original five per-script keys, never
// exact-key equality: a v1 reader that ignores unknown keys must stay valid, so
// a future additive field cannot fail this test.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

// The consolidated row keys the runner documents (SPEC §7 Data model).
const CHAIN_ROW_KEYS = [
  'v',
  'ts',
  'hook',
  'elapsedMs',
  'outcome',
  'hookEvent',
  'toolName',
  'toolUseId',
  'budgetMs',
  'budgetExhausted',
  'scripts',
];

// The five original per-script keys. A v1 reader reads exactly these; the
// additive `failClosed` is asserted separately, never as part of an exact set.
const SCRIPT_ENTRY_KEYS_V1 = [
  'scriptName',
  'code',
  'killed',
  'failureKind',
  'elapsedMs',
];

// Runner resolves projectRoot as <firstScript>/../.. so telemetry lands under
// <tmp>/.ukit/... — same fixture layout as tests/hooks/hookChainModuleSteps.test.js.
function tmpProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-shape-'));
  const hooksDir = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  return { root, hooksDir };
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

function readRows(root, session) {
  const file = path.join(root, '.ukit', 'storage', 'cache', 'hook-latency', `${session}.jsonl`);
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function chainRowOf(rows) {
  const row = rows.find((r) => r.hook === 'hook-chain-runner');
  expect(row, 'runner must emit a hook-chain-runner row').toBeTruthy();
  return row;
}

describe('consolidated chain telemetry row shape (O4)', () => {
  it('carries every chain-level key on a row the runner actually writes', () => {
    const { root, hooksDir } = tmpProject();
    const ok = writeScript(hooksDir, 'shape-ok.sh', 'echo shaped');
    const payload = JSON.stringify({
      session_id: 'shape-1',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'tu-shape-1',
    });
    const res = runRunner([payload, ok]);
    expect(res.status).toBe(0);

    const row = chainRowOf(readRows(root, 'shape-1'));
    // Subset, not exact: additive chain-level fields stay legal on v1 readers.
    expect(Object.keys(row)).toEqual(expect.arrayContaining(CHAIN_ROW_KEYS));
    expect(row.v).toBe(1);
    expect(row.hook).toBe('hook-chain-runner');
    expect(row.outcome).toBe('ok');
    expect(row.hookEvent).toBe('PreToolUse');
    expect(row.toolName).toBe('Bash');
    expect(row.toolUseId).toBe('tu-shape-1');
    expect(typeof row.elapsedMs).toBe('number');
    expect(typeof row.budgetMs).toBe('number');
    expect(row.budgetExhausted).toBe(false);
    expect(Array.isArray(row.scripts)).toBe(true);
  });

  it('keeps the five original scripts[] keys present and adds the failClosed boolean', () => {
    const { root, hooksDir } = tmpProject();
    // A registered fail-closed basename (the runner's own set decides the flag);
    // it exits 0 here, so this is a shape assertion, not a gate assertion.
    const gate = writeScript(hooksDir, 'protect-files.sh', 'exit 0');
    const advisories = [
      writeScript(hooksDir, 'shape-a.sh', 'echo a'),
      writeScript(hooksDir, 'shape-b.sh', 'echo b'),
    ];
    const payload = JSON.stringify({
      session_id: 'shape-2',
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_use_id: 'tu-shape-2',
    });
    const res = runRunner([payload, advisories[0], gate, advisories[1]]);
    expect(res.status).toBe(0);

    const row = chainRowOf(readRows(root, 'shape-2'));
    expect(row.scripts).toHaveLength(3);
    for (const entry of row.scripts) {
      // Subset assertion — a v1 reader that ignores unknown keys keeps working,
      // which is exactly what SPEC §FR-010 requires of the additive `failClosed`.
      expect(Object.keys(entry)).toEqual(expect.arrayContaining(SCRIPT_ENTRY_KEYS_V1));
      expect(typeof entry.scriptName).toBe('string');
      expect(typeof entry.code).toBe('number');
      expect(typeof entry.killed).toBe('boolean');
      expect(typeof entry.failureKind).toBe('string');
      expect(typeof entry.elapsedMs).toBe('number');
      // The additive flag is a real boolean on every entry, not just the gate.
      expect(typeof entry.failClosed).toBe('boolean');
    }
    // The runner's own registry decides the flag — the doctor must not re-derive it.
    const byName = new Map(row.scripts.map((e) => [e.scriptName, e]));
    expect(byName.get('protect-files.sh').failClosed).toBe(true);
    expect(byName.get('shape-a.sh').failClosed).toBe(false);
    expect(byName.get('shape-b.sh').failClosed).toBe(false);
  });

  it('records the failure taxonomy on a row whose gate was killed', () => {
    const { root, hooksDir } = tmpProject();
    const hang = writeScript(hooksDir, 'protect-files.sh', 'sleep 30');
    const payload = JSON.stringify({
      session_id: 'shape-3',
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_use_id: 'tu-shape-3',
    });
    const res = runRunner([payload, `${hang}:1`]);

    const row = chainRowOf(readRows(root, 'shape-3'));
    expect(['timeout', 'signal']).toContain(row.outcome);
    expect(row.scripts).toHaveLength(1);
    const [entry] = row.scripts;
    expect(entry.scriptName).toBe('protect-files.sh');
    expect(entry.killed).toBe(true);
    expect(entry.failClosed).toBe(true);
    // The entry's failureKind is what the doctor's remedy points at.
    expect(['timeout', 'signal']).toContain(entry.failureKind);
  });
});
