#!/usr/bin/env node
/**
 * runCursorTerminalPhase.test.mjs — BUG-C21-15 + BUG-C21-04 (lane-D granted files)
 *
 * C21-15: `Phase: blocked` is a sanctioned terminal state (stop-coordinator.mjs already
 * treats it as such), but handoff-resume.sh, context-window-guard.sh and
 * context-hardcap-gate.sh exempted only `done` — so a correctly closed blocked run kept
 * reading as in-flight forever: resume injections every SessionStart, "DO NOT stop"
 * nags on every over-cap prompt, and grace-window grants on every mutation.
 *
 * C21-04 (granted lines): the two context hooks embedded node blocks arm an unref'd
 * self-deadline that can only fire while the event loop runs — a synchronous fs call
 * on a stalled mount parks the loop and defeats the kill (orphaned node grandchild).
 * Every fs call inside those blocks must be async.
 *
 * Plain Node script — tests/handoff/** is excluded from vitest.
 * Run: node tests/handoff/cycle21/runCursorTerminalPhase.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const HOOKS_DIR = path.join(worktreeRoot, 'template_project', '.claude', 'hooks');
const RUNTIME_SRC = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'runtime');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(['PASS', name]);
  } catch (error) {
    results.push(['FAIL', `${name}: ${error?.message ?? error}`]);
  }
}

function makeSandbox() {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c21-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.cpSync(RUNTIME_SRC, path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  // execution-ledger.mjs statically imports the shared semantic engine from ../index/.
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(path.join(RUNTIME_SRC, '..', 'index', 'publication-intent.mjs'), path.join(sandbox, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  return sandbox;
}

function writeRun(sandbox, phase) {
  fs.writeFileSync(
    path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `Command: handoff-fullstack\nGoal: ship it\nBase: main\nPhase: ${phase}\nCursor: wave 3\nNext: run wave 3\nRunId: c21-run\n`,
  );
}

// A live cursor is only surfaced to (or enforced on) a session that owns it: bind `sessionId`
// as the durable owner of the sandbox run through handoff-provenance, as a real route would.
function bindOwner(sandbox, sessionId) {
  const runtimeUrl = pathToFileURL(path.join(sandbox, '.claude', 'ukit', 'runtime', 'handoff-provenance.mjs')).href;
  const routeDir = path.join(sandbox, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, `${sessionId}.json`), JSON.stringify({ sessionId, taskInstanceId: 'c21-task', routeGeneration: 'c21-gen', handoffRunId: 'c21-run' }));
  const bind = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { bindHandoffRun } from ${JSON.stringify(runtimeUrl)};
await bindHandoffRun({ projectRoot: ${JSON.stringify(sandbox)}, sessionId: ${JSON.stringify(sessionId)}, taskInstanceId: 'c21-task', routeGeneration: 'c21-gen', runId: 'c21-run' });`],
    { encoding: 'utf8', timeout: 10_000 });
  assert.equal(bind.status, 0, `owner binding failed: ${bind.stderr}`);
}

// Hooks whose .sh wrapper was retired run through the test-only hook-cli stand-in (same env contract).
const HOOK_CLI_DIR = path.join(worktreeRoot, 'tests', 'helpers', 'hook-cli');

function runHook(sandbox, hookName, payload, { timeoutMs = 20_000 } = {}) {
  const cli = path.join(HOOK_CLI_DIR, hookName.replace(/\.sh$/, '.mjs'));
  const retired = hookName.endsWith('.sh') && !fs.existsSync(path.join(HOOKS_DIR, hookName)) && fs.existsSync(cli);
  const hookPath = path.join(sandbox, '.claude', 'hooks', hookName);
  if (!retired) fs.copyFileSync(path.join(HOOKS_DIR, hookName), hookPath);
  const result = spawnSync(retired ? process.execPath : 'bash', [retired ? cli : hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, UKIT_TEST_CLAUDE_DIR: path.join(sandbox, '.claude') },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  };
}

// Owner tiers (3.5.18): legacy hardCapTokens maps to stopTokens, which now blocks new work by
// design. These terminal-phase checks are about advisories, so stay over the mandatory line
// but below the stop tier.
const ADVISORY_ONLY = { bestTokens: 5, okTokens: 8, mandatoryTokens: 10, stopTokens: 100_000_000 };

function writeConfig(sandbox, compact) {
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ compact }),
  );
}

// ── handoff-resume.sh: blocked cursor must not inject a resume ──
{
  const sandbox = makeSandbox();
  try {
    writeRun(sandbox, 'blocked — waiting on maintainer decision');
    const res = runHook(sandbox, 'handoff-resume.sh', { source: 'startup', session_id: 's1' });
    check('handoff-resume: Phase: blocked emits no resume injection', () => {
      assert.equal(res.status, 0);
      assert.ok(!/UKIT HANDOFF RESUME/.test(res.stdout), `unexpected resume injection: ${res.stdout.slice(0, 200)}`);
    });

    writeRun(sandbox, 'I2');
    bindOwner(sandbox, 's1');
    const live = runHook(sandbox, 'handoff-resume.sh', { source: 'startup', session_id: 's1' });
    check('handoff-resume: live phase still resumes (control)', () => {
      // v3.4.12 session-scoped contract: a live cursor from an earlier session is surfaced as a
      // non-binding note (never a resume directive); terminal phases emit nothing.
      assert.match(live.stdout, /UKit note: docs\/AI_HANDOFF\/RUN\.md has an unfinished handoff-fullstack run \(Phase: I2/);
    });

    writeRun(sandbox, 'done — merged');
    const done = runHook(sandbox, 'handoff-resume.sh', { source: 'startup', session_id: 's1' });
    check('handoff-resume: Phase: done stays quiet (control)', () => {
      assert.ok(!/UKIT HANDOFF RESUME/.test(done.stdout));
    });
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
}

// ── context-hardcap-gate.sh: blocked cursor must not mint grace ──
{
  const sandbox = makeSandbox();
  try {
    writeConfig(sandbox, ADVISORY_ONLY); // owner tiers: over mandatory, below the stop (block) tier
    fs.writeFileSync(
      path.join(sandbox, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      JSON.stringify({ estimatedTotalTokens: 5000 }),
    );
    const payload = { tool_name: 'Edit', tool_input: { file_path: 'a.js' }, session_id: 's1' };

    writeRun(sandbox, 'blocked — waiting on maintainer decision');
    const res = runHook(sandbox, 'context-hardcap-gate.sh', payload);
    check('context-hardcap-gate: Phase: blocked never blocks (advisory, exit 0)', () => {
      assert.equal(res.status, 0, `expected exit 0, got ${res.status}; stderr: ${res.stderr.slice(0, 200)}`);
      assert.ok(!/BLOCKED/.test(res.stderr), 'gate must not block');
      assert.match(res.stdout, /systemMessage/);
    });

    // Fresh sandbox: grace slots are per-cache-dir sentinels, so the earlier call
    // would otherwise report `grace 2/10`.
    const sandbox2 = makeSandbox();
    try {
      writeConfig(sandbox2, ADVISORY_ONLY);
      fs.writeFileSync(
        path.join(sandbox2, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
        JSON.stringify({ estimatedTotalTokens: 5000 }),
      );
      writeRun(sandbox2, 'I2');
      const live = runHook(sandbox2, 'context-hardcap-gate.sh', payload);
      check('context-hardcap-gate: live phase also advisory only (control)', () => {
        assert.equal(live.status, 0);
        assert.match(live.stdout, /systemMessage/);
      });
    } finally {
      fs.rmSync(sandbox2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
}

// ── context-window-guard.sh: blocked cursor must not nag "DO NOT stop" ──
{
  const sandbox = makeSandbox();
  try {
    writeConfig(sandbox, ADVISORY_ONLY); // any transcript lands over the mandatory line
    const transcriptPath = path.join(sandbox, 'transcript.jsonl');
    fs.writeFileSync(
      transcriptPath,
      `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'x'.repeat(4000) } })}\n`,
    );

    writeRun(sandbox, 'blocked — waiting on maintainer decision');
    const res = runHook(sandbox, 'context-window-guard.sh', {
      transcript_path: transcriptPath,
      session_id: 's1',
    });
    check('context-window-guard: Phase: blocked emits no mid-flight directive', () => {
      assert.equal(res.status, 0);
      assert.match(res.stdout, /CONTEXT (ALERT|WARNING)/, 'advisory warning should still print');
      assert.ok(!/mid-flight|DO NOT stop/.test(res.stdout), `stale-run nag leaked: ${res.stdout.slice(0, 400)}`);
    });

    // Fresh sandbox: the guard debounces via context-guard-state.json, so the same
    // phase in the same sandbox would collapse to a reminder line.
    const sandbox2 = makeSandbox();
    try {
      writeConfig(sandbox2, ADVISORY_ONLY);
      const transcript2 = path.join(sandbox2, 'transcript.jsonl');
      fs.writeFileSync(
        transcript2,
        `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'x'.repeat(4000) } })}\n`,
      );
      writeRun(sandbox2, 'I2');
      const live = runHook(sandbox2, 'context-window-guard.sh', {
        transcript_path: transcript2,
        session_id: 's1',
      });
      check('context-window-guard: live phase still prints mid-flight directive (control)', () => {
        assert.match(live.stdout, /mid-flight/);
      });
    } finally {
      fs.rmSync(sandbox2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
}

// ── C21-04 granted files: no synchronous fs inside the deadline-guarded node blocks ──
// v4 M6: the context-hardcap-gate logic moved out of the .sh heredoc into runtime/context-hardcap-core.mjs.
for (const hookName of ['context-window-guard.sh', '../ukit/runtime/context-hardcap-core.mjs']) {
  check(`${hookName}: node block uses no synchronous fs calls (C21-04)`, () => {
    const src = fs.readFileSync(path.join(HOOKS_DIR, hookName), 'utf8');
    let block = src;
    if (hookName.endsWith('.sh')) {
      const nodeStart = src.indexOf("<<'NODE'");
      assert.ok(nodeStart > 0, 'embedded node block not found');
      block = src.slice(nodeStart, src.indexOf('\nNODE', nodeStart));
    } else {
      // The guarded CLI entry (realpathSync to detect direct execution) runs outside the hook deadline path.
      block = src.slice(0, src.indexOf('const isCli'));
    }
    const syncCalls = [...block.matchAll(/\bfs\.(\w+Sync)\s*\(/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(syncCalls)].sort(), []);
  });
}

// ── consumer parity: remaining consumers share the terminal predicate ──
check('all RUN.md consumers treat done|blocked as terminal', () => {
  for (const rel of [
    'template_project/.claude/hooks/handoff-resume.sh',
    'template_project/.claude/hooks/context-window-guard.sh',
  ]) {
    const src = fs.readFileSync(path.join(worktreeRoot, rel), 'utf8');
    assert.match(src, /\^\(done\|blocked\)|done\\b.*blocked\\b/, `${rel} has no done|blocked terminal predicate`);
  }
});

let failed = 0;
for (const [status, name] of results) {
  console.log(`${status} ${name}`);
  if (status === 'FAIL') failed += 1;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
