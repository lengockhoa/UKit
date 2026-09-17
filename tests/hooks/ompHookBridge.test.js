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
  runToolCall,
  runToolResult,
  runBeforeAgentStart,
  runSessionStart,
  runSessionCompacting,
  runSessionCompact,
  runSessionStop,
  default as hook,
} from '../../templates/.omp/hooks/pre/ukit-bridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const templateSettingsPath = path.join(repoRoot, 'templates', '.claude', 'settings.json');

// --- fixtures / helpers -----------------------------------------------------

function extractScriptName(command) {
  const match = String(command).match(/hooks\/([A-Za-z0-9._-]+\.sh)/);
  return match ? match[1] : null;
}

function scriptsForMatcher(entries, matcher) {
  const item = (entries ?? []).find((entry) => entry.matcher === matcher);
  return item ? item.hooks.map((h) => extractScriptName(h.command)) : [];
}

function scriptsForNoMatcher(entries) {
  const item = (entries ?? [])[0];
  return item ? item.hooks.map((h) => extractScriptName(h.command)) : [];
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

  it('HOOK_EVENT_MAP deep-equals the ordered script lists parsed out of templates/.claude/settings.json', () => {
    const expected = {
      tool_call: {
        'Read|Grep|Glob': scriptsForMatcher(settings.hooks.PreToolUse, 'Read|Grep|Glob'),
        'Edit|Write': scriptsForMatcher(settings.hooks.PreToolUse, 'Edit|Write'),
        Bash: scriptsForMatcher(settings.hooks.PreToolUse, 'Bash'),
      },
      tool_result: {
        'Read|Grep|Glob': scriptsForMatcher(settings.hooks.PostToolUse, 'Read|Grep|Glob'),
        'Edit|Write': scriptsForMatcher(settings.hooks.PostToolUse, 'Edit|Write'),
        Bash: scriptsForMatcher(settings.hooks.PostToolUse, 'Bash'),
      },
      before_agent_start: scriptsForNoMatcher(settings.hooks.UserPromptSubmit),
      'session.compacting': scriptsForNoMatcher(settings.hooks.PreCompact),
      session_start: scriptsForNoMatcher(settings.hooks.SessionStart),
    };
    expect(HOOK_EVENT_MAP).toEqual(expected);
  });
});

// --- Case 2: a passing Edit gate chain allows the tool -----------------------

describe('case 2: a passing Edit gate chain allows the tool', () => {
  it('resolves to a non-blocking result and invokes all 6 Edit|Write scripts in declared order', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    expect(scripts.length).toBe(6);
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
    const guardIndex = scripts.indexOf('handoff-model-guard.sh');
    expect(guardIndex).toBeGreaterThan(-1);
    expect(guardIndex).toBeLessThan(scripts.length - 1);
    const stub = { 'handoff-model-guard.sh': { code: 2, stderr: 'BLOCKED: wrong model tier' } };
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
      'block-dangerous.sh': {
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
    expect(result.reason).toBe(reason);
    expect(result.reason).not.toContain('git push --force');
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
    const stub = { 'handoff-model-guard.sh': { code: 2, stderr: 'BLOCKED: wrong model tier' } };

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
    expect(result.invoked).toContain('protect-files.sh');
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
  it('a gate script (protect-files.sh) exiting 1 blocks with a "failing closed" reason', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const stub = { 'protect-files.sh': { code: 1 } };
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
    const stub = { 'protect-files.sh': { throws: new Error('boom') } };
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
    // WS-B + TASK-018: the timeout scales with the chain but is capped by the
    // runner's explicit chain ceiling (min(max(10s, n×4s), 16s) + 4s margin, the
    // margin covering the runner's TERM→KILL grace + hard settle slack) — the
    // Edit|Write chain has 6 scripts, so 20s, not the linear 24s + margin.
    const editWriteCount = HOOK_EVENT_MAP.tool_call['Edit|Write'].length;
    expect(execCalls[0].options).toMatchObject({
      cwd: '/proj',
      timeout: Math.min(
        30000,
        Math.min(Math.max(10000, editWriteCount * 4000), 16000) + 4000,
      ),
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

  it('routes the payload through a temp file when the project root is writable, and cleans it up', async () => {
    // ARG_MAX (~256KB per argv entry on macOS) breaks chains whose payload embeds a large
    // Bash tool output: exec fails with E2BIG before any hook runs. Writable roots get the
    // `@file` form; read-only roots (the /proj fixture above) keep the inline fallback.
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bridge-payload-'));
    try {
      const payloadsDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-payloads');
      fs.mkdirSync(payloadsDir, { recursive: true });
      const stale = path.join(payloadsDir, 'stale.json');
      fs.writeFileSync(stale, '{}');
      const staleTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
      fs.utimesSync(stale, staleTime, staleTime);

      const { pi, execCalls } = makeFakePi();
      await runToolCall(
        pi,
        { type: 'tool_call', toolName: 'edit', toolCallId: 'call-1', input: { file_path: 'src/a.js' } },
        { projectRoot, context: makeContext() },
      );
      expect(execCalls).toHaveLength(1);
      const payloadArg = execCalls[0].args[1];
      expect(payloadArg.startsWith('@')).toBe(true);
      expect(payloadArg).toContain(path.join('.ukit', 'storage', 'cache', 'hook-payloads'));
      // The live payload file is removed as soon as the chain returns...
      expect(fs.existsSync(payloadArg.slice(1))).toBe(false);
      // ...and the sweep dropped files older than an hour, not the fresh one's siblings.
      expect(fs.existsSync(stale)).toBe(false);
      expect(fs.readdirSync(payloadsDir)).toEqual([]);
    } finally {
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

      const runner = path.join(repoRoot, 'templates', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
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
    // WS-B + TASK-018: before_agent_start carries 4 scripts; the runner budgets
    // max(10s, n×4s)=16s, which exactly equals the 16s chain ceiling, so the
    // bridge timeout must be 16s + 4s margin = 20000, not the flat 12000 and not
    // the unbounded linear growth.
    const scripts = HOOK_EVENT_MAP.before_agent_start;
    expect(scripts.length).toBeGreaterThanOrEqual(4);
    const { pi, execCalls } = makeFakePi();
    await runScriptChain(pi, scripts, { hook_event_name: 'UserPromptSubmit', prompt: 'hi' }, { projectRoot: '/proj' });
    expect(execCalls).toHaveLength(1);
    const expected = Math.min(30000, Math.min(Math.max(10000, scripts.length * 4000), 16000) + 4000);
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
      'protect-files.sh': { code: 0, killed: true },
    });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'edit', toolCallId: 'call-killed', input: { file_path: 'x.js' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    // A budget kill is an infrastructure event; blocking the edit froze runs while the
    // machine was slow. protect-files is not block-dangerous, so it fails open with a warning.
    expect(result.block).toBe(false);
    expect(warnings.join('\n')).toContain('protect-files.sh exceeded its hook budget');
  });

  it('keeps a killed block-dangerous.sh verdict closed — destructive-command protection never fails open', async () => {
    const { pi } = makeFakePi({
      'block-dangerous.sh': { code: 0, killed: true },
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
    const stub = { 'compress-output.sh': { stdout: '- Cmd: yarn test (exit 1)\n- FAIL sample' } };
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
  // (which asserted `messages` as a one-element array) into cases 1-3 below, now that
  // runSessionCompact delivers via both 'steer' and 'nextTurn'. Cases 4-6 are new.

  it('case 1: post-compact resume reaches the running turn', async () => {
    const { pi, messages } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    const result = await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages).toHaveLength(2);
    for (const entry of messages) {
      expect(entry.message.content).toContain('Resume immediately from cursor P2');
    }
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

  it('case 3: steer precedes nextTurn', async () => {
    const { pi, messages } = makeFakePi({
      'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' },
    });
    await runSessionCompact(
      pi,
      { type: 'session_compact', compactionEntry: {}, fromExtension: false },
      { projectRoot: '/proj', context: makeContext() },
    );

    expect(messages.map((m) => m.options.deliverAs)).toEqual(['steer', 'nextTurn']);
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
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
    ]);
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
    ];
    const expectedAdvisory = [
      'skill-router.sh',
      'auto-allow-bash.sh',
      'pre-edit-backup.sh',
      'vision-router.sh',
      'context-window-guard.sh',
      'post-edit-verify.sh',
      'task-watchdog.sh',
      'compress-output.sh',
      'reinject-context.sh',
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
      'record-execution.sh',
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
      { projectRoot: tempRoot, context: makeContext() },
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
    const { pi: pi2, messages } = makeFakePi();
    const second = await runSessionStop(
      pi2,
      { type: 'session_stop', session_id: 'sess-rv' },
      { projectRoot: tempRoot, context: makeContext() },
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
      { projectRoot: tempRoot, context: makeContext() },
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
      { projectRoot: tempRoot, context: makeContext() },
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
      { projectRoot: tempRoot, context: makeContext() },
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
        { projectRoot: tempRoot, context: makeContext() },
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
      { projectRoot: tempRoot, context: makeContext() },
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

  it('the same killed transport failure fails OPEN (with a warning) for a Bash chain', async () => {
    const { pi, warnings } = makeTransportFailingPi({ killed: true, code: null, stdout: '', stderr: '' });
    const result = await runToolCall(
      pi,
      { type: 'tool_call', toolName: 'bash', toolCallId: 'call-4', input: { command: 'echo hello' } },
      { projectRoot: '/proj', context: makeContext() },
    );
    expect(result.block).toBe(false);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('hook runner failed');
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
      const isolated = await import('../../templates/.omp/hooks/pre/ukit-bridge.js');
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
    const runner = path.join(repoRoot, 'templates', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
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
    // exercising the real deadline/ceiling arithmetic: per-child 500ms, ceiling
    // 1500ms, children sleep 300ms. Six children need >= 1.8s of pure sleep, so
    // NO machine speed can complete the chain inside the 1500ms ceiling — the
    // chain must stop at it. Which boundary entry materializes (a clamped-timeout
    // child at the ceiling, a skipped budget-exhausted child, or both) depends on
    // machine speed, so the assertions are the machine-independent invariants:
    //   - the configured ceiling (not n x child) is the budget actually used;
    //   - total wall time stays bounded by ceiling + kill/settle slack;
    //   - completions are all 'ok', and at most one killed child plus one
    //     budget-exhausted skip form the non-ok tail (break semantics).
    const hogs = Array.from({ length: 6 }, (_, i) =>
      writeHookScript(root, `slow-${i}.sh`, '#!/bin/bash\nsleep 0.3\nexit 0\n'));
    const result = runChainRunner(
      root,
      hogs,
      task018Payload,
      {
        UKIT_HOOK_CHAIN_BASE_MS: '300',
        UKIT_HOOK_CHILD_BUDGET_MS: '500',
        UKIT_HOOK_CHAIN_CEILING_MS: '1500',
      },
      15000,
    );
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    // The ceiling clamps what used to be linear growth: 1500ms, not 6 x 500ms.
    expect(parsed.budgetMs).toBe(1500);
    expect(parsed.budgetMs).toBeLessThan(6 * 500);
    // The chain cannot finish inside the ceiling, so at least one entry is a
    // boundary outcome.
    expect(parsed.results.length).toBeGreaterThanOrEqual(2);
    expect(parsed.results.length).toBeLessThanOrEqual(6);
    const nonOk = parsed.results.filter((entry) => entry.failureKind !== 'ok');
    expect(nonOk.length).toBeGreaterThanOrEqual(1);
    // Break semantics: at most one killed child + one budget-exhausted skip.
    expect(nonOk.length).toBeLessThanOrEqual(2);
    for (const entry of nonOk) {
      expect(['timeout', 'budget-exhausted']).toContain(entry.failureKind);
    }
    expect(parsed.budgetExhausted).toBe(
      parsed.results[parsed.results.length - 1].failureKind === 'budget-exhausted',
    );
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
    // The whole chain stays bounded by the ceiling (+ kill/settle slack), never
    // by the unbounded linear budget.
    expect(parsed.elapsedMs).toBeLessThan(4500);
  });

  it('edge: a fail-closed security child that overflows blocks with a redacted infrastructure message', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const marker = 'PROTECT-MARKER-OVERFLOW-DUMP-should-never-surface';
    const { pi, calls, warnings } = makeFakePi({
      'protect-files.sh': {
        code: 0,
        killed: true,
        failureKind: 'output-overflow',
        stdout: `${marker} ${'x'.repeat(64)}`,
      },
    });
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    // Overflow of a fail-closed gate means no verdict was produced: fail closed.
    expect(result.block).toBe(true);
    expect(result.reason).toContain('protect-files.sh');
    expect(result.reason).toContain('overflow');
    const surfaced = [result.reason, ...(result.context || []), ...warnings].join('\n');
    // Redacted: the overflowed child's output content must not surface anywhere.
    expect(surfaced).not.toContain(marker);
    expect(surfaced).not.toContain('xxxxx');
    // The chain short-circuits at the overflowed gate.
    expect(calls).toEqual(['protect-files.sh']);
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
    // Ceiling caps what used to be linear growth to 24s for six hooks.
    expect(parsed.budgetMs).toBe(16000);
  });

  it('runner failure taxonomy keeps overflow, timeout, signal, and exit-code failures distinct', () => {
    // Source-level contract: the runner maps process-level kinds onto the chain
    // vocabulary and never collapses two distinct failure modes.
    const runnerSource = fs.readFileSync(
      path.join(repoRoot, 'templates', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs'),
      'utf8',
    );
    for (const kind of ['ok', 'exit-code', 'output-overflow', 'timeout', 'signal', 'error', 'budget-exhausted']) {
      expect(runnerSource, `taxonomy must name "${kind}"`).toContain(`'${kind}'`);
    }
  });
});

// --- live/template bridge parity ---------------------------------------------

describe('live/template bridge parity', () => {
  it('keeps the ignored live OMP bridge byte-identical to its template', () => {
    const liveBridge = path.join(repoRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    const templateBridge = path.join(repoRoot, 'templates', '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    expect(fs.readFileSync(liveBridge, 'utf8')).toBe(fs.readFileSync(templateBridge, 'utf8'));
  });
});

// --- default export wiring ---------------------------------------------------

describe('default export', () => {
  // omp v17.4.2 provides the prompt on before_agent_start, not turn_start. The
  // latter only carries turnIndex/timestamp, so it cannot emulate UserPromptSubmit.
  it('is a function that wires the 7 consumed omp events onto pi.on', () => {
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
        'session.compacting',
        'session_compact',
        'session_start',
        'session_stop',
        'tool_call',
        'tool_result',
      ].sort(),
    );
  });
});
