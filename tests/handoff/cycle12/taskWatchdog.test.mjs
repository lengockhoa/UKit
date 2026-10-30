#!/usr/bin/env node
/**
 * taskWatchdog.test.mjs
 * TDD test for TASK-016: wall-clock watchdog hook + runtime module.
 *
 * Plain Node script (node:assert/strict). tests/handoff/** is excluded from
 * vitest, so this MUST be run via `node tests/handoff/cycle12/...` directly —
 * matches the cycle12 task-budget-validator-ship test pattern.
 *
 * Run:
 *   node tests/handoff/cycle12/taskWatchdog.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');

const TEMPLATE_HOOK = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'hooks',
  'task-watchdog.sh',
);
const TEMPLATE_RUNTIME = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'task-watchdog.mjs',
);
// TASK-025: the runtime serializes state mutations through the shared async-lock
// runtime (TASK-028); sandboxes must stage that sibling dependency alongside it.
// TASK-025 also moved Stop ownership to stop-coordinator.mjs (registered once via
// completion-gate.sh) — the coordinator evaluates the watchdog policy in-process
// through task-watchdog.mjs and merges it with the completion gate's verdict, so
// Stop-path cases must stage the coordinator AND the completion evaluator
// (execution-ledger.mjs) or the coordinator blocks fail-closed for the wrong
// reason.
const TEMPLATE_RUNTIME_ASYNC_LOCK = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'async-lock.mjs',
);
const TEMPLATE_RUNTIME_COORDINATOR = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'stop-coordinator.mjs',
);
const TEMPLATE_RUNTIME_LEDGER = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'execution-ledger.mjs',
);
const TEMPLATE_SETTINGS = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'settings.json',
);
const MANIFEST_PATH = path.join(worktreeRoot, 'manifests', 'platform.full.yaml');
const TEMPLATE_CONFIG = path.join(
  worktreeRoot,
  'template_project',
  'ukit',
  'storage',
  'config.json',
);

let failures = 0;
let caseCount = 0;
async function check(label, fn) {
  caseCount += 1;
  try {
    await fn();
    console.log(`ok - ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${label}`);
    console.error(`  ${err?.stack || err}`);
  }
}

function mkSandbox(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ukit-watchdog-${prefix}-`));
}

function makeTaskFile({ id = 'TASK-901', status = 'in_progress', size = 'M' } = {}) {
  return `# ${id} — sandbox fixture for watchdog test

- Status: \`${status}\`
- Size: \`${size}\`

## Goal

Sandbox task used to drive the watchdog hook.

## Target Files

- \`template_project/.claude/hooks/task-watchdog.sh\`
- \`template_project/.claude/ukit/runtime/task-watchdog.mjs\`

## Progress

(no progress yet)
`;
}

function writeSandboxConfig(sandbox, overrides = {}) {
  const storageDir = path.join(sandbox, '.ukit', 'storage');
  const cacheDir = path.join(storageDir, 'cache', 'task-watchdog');
  fs.mkdirSync(cacheDir, { recursive: true });

  const baseConfig = {
    handoff: {
      taskBudgets: {
        S: { softMin: 8, hardMin: 15 },
        M: { softMin: 15, hardMin: 30 },
        L: { softMin: 25, hardMin: 45 },
        hardPolicy: 'split',
      },
      milestoneIntervalMin: 5,
    },
  };
  const merged = {
    handoff: { ...baseConfig.handoff, ...(overrides.handoff || {}) },
  };
  fs.writeFileSync(
    path.join(storageDir, 'config.json'),
    JSON.stringify(merged, null, 1) + '\n',
    'utf8',
  );
  return { storageDir, cacheDir };
}

function writeState(sandbox, cacheDir, state) {
  fs.writeFileSync(path.join(cacheDir, 'state.json'), JSON.stringify(state, null, 1) + '\n', 'utf8');
}

function copyHookTo(sandbox) {
  const dest = path.join(sandbox, '.claude', 'hooks', 'task-watchdog.sh');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(TEMPLATE_HOOK, dest);
  fs.chmodSync(dest, 0o755);
  return dest;
}

function copyRuntimeTo(sandbox) {
  const dest = path.join(sandbox, '.claude', 'ukit', 'runtime', 'task-watchdog.mjs');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(TEMPLATE_RUNTIME, dest);
  fs.copyFileSync(TEMPLATE_RUNTIME_ASYNC_LOCK, path.join(path.dirname(dest), 'async-lock.mjs'));
  // Stop path delegates to the coordinator, which evaluates the watchdog policy
  // in-process and spawns execution-ledger.mjs for the completion lane — stage
  // both or the merged decision is a fail-closed infrastructure block, not the
  // watchdog's split instruction.
  fs.copyFileSync(TEMPLATE_RUNTIME_COORDINATOR, path.join(path.dirname(dest), 'stop-coordinator.mjs'));
  // stop-coordinator.mjs statically imports the frozen TaskScope selector; a missing one
  // makes the coordinator fail to load and every stop reports a fail-closed block.
  fs.copyFileSync(path.join(path.dirname(TEMPLATE_RUNTIME), 'handoff-task-scope.mjs'), path.join(path.dirname(dest), 'handoff-task-scope.mjs'));
  fs.copyFileSync(TEMPLATE_RUNTIME_LEDGER, path.join(path.dirname(dest), 'execution-ledger.mjs'));
  // execution-ledger.mjs statically imports these siblings; a missing one makes the
  // evaluator exit 1 before it can answer, which the coordinator reports fail-closed.
  for (const sibling of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) {
    fs.copyFileSync(
      path.join(path.dirname(TEMPLATE_RUNTIME), sibling),
      path.join(path.dirname(dest), sibling),
    );
  }
  // execution-ledger.mjs statically imports the shared semantic engine from ../index/.
  const indexDir = path.join(sandbox, '.claude', 'ukit', 'index');
  fs.mkdirSync(indexDir, { recursive: true });
  fs.copyFileSync(path.join(path.dirname(TEMPLATE_RUNTIME), '..', 'index', 'publication-intent.mjs'), path.join(indexDir, 'publication-intent.mjs'));
  return dest;
}

// The coordinator only evaluates the watchdog for a session that OWNS the run cursor
// (docs/AI_HANDOFF/RUN.md bound through handoff-provenance). Stage a terminal-phase cursor
// so the handoff lane stays quiet and only the watchdog policy under test drives the verdict.
function bindOwner(sandbox, sessionId) {
  const runtimeDir = path.join(sandbox, '.claude', 'ukit', 'runtime');
  fs.copyFileSync(path.join(path.dirname(TEMPLATE_RUNTIME), 'handoff-provenance.mjs'), path.join(runtimeDir, 'handoff-provenance.mjs'));
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
    'Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: done\nCursor: x\nNext: none\nRunId: wd-run\n', 'utf8');
  const routeDir = path.join(sandbox, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, `${sessionId}.json`), JSON.stringify({ sessionId, taskInstanceId: 'wd-task', routeGeneration: 'wd-gen', handoffRunId: 'wd-run' }));
  const bind = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { bindHandoffRun } from ${JSON.stringify(pathToFileURL(path.join(runtimeDir, 'handoff-provenance.mjs')).href)};
await bindHandoffRun({ projectRoot: ${JSON.stringify(sandbox)}, sessionId: ${JSON.stringify(sessionId)}, taskInstanceId: 'wd-task', routeGeneration: 'wd-gen', runId: 'wd-run' });`],
    { encoding: 'utf8', timeout: 8000 });
  assert.equal(bind.status, 0, `owner binding failed: ${bind.stderr}`);
}

function runHook({ sandbox, payload, env = {}, timeoutMs = 8000 }) {
  const hookPath = path.join(sandbox, '.claude', 'hooks', 'task-watchdog.sh');
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, ...env },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function tryParseStdoutJson(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  const lines = trimmed.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        return JSON.parse(line);
      } catch {
        // fall through
      }
    }
  }
  return null;
}

async function main() {
  // ── Pre-flight: required committed files exist (RED signal if missing). ──
  await check('preflight — templates hook + runtime + settings + manifest + config all exist', () => {
    assert.equal(fs.existsSync(TEMPLATE_HOOK), true, `missing ${TEMPLATE_HOOK}`);
    assert.equal(fs.existsSync(TEMPLATE_RUNTIME), true, `missing ${TEMPLATE_RUNTIME}`);
    assert.equal(fs.existsSync(TEMPLATE_SETTINGS), true, `missing ${TEMPLATE_SETTINGS}`);
    assert.equal(fs.existsSync(MANIFEST_PATH), true, `missing ${MANIFEST_PATH}`);
    assert.equal(fs.existsSync(TEMPLATE_CONFIG), true, `missing ${TEMPLATE_CONFIG}`);
  });

  await check('preflight — settings.json wires the watchdog: PostToolUse Edit|Write direct, Stop via completion-gate → stop-coordinator', () => {
    const settings = JSON.parse(fs.readFileSync(TEMPLATE_SETTINGS, 'utf8'));
    // TASK-025: task-watchdog.sh is NOT registered on Stop directly — the stop
    // coordinator owns every Stop decision (completion + watchdog merged). The
    // Stop entry must be the completion-gate delegate, and the coordinator
    // source must reference the watchdog runtime.
    const stopHooks = settings?.hooks?.Stop?.[0]?.hooks ?? [];
    const stopRefs = stopHooks.map((h) => String(h?.command || ''));
    assert.ok(
      stopRefs.some((cmd) => cmd.includes('completion-gate.sh')),
      `Stop hooks array must reference completion-gate.sh (the stop-coordinator delegate); got ${JSON.stringify(stopRefs)}`,
    );
    assert.ok(
      !stopRefs.some((cmd) => cmd.includes('task-watchdog.sh')),
      `Stop must not double-register task-watchdog.sh — the coordinator owns it; got ${JSON.stringify(stopRefs)}`,
    );

    const postGroups = settings?.hooks?.PostToolUse ?? [];
    const editGroup = postGroups.find((g) => g?.matcher === 'Edit|Write');
    const editHooks = editGroup?.hooks ?? [];
    const editRefs = editHooks.map((h) => String(h?.command || ''));
    assert.ok(
      editRefs.some((cmd) => cmd.includes('task-watchdog.sh')),
      `PostToolUse Edit|Write must reference task-watchdog.sh; got ${JSON.stringify(editRefs)}`,
    );

    const coordinatorSrc = fs.readFileSync(TEMPLATE_RUNTIME_COORDINATOR, 'utf8');
    assert.ok(
      coordinatorSrc.includes('task-watchdog.mjs'),
      'stop-coordinator.mjs must evaluate the watchdog policy through task-watchdog.mjs',
    );
  });

  await check('preflight — manifest declares hook-task-watchdog item', () => {
    const manifestText = fs.readFileSync(MANIFEST_PATH, 'utf8');
    assert.match(manifestText, /id:\s*hook-task-watchdog/);
    assert.match(manifestText, /sourceTemplate:\s*\.claude\/hooks\/task-watchdog\.sh/);
    assert.match(manifestText, /targetPath:\s*\.claude\/hooks\/task-watchdog\.sh/);
  });

  await check('preflight — template config seeds taskBudgets + hardPolicy + milestoneIntervalMin', () => {
    const cfg = JSON.parse(fs.readFileSync(TEMPLATE_CONFIG, 'utf8'));
    assert.deepEqual(cfg?.handoff?.taskBudgets, {
      S: { softMin: 8, hardMin: 15 },
      M: { softMin: 15, hardMin: 30 },
      L: { softMin: 25, hardMin: 45 },
      hardPolicy: 'split',
    });
    assert.equal(cfg?.handoff?.milestoneIntervalMin, 5);
  });

  await check('preflight — runtime module exports DEFAULT_CONFIG with approved budgets', async () => {
    const runtime = await import(pathToFileURL(TEMPLATE_RUNTIME).href);
    assert.deepEqual(runtime.DEFAULT_CONFIG, {
      taskBudgets: {
        S: { softMin: 8, hardMin: 15 },
        M: { softMin: 15, hardMin: 30 },
        L: { softMin: 25, hardMin: 45 },
        hardPolicy: 'split',
      },
      milestoneIntervalMin: 5,
    });
  });

  // ── Case 1: hard trip on Stop → visible split instruction ──
  {
    const sandbox = mkSandbox('case1-');
    try {
      await check('case 1 — hard trip on Stop emits decision=block with split instruction + state hardBlocks=1', () => {
        const { cacheDir } = writeSandboxConfig(sandbox);
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        const taskPath = path.join(tasksDir, 'TASK-901.md');
        fs.writeFileSync(taskPath, makeTaskFile({ id: 'TASK-901', size: 'M' }), 'utf8');

        const firstSeen = Date.now() - 31 * 60 * 1000;
        writeState(sandbox, cacheDir, { firstSeen: { 'TASK-901': firstSeen }, hardBlocks: {} });

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        bindOwner(sandbox, 'session-1');
        const result = runHook({
          sandbox,
          payload: { hook_event_name: 'Stop', session_id: 'session-1' },
        });

        assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr}`);
        const parsed = tryParseStdoutJson(result.stdout);
        assert.ok(parsed, `expected JSON stdout, got: ${result.stdout}`);
        assert.equal(parsed.decision, 'block', 'hard trip must emit decision=block');
        assert.match(parsed.reason, /TASK-901/, 'reason must mention the task id');
        assert.match(parsed.reason, /TASK-901-b/, 'reason must include the split follow-up id');
        assert.match(parsed.reason, /last-?green/i, 'reason must reference the last-green milestone');

        const stateAfter = JSON.parse(fs.readFileSync(path.join(cacheDir, 'state.json'), 'utf8'));
        assert.equal(stateAfter.hardBlocks['TASK-901'], 1, 'hardBlocks must increment to 1');
        assert.ok(stateAfter.firstSeen['TASK-901'] >= firstSeen, 'firstSeen must not reset on hard trip');
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 2: soft zone advises, never blocks; hardMin itself trips nothing ──
  {
    const sandbox = mkSandbox('case2-');
    try {
      await check('case 2 — soft zone: 16min elapsed emits systemMessage, no decision key', () => {
        const { cacheDir } = writeSandboxConfig(sandbox);
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        fs.writeFileSync(
          path.join(tasksDir, 'TASK-901.md'),
          makeTaskFile({ id: 'TASK-901', size: 'M' }),
          'utf8',
        );

        // 16 minutes elapsed — soft zone (M soft=15), hardMin=30 untouched
        writeState(sandbox, cacheDir, {
          firstSeen: { 'TASK-901': Date.now() - 16 * 60 * 1000 },
          hardBlocks: {},
        });

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        bindOwner(sandbox, 'session-2');
        const result = runHook({
          sandbox,
          payload: { hook_event_name: 'Stop', session_id: 'session-2' },
        });
        assert.equal(result.status, 0, `expected exit 0, got ${result.status}`);
        assert.match(
          result.stdout,
          /checkpoint|split|soft|advisory/i,
          `soft-zone stdout must carry an advisory; got ${result.stdout}`,
        );
        // Review round 1: describeSoft(result, id) was called with one arg and
        // rendered "[ukit-watchdog] undefined …" — assert the real task id and
        // no undefined leak.
        assert.match(result.stdout, /TASK-901/, `advisory must name the task id; got ${result.stdout}`);
        assert.doesNotMatch(result.stdout, /undefined/, `advisory must not leak undefined; got ${result.stdout}`);
        const parsed = tryParseStdoutJson(result.stdout);
        assert.equal(parsed?.decision, undefined, `soft zone must NEVER emit decision; stdout=${result.stdout}; stderr=${result.stderr}`);
      });

      await check('case 2b — evaluateBudgets at exactly hardMin (30min for M) returns phase=soft (strict >)', async () => {
        const runtime = await import(pathToFileURL(TEMPLATE_RUNTIME).href);
        const config = runtime.DEFAULT_CONFIG;
        const now = Date.now();
        const state = { firstSeen: { 'TASK-901': now - 30 * 60 * 1000 }, hardBlocks: {} };
        const out = runtime.evaluateBudgets({
          tasks: [{ id: 'TASK-901', status: 'in_progress', size: 'M', lastProgressIso: null }],
          state,
          now,
          config,
        });
        assert.equal(out[0].phase, 'soft', 'at exactly hardMin, strict-beyond rule keeps phase=soft');
        assert.equal(out[0].elapsedMin, 30);
      });

      await check('case 2c — evaluateBudgets at hardMin+epsilon returns phase=hard', async () => {
        const runtime = await import(pathToFileURL(TEMPLATE_RUNTIME).href);
        const config = runtime.DEFAULT_CONFIG;
        const now = Date.now();
        const state = { firstSeen: { 'TASK-901': now - 30 * 60 * 1000 - 6 }, hardBlocks: {} };
        const out = runtime.evaluateBudgets({
          tasks: [{ id: 'TASK-901', status: 'in_progress', size: 'M', lastProgressIso: null }],
          state,
          now,
          config,
        });
        assert.equal(out[0].phase, 'hard', 'beyond hardMin must trip hard');
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 3: hardPolicy='pause' never blocks ──
  {
    const sandbox = mkSandbox('case3-');
    try {
      await check('case 3 — hardPolicy=pause: 31min elapsed emits pause advisory, no decision key', () => {
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        fs.writeFileSync(
          path.join(tasksDir, 'TASK-901.md'),
          makeTaskFile({ id: 'TASK-901', size: 'M' }),
          'utf8',
        );
        const { cacheDir } = writeSandboxConfig(sandbox, {
          handoff: {
            taskBudgets: {
              S: { softMin: 8, hardMin: 15 },
              M: { softMin: 15, hardMin: 30 },
              L: { softMin: 25, hardMin: 45 },
              hardPolicy: 'pause',
            },
            milestoneIntervalMin: 5,
          },
        });
        writeState(sandbox, cacheDir, {
          firstSeen: { 'TASK-901': Date.now() - 31 * 60 * 1000 },
          hardBlocks: {},
        });

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        bindOwner(sandbox, 'session-3');
        const result = runHook({
          sandbox,
          payload: { hook_event_name: 'Stop', session_id: 'session-3' },
        });
        assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr}`);
        assert.match(result.stdout, /pause|advisory/i, `must show pause advisory; got ${result.stdout}`);
        const parsed = tryParseStdoutJson(result.stdout);
        assert.equal(parsed?.decision, undefined, `pause policy must never emit decision=block; stdout=${result.stdout}; stderr=${result.stderr}`);
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 4: missing config, missing state dir, garbage task md → fail-open ──
  {
    const sandbox = mkSandbox('case4-');
    try {
      await check('case 4 — missing config + missing state dir + garbage task md → exit 0, no stack trace', () => {
        // Deliberately do NOT call writeSandboxConfig → no config.json, no state dir
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        fs.writeFileSync(path.join(tasksDir, 'junk'), 'junk', 'utf8');

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        const result = runHook({
          sandbox,
          payload: { hook_event_name: 'Stop', session_id: 'session-4' },
        });
        assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr}`);
        assert.doesNotMatch(
          result.stderr,
          /at .*task-watchdog\.mjs|TypeError|ReferenceError/,
          `stderr must not carry a stack trace; got ${result.stderr}`,
        );
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 5: third hard evaluation degrades to advisory ──
  {
    const sandbox = mkSandbox('case5-');
    try {
      await check('case 5 — third hard evaluation degrades to advisory (no infinite block loop)', () => {
        const { cacheDir } = writeSandboxConfig(sandbox);
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        fs.writeFileSync(
          path.join(tasksDir, 'TASK-901.md'),
          makeTaskFile({ id: 'TASK-901', size: 'M' }),
          'utf8',
        );

        writeState(sandbox, cacheDir, {
          firstSeen: { 'TASK-901': Date.now() - 31 * 60 * 1000 },
          hardBlocks: { 'TASK-901': 2 },
        });

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        bindOwner(sandbox, 'session-5');
        const result = runHook({
          sandbox,
          payload: { hook_event_name: 'Stop', session_id: 'session-5' },
        });
        assert.equal(result.status, 0, `expected exit 0, got ${result.status}`);
        const parsed = tryParseStdoutJson(result.stdout);
        assert.equal(parsed?.decision, undefined, 'third hard evaluation must not block');
        assert.match(
          result.stdout,
          /advisory|enforce|degrade|loop/i,
          `must show degradation advisory; got ${result.stdout}`,
        );
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 6: PostToolUse must never block an edit ──
  {
    const sandbox = mkSandbox('case6-');
    try {
      await check('case 6 — PostToolUse Edit on hard-tripped task emits advisory only, NO decision', () => {
        const { cacheDir } = writeSandboxConfig(sandbox);
        const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
        fs.mkdirSync(tasksDir, { recursive: true });
        fs.writeFileSync(
          path.join(tasksDir, 'TASK-901.md'),
          makeTaskFile({ id: 'TASK-901', size: 'M' }),
          'utf8',
        );
        writeState(sandbox, cacheDir, {
          firstSeen: { 'TASK-901': Date.now() - 31 * 60 * 1000 },
          hardBlocks: {},
        });

        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        const result = runHook({
          sandbox,
          payload: {
            hook_event_name: 'PostToolUse',
            tool_name: 'Edit',
            session_id: 'session-6',
          },
        });
        assert.equal(result.status, 0, `expected exit 0, got ${result.status}`);
        // Review round 1: a hard-phase result must be labelled as a hard
        // budget crossing (describeHardAdvisory), never mislabelled as the
        // soft overrun window, and must name the task without undefined leaks.
        assert.match(
          result.stdout,
          /TASK-901/,
          `hard advisory must name the task id; got ${result.stdout}`,
        );
        assert.match(
          result.stdout,
          /hard budget/,
          `hard-phase PostToolUse advisory must say "hard budget"; got ${result.stdout}`,
        );
        assert.doesNotMatch(
          result.stdout,
          /soft overrun window/,
          `hard-phase PostToolUse advisory must not say "soft overrun window"; got ${result.stdout}`,
        );
        assert.doesNotMatch(result.stdout, /undefined/, `advisory must not leak undefined; got ${result.stdout}`);
        const parsed = tryParseStdoutJson(result.stdout);
        assert.equal(parsed?.decision, undefined, 'PostToolUse must never emit decision');
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Case 7: unknown / missing event degrades silently ──
  {
    const sandbox = mkSandbox('case7-');
    try {
      await check('case 7 — unknown event name or empty stdin degrades silently with exit 0', () => {
        copyHookTo(sandbox);
        copyRuntimeTo(sandbox);

        const r1 = runHook({ sandbox, payload: {} });
        assert.equal(r1.status, 0, `empty payload expected exit 0, got ${r1.status}`);
        assert.equal(r1.stdout.trim(), '', `empty payload stdout must be empty; got ${r1.stdout}`);

        const r2 = runHook({ sandbox, payload: { hook_event_name: 'PreToolUse' } });
        assert.equal(r2.status, 0, `PreToolUse expected exit 0, got ${r2.status}`);
        assert.equal(r2.stdout.trim(), '', `PreToolUse stdout must be empty; got ${r2.stdout}`);
      });
    } finally {
      try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
    }
  }

  // ── Bonus: parseTaskFile round-trip ──
  await check('bonus — parseTaskFile extracts id/status/size', async () => {
    const runtime = await import(pathToFileURL(TEMPLATE_RUNTIME).href);
    const md = makeTaskFile({ id: 'TASK-902', status: 'in_progress', size: 'L' });
    const parsed = runtime.parseTaskFile(md);
    assert.equal(parsed.id, 'TASK-902');
    assert.equal(parsed.status, 'in_progress');
    assert.equal(parsed.size, 'L');
  });

  // ── Bonus: loadConfig fail-open behavior ──
  await check('bonus — loadConfig returns DEFAULT_CONFIG on missing/unreadable config path', async () => {
    const runtime = await import(pathToFileURL(TEMPLATE_RUNTIME).href);
    const r1 = await runtime.loadConfig(path.join(os.tmpdir(), 'definitely-not-here-xyz-12345.json'));
    assert.deepEqual(r1, runtime.DEFAULT_CONFIG);

    const bad = path.join(os.tmpdir(), `ukit-watchdog-bad-${Date.now()}.json`);
    fs.writeFileSync(bad, '{not-json', 'utf8');
    const r2 = await runtime.loadConfig(bad);
    assert.deepEqual(r2, runtime.DEFAULT_CONFIG);
  });

  if (failures > 0) {
    console.error(`\n${failures}/${caseCount} check(s) failed`);
    process.exit(1);
  } else {
    console.log(`\nall ${caseCount} checks passed`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(`fatal: ${err?.stack || err}`);
  process.exit(1);
});
