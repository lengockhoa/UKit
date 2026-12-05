import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  mapToolName,
  HOOK_EVENT_MAP,
  FAIL_CLOSED_SCRIPTS,
  ADVISORY_SCRIPTS,
  runScriptChain,
  translateExecResult,
  recordHookErrorDiagnostic,
  runToolCall,
  runToolResult,
  runBeforeAgentStart,
  runSessionStart,
  runSessionCompacting,
  runSessionCompact,
  runSessionStop,
  runAutoCompactionEnd,
  piSupportsEvent,
  default as hook,
} from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const templateSettingsPath = path.join(repoRoot, 'template_project', '.claude', 'settings.json');

// --- fixtures / helpers -----------------------------------------------------

function extractScriptNames(command) {
  // TASK-234: a consolidated chain-runner command embeds every script as
  // `"<path>.sh":<seconds>` args — collect all of them, not just the first.
  const names = [];
  const re = /hooks\/([A-Za-z0-9._-]+\.(?:sh|mjs))/g;
  let m;
  while ((m = re.exec(String(command))) !== null) names.push(m[1]);
  return names;
}

function scriptsForMatcher(entries, matcher) {
  const item = (entries ?? []).find((entry) => entry.matcher === matcher);
  return item ? item.hooks.flatMap((h) => extractScriptNames(h.command)) : [];
}

function scriptsForNoMatcher(entries) {
  const item = (entries ?? [])[0];
  return item ? item.hooks.flatMap((h) => extractScriptNames(h.command)) : [];
}

/**
 * A fake omp plugin interface. `stub` maps script basenames to either
 * `{ code, stdout, stderr }` or `{ throws: <Error> }`. Any script not in `stub` "passes"
 * with the given default exit code (0 by default) and empty stdout/stderr.
 */
function makeFakePi(stub = {}, { defaultCode = 0 } = {}) {
  const calls = [];
  const execCalls = [];
  const warnings = [];
  const messages = [];
  const pi = {
    exec: async (command, args, options) => {
      if (!Array.isArray(args)) {
        throw new TypeError('pi.exec args must be an array');
      }
      execCalls.push({ command, args, options });
      const scriptPaths = args.slice(2);
      const results = [];
      for (const scriptPath of scriptPaths) {
        const name = path.basename(scriptPath || command);
        calls.push(name);
        const entry = stub[name];
        const code = entry?.code ?? defaultCode;
        results.push({
          scriptName: name,
          code: entry?.throws ? 1 : code,
          stdout: entry?.stdout ?? '',
          stderr: entry?.throws ? entry.throws.message : (entry?.stderr ?? ''),
          killed: entry?.killed ?? false,
          // TASK-018: stubs may carry the new runner failure taxonomy; omitted for
          // legacy-shaped stubs so pre-TASK-018 behavior tests stay untouched.
          ...(entry?.failureKind ? { failureKind: entry.failureKind } : {}),
        });
        if (entry?.throws || entry?.killed || entry?.failureKind === 'output-overflow' || code !== 0) break;
      }
      return {
        code: 0,
        stdout: JSON.stringify({ results }),
        stderr: '',
        killed: false,
      };
    },
    sendMessage: (message, options) => messages.push({ message, options }),
    logger: {
      warn: (msg) => warnings.push(msg),
    },
    on: () => {},
  };
  return { pi, calls, execCalls, warnings, messages };
}

function makeContext(overrides = {}) {
  return {
    cwd: '/proj',
    sessionManager: {
      getSessionId: () => 'sess-1',
      getSessionFile: () => '/proj/.omp/sessions/sess-1.jsonl',
    },
    ...overrides,
  };
}

function buildEditPayload() {
  return {
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: 'src/example.js' },
    session_id: 'sess-1',
    cwd: '/proj',
  };
}

// --- Case 1: event table matches settings.json exactly ----------------------

describe('case 1: event table matches settings.json exactly', () => {
  const settings = JSON.parse(fs.readFileSync(templateSettingsPath, 'utf8'));

  it('HOOK_EVENT_MAP deep-equals the ordered script lists parsed out of template_project/.claude/settings.json', () => {
    const expected = {
      tool_call: {
        'Read|Grep|Glob': scriptsForMatcher(settings.hooks.PreToolUse, 'Read|Grep|Glob'),
        'Edit|Write': scriptsForMatcher(settings.hooks.PreToolUse, 'Edit|Write'),
        'MultiEdit|NotebookEdit|Agent|Task': scriptsForMatcher(settings.hooks.PreToolUse, 'MultiEdit|NotebookEdit|Agent|Task'),
        Bash: scriptsForMatcher(settings.hooks.PreToolUse, 'Bash'),
      },
      tool_result: {
        'Read|Grep|Glob': scriptsForMatcher(settings.hooks.PostToolUse, 'Read|Grep|Glob'),
        'Edit|Write': scriptsForMatcher(settings.hooks.PostToolUse, 'Edit|Write'),
        Bash: scriptsForMatcher(settings.hooks.PostToolUse, 'Bash'),
        'MultiEdit|NotebookEdit|Agent|Task': scriptsForMatcher(settings.hooks.PostToolUse, 'MultiEdit|NotebookEdit|Agent|Task'),
        'TodoWrite|TaskCreate|TaskUpdate': scriptsForMatcher(settings.hooks.PostToolUse, 'TodoWrite|TaskCreate|TaskUpdate'),
      },
      before_agent_start: scriptsForNoMatcher(settings.hooks.UserPromptSubmit),
      'session.compacting': scriptsForNoMatcher(settings.hooks.PreCompact),
      session_start: scriptsForNoMatcher(settings.hooks.SessionStart),
      session_stop: scriptsForNoMatcher(settings.hooks.SessionEnd),
    };
    expect(HOOK_EVENT_MAP).toEqual(expected);
  });
});

// --- Case 2: a passing Edit gate chain allows the tool -----------------------

describe('case 2: a passing Edit gate chain allows the tool', () => {
  it('resolves to a non-blocking result and invokes all 9 Edit|Write scripts in declared order', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    expect(scripts.length).toBe(9);
    const { pi, calls } = makeFakePi();
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(false);
    expect(calls).toEqual(scripts);
  });
});

// --- Case 3: exit 2 blocks and surfaces stderr as reason ---------------------

describe('case 3: exit 2 blocks and surfaces stderr as reason', () => {
  it('short-circuits at a fail-closed script and never invokes the script after it', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const guardIndex = scripts.indexOf('handoff-model-guard.mjs');
    expect(guardIndex).toBeGreaterThan(-1);
    expect(guardIndex).toBeLessThan(scripts.length - 1);
    const stub = { 'handoff-model-guard.mjs': { code: 2, stderr: 'BLOCKED: wrong model tier' } };
    const { pi, calls } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.reason).toContain('BLOCKED: wrong model tier');
    expect(calls).toEqual(scripts.slice(0, guardIndex + 1));
  });

  it('translates a structured dangerous-command decision into an omp ask result', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call.Bash;
    const reason = 'UKit requires your decision before an irreversible command.';
    const { pi } = makeFakePi({
      'block-dangerous.mjs': {
        code: 2,
        stdout: JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'ask',
            permissionDecisionReason: reason,
          },
        }),
      },
    });

    const result = await runScriptChain(pi, scripts, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'git push --force origin main' },
      session_id: 'sess-dangerous',
    }, { projectRoot: '/proj' });

    expect(result.block).toBe(false);
    expect(result.ask).toBe(true);
    expect(result.reason).toContain(reason);
    expect(result.reason).not.toContain('git push --force');
  });
});

// --- TASK-002: ask verdicts surface recovery instructions, not silent dead-ends ---

describe('TASK-002: ask verdict is user-visible and recoverable', () => {
  const askReason = 'UKit requires your decision before an irreversible command.';
  const askStub = () => ({
    'block-dangerous.mjs': {
      code: 2,
      stdout: JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: askReason,
        },
      }),
    },
  });
  const bashPayload = {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'git push --force origin main' },
    session_id: 'sess-dangerous',
  };

  it('an ask verdict carries an actionable recovery instruction in the block reason', async () => {
    const { pi } = makeFakePi(askStub());
    const result = await runScriptChain(pi, HOOK_EVENT_MAP.tool_call.Bash, bashPayload, { projectRoot: '/proj' });
    expect(result.ask).toBe(true);
    // Names the cause class AND the recovery action — a bare "defers to human"
    // reason dead-ended under YOLO with no way forward.
    expect(result.reason).toContain(askReason);
    expect(result.reason).toMatch(/recovery/i);
    expect(result.reason).toMatch(/decide|re-send|shrink/i);
  });

  it('an ask verdict emits a display:true context note so the block is user-visible', async () => {
    const { pi, messages } = makeFakePi(askStub());
    await runScriptChain(pi, HOOK_EVENT_MAP.tool_call.Bash, bashPayload, { projectRoot: '/proj' });
    const visible = messages.filter((m) => m.message?.display === true);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible[0].message.content).toContain(askReason);
  });

  it('a deny verdict still blocks WITHOUT a display note (path unchanged)', async () => {
    const { pi, messages } = makeFakePi({
      'block-dangerous.mjs': {
        code: 2,
        stdout: JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: 'denied: destructive command',
          },
        }),
      },
    });
    const result = await runScriptChain(pi, HOOK_EVENT_MAP.tool_call.Bash, bashPayload, { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.ask).toBeUndefined();
    expect(result.reason).toContain('denied: destructive command');
    expect(messages.every((m) => m.message?.display !== true)).toBe(true);
  });

  it('exit-2-without-JSON still blocks with the stderr reason (regression)', async () => {
    const { pi } = makeFakePi({
      'block-dangerous.mjs': { code: 2, stderr: 'BLOCKED: raw stderr verdict' },
    });
    const result = await runScriptChain(pi, HOOK_EVENT_MAP.tool_call.Bash, bashPayload, { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.reason).toContain('BLOCKED: raw stderr verdict');
  });
});

// --- Case 4: ast_edit is gated exactly like edit (aliasing / bypass) --------

describe('case 4: ast_edit is gated exactly like edit', () => {
  it('mapToolName maps ast_edit->Edit, eval->Bash, and an unknown tool->null', () => {
    expect(mapToolName('ast_edit')).toBe('Edit');
    expect(mapToolName('eval')).toBe('Bash');
    expect(mapToolName('nonesuch')).toBe(null);
  });

  it('running the ast_edit chain with the same stub set as case 3 is byte-identical to the edit chain', async () => {
    const stub = { 'handoff-model-guard.mjs': { code: 2, stderr: 'BLOCKED: wrong model tier' } };

    const { pi: piEdit } = makeFakePi(stub);
    const resultEdit = await runToolCall(
      piEdit,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-edit', input: { file_path: 'a.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );

    const { pi: piAst } = makeFakePi(stub);
    const resultAst = await runToolCall(
      piAst,
      { type: 'tool_call', toolName: 'ast_edit', toolCallId: 'call-ast', input: { file_path: 'a.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(resultAst.toolName).toBe('Edit');
    expect(resultAst).toEqual(resultEdit);
  });

  // TASK-013 / SPEC FR-009: eval payloads must run the SAME Bash chain — including
  // block-dangerous.sh — so the canonical-path allowlist containment applies to
  // eval too. (TOOL_NAME_MAP: eval -> Bash.)
  it('an eval tool_call runs the Bash chain and a block-dangerous.sh verdict still asks', async () => {
    const reason = 'UKit requires your decision before an irreversible command.';
    const stub = {
      'block-dangerous.mjs': {
        code: 2,
        stdout: JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'ask',
            permissionDecisionReason: reason,
          },
        }),
      },
    };
    const { pi, calls } = makeFakePi(stub);
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'eval', toolCallId: 'call-eval', input: { command: 'rm -rf dist' } },
      { projectRoot: '/proj', context: makeContext(), allowUnsafeEval: true },
    );
    expect(result.toolName).toBe('Bash');
    expect(calls).toEqual(
      HOOK_EVENT_MAP.tool_call.Bash.slice(0, HOOK_EVENT_MAP.tool_call.Bash.indexOf('block-dangerous.mjs') + 1),
    );
    expect(result.ask).toBe(true);
    expect(result.reason).toContain(reason);
  });

  // F1 (omp 18.6.1 eval schema = {language, code, title?, timeout?, reset?}): the gate reads
  // tool_input.command, so the real payload must reach block-dangerous as `command`.
  it('a real eval payload ({language, code}) is handed to the Bash chain as tool_input.command', async () => {
    const seen = [];
    const { pi } = makeFakePi({});
    const origExec = pi.exec;
    pi.exec = async (...args) => {
      seen.push(args);
      return origExec(...args);
    };
    const code = 'import os\nos.system("echo hi")';
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'eval', toolCallId: 'call-eval-real', input: { language: 'py', code } },
      { projectRoot: '/proj', context: makeContext(), allowUnsafeEval: true },
    );
    expect(result.toolName).toBe('Bash');
    const payloadArg = seen[0][1][1];
    const staged = payloadArg.startsWith('@') ? null : JSON.parse(payloadArg);
    if (staged) {
      expect(staged.tool_input.command).toBe(code);
      expect(staged.tool_input.language).toBe('py');
    }
  });

  it('an unmapped tool with mutation-shaped input runs the Edit guard chain instead of freezing the run', async () => {
    const { pi } = makeFakePi();
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'nonesuch',
        toolCallId: 'call-none',
        input: { path: 'src/example.js', content: 'changed' },
      },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.toolName).toBe('Edit');
    expect(result.block).toBe(false);
    expect(result.context.join('\n')).toContain('unmapped mutation-capable tool "nonesuch" was normalized to Edit');
    // The guard chain must actually run for the normalized mutation.
    expect(result.invoked).toContain('protect-files.mjs');
  });

  it('an unmapped read-only-looking tool remains fail-open', async () => {
    const { pi } = makeFakePi();
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'nonesuch', toolCallId: 'call-none', input: { query: 'needle' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.toolName).toBe(null);
    expect(result.block).toBe(false);
    expect(result.invoked).toEqual([]);
  });
});

// --- Case 5: failure propagation, both directions ---------------------------

describe('case 5: gate class fails closed, advisory class fails open', () => {
  it('a gate script (protect-files.mjs) exiting 1 blocks with a "failing closed" reason', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const stub = { 'protect-files.mjs': { code: 1 } };
    const { pi } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.reason).toContain('failing closed');
  });

  it('an advisory script (skill-router.sh) exiting 1 does not block and logs exactly one warning', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const stub = { 'skill-router.sh': { code: 1 } };
    const { pi, warnings } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(false);
    expect(warnings.length).toBe(1);
  });

  it('a pi.exec that throws for a gate script blocks', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const stub = { 'protect-files.mjs': { throws: new Error('boom') } };
    const { pi } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(true);
  });
});

// --- Case 6: real omp v17.4.2 event and exec contracts ----------------------

describe('case 6: real omp v17.4.2 event and exec contracts', () => {
  it('uses event.toolName, invokes a real command + args[] pi.exec shape, and supplies payload through stdin', async () => {
    const { pi, calls, execCalls } = makeFakePi();
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-1',
        input: { file_path: 'src/example.js' },
      },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(result.block).toBe(false);
    expect(result.toolName).toBe('Edit');
    expect(calls).toEqual(HOOK_EVENT_MAP.tool_call['Edit|Write']);
    expect(execCalls).toHaveLength(1);
    // WS-B + TASK-018 + BUG-C22-25: the timeout scales with the chain but is
    // capped by the runner's chain ceiling (min(max(10s, n×12s), 52s) + 4s margin,
    // the margin covering the runner's TERM→KILL grace + hard settle slack) — the
    // Edit|Write chain has 6 scripts, so min(72s,52s)+4s = 56s.
    const editWriteCount = HOOK_EVENT_MAP.tool_call['Edit|Write'].length;
    expect(execCalls[0].options).toMatchObject({
      cwd: '/proj',
      timeout: Math.min(Math.max(10000, editWriteCount * 12000), 52000) + 4000,
    });
    expect(execCalls[0].command).toBe(process.execPath);
    expect(execCalls[0].args[0]).toMatch(/\.claude\/ukit\/runtime\/hook-chain-runner\.mjs$/);
    expect(execCalls[0].args.slice(2).map((scriptPath) => path.basename(scriptPath))).toEqual(
      HOOK_EVENT_MAP.tool_call['Edit|Write'],
    );
    const payload = JSON.parse(execCalls[0].args[1]);
    expect(payload).toMatchObject({
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: 'src/example.js' },
      tool_use_id: 'call-1',
      session_id: 'sess-1',
      cwd: '/proj',
      transcript_path: '/proj/.omp/sessions/sess-1.jsonl',
    });
  });

  it('routes an over-cap payload through an owner-only temp file, removes it after the chain, and keeps stale sweeping off the request path', async () => {
    // ARG_MAX (~256KB per argv entry on macOS) breaks chains whose payload embeds a large
    // Bash tool output: exec fails with E2BIG before any hook runs. Writable roots get the
    // `@file` form for over-cap payloads; small payloads stay inline. TASK-031: stale-file
    // sweeping is sampled + deferred, so a request must never synchronously drop other
    // sessions' stale files.
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bridge-payload-'));
    const previousProbability = process.env.UKIT_HOOK_SWEEP_PROBABILITY;
    process.env.UKIT_HOOK_SWEEP_PROBABILITY = '0';
    try {
      const payloadsDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-payloads');
      fs.mkdirSync(payloadsDir, { recursive: true });
      const stale = path.join(payloadsDir, 'stale.json');
      fs.writeFileSync(stale, '{}');
      const staleTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
      fs.utimesSync(stale, staleTime, staleTime);

      let payloadArg = null;
      const pi = {
        exec: async (command, args) => {
          payloadArg = args[1];
          return {
            code: 0,
            stdout: JSON.stringify({ results: [{ scriptName: 'protect-files.sh', code: 0, stdout: '', stderr: '' }] }),
            stderr: '',
            killed: false,
          };
        },
        logger: { warn: () => {} },
        sendMessage: () => {},
        on: () => {},
      };
      await runToolCall(
        pi,
        {
          type: 'tool_call',
          toolName: 'edit',
          toolCallId: 'call-1',
          input: { file_path: 'src/a.js', content: 'z'.repeat(96 * 1024) },
        },
        { projectRoot, context: makeContext() },
      );
      expect(payloadArg.startsWith('@')).toBe(true);
      expect(payloadArg).toContain(path.join('.ukit', 'storage', 'cache', 'hook-payloads'));
      // The live payload file is removed as soon as the chain returns...
      expect(fs.existsSync(payloadArg.slice(1))).toBe(false);
      // ...and the stale sibling was NOT swept synchronously by this request
      // (sweeping is sampled + deferred off the critical path, TASK-031).
      expect(fs.existsSync(stale)).toBe(true);
    } finally {
      if (previousProbability === undefined) delete process.env.UKIT_HOOK_SWEEP_PROBABILITY;
      else process.env.UKIT_HOOK_SWEEP_PROBABILITY = previousProbability;
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('hook-chain-runner reads a @path payload file and feeds it to the chain scripts', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-runner-payload-'));
    try {
      fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
      const script = path.join(root, '.claude', 'hooks', 'echo-payload.sh');
      fs.writeFileSync(script, '#!/bin/bash\nhead -c 400\n', { mode: 0o755 });
      const payloadFile = path.join(root, 'payload.json');
      fs.writeFileSync(payloadFile, JSON.stringify({ session_id: 'runner-sess', tool_name: 'Bash' }));

      const runner = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
      const result = spawnSync(process.execPath, [runner, `@${payloadFile}`, script], {
        encoding: 'utf8',
        timeout: 15000,
      });
      expect(result.status).toBe(0);
      const parsed = JSON.parse(result.stdout);
      expect(parsed.wrapperError).toBeUndefined();
      expect(parsed.results).toHaveLength(1);
      expect(parsed.results[0].code).toBe(0);
      expect(parsed.results[0].stdout).toContain('"session_id":"runner-sess"');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('scales the exec timeout with the chain size so later scripts are not orphaned', async () => {
    // WS-B + TASK-018 + BUG-C22-25: before_agent_start carries 4 scripts; the
    // runner budgets min(max(10s, n×12s), 52s) = 48s, so the bridge timeout must
    // be 48s + 4s margin = 52000, not the flat 12000 and not unbounded growth.
    const scripts = HOOK_EVENT_MAP.before_agent_start;
    expect(scripts.length).toBeGreaterThanOrEqual(4);
    const { pi, execCalls } = makeFakePi();
    await runScriptChain(pi, scripts, { hook_event_name: 'UserPromptSubmit', prompt: 'hi' }, { projectRoot: '/proj' });
    expect(execCalls).toHaveLength(1);
    const expected = Math.min(Math.max(10000, scripts.length * 12000), 52000) + 4000;
    expect(execCalls[0].options.timeout).toBe(expected);
    expect(execCalls[0].args.slice(2).map((scriptPath) => path.basename(scriptPath))).toEqual(scripts);
  });

  it('normalizes omp path and paths into Claude-compatible file_path without changing the event input', async () => {
    const input = { path: 'src/example.js', paths: ['src/example.js', 'src/other.js'], content: 'changed' };
    const { pi, execCalls } = makeFakePi();
    await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'write', toolCallId: 'call-path', input },
      { projectRoot: '/proj', context: makeContext() },
    );

    const payload = JSON.parse(execCalls[0].args[1]);
    expect(payload.tool_input).toEqual({
      path: 'src/example.js',
      paths: ['src/example.js', 'src/other.js'],
      file_path: 'src/example.js',
      content: 'changed',
    });
    expect(input).toEqual({
      path: 'src/example.js',
      paths: ['src/example.js', 'src/other.js'],
      content: 'changed',
    });
  });

  it('uses the first omp paths entry as file_path when a multi-file edit has no singular path', async () => {
    const { pi, execCalls } = makeFakePi();
    await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-paths',
        input: { paths: ['src/a.js', 'src/b.js'], input: '# src/a.js\n# src/b.js' },
      },
      { projectRoot: '/proj', context: makeContext() },
    );
    const payload = JSON.parse(execCalls[0].args[1]);
    expect(payload.tool_input.file_path).toBe('src/a.js');
    expect(payload.tool_input.paths).toEqual(['src/a.js', 'src/b.js']);
  });

  it('treats a killed gate process as a timeout (fail-open with warning), not a verdict', async () => {
    const { pi, warnings } = makeFakePi({
      'protect-files.mjs': { code: 0, killed: true },
    });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-killed', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    // A budget kill is an infrastructure event; blocking the edit froze runs while the
    // machine was slow. protect-files is not block-dangerous, so it fails open with a warning.
    expect(result.block).toBe(false);
    expect(warnings.join('\n')).toContain('protect-files.mjs exceeded its hook budget');
  });

  it('keeps a killed block-dangerous verdict closed — destructive-command protection never fails open', async () => {
    const { pi } = makeFakePi({
      'block-dangerous.mjs': { code: 0, killed: true },
    });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'bash', toolCallId: 'call-bd-killed', input: { command: 'echo hi' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('could not verify the command is safe');
  });

  it('forwards tool_result content, details, error state, and call id into PostToolUse payload', async () => {
    const stub = { 'compress-output.mjs': { stdout: '- Cmd: yarn test (exit 1)\n- FAIL sample' } };
    const { pi, execCalls } = makeFakePi(stub);
    const event = {
      type: 'tool_result',
      toolName: 'bash',
      toolCallId: 'call-bash',
      input: { command: 'yarn test' },
      content: [{ type: 'text', text: 'FAIL sample\n1 test failed' }],
      details: { exitCode: 1, wallTimeMs: 42 },
      isError: true,
    };
    const result = await runToolResult(
      pi,
      event,
      { projectRoot: '/proj', context: makeContext() },
    );

    const payload = JSON.parse(execCalls[0].args[1]);
    expect(payload.tool_use_id).toBe('call-bash');
    expect(payload.tool_output).toMatchObject({
      stdout: 'FAIL sample\n1 test failed',
      exitCode: 1,
      wallTimeMs: 42,
      isError: true,
    });
    expect(result).toEqual({
      content: [{ type: 'text', text: '- Cmd: yarn test (exit 1)\n- FAIL sample' }],
      details: event.details,
      isError: true,
    });
  });
});

// --- Case 7: prompt and context lifecycle contracts -------------------------

describe('case 7: prompt and context lifecycle contracts', () => {
  it('uses before_agent_start for the user prompt and returns model-visible router context', async () => {
    const { pi, execCalls } = makeFakePi({
      'skill-router.sh': { stdout: '[ukit-skill-router]\ncontinue to the requested edit' },
    });
    const result = await runBeforeAgentStart(
      pi,
      { type: 'before_agent_start', prompt: 'Fix the bridge', images: [] },
      { projectRoot: '/proj', context: makeContext() },
    );

    const payload = JSON.parse(execCalls[0].args[1]);
    expect(payload.prompt).toBe('Fix the bridge');
    expect(payload.session_id).toBe('sess-1');
    expect(payload.cwd).toBe('/proj');
    expect(payload.transcript_path).toBe('/proj/.omp/sessions/sess-1.jsonl');
    expect(result.message.content).toContain('continue to the requested edit');
  });

  it('returns session.compacting context as string[]', async () => {
    const { pi } = makeFakePi({
      'reinject-context.sh': { stdout: 'line one\nline two\n' },
    });
    const result = await runSessionCompacting(
      pi,
      { type: 'session.compacting', sessionId: 'sess-1', messages: [] },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result).toEqual({ context: ['line one\nline two'] });
  });

  // TASK-002: rewritten from the former single-case test
  // "preserves source=compact and sends post-compact resume output to the next model turn"
  // (which asserted `messages` as a one-element array) into cases 1-3 below.
  // TASK-042: delivery is exact-once again — a single 'steer' channel; the former
  // dual steer+nextTurn send produced two model-visible copies of the same context.

  it('case 1: post-compact resume reaches the running turn exactly once', async () => {
    const { pi, messages } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    const result = await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].message.content).toContain('Resume immediately from cursor P2');
    expect(result).toBeUndefined();
  });

  it('case 2: the compact payload still carries source=compact', async () => {
    const { pi, execCalls } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    const payload = JSON.parse(execCalls.at(-1).args[1]);
    expect(payload.source).toBe('compact');
    expect(payload.hook_event_name).toBe('SessionStart');
  });

  it('case 3: post-compact delivery uses the single steer channel', async () => {
    const { pi, messages } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages.map((m) => m.options.deliverAs)).toEqual(['steer']);
  });

  it('case 4: an empty resume produces no messages', async () => {
    const { pi, messages } = makeFakePi({
      'auto-prune-bash.sh': { stdout: '' },
      'reset-compact-pressure.sh': { stdout: '' },
      'handoff-resume.sh': { stdout: '' },
    });
    const result = await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toEqual([]);
    expect(result).toBeUndefined();
  });

  it('case 5: a failing resume script never blocks the compaction', async () => {
    const { pi, messages, warnings } = makeFakePi({
      'handoff-resume.sh': { code: 1, stderr: 'boom' },
    });
    const result = await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(result).toBeUndefined();
    expect(result?.block).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(messages).toEqual([]);
  });

  it('case 6: cold session_start delivery is unchanged', async () => {
    const { pi, messages } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Cursor: P2' },
    });
    await runSessionStart(
      pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].options.deliverAs).toBe('nextTurn');
  });
});

// --- Case 10: compaction lane maps both events in settings.json order -------

describe('case 10: compaction lane maps both events in settings.json order', () => {
  const settings = JSON.parse(fs.readFileSync(templateSettingsPath, 'utf8'));

  it("HOOK_EVENT_MAP['session.compacting'] deep-equals PreCompact's ordered script list", () => {
    expect(HOOK_EVENT_MAP['session.compacting']).toEqual(scriptsForNoMatcher(settings.hooks.PreCompact));
    expect(HOOK_EVENT_MAP['session.compacting']).toEqual(['reinject-context.sh']);
  });

  it("HOOK_EVENT_MAP['session_start'] deep-equals SessionStart's ordered script list", () => {
    expect(HOOK_EVENT_MAP.session_start).toEqual(scriptsForNoMatcher(settings.hooks.SessionStart));
    expect(HOOK_EVENT_MAP.session_start).toEqual([
      'project-important.sh',
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
      // compaction continuity: restoration block rebuilt on source=compact only.
      'reinject-context.sh',
      // TASK-003 (FR-003): session-start emit step is the trailing entry —
      // project-important.sh owns the mandate-first lead.
      'observability-emit.mjs',
      // 3.5.4: detached, throttled episode trigger on every start source.
      'session-episode-start.mjs',
      // 3.5.25: /ukit:sol-review records the main-session model (Claude Code only; no-op on omp).
      'sol-review-gate.mjs',
    ]);
  });
});

// --- TASK-042: mandate-first session_start wiring + exact-once compact -------

describe('TASK-042: project-important mandate wiring and exact-once compact delivery', () => {
  const MANDATE_ENVELOPE = [
    '<ukit_project_important source="PROJECT_IMPORTANT.md" authority="project-owner">',
    'MANDATE BODY',
    '</ukit_project_important>',
  ].join('\n');
  const SECRET_BLOCKED_WARNING =
    '[UKit] PROJECT_IMPORTANT.md was not injected because it contains a high-confidence secret-shaped value. Redact it or explicitly allowlist it, then run `ukit doctor`.';

  it('case 4 (ordering): session_start leads with project-important.sh and it is advisory-only', () => {
    expect(HOOK_EVENT_MAP.session_start).toEqual([
      'project-important.sh',
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
      'reinject-context.sh',
      'observability-emit.mjs',
      'session-episode-start.mjs',
      'sol-review-gate.mjs',
    ]);
    expect(ADVISORY_SCRIPTS.has('project-important.sh')).toBe(true);
    expect(FAIL_CLOSED_SCRIPTS.has('project-important.sh')).toBe(false);
  });

  it('case 1 (regression): post-compact sends exactly one copy — never steer+nextTurn together', async () => {
    const { pi, messages } = makeFakePi({
      'project-important.sh': { stdout: MANDATE_ENVELOPE },
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].options.deliverAs).toBe('steer');
  });

  it('case 2 (happy): cold start emits one message with the mandate envelope preceding dynamic context', async () => {
    const { pi, messages, calls } = makeFakePi({
      'project-important.sh': { stdout: MANDATE_ENVELOPE },
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionStart(
      pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(calls[0]).toBe('project-important.sh');
    expect(messages).toHaveLength(1);
    const content = messages[0].message.content;
    const mandateAt = content.indexOf(MANDATE_ENVELOPE);
    const resumeAt = content.indexOf('Resume immediately from cursor P2');
    expect(mandateAt).toBeGreaterThanOrEqual(0);
    expect(resumeAt).toBeGreaterThan(mandateAt);
  });

  it('case 3 (crash): a failing mandate script fails open and remaining context still delivers', async () => {
    // The real hook-chain-runner continues past an advisory non-zero exit (it only
    // breaks on exit 2, a killed child, or a fail-closed script), so this fake exec
    // returns a full per-script results array instead of using makeFakePi's
    // break-on-first-failure stub.
    const warnings = [];
    const messages = [];
    const pi = {
      exec: async (command, args) => {
        const scriptPaths = args.slice(2);
        const results = scriptPaths.map((scriptPath) => {
          const name = path.basename(scriptPath);
          if (name === 'project-important.sh') {
            return { scriptName: name, code: 1, stdout: '', stderr: 'renderer boom', killed: false };
          }
          if (name === 'handoff-resume.sh') {
            return { scriptName: name, code: 0, stdout: 'Resume immediately from cursor P2', stderr: '', killed: false };
          }
          return { scriptName: name, code: 0, stdout: '', stderr: '', killed: false };
        });
        return { code: 0, stdout: JSON.stringify({ results }), stderr: '', killed: false };
      },
      sendMessage: (message, options) => messages.push({ message, options }),
      logger: { warn: (msg) => warnings.push(msg) },
      on: () => {},
    };
    const result = await runSessionStart(
      pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(result.block).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(messages).toHaveLength(1);
    expect(messages[0].message.content).toContain('Resume immediately from cursor P2');
    expect(messages[0].message.content).not.toContain(MANDATE_ENVELOPE);
  });

  it('case 5 (regression): handoff-resume output is delivered exactly once on both session paths', async () => {
    const cold = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionStart(
      cold.pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(cold.messages).toHaveLength(1);
    expect(cold.messages[0].message.content).toContain('Resume immediately from cursor P2');

    const compact = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionCompact(
      compact.pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(compact.messages).toHaveLength(1);
    expect(compact.messages[0].message.content).toContain('Resume immediately from cursor P2');
  });

  it('case 6 (leak): a secret-blocked mandate emits only the frozen warning, never the secret', async () => {
    const { pi, messages } = makeFakePi({
      'project-important.sh': { stdout: SECRET_BLOCKED_WARNING },
    });
    await runSessionStart(
      pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toHaveLength(1);
    expect(messages[0].message.content).toBe(SECRET_BLOCKED_WARNING);
    expect(messages[0].message.content).not.toMatch(/sk-[A-Za-z0-9]/);
    expect(messages[0].message.content).not.toContain('BEGIN');
  });
});

// --- Case 11 (REQUIRED): post-compact session_start still resumes the cycle -
//
// BRIDGE-SIDE ONLY: the payloads below are synthetic (built by this test, not by a running omp
// process). Passing proves the bridge correctly re-runs the session_start chain (including
// handoff-resume.sh) on a second, "post-compact-looking" invocation with no first-start guard.
// It does NOT prove omp actually emits a session_start event after a real compaction -- that
// premise is unverified (PLAN.md §3 D11, TODO(verify) resolved by TASK-008's manual smoke test).
// Do not cite this green as runtime parity evidence.

describe('case 11 (bridge-side only, synthetic event): a post-compact session_start still resumes the handoff cycle', () => {
  it('fires session_start twice (cold start, post-compact) and both runs invoke all three scripts with the same idempotent cursor', async () => {
    const stub = {
      'handoff-resume.sh': { code: 0, stdout: 'Cursor: P2 implement -- TASK-004 in progress\n' },
    };

    const { pi: piCold, calls: callsCold } = makeFakePi(stub);
    const coldResult = await runSessionStart(
      piCold,
      { sessionId: 's1', cwd: '/proj', resumed: false },
      { projectRoot: '/proj' },
    );

    const { pi: piResumed, calls: callsResumed } = makeFakePi(stub);
    const resumedResult = await runSessionStart(
      piResumed,
      { sessionId: 's1', cwd: '/proj', resumed: true },
      { projectRoot: '/proj' },
    );

    expect(callsCold).toEqual(HOOK_EVENT_MAP.session_start);
    expect(callsResumed).toEqual(HOOK_EVENT_MAP.session_start);
    expect(callsCold).toContain('handoff-resume.sh');

    expect(coldResult.context.join('\n')).toContain('Cursor: P2');
    expect(resumedResult.context.join('\n')).toContain('Cursor: P2');
    // idempotent: handoff-resume.sh reads and re-prints, it does not advance state, so a
    // cold start and a post-compact resume produce the SAME cursor line.
    expect(resumedResult.context).toEqual(coldResult.context);
  });
});

// --- Case 12: fail-open on the session lane ----------------------------------

describe('case 12: a failing compaction-lane script never blocks the session or the compact', () => {
  it('a failing handoff-resume.sh still resolves session_start with no block and exactly one warning', async () => {
    const stub = { 'handoff-resume.sh': { code: 1 } };
    const { pi, warnings } = makeFakePi(stub);
    const result = await runSessionStart(pi, { sessionId: 's', cwd: '/proj' }, { projectRoot: '/proj' });
    expect(result.block).toBe(false);
    expect(warnings.length).toBe(1);
  });

  it('a failing reinject-context.sh still resolves session.compacting with no block and no throw', async () => {
    const stub = { 'reinject-context.sh': { code: 1 } };
    const { pi } = makeFakePi(stub);
    const result = await runSessionCompacting(pi, { sessionId: 's', cwd: '/proj' }, { projectRoot: '/proj' });
    expect(result).toBeUndefined();
  });

  it('all compaction-lane scripts are classified advisory and none is fail-closed', () => {
    const compactionLaneScripts = [
      ...HOOK_EVENT_MAP['session.compacting'],
      ...HOOK_EVENT_MAP.session_start,
    ];
    expect(compactionLaneScripts.length).toBeGreaterThan(0);
    for (const script of compactionLaneScripts) {
      expect(ADVISORY_SCRIPTS.has(script)).toBe(true);
      expect(FAIL_CLOSED_SCRIPTS.has(script)).toBe(false);
    }
  });
});

// --- Structural checks on the exported classification tables ----------------

describe('classification tables', () => {
  it('gate and advisory sets match the TASK-004 classification table exactly, with no overlap', () => {
    const expectedGate = [
      'protect-files.sh',
      'stale-spec-guard.sh',
      'handoff-model-guard.sh',
      'context-hardcap-gate.sh',
      'block-dangerous.sh',
      'sensitive-data-guard.sh',
      // TASK-005: the two ported gates run as .mjs module steps; .sh names stay
      // registered for the thin-wrapper fallback path.
      'block-dangerous.mjs',
      'sensitive-data-guard.mjs',
      'security-batch-guard.mjs',
      'context-hardcap-gate.mjs',
      'handoff-model-guard.mjs',
      'stale-spec-guard.mjs',
      'protect-files.mjs',
    ];
    const expectedAdvisory = [
      'skill-router.sh',
      'auto-allow-bash.sh',
      'auto-allow-bash.mjs',
      'pre-edit-backup.sh',
      'pre-edit-backup.mjs',
      'vision-router.sh',
      'context-window-guard.sh',
      'post-edit-verify.sh',
      'task-watchdog.sh',
      'compress-output.sh',
      'compress-output.mjs',
      'reinject-context.sh',
      'project-important.sh',
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
      'record-execution.sh',
      // TASK-005: record-execution now runs as an .mjs module step (advisory).
      'record-execution.mjs',
      // 3.5.2 WP-C: edit-graph hint module step (advisory).
      'edit-hint.mjs',
      'shell-watch.mjs',
      // WP4: mission capture/todo mirror, advisory.
      'mission-capture.mjs',
      // BUG-C21-16: shipped-but-unregistered dead gate; advisory PreToolUse Bash hook.
      'verification-guard.sh',
      'verification-guard.mjs',
      // TASK-002 (cycle 45): session_stop → session-episode.sh, advisory.
      'session-episode.sh',
      // TASK-003 (FR-003): session_start → observability-emit.mjs, advisory.
      'observability-emit.mjs',
      'session-episode-start.mjs',
      // 3.5.25: /ukit:sol-review gate, fail-open (hookFailClosed=false), Claude-Code-only.
      'sol-review-gate.mjs',
    ];
    expect([...FAIL_CLOSED_SCRIPTS].sort()).toEqual(expectedGate.sort());
    expect([...ADVISORY_SCRIPTS].sort()).toEqual(expectedAdvisory.sort());
    for (const script of expectedGate) {
      expect(ADVISORY_SCRIPTS.has(script)).toBe(false);
    }
  });
});

// --- deterministic stop continuation ----------------------------------------

describe('session_stop continuation', () => {
  it('continues an implement task while write or verification evidence is missing', async () => {
    const state = {
      routeSummary: {
        executionMode: 'shared-edit',
        completionState: {
          claimAllowed: false,
          missingEvidence: ['write-evidence', 'verification-evidence'],
        },
      },
    };
    const result = await runSessionStop(
      makeFakePi().pi,
      { type: 'session_stop', stop_hook_active: false, session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state },
    );
    expect(result).toMatchObject({ continue: true });
    expect(result.additionalContext).toContain('write-evidence');
    expect(result.additionalContext).toContain('verification-evidence');
  });

  it('does not continue after the ledger contains successful write and verification receipts', async () => {
    const result = await runSessionStop(
      makeFakePi().pi,
      { type: 'session_stop', stop_hook_active: false, session_id: 'sess-1' },
      {
        projectRoot: '/proj',
        context: makeContext(),
        state: {
          routeSummary: {
            executionMode: 'shared-edit',
            completionState: {
              claimAllowed: false,
              missingEvidence: ['write-evidence', 'verification-evidence'],
            },
          },
        },
        ledger: {
          writeSucceeded: true,
          verificationSucceeded: true,
        },
      },
    );
    expect(result).toBeUndefined();
  });

  it('does not loop when a real blocker receipt exists', async () => {
    const result = await runSessionStop(
      makeFakePi().pi,
      { type: 'session_stop', stop_hook_active: true, session_id: 'sess-1' },
      {
        projectRoot: '/proj',
        context: makeContext(),
        state: {
          routeSummary: {
            executionMode: 'shared-edit',
            completionState: { claimAllowed: false, missingEvidence: ['write-evidence'] },
          },
        },
        ledger: { blocker: { kind: 'permission-denied', detail: 'write denied' } },
      },
    );
    expect(result).toBeUndefined();
  });
});

describe('TASK-003 OMP-1: crash-streak breaker survives an unwritable streak file', () => {
  // OMP-1: bumpCompletionCrashStreak used to return 1 whenever the streak file could
  // not be persisted, so the 3-crash loud release was unreachable and every omp Stop
  // blocked forever. The catch path must still advance a real count.
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-crash-'));
    // A regular file where the cache directory must be: mkdir/append under it fails
    // ENOTDIR, so the streak file can never persist.
    fs.mkdirSync(path.join(tempRoot, '.ukit'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, '.ukit', 'storage'), 'not a directory');
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('regression: unwritable streak file still reaches the crash cap and releases loud', async () => {
    // evaluateCompletion throws on every call (routeSummary getter) — the crash path.
    const crashingState = {};
    Object.defineProperty(crashingState, 'routeSummary', {
      get() { throw new Error('synthetic evaluator crash'); },
    });

    const { pi, messages, warnings } = makeFakePi();
    const stops = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      const result = await runSessionStop(
        pi,
        { type: 'session_stop', session_id: 'sess-crash' },
        // TASK-007: each iteration models a distinct logical stop — space the
        // timestamps outside the 2s double-Stop dedupe window.
        { projectRoot: tempRoot, context: makeContext(), state: crashingState, ledger: {}, now: 1_000_000 + attempt * 3000 },
      );
      stops.push(result);
      if (result === undefined) break;
    }

    // Pre-fix: every stop returned continue:true forever (streak pinned at 1).
    // Post-fix: the streak climbs in memory and the cap releases the stop loudly.
    const blocked = stops.filter((r) => r && r.continue === true);
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.length).toBeLessThanOrEqual(3);
    expect(stops[stops.length - 1]).toBeUndefined();
    expect(messages.some((m) => /consecutive infrastructure failures|completion gate is DOWN/i.test(
      String(m.message?.content ?? m.message),
    ))).toBe(true);
    expect(warnings.length).toBeGreaterThan(0);
  });
});

// --- TASK-004: visible stop notice on any unfinished stop -------------------

describe('TASK-004 case 1: a capped stop emits one visible notice', () => {
  it('sends exactly one display:true nextTurn message naming the missing evidence, warns once, and returns undefined', async () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', continuationCount: 6, notified: true };
    const { pi, messages, warnings } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state, ledger },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(true);
    expect(messages[0].message.content).toContain('write-evidence');
    expect(messages[0].options.deliverAs).toBe('nextTurn');
    expect(warnings).toHaveLength(1);
    expect(result).toBeUndefined();
  });
});

describe('TASK-004 case 2: a clean finish emits no stop notice', () => {
  it('sends no messages, warns nothing, and returns undefined', async () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', writeSucceeded: true, verificationSucceeded: true };
    const { pi, messages, warnings } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state, ledger },
    );
    expect(messages).toEqual([]);
    expect(warnings).toHaveLength(0);
    expect(result).toBeUndefined();
  });
});

describe('TASK-004 case 3: an ungated mode with missing evidence is now signalled', () => {
  it('sends a visible notice for review-release even though it never auto-continues', async () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'review-release',
        executionContract: { completionEvidence: ['verification-evidence'] },
      },
    };
    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state, ledger: {} },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(true);
    expect(messages[0].message.content).toContain('verification-evidence');
    expect(result).toBeUndefined();
  });
});

describe('TASK-004 case 4: a finalNotice continuation sends no visible message', () => {
  it('returns continue:true with additionalContext and stays quiet on the visible channel', async () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', continuationCount: 6 };
    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state, ledger },
    );
    expect(result).toMatchObject({ continue: true });
    expect(result.additionalContext).toContain('write-evidence');
    expect(messages).toEqual([]);
  });
});

describe('TASK-004 case 5: context injection is still invisible', () => {
  it('the message sent by runToolCall has display === false', async () => {
    const { pi, messages } = makeFakePi({ 'skill-router.sh': { stdout: 'route: local-fix' } });
    await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-1', input: { file_path: 'a.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(false);
  });

  it('the message sent by runSessionStart has display === false', async () => {
    const { pi, messages } = makeFakePi({ 'handoff-resume.sh': { stdout: 'Cursor: P2' } });
    await runSessionStart(
      pi,
      { type: 'session_start', sessionId: 'sess-1' },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(false);
  });
});

describe('TASK-004 case 6: an invisible blocker releases loud instead of silent', () => {
  // TASK-022's ledger contract made the invisible-blocker path emit notify:true so a
  // permission-denied release is no longer indistinguishable from a stall. The omp twin
  // must surface that notice too.
  it('sends one display:true notice and returns undefined', async () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', blocker: { kind: 'permission-denied', detail: 'write denied' } };
    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: '/proj', context: makeContext(), state, ledger },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(true);
    expect(String(messages[0].message.content)).toContain('write denied');
    expect(result).toBeUndefined();
  });
});

describe('TASK-004 cases 8-9: real temp-root end-to-end runSessionStop', () => {
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-stop-'));
    fs.mkdirSync(path.join(tempRoot, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-1',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-1.json'),
      JSON.stringify({ requestKey: 'r1', continuationCount: 6 }),
    );
  });

  afterEach(() => {
    fs.chmodSync(path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger'), 0o700);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('case 8: runSessionStop persists notified so the final notice cannot refire', async () => {
    const ledgerFile = path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-1.json');

    const { pi: pi1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    expect(first).toMatchObject({ continue: true });

    const ledgerAfterFirst = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledgerAfterFirst.notified).toBe(true);
    expect(ledgerAfterFirst.continuationCount).toBe(6);

    const { pi: pi2, messages: messages2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-1' },
      // TASK-007: a distinct logical stop — outside the dedupe window.
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );
    expect(second).toBeUndefined();
    expect(messages2).toHaveLength(1);
    expect(messages2[0].message.display).toBe(true);
  });

  it('ignores a route state owned by another session during an implicit stop evaluation', async () => {
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'session-a',
        requestKey: 'route-a',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'session-b' },
      { projectRoot: tempRoot, context: makeContext() },
    );

    expect(result).toBeUndefined();
    expect(messages).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('case 9: a failed notified write never breaks the stop', async () => {
    const ledgerDir = path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
    fs.chmodSync(ledgerDir, 0o500);

    const { pi, warnings } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-1' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    expect(result).toMatchObject({ continue: true });
    expect(warnings).toHaveLength(1);
  });
});

// Claude Code flags reentrant stops with stop_hook_active and the ledger CLI releases on
// them; omp's session_stop event has no such field. Without an equivalent, a recovery turn
// that stops again without doing anything re-blocks forever — the omp freeze shape.
describe('reentrant session_stop valve (omp stop_hook_active parity)', () => {
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-reentrant-'));
    fs.mkdirSync(path.join(tempRoot, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-rv',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-rv.json'),
      JSON.stringify({
        requestKey: 'r1',
        continuationCount: 0,
        sourceSucceeded: true,
        receipts: [{ ts: 111, kind: 'source' }],
      }),
    );
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  // TASK-024: the early non-blocking release valve is gone. A reentrant stop now blocks
  // through the normal continuation bookkeeping (bounded by the ledger cap) exactly like a
  // non-reentrant one — the loud release happens only at the cap, via the :615-634 path.
  it('blocks instead of releasing when the recovery turn produced no new receipts', async () => {
    const { pi: pi1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    expect(first).toMatchObject({ continue: true });

    // The recovery turn did nothing — no new receipts, ledger unchanged.
    // TASK-007: a distinct logical stop — outside the dedupe window.
    const { pi: pi2, messages } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );

    expect(second).toMatchObject({ continue: true });
    expect(second.additionalContext).toContain('write-evidence');
    expect(messages).toEqual([]);
  });

  it('keeps blocking when the recovery turn produced new receipts', async () => {
    const { pi: pi1 } = makeFakePi();
    await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );

    // The recovery turn recorded fresh evidence (still no write, so the gate continues).
    const ledgerFile = path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-rv.json');
    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    ledger.receipts.push({ ts: 222, kind: 'source', file: 'src/other.js' });
    fs.writeFileSync(ledgerFile, JSON.stringify(ledger));

    const { pi: pi2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );

    expect(second).toMatchObject({ continue: true });
  });

  it('does not let vibecode autonomy bypass recovery through the valve', async () => {
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-rv',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          autonomyLevel: 'vibecode',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const { pi: pi1 } = makeFakePi();
    await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );

    const { pi: pi2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );

    expect(second).toMatchObject({ continue: true });
  });

  it('releases vibecode visibly when a verification-loop blocker was recorded', async () => {
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-rv',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          autonomyLevel: 'vibecode',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-rv.json'),
      JSON.stringify({
        requestKey: 'r1',
        blocker: {
          kind: 'verification-loop',
          visible: true,
          detail: 'verification "yarn test" failed 2 times in a row with no edit in between — this is a loop, not progress.',
          command: 'yarn test',
        },
      }),
    );

    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );

    expect(result).toBeUndefined();
    expect(messages).toHaveLength(1);
    expect(messages[0].message.display).toBe(true);
    expect(String(messages[0].message.content ?? '')).toContain('this is a loop, not progress');
  });
});

// --- TASK-024: omp reentrant stop parity ------------------------------------
//
// The reentrant valve that released a second, evidence-less stop non-blockingly is gone.
// Same three-outcome contract as the CLI: a routed reentrant stop blocks with the
// missing-evidence reason (bounded by the ledger's MAX_CONTINUATIONS cap), the cap releases
// loud via sendContext display:true, and only a clean stop with completion evidence stays
// silent. No new config knob; termination is inherited from the ledger cap.

describe('TASK-024: omp reentrant stop blocks bounded, cap releases loud', () => {
  // Mirrors execution-ledger.mjs's module const (deliberately not exported/configurable).
  const MAX_CONTINUATIONS = 6;
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-reentrant-'));
    fs.mkdirSync(path.join(tempRoot, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-rv',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-rv.json'),
      JSON.stringify({
        requestKey: 'r1',
        continuationCount: 0,
        sourceSucceeded: true,
        receipts: [{ ts: 111, kind: 'source' }],
      }),
    );
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('case 1 (regression): omp reentrant stop blocks instead of releasing', async () => {
    const { pi: pi1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    expect(first).toMatchObject({ continue: true });

    // The recovery turn did nothing — no new receipts, ledger unchanged. The old valve
    // released here (undefined + notice); the fix blocks with the missing evidence.
    const { pi: pi2, messages: messages2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );
    expect(second).toMatchObject({ continue: true });
    expect(second.additionalContext).toContain('write-evidence');
    expect(messages2).toEqual([]);
  });

  it('case 2 (edge-boundary): omp reentrant loop is bounded: blocks through the cap, then releases loud', async () => {
    const outcomes = [];
    let releaseMessages = null;
    for (let attempt = 0; attempt < MAX_CONTINUATIONS + 2; attempt += 1) {
      const { pi, messages } = makeFakePi();
      const result = await runSessionStop(
        pi,
        { type: 'session_stop', session_id: 'sess-rv' },
        // TASK-007: each iteration models a distinct logical stop — outside the dedupe window.
        { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + attempt * 3000 },
      );
      outcomes.push(result);
      if (result === undefined) {
        releaseMessages = messages;
        break;
      }
    }

    // MAX_CONTINUATIONS ordinary blocks, then the final-notice block = MAX+1 blocks total,
    // and only the next (capped) stop releases.
    const blocks = outcomes.filter((result) => result !== undefined);
    expect(blocks).toHaveLength(MAX_CONTINUATIONS + 1);
    for (const block of blocks) {
      expect(block.continue).toBe(true);
      expect(block.additionalContext).toContain('write-evidence');
    }
    expect(releaseMessages).toHaveLength(1);
    expect(releaseMessages[0].message.display).toBe(true);
    expect(releaseMessages[0].options.deliverAs).toBe('nextTurn');
    expect(String(releaseMessages[0].message.content)).toContain('cap reached');
  });

  it('case 3 (edge-state): omp vibecode reentrant keeps pushing instead of releasing', async () => {
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-rv',
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          autonomyLevel: 'vibecode',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const { pi: pi1, messages: messages1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    const { pi: pi2, messages: messages2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 3000 },
    );

    expect(first).toMatchObject({ continue: true });
    expect(second).toMatchObject({ continue: true });
    expect(messages1).toEqual([]);
    expect(messages2).toEqual([]);
  });

  it('case 4 (happy): non-reentrant first stop is unchanged', async () => {
    const { pi, messages } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
    );
    expect(result).toMatchObject({ continue: true });
    expect(result.additionalContext).toContain('write-evidence');
    expect(messages).toEqual([]);
  });
});

// --- case 13: outer transport failures never impersonate a specific gate ----
//
// Regression coverage for the "invalid hook-chain output" incident: a killed/malformed/empty
// aggregate runner result must not be relabeled as protect-files.sh (or any other named script)
// failing, since that script may never have run. Edit|Write stays fail-closed with an honest
// "runner failed" reason; Bash and Read|Grep|Glob fail open so diagnosis tools are never bricked.

describe('case 13: outer transport failures never impersonate a specific gate', () => {
  function makeTransportFailingPi(execResult) {
    const warnings = [];
    const pi = {
      exec: async () => execResult,
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    return { pi, warnings };
  }

  it('a killed outer exec blocks an Edit chain with a runner-failure reason, not a named script', async () => {
    const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-1', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('hook runner failed');
    expect(result.reason).not.toContain('protect-files.sh hook chain');
  });

  it('a killed outer exec with UKIT_NODE_PATH unset hints at the likely wrong-runtime cause', async () => {
    const previous = process.env.UKIT_NODE_PATH;
    delete process.env.UKIT_NODE_PATH;
    try {
      const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
      const result = await runToolCall(
        pi,
        { type: 'tool_call', toolName: 'edit', toolCallId: 'call-1b', input: { file_path: 'x.js' } },
        { projectRoot: '/proj', context: makeContext() },
      );
      expect(result.reason).toContain('neither resolved to a working Node.js binary');
      expect(result.reason).toContain('UKIT_NODE_PATH');
    } finally {
      if (previous === undefined) delete process.env.UKIT_NODE_PATH;
      else process.env.UKIT_NODE_PATH = previous;
    }
  });

  it('a killed outer exec with UKIT_NODE_PATH already set omits the wrong-runtime hint', async () => {
    const previous = process.env.UKIT_NODE_PATH;
    process.env.UKIT_NODE_PATH = '/custom/node';
    try {
      const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
      const result = await runToolCall(
        pi,
        { type: 'tool_call', toolName: 'edit', toolCallId: 'call-1c', input: { file_path: 'x.js' } },
        { projectRoot: '/proj', context: makeContext() },
      );
      expect(result.reason).not.toContain('neither resolved to a working Node.js binary');
    } finally {
      if (previous === undefined) delete process.env.UKIT_NODE_PATH;
      else process.env.UKIT_NODE_PATH = previous;
    }
  });

  it('malformed (non-JSON) stdout blocks an Edit chain the same way as a kill', async () => {
    const { pi } = makeTransportFailingPi({ killed: false, code: 0, stdout: 'not json{{', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'write', toolCallId: 'call-2', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('hook runner failed');
  });

  it('the runner exiting non-zero with empty stdout before any script ran blocks an Edit chain', async () => {
    const { pi } = makeTransportFailingPi({ killed: false, code: 1, stdout: '', stderr: 'spawn ENOENT' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-3', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('hook runner failed');
  });

  it('F4: the same killed transport failure fails CLOSED for a Bash chain', async () => {
    const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'bash', toolCallId: 'call-4', input: { command: 'echo hello' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('hook runner failed');
  });

  it('F2: eval is denied by default (no config → fail closed), without running any guard script', async () => {
    const { pi, calls } = makeFakePi({});
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'eval', toolCallId: 'e-deny', input: { language: 'py', code: 'print(1)' } },
      { projectRoot: '/nonexistent-ukit-proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('allowUnsafeEval');
    expect(calls).toEqual([]);
  });

  it('F2: eval is allowed through the guard chain only when config.json sets orchestration.allowUnsafeEval=true', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-eval-'));
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    const cfg = path.join(dir, '.ukit', 'storage', 'config.json');
    const call = (pi) => runToolCall(
      pi,
      { type: 'tool_call', toolName: 'eval', toolCallId: 'e-cfg', input: { language: 'py', code: 'print(1)' } },
      { projectRoot: dir, context: makeContext() },
    );
    fs.writeFileSync(cfg, JSON.stringify({ orchestration: { allowUnsafeEval: false } }));
    expect((await call(makeFakePi({}).pi)).block).toBe(true);
    fs.writeFileSync(cfg, '{ corrupt');
    expect((await call(makeFakePi({}).pi)).block).toBe(true);
    fs.writeFileSync(cfg, JSON.stringify({ orchestration: { allowUnsafeEval: true } }));
    const { pi, calls } = makeFakePi({});
    expect((await call(pi)).block).toBe(false);
    expect(calls).toContain('block-dangerous.mjs');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('F4: a transport failure also blocks omp eval (code runs through the Bash chain)', async () => {
    const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'eval', toolCallId: 'call-4e', input: { language: 'py', code: 'print(1)' } },
      { projectRoot: '/proj', context: makeContext(), allowUnsafeEval: true },
    );
    expect(result.block).toBe(true);
  });

  it('F4: malformed runner output (not JSON) also blocks Bash', async () => {
    const { pi } = makeTransportFailingPi({ code: 0, stdout: 'not json', stderr: '', killed: false });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'bash', toolCallId: 'call-4m', input: { command: 'ls' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(true);
  });

  it('F4: UKIT_OMP_BASH_FAIL_OPEN=1 is an explicit user-set escape hatch (fails open with a warning)', async () => {
    const previous = process.env.UKIT_OMP_BASH_FAIL_OPEN;
    process.env.UKIT_OMP_BASH_FAIL_OPEN = '1';
    try {
      const { pi, warnings } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
      const result = await runToolCall(
        pi,
        { type: 'tool_call', toolName: 'bash', toolCallId: 'call-4o', input: { command: 'echo hello' } },
        { projectRoot: '/proj', context: makeContext() },
      );
      expect(result.block).toBe(false);
      expect(warnings.length).toBeGreaterThan(0);
    } finally {
      if (previous === undefined) delete process.env.UKIT_OMP_BASH_FAIL_OPEN;
      else process.env.UKIT_OMP_BASH_FAIL_OPEN = previous;
    }
  });

  it('F4: the Stop lane does not consult the PreToolUse policy — a Bash block cannot wedge session_stop', async () => {
    const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const stop = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'f4-stop' },
      { projectRoot: '/proj', context: makeContext() },
    ).catch((error) => ({ thrown: error.message }));
    expect(stop?.thrown).toBeUndefined();
  });

  it('the same killed transport failure fails OPEN for a Read chain', async () => {
    const { pi } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'read', toolCallId: 'call-5', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(false);
  });

  it('respects UKIT_NODE_PATH instead of blindly trusting process.execPath', async () => {
    const previous = process.env.UKIT_NODE_PATH;
    process.env.UKIT_NODE_PATH = '/custom/node';
    try {
      const execCalls = [];
      const pi = {
        exec: async (command, args, options) => {
          execCalls.push({ command, args, options });
          return { code: 0, stdout: JSON.stringify({ results: [] }), stderr: '', killed: false };
        },
        logger: { warn: () => {} },
        sendMessage: () => {},
        on: () => {},
      };
      await runToolCall(
        pi,
        { type: 'tool_call', toolName: 'edit', toolCallId: 'call-6', input: { file_path: 'x.js' } },
        { projectRoot: '/proj', context: makeContext() },
      );
      expect(execCalls[0].command).toBe('/custom/node');
    } finally {
      if (previous === undefined) delete process.env.UKIT_NODE_PATH;
      else process.env.UKIT_NODE_PATH = previous;
    }
  });

  it('falls back to the "node" PATH lookup when process.execPath is not a real Node.js binary, with no UKIT_NODE_PATH needed', async () => {
    const previous = process.env.UKIT_NODE_PATH;
    delete process.env.UKIT_NODE_PATH;
    vi.resetModules();
    vi.doMock('node:child_process', () => ({
      spawnSync: (candidate) => (
        candidate === process.execPath
          ? { error: new Error('not a real node binary'), stdout: '' }
          : { stdout: 'v20.0.0\n' }
      ),
    }));
    try {
      const isolated = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
      const execCalls = [];
      const pi = {
        exec: async (command, args, options) => {
          execCalls.push({ command, args, options });
          return { code: 0, stdout: JSON.stringify({ results: [] }), stderr: '', killed: false };
        },
        logger: { warn: () => {} },
        sendMessage: () => {},
        on: () => {},
      };
      await isolated.runToolCall(
        pi,
        { type: 'tool_call', toolName: 'edit', toolCallId: 'call-fallback', input: { file_path: 'x.js' } },
        { projectRoot: '/proj', context: makeContext() },
      );
      expect(execCalls[0].command).toBe('node');
    } finally {
      vi.doUnmock('node:child_process');
      vi.resetModules();
      if (previous === undefined) delete process.env.UKIT_NODE_PATH;
      else process.env.UKIT_NODE_PATH = previous;
    }
  });
});

// --- TASK-018: output overflow taxonomy and chain ceiling --------------------
//
// Regression: a child flooding stdout (the spawnSync ENOBUFS analogue) used to be
// conflated with generic "killed" and reported as a timeout. The runner now
// classifies failures (ok / exit-code / output-overflow / timeout / signal /
// error / budget-exhausted) and the chain budget is capped by an explicit
// critical-path ceiling instead of growing linearly to 24s for six hooks.

describe('TASK-018: output overflow taxonomy and chain ceiling', () => {
  const tempRoots = [];

  afterEach(() => {
    for (const dir of tempRoots.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempRoot() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-task-018-'));
    tempRoots.push(dir);
    return dir;
  }

  function writeHookScript(root, name, body) {
    const hooksDir = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    const scriptPath = path.join(hooksDir, name);
    fs.writeFileSync(scriptPath, body, { mode: 0o755 });
    return scriptPath;
  }

  function runChainRunner(root, scriptPaths, payload, envExtra = {}, timeoutMs = 8000) {
    const runner = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
    return spawnSync(process.execPath, [runner, JSON.stringify(payload), ...scriptPaths], {
      encoding: 'utf8',
      timeout: timeoutMs,
      cwd: root,
      env: { ...process.env, ...envExtra },
    });
  }

  const task018Payload = {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    session_id: 'task-018-sess',
    cwd: '/proj',
  };

  it('regression: a child emitting 3 MiB is classified output-overflow, not killed/timeout, and its stdout is dropped', () => {
    const root = makeTempRoot();
    const flooder = writeHookScript(
      root,
      'stdout-flooder.sh',
      '#!/bin/bash\nhead -c 3145728 /dev/zero | tr "\\0" "a"\nexit 0\n',
    );
    const result = runChainRunner(root, [flooder], task018Payload);
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    expect(parsed.results).toHaveLength(1);
    const entry = parsed.results[0];
    expect(entry.scriptName).toBe('stdout-flooder.sh');
    expect(entry.failureKind).toBe('output-overflow');
    expect(entry.failureKind).not.toBe('timeout');
    expect(entry.killed).toBe(true);
    // The overflowed child's captured output never leaves the runner: it must not
    // reach the bridge, the model context, or telemetry.
    expect(entry.stdout).toBe('');
  });

  it('edge: six children near the per-child limit stop at the explicit global ceiling, not n x child', () => {
    const root = makeTempRoot();
    // Env-scaled budgets (clamped in the runner) keep this test fast while
    // exercising the real deadline/ceiling arithmetic: per-child 1500ms, ceiling
    // 1500ms, children sleep 300ms. Six children need >= 1.8s of pure sleep, so
    // NO machine speed can complete the chain inside the 1500ms ceiling — the
    // chain must stop at it. TASK-018 review (finding 2): the previous 1000ms
    // per-child pairing left only 3.3x headroom over the child's own 300ms of
    // work, so a loaded machine killed child 0 at its OWN deadline, the chain
    // broke, and `results.length >= 2` flaked. The per-child budget now keeps a
    // 5x headroom, and the boundary-shape invariants are conditioned on an ok
    // prefix existing so a pathological machine still gets a true assertion
    // instead of a false failure. Which boundary entry materializes (a
    // clamped-timeout child at the ceiling, a skipped budget-exhausted child, or
    // both) depends on machine speed, so the assertions are the
    // machine-independent invariants:
    //   - the configured ceiling (not n x child) is the budget actually used;
    //   - total wall time stays bounded well below the linear budget;
    //   - not every child completed as 'ok' (the ceiling was binding), and at
    //     most one killed child plus one budget-exhausted skip form the non-ok
    //     tail (break semantics);
    //   - once the boundary is hit, nothing after it is 'ok'.
    const hogs = Array.from({ length: 6 }, (_, i) =>
      writeHookScript(root, `slow-${i}.sh`, '#!/bin/bash\nsleep 0.3\nexit 0\n'));
    const result = runChainRunner(
      root,
      hogs,
      task018Payload,
      {
        UKIT_HOOK_CHAIN_BASE_MS: '500',
        UKIT_HOOK_CHILD_BUDGET_MS: '1500',
        UKIT_HOOK_CHAIN_CEILING_MS: '1500',
      },
      15000,
    );
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    // The ceiling clamps what used to be linear growth: 1500ms, not 6 x 1500ms.
    expect(parsed.budgetMs).toBe(1500);
    expect(parsed.budgetMs).toBeLessThan(6 * 1500);
    expect(parsed.results.length).toBeGreaterThanOrEqual(1);
    expect(parsed.results.length).toBeLessThanOrEqual(6);
    const nonOk = parsed.results.filter((entry) => entry.failureKind !== 'ok');
    // Six children need 1.8s of sleep and the chain only has 1.5s, so at least one
    // boundary outcome must exist no matter how fast this machine is.
    expect(nonOk.length).toBeGreaterThanOrEqual(1);
    // Break semantics: at most one killed child + one budget-exhausted skip.
    expect(nonOk.length).toBeLessThanOrEqual(2);
    for (const entry of nonOk) {
      expect(['timeout', 'budget-exhausted']).toContain(entry.failureKind);
    }
    expect(parsed.budgetExhausted).toBe(
      parsed.results[parsed.results.length - 1].failureKind === 'budget-exhausted',
    );
    // The ceiling was the binding constraint: all six could not have completed.
    const okCount = parsed.results.filter((entry) => entry.failureKind === 'ok').length;
    expect(okCount).toBeLessThan(6);
    // Every child that completed before the ceiling completed normally.
    for (const entry of parsed.results) {
      if (entry.failureKind === 'ok') {
        expect(entry.code).toBe(0);
      }
    }
    // Once the ceiling boundary is hit, only boundary outcomes may follow.
    const firstNonOkIndex = parsed.results.findIndex((entry) => entry.failureKind !== 'ok');
    for (let i = firstNonOkIndex; i < parsed.results.length; i += 1) {
      expect(parsed.results[i].failureKind).not.toBe('ok');
    }
    // The whole chain stays bounded by the ceiling (+ kill/settle slack), and far
    // below the linear 6 x 1500ms budget the ceiling exists to prevent.
    expect(parsed.elapsedMs).toBeLessThan(6000);
  }, 20000);

  it('edge: a fail-closed security child that overflows blocks with a redacted infrastructure message', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const marker = 'PROTECT-MARKER-OVERFLOW-DUMP-should-never-surface';
    const { pi, calls, warnings } = makeFakePi({
      'protect-files.mjs': {
        code: 0,
        killed: true,
        failureKind: 'output-overflow',
        stdout: `${marker} ${'x'.repeat(64)}`,
      },
    });
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    // Overflow of a fail-closed gate means no verdict was produced: fail closed.
    expect(result.block).toBe(true);
    expect(result.reason).toContain('protect-files.mjs');
    expect(result.reason).toContain('overflow');
    const surfaced = [result.reason, ...(result.context || []), ...warnings].join('\n');
    // Redacted: the overflowed child's output content must not surface anywhere.
    expect(surfaced).not.toContain(marker);
    expect(surfaced).not.toContain('xxxxx');
    // The chain short-circuits at the overflowed gate (the fail-open sol-review gate runs first).
    expect(calls).toEqual(['sol-review-gate.mjs', 'security-batch-guard.mjs', 'protect-files.mjs']);
  });

  it('happy: a normal six-hook chain preserves order and decisions under the taxonomy', async () => {
    // Regression guard for the taxonomy refactor itself: an all-ok chain must
    // still invoke all 6 scripts in declared order and stay non-blocking.
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const stub = Object.fromEntries(scripts.map((name) => [name, { code: 0, failureKind: 'ok' }]));
    const { pi, calls } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(false);
    expect(calls).toEqual(scripts);
  });

  it('happy (real runner): a fast six-script chain keeps order, ok kinds, and the 16s ceiling budget', () => {
    const root = makeTempRoot();
    const echos = Array.from({ length: 6 }, (_, i) =>
      writeHookScript(root, `echo-${i}.sh`, '#!/bin/bash\nexit 0\n'));
    const result = runChainRunner(root, echos, task018Payload, {}, 10000);
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    expect(parsed.results.map((entry) => entry.scriptName)).toEqual(echos.map((p) => path.basename(p)));
    for (const entry of parsed.results) {
      expect(entry.failureKind).toBe('ok');
      expect(entry.code).toBe(0);
      expect(entry.killed).toBe(false);
    }
    expect(parsed.budgetExhausted).toBe(false);
    // BUG-C22-25: ceiling is now 52s; six children at 12s each budget 72s → capped.
    expect(parsed.budgetMs).toBe(52000);
  });

  it('runner failure taxonomy keeps overflow, timeout, signal, and exit-code failures distinct', () => {
    // Source-level contract: the runner maps process-level kinds onto the chain
    // vocabulary and never collapses two distinct failure modes.
    const runnerSource = fs.readFileSync(
      path.join(repoRoot, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs'),
      'utf8',
    );
    for (const kind of ['ok', 'exit-code', 'output-overflow', 'timeout', 'signal', 'error', 'budget-exhausted']) {
      expect(runnerSource, `taxonomy must name "${kind}"`).toContain(`'${kind}'`);
    }
  });

  // --- TASK-018 review fix round 1 -------------------------------------------

  async function withChainEnv(env, fn) {
    const names = ['UKIT_HOOK_CHAIN_BASE_MS', 'UKIT_HOOK_CHILD_BUDGET_MS', 'UKIT_HOOK_CHAIN_CEILING_MS'];
    const previous = new Map(names.map((name) => [name, process.env[name]]));
    for (const [name, value] of Object.entries(env)) process.env[name] = value;
    try {
      // fn() is async: runScriptChain awaits payload staging before it reads the
      // env knobs via chainExecTimeoutMs — restoring env without awaiting would
      // race the read and silently fall back to defaults.
      return await fn();
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  it('review finding 1: a configured long chain budget raises the bridge exec timeout too, so the runner is never killed mid-chain', async () => {
    // The runner honored UKIT_HOOK_CHAIN_* while the bridge hardcoded 10s/4s/16s
    // under a fixed 30s cap, so an operator who configured a 60-120s chain had the
    // runner killed by the outer pi.exec — and an Edit|Write transport failure is
    // fail-closed, so every edit was blocked until the env var was removed.
    const root = makeTempRoot();
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const fast = scripts.map((name) => writeHookScript(root, name, '#!/bin/bash\nexit 0\n'));
    const env = {
      UKIT_HOOK_CHAIN_BASE_MS: '10000',
      UKIT_HOOK_CHILD_BUDGET_MS: '20000',
      UKIT_HOOK_CHAIN_CEILING_MS: '100000',
    };
    // What the runner actually budgets for this chain shape...
    const runnerRun = runChainRunner(root, fast, task018Payload, env, 15000);
    expect(runnerRun.status).toBe(0);
    const runnerBudgetMs = JSON.parse(runnerRun.stdout).budgetMs;
    expect(runnerBudgetMs).toBeGreaterThan(30000);
    // ...and what the bridge gives the runner to finish inside.
    const execTimeout = await withChainEnv(env, async () => {
      const { pi, execCalls } = makeFakePi();
      await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
      return execCalls[0].options.timeout;
    });
    // Parity by construction: the bridge timeout must cover the runner's own
    // budget plus the runner's kill/settle margin, even past the old 30s cap.
    expect(execTimeout).toBeGreaterThanOrEqual(runnerBudgetMs + 2000);
    expect(execTimeout).toBeGreaterThan(30000);
    // It must also stay bounded — never an unbounded/absent timeout.
    expect(execTimeout).toBeLessThanOrEqual(124000);
  });

  it('review finding 3: a budget-exhausted late fail-closed Edit guard fails open loudly with the anti-freeze trade-off stated', async () => {
    // The 16s ceiling makes a budget-exhausted skip of a late fail-closed guard
    // (handoff-model-guard.sh / context-hardcap-gate.sh) realistic. Pinned
    // contract: infrastructure outcomes produce no verdict, and only
    // block-dangerous.sh stays closed for them — every other guard fails open
    // WITH a warning that names the guard and the trade-off, never a silent skip.
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const prefix = scripts.slice(0, scripts.indexOf('handoff-model-guard.mjs'));
    expect(prefix.length).toBeGreaterThan(0);
    const stub = Object.fromEntries(prefix.map((name) => [name, { code: 0, failureKind: 'ok' }]));
    stub['handoff-model-guard.mjs'] = {
      code: 1,
      killed: true,
      failureKind: 'budget-exhausted',
      stderr: 'hook chain exceeded its 16000ms total budget',
    };
    const { pi, warnings } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), {
      projectRoot: '/proj',
      failClosedOnTransportError: true,
    });
    expect(result.block).toBe(false);
    const warned = warnings.join('\n');
    expect(warned).toContain('handoff-model-guard.mjs');
    expect(warned).toContain('anti-freeze');
  });

  it('review finding 3: block-dangerous.sh stays closed even when the chain budget was exhausted before it ran', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call.Bash;
    const stub = {
      'auto-allow-bash.sh': { code: 0, failureKind: 'ok' },
      'block-dangerous.mjs': { code: 1, killed: true, failureKind: 'budget-exhausted' },
    };
    const { pi } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf /' },
      session_id: 'sess-1',
      cwd: '/proj',
    }, { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.reason).toContain('block-dangerous.mjs');
  });
});

describe('review fix round 1 (minor): diagnostic redaction order', () => {
  // The bridge strips non-alphanumerics from the session id, so a session id is
  // a safe, filename-friendly way to route a diagnostic to a known file.
  const SESSION = 'redact-order-sess';
  let tempRoot = null;

  afterEach(() => {
    if (tempRoot) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it('masks a secret that straddles the truncation boundary instead of leaking its head', async () => {
    // A long stderr whose secret starts 10 chars before the 500-char cut:
    // truncating first left a short "sk-..." fragment whose pattern no longer
    // matched, so the head of the key leaked into the diagnostic file. The
    // trailing space keeps a word boundary before the token.
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-redact-'));
    const token = `sk-${'A'.repeat(40)}`;
    const filler = `${'x'.repeat(489)} `;
    const execResult = {
      killed: false,
      code: 1,
      stdout: '',
      stderr: `${filler}${token}`,
    };
    const pi = {
      exec: async () => execResult,
      logger: { warn: () => {} },
      sendMessage: () => {},
      on: () => {},
    };
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-redact', input: { file_path: 'x.js' } },
      {
        projectRoot: tempRoot,
        context: { cwd: tempRoot, sessionManager: { getSessionId: () => SESSION } },
      },
    );
    expect(result.block).toBe(true);
    const diagnosticPath = path.join(
      tempRoot,
      '.ukit',
      'storage',
      'cache',
      'hook-errors',
      `${SESSION}.jsonl`,
    );
    expect(fs.existsSync(diagnosticPath)).toBe(true);
    const written = fs.readFileSync(diagnosticPath, 'utf8');
    // The staged payload file is created before the exec, so the exact secret
    // shapes are what matter: neither the full token nor a partial fragment of it
    // may appear.
    expect(written).not.toContain(token);
    expect(written).not.toContain('AAAA');
    expect(written).toContain('<redacted>');
  });
});

// --- live/template bridge parity ---------------------------------------------

describe('live/template bridge parity', () => {
  it('keeps the ignored live OMP bridge byte-identical to its template', () => {
    const liveBridge = path.join(repoRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    const templateBridge = path.join(repoRoot, 'template_project', '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    expect(fs.readFileSync(liveBridge, 'utf8')).toBe(fs.readFileSync(templateBridge, 'utf8'));
  });
});

// --- default export wiring ---------------------------------------------------

describe('default export', () => {
  // omp v17.4.2 provides the prompt on before_agent_start, not turn_start. The
  // latter only carries turnIndex/timestamp, so it cannot emulate UserPromptSubmit.
  // session_switch added: omp 18.10.4's extension host dispatches {session_start,
  // session_switch, session_branch}; the bridge runs its idempotent orchestrator-model
  // guard on switches too (context chains stay exact-once on session_start only).
  // `input` added (P0 owner-STOP): observation-only subscription that records the host's own input order so a
  // prompt queued before an owner STOP cannot be mistaken for a post-STOP request. It returns nothing.
  it('is a function that wires the 10 consumed omp events onto pi.on', () => {
    const registered = [];
    const fakePi = {
      on: (eventName) => registered.push(eventName),
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      logger: { warn: () => {} },
    };
    hook(fakePi);
    expect(registered.sort()).toEqual(
      [
        'before_agent_start',
        'before_subagent_spawn',
        'input',
        'session.compacting',
        'session_compact',
        'session_start',
        'session_stop',
        'session_switch',
        'tool_call',
        'tool_result',
      ].sort(),
    );
  });
});

// --- TASK-031: payload store — O(1) critical path, sampled cleanup, atomic lifecycle ---
//
// H24: the bridge used to sweep every stale payload file synchronously before each chain
// (readdir + statSync per entry) and paid unbounded filesystem work before the runner's
// timeout scope. `@temp-file` transport stays (macOS ARG_MAX protection) but the critical
// path must be O(1): small payloads stay inline, over-cap payloads stage atomically into
// an owner-only file, stale sweeping is sampled + bounded + deferred off the request
// path, and a payload file that goes missing/partial mid-chain is a classified transport
// failure with policy-correct handling and no payload content echoed anywhere.

describe('TASK-031: OMP bridge payload transport — O(1) critical path and classified integrity', () => {
  let tempRoot;
  let previousProbability;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-task-031-'));
    previousProbability = process.env.UKIT_HOOK_SWEEP_PROBABILITY;
    process.env.UKIT_HOOK_SWEEP_PROBABILITY = '0';
  });

  afterEach(() => {
    if (previousProbability === undefined) delete process.env.UKIT_HOOK_SWEEP_PROBABILITY;
    else process.env.UKIT_HOOK_SWEEP_PROBABILITY = previousProbability;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  function payloadsDir() {
    return path.join(tempRoot, '.ukit', 'storage', 'cache', 'hook-payloads');
  }

  function plantStalePayloadFiles(count) {
    const dir = payloadsDir();
    fs.mkdirSync(dir, { recursive: true });
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (let i = 0; i < count; i += 1) {
      const file = path.join(dir, `stale-${i}.json`);
      fs.writeFileSync(file, '{}');
      fs.utimesSync(file, old, old);
    }
    return dir;
  }

  // A pi whose exec records everything observable about the payload transport at the
  // moment the runner would read it (existence, mode, bytes) and reports a passing
  // protect-files.sh so the chain resolves usable.
  function recordingExecPi() {
    const observed = { calls: [], warnings: [] };
    const pi = {
      exec: async (command, args) => {
        const payloadArg = args[1];
        const payloadPath = payloadArg.startsWith('@') ? payloadArg.slice(1) : null;
        observed.calls.push({
          payloadArg,
          payloadPath,
          existsAtExec: payloadPath ? fs.existsSync(payloadPath) : null,
          modeAtExec: payloadPath && fs.existsSync(payloadPath)
            ? (fs.statSync(payloadPath).mode & 0o777)
            : null,
          contentAtExec: payloadPath && fs.existsSync(payloadPath)
            ? fs.readFileSync(payloadPath, 'utf8')
            : null,
        });
        return {
          code: 0,
          stdout: JSON.stringify({ results: [{ scriptName: 'protect-files.sh', code: 0, stdout: '', stderr: '' }] }),
          stderr: '',
          killed: false,
        };
      },
      logger: { warn: (msg) => observed.warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    return { pi, observed };
  }

  it('regression: a request with thousands of stale payload files never synchronously scans the payloads directory', async () => {
    const dir = plantStalePayloadFiles(3000);
    const readdirSpy = vi.spyOn(fs, 'readdirSync');
    const statSpy = vi.spyOn(fs, 'statSync');
    let observed = null;
    try {
      const recording = recordingExecPi();
      await runToolCall(
        recording.pi,
        {
          type: 'tool_call',
          toolName: 'edit',
          toolCallId: 'call-big',
          input: { file_path: 'src/a.js', content: 'x'.repeat(96 * 1024) },
        },
        { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
      );
      observed = recording.observed;
      expect(observed.calls).toHaveLength(1);
      expect(observed.calls[0].payloadArg.startsWith('@')).toBe(true);
      // The request must not pay for directory maintenance: no readdir of the payloads
      // dir, and no stat of any entry other than the payload file the chain itself staged.
      expect(readdirSpy.mock.calls.filter(([p]) => String(p) === dir)).toEqual([]);
      expect(
        statSpy.mock.calls.filter(
          ([p]) => String(p).startsWith(`${dir}${path.sep}`) && String(p) !== observed.calls[0].payloadPath,
        ),
      ).toEqual([]);
    } finally {
      readdirSpy.mockRestore();
      statSpy.mockRestore();
    }
    // With sampling disabled (env probability 0), the request also must not have
    // silently dropped any other session's stale files.
    expect(fs.readdirSync(dir)).toHaveLength(3000);
  });

  it('happy: a normal small payload stays inline — byte-equivalent JSON reaches the runner and cleanup is O(1)', async () => {
    const { pi, observed } = recordingExecPi();
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-inline',
        input: { file_path: 'src/a.js', content: 'small change' },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(result.block).toBe(false);
    expect(observed.calls).toHaveLength(1);
    const payloadArg = observed.calls[0].payloadArg;
    // Inline transport: raw JSON, no temp file indirection, argv stays tiny.
    expect(payloadArg.startsWith('@')).toBe(false);
    const parsed = JSON.parse(payloadArg);
    expect(parsed).toMatchObject({
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: 'src/a.js', content: 'small change' },
      tool_use_id: 'call-inline',
      session_id: 'sess-1',
    });
    // Byte-equivalent: the JSON text travels as-is, no re-encoding or whitespace drift.
    expect(Buffer.byteLength(payloadArg, 'utf8')).toBe(Buffer.byteLength(JSON.stringify(parsed), 'utf8'));
    // O(1) cleanup: no payload staging happened at all — the dir is never even created.
    expect(fs.existsSync(payloadsDir())).toBe(false);
    expect(observed.warnings).toEqual([]);
  });

  it('edge: a payload above the inline cap stages through an owner-only temp file and is removed after use', async () => {
    const { pi, observed } = recordingExecPi();
    const big = 'y'.repeat(96 * 1024);
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-big',
        input: { file_path: 'src/a.js', content: big },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(result.block).toBe(false);
    expect(observed.calls).toHaveLength(1);
    const call = observed.calls[0];
    // The `@file` arg keeps argv tiny (ARG_MAX safety on macOS).
    expect(call.payloadArg.startsWith('@')).toBe(true);
    expect(call.payloadArg.length).toBeLessThan(1024);
    expect(call.existsAtExec).toBe(true);
    // Owner-only: hooks and co-tenant processes on shared machines must not read payloads.
    expect(call.modeAtExec).toBe(0o600);
    // Byte-equivalent staging: the runner would read exactly the JSON the host built.
    const staged = JSON.parse(call.contentAtExec);
    expect(staged.tool_input.content).toBe(big);
    // Removed after use, and no atomic-write temp residue left behind.
    expect(fs.existsSync(call.payloadPath)).toBe(false);
    for (const name of fs.readdirSync(payloadsDir())) {
      expect(name.endsWith('.tmp')).toBe(false);
    }
  });

  it('edge: a payload file that disappears mid-chain is a classified transport failure with policy-correct responses', async () => {
    const makeMissingPayloadPi = (warnings) => ({
      exec: async (command, args) => {
        const payloadArg = args[1];
        if (payloadArg.startsWith('@')) fs.rmSync(payloadArg.slice(1), { force: true });
        return {
          code: 0,
          stdout: JSON.stringify({ results: [{ scriptName: 'protect-files.sh', code: 0, stdout: '', stderr: '' }] }),
          stderr: '',
          killed: false,
        };
      },
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    });

    // Edit|Write chains fail closed on transport errors: a missing payload means the
    // guards may have run against an empty payload, so the verdict cannot be trusted.
    const editWarnings = [];
    const editResult = await runToolCall(
      makeMissingPayloadPi(editWarnings),
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-miss-edit',
        input: { file_path: 'src/a.js', content: 'x'.repeat(96 * 1024) },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(editResult.block).toBe(true);
    expect(editResult.reason).toContain('payload');

    // Bash chains carry block-dangerous.sh, which never fails open when the command
    // could not actually be verified against its real payload.
    const bashWarnings = [];
    const bashResult = await runToolCall(
      makeMissingPayloadPi(bashWarnings),
      {
        type: 'tool_call',
        toolName: 'bash',
        toolCallId: 'call-miss-bash',
        input: { command: `echo ${'x'.repeat(96 * 1024)}` },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(bashResult.block).toBe(true);
    expect(bashResult.reason).toContain('payload');

    // Read|Grep|Glob chains stay fail-open (diagnosis tools are never bricked) but the
    // loss must be loud, not silent.
    const readWarnings = [];
    const readResult = await runToolCall(
      makeMissingPayloadPi(readWarnings),
      {
        type: 'tool_call',
        toolName: 'read',
        toolCallId: 'call-miss-read',
        input: { file_path: 'src/a.js', query: 'x'.repeat(96 * 1024) },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(readResult.block).toBe(false);
    expect(readWarnings.join('\n')).toContain('payload');
  });

  it('security: a truncated (partial) payload on a fail-closed chain blocks without echoing any payload excerpt', async () => {
    const marker = 'UKIT-TASK-031-PAYLOAD-EXCERPT-MARKER-9f41c';
    const warnings = [];
    const pi = {
      exec: async (command, args) => {
        const payloadArg = args[1];
        fs.truncateSync(payloadArg.slice(1), 16);
        return {
          code: 0,
          stdout: JSON.stringify({ results: [{ scriptName: 'protect-files.sh', code: 0, stdout: '', stderr: '' }] }),
          stderr: '',
          killed: false,
        };
      },
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-partial',
        input: { file_path: 'src/a.js', content: `legit ${marker} ${'x'.repeat(96 * 1024)}` },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('payload');
    const surfaced = [result.reason, ...(result.context || []), ...warnings].join('\n');
    expect(surfaced).not.toContain(marker);
    expect(surfaced).not.toContain('xxxxx');
  });
});

describe('TASK-031: hook-payload-store.mjs — atomic payload lifecycle unit contracts', () => {
  const loadStore = () => import('../../template_project/.claude/ukit/runtime/hook-payload-store.mjs');
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-store-'));
  });

  afterEach(() => {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('createPayloadReference keeps small payloads inline with a no-op cleanup', async () => {
    const { createPayloadReference } = await loadStore();
    const text = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit' });
    const reference = createPayloadReference(text, { dir });
    expect(reference.mode).toBe('inline');
    expect(reference.arg).toBe(text);
    expect(reference.bytes).toBe(Buffer.byteLength(text, 'utf8'));
    expect(() => reference.cleanup()).not.toThrow();
    // O(1) critical path: inline staging touches nothing inside the staging root.
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('createPayloadReference stages over-cap payloads atomically and owner-only', async () => {
    const { createPayloadReference } = await loadStore();
    const text = 'z'.repeat(65 * 1024);
    const reference = createPayloadReference(text, { dir });
    expect(reference.mode).toBe('file');
    expect(reference.arg).toBe(`@${reference.path}`);
    expect(fs.statSync(reference.path).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(reference.path, 'utf8')).toBe(text);
    // Atomic lifecycle: readers never observe a partial file, and no .tmp residue remains.
    for (const name of fs.readdirSync(dir)) {
      expect(name.endsWith('.tmp')).toBe(false);
    }
    reference.cleanup();
    expect(fs.existsSync(reference.path)).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('createPayloadReference falls back to inline transport when staging is unavailable or past its deadline', async () => {
    const { createPayloadReference } = await loadStore();
    const text = 'z'.repeat(65 * 1024);
    fs.chmodSync(dir, 0o500);
    try {
      const unwritable = createPayloadReference(text, { dir });
      expect(unwritable.mode).toBe('inline');
      expect(unwritable.arg).toBe(text);
    } finally {
      fs.chmodSync(dir, 0o700);
    }
    const expired = createPayloadReference(text, { dir, deadlineMs: 0 });
    expect(expired.mode).toBe('inline');
  });

  it('sweepStalePayloads is bounded: it processes at most maxEntries entries and removes only stale files', async () => {
    const { sweepStalePayloads } = await loadStore();
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (let i = 0; i < 300; i += 1) {
      const file = path.join(dir, `stale-${i}.json`);
      fs.writeFileSync(file, '{}');
      fs.utimesSync(file, old, old);
    }
    const fresh = path.join(dir, 'fresh.json');
    fs.writeFileSync(fresh, '{}');
    const report = sweepStalePayloads(dir, { maxEntries: 50 });
    expect(report.scanned).toBeLessThanOrEqual(50);
    expect(report.removed).toBeLessThanOrEqual(50);
    // Fresh files are never removed, and the sweep is a bounded slice, not a full scan.
    expect(fs.existsSync(fresh)).toBe(true);
    expect(fs.readdirSync(dir).length).toBeGreaterThanOrEqual(251);
  });

  it('maybeSweepStalePayloads gates on probability and does nothing when not sampled', async () => {
    const { maybeSweepStalePayloads } = await loadStore();
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const file = path.join(dir, 'stale.json');
    fs.writeFileSync(file, '{}');
    fs.utimesSync(file, old, old);

    const skipped = maybeSweepStalePayloads(dir, { probability: 0.5, random: () => 0.99 });
    expect(skipped.sampled).toBe(false);
    expect(fs.existsSync(file)).toBe(true);

    const sampled = maybeSweepStalePayloads(dir, { probability: 0.5, random: () => 0 });
    expect(sampled.sampled).toBe(true);
    expect(sampled.removed).toBe(1);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('probePayloadIntegrity classifies missing and partial staged payloads', async () => {
    const { createPayloadReference, probePayloadIntegrity } = await loadStore();
    const reference = createPayloadReference('z'.repeat(65 * 1024), { dir });
    expect(probePayloadIntegrity(reference)).toBe(null);
    fs.truncateSync(reference.path, 10);
    expect(probePayloadIntegrity(reference)).toBe('partial');
    fs.rmSync(reference.path, { force: true });
    expect(probePayloadIntegrity(reference)).toBe('missing');
    expect(probePayloadIntegrity({ mode: 'inline', path: null })).toBe(null);
  });
});

// --- TASK-002 (OMP-3/F-2): one tool result = one ledger receipt --------------
//
// Regression: omp journaled every tool result TWICE — the PostToolUse chain ran
// record-execution.mjs (which defaulted to harness 'claude-code' because the
// bridge never stamped UKIT_HARNESS for pi.exec children) AND the bridge called
// recordExecutionReceipt({harness:'omp'}) directly. A single failed test minted
// failedVerificationStreak 2, tripping the verification-loop blocker after ONE
// failure. The chain step is the surviving recording path: it is the same
// record-execution.mjs step Claude Code runs (HOOK_EVENT_MAP parity with
// settings.json) and it carries the runner's deadline/signal into the ledger
// lock. The bridge now stamps process.env.UKIT_HARNESS='omp' — pi.exec forwards
// only {cwd, signal, timeout} (verified: omp exec drops an `env` option), so
// the host env is the only channel that reaches both the spawned runner and its
// in-proc .mjs steps.

describe('TASK-002: omp tool_result mints exactly one omp-harnessed receipt', () => {
  const SESSION = 'sess-task-002';
  const tempRoots = [];

  afterEach(() => {
    for (const dir of tempRoots.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeInstalledRoot() {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-task-002-'));
    tempRoots.push(root);
    // An installed project: .claude is the synced template tree. A symlink keeps
    // the fixture cheap while the runner resolves real hook/runtime paths.
    fs.symlinkSync(path.join(repoRoot, 'template_project', '.claude'), path.join(root, '.claude'), 'dir');
    return root;
  }

  // pi.exec that runs the REAL hook-chain-runner, forwarding the options env the
  // way a host that honors `env` would (omp itself inherits process.env).
  function makeRealRunnerPi() {
    const execCalls = [];
    const warnings = [];
    const pi = {
      exec: async (command, args, options) => {
        execCalls.push({ command, args, options });
        const result = spawnSync(command, args, {
          encoding: 'utf8',
          cwd: options?.cwd,
          timeout: (options?.timeout ?? 30000) + 5000,
          env: { ...process.env, ...(options?.env || {}) },
        });
        return {
          code: result.status ?? 1,
          stdout: result.stdout ?? '',
          stderr: result.stderr ?? String(result.error?.message || ''),
          killed: result.signal != null,
        };
      },
      sendMessage: () => {},
      logger: { warn: (msg) => warnings.push(msg) },
      on: () => {},
    };
    return { pi, execCalls, warnings };
  }

  function bashResultEvent(details) {
    return {
      type: 'tool_result',
      toolName: 'bash',
      toolCallId: 'call-task-002',
      sessionId: SESSION,
      input: { command: 'yarn test tests/hooks/ompHookBridge.test.js' },
      content: [{ type: 'text', text: 'FAIL sample\n1 test failed' }],
      details,
      isError: true,
    };
  }

  const ledgerFile = (root) => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const readLedger = (root) => JSON.parse(fs.readFileSync(ledgerFile(root), 'utf8'));

  it('one tool_result → exactly one ledger receipt with harness omp', async () => {
    const root = makeInstalledRoot();
    const { pi, execCalls } = makeRealRunnerPi();

    await runToolResult(pi, bashResultEvent({ exitCode: 1 }), { projectRoot: root, context: makeContext() });

    // UKIT_HARNESS must reach the runner child — either forwarded through an
    // exec env option or stamped on the host env the child inherits.
    expect(execCalls[0].options?.env?.UKIT_HARNESS ?? process.env.UKIT_HARNESS).toBe('omp');

    const ledger = readLedger(root);
    expect(ledger.harness).toBe('omp');
    expect(ledger.receipts).toHaveLength(1);
    expect(ledger.receipts[0]).toMatchObject({ kind: 'verification', success: false, exitCode: 1 });
  });

  it('extractExitCode reads omp details shapes (snake_case and eval cells)', async () => {
    const root = makeInstalledRoot();
    const { pi } = makeRealRunnerPi();

    // omp bash details spell the exit code exitCode; other producers serialize
    // exit_code — both must land on the receipt.
    await runToolResult(pi, bashResultEvent({ exit_code: 2 }), { projectRoot: root, context: makeContext() });
    // omp eval results carry per-cell exit codes under details.cells[].
    await runToolResult(pi, bashResultEvent({ cells: [{ status: 'error', exitCode: 3 }] }), { projectRoot: root, context: makeContext() });

    const receipts = readLedger(root).receipts;
    expect(receipts).toHaveLength(2);
    expect(receipts[0].exitCode).toBe(2);
    expect(receipts[0].success).toBe(false);
    expect(receipts[1].exitCode).toBe(3);
    expect(receipts[1].success).toBe(false);
  });

  it('regression: a null camelCase exitCode falls through to exit_code, never journals exit 0', async () => {
    const root = makeInstalledRoot();
    const { pi } = makeRealRunnerPi();

    // JSON `"exitCode": null` used to coerce via Number(null) === 0 inside
    // detailsExitCode, so a failed tool result journaled as a clean exit 0 and
    // the exit_code fallback was never probed.
    await runToolResult(pi, bashResultEvent({ exitCode: null, exit_code: 2 }), { projectRoot: root, context: makeContext() });
    // With no fallback at all, the receipt must carry "no code" (null), not 0.
    await runToolResult(pi, bashResultEvent({ exitCode: null }), { projectRoot: root, context: makeContext() });

    const receipts = readLedger(root).receipts;
    expect(receipts).toHaveLength(2);
    expect(receipts[0].exitCode).toBe(2);
    expect(receipts[0].success).toBe(false);
    // compactReceipt drops a null exitCode — "no code" reads as undefined/null,
    // the only hard requirement is that it never journals as a clean exit 0.
    expect(receipts[1].exitCode == null).toBe(true);
    expect(receipts[1].exitCode).not.toBe(0);
  });

  it('regression: a single failed verification mints streak 1, not 2 — no loop blocker', async () => {
    const root = makeInstalledRoot();
    const { pi } = makeRealRunnerPi();

    await runToolResult(pi, bashResultEvent({ exitCode: 1 }), { projectRoot: root, context: makeContext() });

    const ledger = readLedger(root);
    expect(ledger.verificationFailed).toBe(true);
    expect(ledger.failedVerificationStreak?.count).toBe(1);
    // VERIFICATION_LOOP_STREAK is 2: a double-recorded single failure used to
    // mint the visible verification-loop blocker immediately.
    expect(ledger.blocker).toBeNull();
  });
});

// --- TASK-007 (F-10/OMP-2): omp Stop-path parity with stop-coordinator --------
//
// Claude's stop-coordinator gates every Stop through three protections the omp
// bridge never had: the handoff-cursor lane (a non-done RUN.md bounces the stop
// with the run's own Next: line, bounded by the stopGateMaxStalledBlocks
// breaker), the 2s double-Stop dedupe window (one logical stop burns exactly
// one continuation), and a 600ms lock budget on ledger bookkeeping. Identical
// repo state must behave identically on both engines.

describe('TASK-007: omp session_stop handoff-cursor lane', () => {
  let tempRoot;

  const seedOwner = async (sessionId) => {
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    const runId = `handoff-${'1'.repeat(64)}`;
    await bindHandoffRun({ projectRoot: tempRoot, runId, sessionId, taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
    const dir = path.join(tempRoot, '.ukit/storage/cache/route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sessionId}.json`), JSON.stringify({ sessionId, taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
  };
  const writeRunCursor = (phase, { cursor = 'wave 2 done', next = 'wave 3 — TASK-005 + TASK-007' } = {}) => {
    fs.mkdirSync(path.join(tempRoot, 'docs', 'AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, 'docs', 'AI_HANDOFF', 'RUN.md'),
      [
        `RunId: handoff-${'1'.repeat(64)}`,
        'Command: handoff-fullstack',
        'Goal: stall fixes',
        'Base: main',
        `Phase: ${phase}`,
        `Cursor: ${cursor}`,
        `Next: ${next}`,
        '',
      ].join('\n'),
    );
  };

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-handoff-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('does not block an unrelated session with its own ordinary route', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const route = path.join(tempRoot, '.ukit/storage/cache/route-state/session-b.json');
    fs.writeFileSync(route, JSON.stringify({ sessionId: 'session-b', taskInstanceId: 'ordinary-task', routeGeneration: 'ordinary-task' }));
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b' }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toBeUndefined();
  });

  // omp 18.12.6 carries session_file on session_stop but no turn id linking it to
  // before_agent_start, so "no route" alone cannot separate an ordinary session
  // (case A) from a claimant interrupted before its authority commit (case B).
  // The session's own transcript is an intent signal: it may release a proven
  // non-claimant, and never grants ownership.
  const writeTranscript = (name, lines) => {
    const file = path.join(tempRoot, name);
    fs.writeFileSync(file, `${lines.map(line => JSON.stringify(line)).join('\n')}\n`);
    return file;
  };
  const userTurn = text => ({ type: 'message', message: { role: 'user', content: text } });

  it('case A: does not block an unrelated session without a route whose transcript shows no handoff intent', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const session_file = writeTranscript('b.jsonl', [{ type: 'session', id: 'session-b' }, userTurn('Fix the typo in the README')]);
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toBeUndefined();
  });

  it('case B: a claimant with no route whose transcript shows handoff-fullstack intent stays blocked', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const session_file = writeTranscript('claimant.jsonl', [{ type: 'session', id: 'session-c' }, userTurn('<command-name>/ukit:handoff-fullstack</command-name>')]);
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-c', session_file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
    expect(result.reason).toMatch(/UNKNOWN/);
  });

  it('a session without a route and without any transcript evidence stays blocked', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b' }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
  });

  it('a session without a route whose transcript is unreadable stays blocked', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file: path.join(tempRoot, 'missing.jsonl') }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
  });

  // Case C: the intent signal is the host-written session_file. Missing, corrupt, torn
  // or late-changed evidence can only keep ownership UNKNOWN; none of it can release.
  it.each([
    ['garbage lines', ['{"type":"session","id":', '\u0000\u0000not-json', '{{{{']],
    ['a corrupt line inside an ordinary transcript', ['not json at all']],
    ['a newest record torn before the command marker', ['{"type":"message","message":{"role":"user","content":[{"type":"text","text":"# /ukit:handoff-fu']],
  ])('case C: %s keeps a route-less session blocked', async (_label, junk) => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const file = path.join(tempRoot, 'damaged.jsonl');
    fs.writeFileSync(file, `${JSON.stringify(userTurn('Fix the typo in the README'))}\n${junk.join('\n')}`);
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file: file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
  });

  it('case C: intent that lands in the transcript after an earlier no-intent Stop blocks the next Stop', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const file = writeTranscript('late.jsonl', [{ type: 'session', id: 'session-b' }, userTurn('Fix the typo in the README')]);
    const stop = () => runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file: file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(await stop()).toBeUndefined();
    fs.appendFileSync(file, `${JSON.stringify(userTurn('<command-name>/ukit:handoff-fullstack</command-name>'))}\n`);
    expect(await stop()).toMatchObject({ decision: 'block' });
  });

  it('case C: tool output quoting a command is not intent, but cannot launder a damaged transcript either', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const file = path.join(tempRoot, 'quote.jsonl');
    const quoted = { type: 'message', message: { role: 'toolResult', content: [{ type: 'text', text: '<command-name>/ukit:handoff-fullstack</command-name>' }] } };
    fs.writeFileSync(file, `${JSON.stringify(userTurn('ordinary'))}\n${JSON.stringify(quoted)}\n`);
    const stop = () => runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file: file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(await stop()).toBeUndefined();
    fs.appendFileSync(file, '{"type":"message","message":{"role":"user","content":[{"type":"te');
    expect(await stop()).toMatchObject({ decision: 'block' });
  });

  it('a transcript with no intent never overrides a pending or foreign route', async () => {
    await seedOwner('session-a');
    writeRunCursor('I3');
    const dir = path.join(tempRoot, '.ukit/storage/cache/route-state');
    fs.writeFileSync(path.join(dir, 'session-b.json'), JSON.stringify({ sessionId: 'session-b', routePublicationIncomplete: true }));
    const session_file = writeTranscript('b.jsonl', [{ type: 'session', id: 'session-b' }, userTurn('Fix the typo in the README')]);
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'session-b', session_file }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
  });

  it('refuses host completion when a live cursor has unknown ownership', async () => {
    writeRunCursor('I3');
    const cursorPath = path.join(tempRoot, 'docs/AI_HANDOFF/RUN.md');
    const original = fs.readFileSync(cursorPath, 'utf8');
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'unknown' }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
    expect(result.reason).toMatch(/UNKNOWN|unproven/i);
    expect(fs.readFileSync(cursorPath, 'utf8')).toBe(original);
  });

  it('refuses host completion when committed authority is corrupt', async () => {
    await seedOwner('corrupt');
    writeRunCursor('I3');
    const { authorityPath } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    fs.writeFileSync(authorityPath(tempRoot, `handoff-${'1'.repeat(64)}`), '{broken');
    const cursorPath = path.join(tempRoot, 'docs/AI_HANDOFF/RUN.md');
    const original = fs.readFileSync(cursorPath, 'utf8');
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'corrupt' }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ decision: 'block' });
    expect(result.reason).toMatch(/UNKNOWN|unproven/i);
    expect(fs.readFileSync(cursorPath, 'utf8')).toBe(original);
  });

  it('honors committed ownership through the OMP Stop bridge', async () => {
    await seedOwner('sess-owned');
    writeRunCursor('I3');
    const result = await runSessionStop(makeFakePi().pi, { type: 'session_stop', session_id: 'sess-owned' }, { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} });
    expect(result).toMatchObject({ continue: true });
    expect(result.additionalContext).toContain('wave 3');
  });

  it('case 1: RUN.md Phase not in {done,blocked} blocks with the cursor Next:', async () => {
    await seedOwner('sess-h1');
    writeRunCursor('I3');
    const { pi } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-h1' },
      { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} },
    );
    expect(result).toMatchObject({ continue: true });
    expect(result.additionalContext).toContain('wave 3 — TASK-005 + TASK-007');
    expect(result.additionalContext).toContain('I3');
  });

  it('case 4 (regression): RUN.md Phase: done releases the stop freely', async () => {
    writeRunCursor('done');
    const { pi } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-h2' },
      { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} },
    );
    expect(result).toBeUndefined();
  });

  it('RUN.md Phase: blocked releases the stop freely', async () => {
    writeRunCursor('blocked');
    const { pi } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-h3' },
      { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} },
    );
    expect(result).toBeUndefined();
  });

  it('an absent RUN.md leaves the stop path untouched', async () => {
    const { pi } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-h4' },
      { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {} },
    );
    expect(result).toBeUndefined();
  });

  it('the stalled-block breaker releases after stopGateMaxStalledBlocks identical bounces', async () => {
    await seedOwner('sess-h5');
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ handoff: { fullstack: { stopGateMaxStalledBlocks: 3 } } }),
    );
    writeRunCursor('I3');

    const stops = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { pi } = makeFakePi();
      // eslint-disable-next-line no-await-in-loop
      const result = await runSessionStop(
        pi,
        { type: 'session_stop', session_id: 'sess-h5' },
        // Each iteration is a distinct logical stop — outside the dedupe window.
        { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {}, now: 1_000_000 + attempt * 3000 },
      );
      stops.push(result);
      if (result === undefined) break;
    }

    const blocked = stops.filter((r) => r && r.continue === true);
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.length).toBeLessThanOrEqual(4);
    expect(stops[stops.length - 1]).toBeUndefined();
  });

  it('a moved cursor resets the stall streak', async () => {
    await seedOwner('sess-h6');
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ handoff: { fullstack: { stopGateMaxStalledBlocks: 2 } } }),
    );
    writeRunCursor('I3', { cursor: 'wave 2 done', next: 'wave 3' });

    let stopNow = 1_000_000;
    const stopOnce = async () => {
      const { pi } = makeFakePi();
      const result = await runSessionStop(
        pi,
        { type: 'session_stop', session_id: 'sess-h6' },
        { projectRoot: tempRoot, context: makeContext(), state: {}, ledger: {}, now: stopNow },
      );
      stopNow += 3000; // distinct logical stops — outside the dedupe window
      return result;
    };

    expect(await stopOnce()).toMatchObject({ continue: true });
    expect(await stopOnce()).toMatchObject({ continue: true });
    // The cursor advanced — the streak must restart at 1, not release.
    writeRunCursor('I3', { cursor: 'wave 3 started', next: 'wave 3 cont' });
    expect(await stopOnce()).toMatchObject({ continue: true });
    expect(await stopOnce()).toMatchObject({ continue: true });
    // Two more identical bounces cross the cap of 2 → loud release.
    expect(await stopOnce()).toBeUndefined();
  });
});

describe('TASK-007: omp session_stop dedupe window and nested-agent ledger isolation', () => {
  let tempRoot;

  const seedRoutedSession = (sessionId = 'sess-d1') => {
    fs.mkdirSync(path.join(tempRoot, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        sessionId,
        requestKey: 'r1',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    fs.mkdirSync(path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`),
      JSON.stringify({ requestKey: 'r1', continuationCount: 0 }),
    );
  };

  const readLedger = (sessionId = 'sess-d1') => JSON.parse(
    fs.readFileSync(
      path.join(tempRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`),
      'utf8',
    ),
  );

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-dedupe-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('case 2: two session_stop events inside the dedupe window burn one continuation', async () => {
    seedRoutedSession();

    const { pi: pi1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-d1' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 },
    );
    expect(first).toMatchObject({ continue: true });

    // omp fires session_stop twice for one logical stop (double registration);
    // the second event inside the window must not burn another continuation.
    const { pi: pi2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-d1' },
      { projectRoot: tempRoot, context: makeContext(), now: 1_000_000 + 500 },
    );
    // Suppress duplicate bookkeeping, never the unresolved Stop decision.
    expect(second).toEqual(first);
    expect(readLedger().continuationCount).toBe(1);
  });

  it('re-evaluates successful Stop when owned evidence is removed inside the window', async () => {
    seedRoutedSession();
    const ledgerPath = path.join(tempRoot, '.ukit/storage/cache/exec-ledger/sess-d1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ requestKey: 'r1', continuationCount: 0, writeSucceeded: true }));
    const { pi } = makeFakePi();
    const event = { type: 'session_stop', session_id: 'sess-d1' };
    expect(await runSessionStop(pi, event, { projectRoot: tempRoot, now: 1_000_000 })).toBeUndefined();
    fs.writeFileSync(ledgerPath, JSON.stringify({ requestKey: 'r1', continuationCount: 0 }));
    expect(await runSessionStop(pi, event, { projectRoot: tempRoot, now: 1_000_500 })).toMatchObject({ continue: true });
    expect(readLedger().continuationCount).toBe(1);
  });

  it('re-evaluates BLOCK when owned evidence arrives inside the window', async () => {
    seedRoutedSession();
    const { pi } = makeFakePi();
    const event = { type: 'session_stop', session_id: 'sess-d1' };
    expect(await runSessionStop(pi, event, { projectRoot: tempRoot, now: 1_000_000 })).toMatchObject({ continue: true });
    const ledgerPath = path.join(tempRoot, '.ukit/storage/cache/exec-ledger/sess-d1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ ...readLedger(), writeSucceeded: true }));
    expect(await runSessionStop(pi, event, { projectRoot: tempRoot, now: 1_000_500 })).toBeUndefined();
    expect(readLedger().continuationCount).toBe(1);
  });

  it('concurrent duplicate callbacks both block while burning one continuation', async () => {
    seedRoutedSession();
    const event = { type: 'session_stop', session_id: 'sess-d1' };
    const results = await Promise.all([0, 1].map(() => runSessionStop(makeFakePi().pi, event, {
      projectRoot: tempRoot, now: 1_000_000,
    })));
    for (const result of results) expect(result).toMatchObject({ continue: true });
    expect(readLedger().continuationCount).toBe(1);
  });

  it('case 3: a nested task-agent stop without session identity leaves the parent ledger untouched', async () => {
    seedRoutedSession('sess-parent');

    // A nested task-agent session_stop carries no session id of its own; the
    // context still resolves the PARENT session. The stop must not be
    // attributed to the parent ledger (no continuation burn, no notified mark).
    const { pi } = makeFakePi();
    await runSessionStop(
      pi,
      { type: 'session_stop' },
      {
        projectRoot: tempRoot,
        context: makeContext({
          sessionManager: {
            getSessionId: () => 'sess-parent',
            getSessionFile: () => '/proj/.omp/sessions/sess-parent.jsonl',
          },
        }),
      },
    );

    expect(readLedger('sess-parent').continuationCount).toBe(0);
  });
});

// --- TASK-002 (OMP-4): transient-infra fail-open + de-sync host loop ---------
//
// A hook crash or transport failure whose stderr is a transient filesystem
// error (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE — the stalled-external-mount class)
// produced NO verdict, so it must degrade to a loud "could not verify" warning
// instead of a Write block showing raw errno text. Deliberate exceptions stay
// closed: block-dangerous (.sh/.mjs) never fails open, and a staged-payload
// integrity failure (payloadProbe !== null) still blocks fail-closed chains.

describe('TASK-002 OMP-4: transient-infra stderr fails open instead of blocking', () => {
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp4-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('case 1: a fail-closed guard crashing on EAGAIN warns instead of blocking with raw errno', () => {
    const verdict = translateExecResult('stale-spec-guard.sh', {
      code: 1,
      stdout: '',
      stderr: "Error: EAGAIN: resource temporarily unavailable, open '/x/PLAN.md'",
    });
    expect(verdict.block).toBe(false);
    expect(verdict.warning).toMatch(/could not verify|infrastructure/i);
    expect(verdict.warning).toContain('stale-spec-guard.sh');
  });

  it('case 2: block-dangerous never fails open on transient stderr', () => {
    for (const scriptName of ['block-dangerous.sh', 'block-dangerous.mjs']) {
      const verdict = translateExecResult(scriptName, {
        code: 1,
        stdout: '',
        stderr: "Error: EAGAIN: resource temporarily unavailable, open '/x/f'",
      });
      expect(verdict.block).toBe(true);
    }
  });

  it('case 3: a real verdict-like stderr still blocks a fail-closed guard', () => {
    const verdict = translateExecResult('stale-spec-guard.sh', {
      code: 1,
      stdout: '',
      stderr: 'BLOCKED: stale spec — PLAN.md is older than SPEC.md',
    });
    expect(verdict.block).toBe(true);
    expect(verdict.reason).toContain('stale spec');
  });

  it('case 4: an Edit transport failure with EAGAIN stderr warns instead of blocking', async () => {
    const warnings = [];
    const pi = {
      exec: async () => ({
        code: 1,
        stdout: '',
        stderr: "Error: EAGAIN: resource temporarily unavailable, open '/x/runner.mjs'",
        killed: false,
      }),
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-eagain', input: { file_path: 'x.js' } },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(result.block).toBe(false);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.join('\n')).toContain('hook runner failed');
  });

  it('case 5: a staged payload lost mid-chain still blocks Edit even with transient stderr', async () => {
    const warnings = [];
    const pi = {
      exec: async (command, args) => {
        const payloadArg = args[1];
        if (payloadArg.startsWith('@')) fs.rmSync(payloadArg.slice(1), { force: true });
        return {
          code: 1,
          stdout: '',
          stderr: "Error: EAGAIN: resource temporarily unavailable, open '/x/runner.mjs'",
          killed: false,
        };
      },
      logger: { warn: (msg) => warnings.push(msg) },
      sendMessage: () => {},
      on: () => {},
    };
    const result = await runToolCall(
      pi,
      {
        type: 'tool_call',
        toolName: 'edit',
        toolCallId: 'call-miss-eagain',
        input: { file_path: 'x.js', content: 'x'.repeat(96 * 1024) },
      },
      { projectRoot: tempRoot, context: makeContext({ cwd: tempRoot }) },
    );
    expect(result.block).toBe(true);
    expect(result.reason).toContain('payload');
  });

  it('case 7: recordHookErrorDiagnostic appends both rows under parallel calls', async () => {
    const first = recordHookErrorDiagnostic(tempRoot, 'sess-par', { marker: 'first' });
    const second = recordHookErrorDiagnostic(tempRoot, 'sess-par', { marker: 'second' });
    expect(first).toBeInstanceOf(Promise);
    expect(second).toBeInstanceOf(Promise);
    await expect(Promise.all([first, second])).resolves.toBeDefined();
    const file = path.join(tempRoot, '.ukit', 'storage', 'cache', 'hook-errors', 'sess-par.jsonl');
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.marker).sort()).toEqual(['first', 'second']);
  });
});

// --- TASK-002 (cycle 45): released session_stop runs the session-episode chain ---
//
// omp emits `session_stop` (no `session_end`); the bridge maps it to
// `session-episode.sh` so memory-v2 records an episode when a session really
// ends. The chain fires ONLY on released stops — a blocked stop means the turn
// continues, and `ukit memory episode` dedupes on meta.ledgerKey, so firing on
// a blocked stop would freeze a partial episode and suppress the real one.
describe('TASK-002 (cycle 45): session_stop → session-episode.sh chain', () => {
  let tempRoot;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-episode-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  const releasedStopOptions = (overrides = {}) => ({
    projectRoot: tempRoot,
    context: makeContext(),
    state: {
      routeSummary: {
        executionMode: 'shared-edit',
        completionState: { claimAllowed: false, missingEvidence: ['write-evidence'] },
      },
    },
    ledger: { writeSucceeded: true, verificationSucceeded: true },
    ...overrides,
  });

  const execsCarrying = (execCalls, scriptName) => execCalls.filter(
    (call) => call.args.some((arg) => String(arg).endsWith(`/${scriptName}`)),
  );

  it('case 1 (happy): a released session_stop runs session-episode.sh via the chain', async () => {
    const { pi, execCalls } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-ep1' },
      releasedStopOptions(),
    );
    expect(result).toBeUndefined();
    const episodeExecs = execsCarrying(execCalls, 'session-episode.sh');
    expect(episodeExecs).toHaveLength(1);
  });

  it('case 2 (edge): a stop blocked by the completion gate does NOT run the episode chain', async () => {
    const { pi, execCalls } = makeFakePi();
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-ep2' },
      {
        projectRoot: tempRoot,
        context: makeContext(),
        state: {
          routeSummary: {
            executionMode: 'shared-edit',
            completionState: { claimAllowed: false, missingEvidence: ['write-evidence'] },
          },
        },
        ledger: {},
      },
    );
    expect(result).toMatchObject({ continue: true });
    expect(execsCarrying(execCalls, 'session-episode.sh')).toHaveLength(0);
  });

  it('case 3 (edge): a second session_stop inside the dedupe window does not re-run the chain', async () => {
    const { pi: pi1, execCalls: execCalls1 } = makeFakePi();
    const first = await runSessionStop(
      pi1,
      { type: 'session_stop', session_id: 'sess-ep3' },
      releasedStopOptions({ now: 1_000_000 }),
    );
    expect(first).toBeUndefined();
    expect(execsCarrying(execCalls1, 'session-episode.sh')).toHaveLength(1);

    const { pi: pi2, execCalls: execCalls2 } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-ep3' },
      releasedStopOptions({ now: 1_000_000 + 500 }),
    );
    expect(second).toBeUndefined();
    expect(execsCarrying(execCalls2, 'session-episode.sh')).toHaveLength(0);
  });

  it('case 4 (edge): a failing episode script is advisory — stop still releases with one warning', async () => {
    const { pi, warnings } = makeFakePi({ 'session-episode.sh': { code: 1 } });
    const result = await runSessionStop(
      pi,
      { type: 'session_stop', session_id: 'sess-ep4' },
      releasedStopOptions(),
    );
    expect(result).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it('case 5 (regression): session-episode.sh is advisory, never fail-closed', () => {
    expect(ADVISORY_SCRIPTS.has('session-episode.sh')).toBe(true);
    expect(FAIL_CLOSED_SCRIPTS.has('session-episode.sh')).toBe(false);
    expect(HOOK_EVENT_MAP.session_stop).toEqual(['session-episode.sh']);
  });
});

// ── Real-capture provenance: child session identity comes from host session data only ───────
// The real run (tests/fixtures/omp/observed-ledgers.json, omp 18.10.4) shows per-session ledger
// FILES keyed by each session own random UUID (parent and child differ), so payload session_id
// resolved from host data even pre-fix. This locks the contract: a child context (parentSession
// header + its own sessionManager) yields payloads carrying the CHILD id — never the parent and
// never anything env-derived (the bridge reads no env for identity) — flagged
// ukit_subagent_session so the owner-ledger writer and gates can scope their reads.
describe("real-capture provenance: child payloads carry the child host id only", () => {
  const LEDGERS = JSON.parse(fs.readFileSync(path.join(repoRoot, "tests", "fixtures", "omp", "observed-ledgers.json"), "utf8"));

  it("a child tool_result payload keys session_id/transcript from the child sessionManager, never the parent or env", async () => {
    const previousDecoy = process.env.UKIT_DECOY_SESSION_ID;
    process.env.UKIT_DECOY_SESSION_ID = LEDGERS.ledgers.main.sessionKey; // decoy: must never be read
    try {
      const childManager = {
        getSessionId: () => LEDGERS.ledgers.child.sessionKey,
        getSessionFile: () => LEDGERS.ledgers.child.transcriptPath,
        getHeader: () => ({ type: "session", id: LEDGERS.ledgers.child.sessionKey, parentSession: LEDGERS.ledgers.main.transcriptPath }),
      };
      const { pi, execCalls } = makeFakePi();
      await runToolResult(
        pi,
        { type: "tool_result", toolName: "bash", toolCallId: "call-child", input: { command: "echo hi" }, content: [{ type: "text", text: "hi" }], isError: false },
        { projectRoot: "/proj", context: makeContext({ sessionManager: childManager, cwd: "/p" }) },
      );
      const payload = JSON.parse(execCalls[0].args[1]);
      expect(payload.session_id).toBe(LEDGERS.ledgers.child.sessionKey);
      expect(payload.session_id).not.toBe(LEDGERS.ledgers.main.sessionKey);
      expect(payload.session_id).not.toBe(process.env.UKIT_DECOY_SESSION_ID);
      expect(payload.transcript_path).toBe(LEDGERS.ledgers.child.transcriptPath);
      expect(payload.ukit_subagent_session).toBe(true);
      expect(payload.ukit_harness).toBe("omp");
      // per-session ledger files stay distinct (observed on disk in the real run)
      expect(LEDGERS.ledgers.main.file).not.toBe(LEDGERS.ledgers.child.file);
    } finally {
      if (previousDecoy === undefined) delete process.env.UKIT_DECOY_SESSION_ID;
      else process.env.UKIT_DECOY_SESSION_ID = previousDecoy;
    }
  });
});
describe('omp auto_compaction_end rescue adapter (WP-R4)', () => {
  it('registers auto_compaction_end only when the pi API exposes it', () => {
    const mk = (extra) => { const r = []; hook({ on: (n) => r.push(n), exec: async () => ({ code: 0 }), logger: { warn() {} }, ...extra }); return r; };
    expect(mk({})).not.toContain('auto_compaction_end');
    expect(mk({ hasEvent: (n) => n === 'auto_compaction_end' })).toContain('auto_compaction_end');
    expect(piSupportsEvent({}, 'x')).toBe(false);
  });

  it('failed compaction -> COMPACT_FAILED and exactly one ctx.compact() per epoch; success and missing ctx fail open', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-rescue-'));
    try {
      let n = 0;
      const ctx = { compact: async () => { n += 1; } };
      const pi = { logger: { warn() {} } };
      await runAutoCompactionEnd(pi, { result: 'success', willRetry: true }, { projectRoot: root, context: ctx });
      expect(n).toBe(0);
      await runAutoCompactionEnd(pi, { result: 'failed', willRetry: false, errorMessage: 'Prompt is too long' }, { projectRoot: root, context: ctx });
      await runAutoCompactionEnd(pi, { result: 'failed', willRetry: false, errorMessage: 'Prompt is too long' }, { projectRoot: root, context: ctx });
      expect(n).toBe(1);
      const state = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/rescue/recovery.json'), 'utf8'));
      expect(state.state).toBe('COMPACT_FAILED');
      await expect(runAutoCompactionEnd(pi, { result: 'failed' }, { projectRoot: root, context: {} })).resolves.toBeUndefined();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('auth failure -> BLOCKED, no compact', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-rescue-'));
    try {
      let n = 0;
      await runAutoCompactionEnd({}, { result: 'failed', errorMessage: 'authentication_failed: invalid api key' }, { projectRoot: root, context: { compact: async () => { n += 1; } } });
      expect(n).toBe(0);
      expect(JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/rescue/recovery.json'), 'utf8')).state).toBe('BLOCKED');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
