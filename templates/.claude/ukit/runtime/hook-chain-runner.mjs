#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const FAIL_CLOSED_SCRIPTS = new Set([
  'protect-files.sh',
  'stale-spec-guard.sh',
  'handoff-model-guard.sh',
  'context-hardcap-gate.sh',
  'block-dangerous.sh',
]);

const TOTAL_BUDGET_MS = 10000;
const CHILD_BUDGET_MS = 4000;
const MAX_BUFFER_BYTES = 2 * 1024 * 1024;

function safeName(value) {
  return String(value || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'unknown';
}

function recordTiming(projectRoot, payload, timing) {
  try {
    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-latency');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${safeName(payload?.session_id)}.jsonl`);
    fs.appendFileSync(filePath, `${JSON.stringify(timing)}\n`, 'utf8');
  } catch {
    // Timing telemetry is advisory and must never delay or block a tool call.
  }
}

function run(payloadText, scriptPaths) {
  const payload = JSON.parse(payloadText || '{}');
  const firstScript = scriptPaths[0] || '';
  const projectRoot = firstScript
    ? path.resolve(path.dirname(firstScript), '../..')
    : (payload.cwd || process.cwd());
  const startedAt = Date.now();
  // The chain budget must always be able to run EVERY child at its full per-child
  // budget — a fixed total silently starves later scripts once a chain grows
  // (UserPromptSubmit now carries 4 hooks). The floor keeps short chains at 10s.
  const totalBudgetMs = Math.max(TOTAL_BUDGET_MS, scriptPaths.length * CHILD_BUDGET_MS);
  const deadline = startedAt + totalBudgetMs;
  const results = [];

  for (const scriptPath of scriptPaths) {
    const scriptName = path.basename(scriptPath);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      results.push({
        scriptName,
        code: 1,
        stdout: '',
        stderr: `hook chain exceeded its ${totalBudgetMs}ms total budget`,
        killed: true,
        elapsedMs: 0,
      });
      break;
    }

    const childStartedAt = Date.now();
    const result = spawnSync(scriptPath, [], {
      cwd: projectRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
      input: payloadText,
      encoding: 'utf8',
      timeout: Math.min(CHILD_BUDGET_MS, remainingMs),
      maxBuffer: MAX_BUFFER_BYTES,
    });
    const code = Number.isFinite(result.status) ? result.status : 1;
    const killed = Boolean(result.signal || result.error?.code === 'ETIMEDOUT');
    const stderr = [result.stderr, result.error?.message].filter(Boolean).join('\n');
    results.push({
      scriptName,
      code,
      stdout: result.stdout || '',
      stderr,
      killed,
      elapsedMs: Date.now() - childStartedAt,
    });

    if (code === 2 || killed || (code !== 0 && FAIL_CLOSED_SCRIPTS.has(scriptName))) {
      break;
    }
  }

  const elapsedMs = Date.now() - startedAt;
  recordTiming(projectRoot, payload, {
    ts: Date.now(),
    hookEvent: payload?.hook_event_name || null,
    toolName: payload?.tool_name || null,
    toolUseId: payload?.tool_use_id || null,
    elapsedMs,
    budgetMs: totalBudgetMs,
    scripts: results.map(({ scriptName, code, killed, elapsedMs: scriptElapsedMs }) => ({
      scriptName,
      code,
      killed,
      elapsedMs: scriptElapsedMs,
    })),
  });

  return { results, elapsedMs, budgetMs: totalBudgetMs };
}

try {
  const [, , payloadArg = '{}', ...scriptPaths] = process.argv;
  // The bridge passes the payload as a temp file (`@path`) when it can: argv is capped
  // (~256KB per arg on macOS) and PostToolUse Bash payloads embed whole tool outputs.
  // A leading '@' cannot occur in raw JSON, so the two forms are unambiguous.
  let payloadText = payloadArg;
  if (payloadArg.startsWith('@')) {
    try {
      payloadText = fs.readFileSync(payloadArg.slice(1), 'utf8');
    } catch {
      payloadText = '{}';
    }
  }
  process.stdout.write(JSON.stringify(run(payloadText, scriptPaths)));
} catch (error) {
  process.stdout.write(JSON.stringify({
    results: [],
    wrapperError: error?.message || String(error),
  }));
  process.exitCode = 1;
}
