import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  mapToolName,
  HOOK_EVENT_MAP,
  FAIL_CLOSED_SCRIPTS,
  ADVISORY_SCRIPTS,
  runScriptChain,
  runToolCall,
  runSessionStart,
  runSessionCompacting,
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
  const warnings = [];
  const pi = {
    exec: async (scriptPath) => {
      const name = path.basename(scriptPath);
      calls.push(name);
      const entry = stub[name];
      if (entry && entry.throws) {
        throw entry.throws;
      }
      return {
        code: entry?.code ?? defaultCode,
        stdout: entry?.stdout ?? '',
        stderr: entry?.stderr ?? '',
      };
    },
    logger: {
      warn: (msg) => warnings.push(msg),
    },
    on: () => {},
  };
  return { pi, calls, warnings };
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
        'Edit|Write': scriptsForMatcher(settings.hooks.PostToolUse, 'Edit|Write'),
        Bash: scriptsForMatcher(settings.hooks.PostToolUse, 'Bash'),
      },
      turn_start: scriptsForNoMatcher(settings.hooks.UserPromptSubmit),
      'session.compacting': scriptsForNoMatcher(settings.hooks.PreCompact),
      session_start: scriptsForNoMatcher(settings.hooks.SessionStart),
    };
    expect(HOOK_EVENT_MAP).toEqual(expected);
  });
});

// --- Case 2: a passing Edit gate chain allows the tool -----------------------

describe('case 2: a passing Edit gate chain allows the tool', () => {
  it('resolves to a non-blocking result and invokes all 7 Edit|Write scripts in declared order', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    expect(scripts.length).toBe(7);
    const { pi, calls } = makeFakePi();
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(false);
    expect(calls).toEqual(scripts);
  });
});

// --- Case 3: exit 2 blocks and surfaces stderr as reason ---------------------

describe('case 3: exit 2 blocks and surfaces stderr as reason', () => {
  it('short-circuits at vision-gate.sh and never invokes the two scripts after it', async () => {
    const scripts = HOOK_EVENT_MAP.tool_call['Edit|Write'];
    const visionGateIndex = scripts.indexOf('vision-gate.sh');
    expect(visionGateIndex).toBeGreaterThan(-1);
    const stub = { 'vision-gate.sh': { code: 2, stderr: 'PENDING IMAGE: no analysis receipt' } };
    const { pi, calls } = makeFakePi(stub);
    const result = await runScriptChain(pi, scripts, buildEditPayload(), { projectRoot: '/proj' });
    expect(result.block).toBe(true);
    expect(result.reason).toContain('PENDING IMAGE');
    expect(calls).toEqual(scripts.slice(0, visionGateIndex + 1));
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
    const stub = { 'vision-gate.sh': { code: 2, stderr: 'PENDING IMAGE' } };

    const { pi: piEdit } = makeFakePi(stub);
    const resultEdit = await runToolCall(
      piEdit,
      { tool: 'edit', input: { file_path: 'a.js' }, sessionId: 's', cwd: '/proj' },
      { projectRoot: '/proj' },
    );

    const { pi: piAst } = makeFakePi(stub);
    const resultAst = await runToolCall(
      piAst,
      { tool: 'ast_edit', input: { file_path: 'a.js' }, sessionId: 's', cwd: '/proj' },
      { projectRoot: '/proj' },
    );

    expect(resultAst.toolName).toBe('Edit');
    expect(resultAst).toEqual(resultEdit);
  });

  it('an unmapped omp tool name runs 0 scripts', async () => {
    const { pi } = makeFakePi();
    const result = await runToolCall(pi, { tool: 'nonesuch', input: {}, cwd: '/proj' }, { projectRoot: '/proj' });
    expect(result.toolName).toBe(null);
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

    expect(coldResult.context).toContain('Cursor: P2');
    expect(resumedResult.context).toContain('Cursor: P2');
    // idempotent: handoff-resume.sh reads and re-prints, it does not advance state, so a
    // cold start and a post-compact resume produce the SAME cursor line.
    expect(resumedResult.context).toBe(coldResult.context);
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
    expect(result.block).toBe(false);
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
      'vision-gate.sh',
      'context-hardcap-gate.sh',
      'block-dangerous.sh',
      'verification-guard.sh',
    ];
    const expectedAdvisory = [
      'skill-router.sh',
      'auto-allow-bash.sh',
      'pre-edit-backup.sh',
      'vision-router.sh',
      'context-window-guard.sh',
      'post-edit-verify.sh',
      'compress-output.sh',
      'reinject-context.sh',
      'auto-prune-bash.sh',
      'reset-compact-pressure.sh',
      'handoff-resume.sh',
    ];
    expect([...FAIL_CLOSED_SCRIPTS].sort()).toEqual(expectedGate.sort());
    expect([...ADVISORY_SCRIPTS].sort()).toEqual(expectedAdvisory.sort());
    for (const script of expectedGate) {
      expect(ADVISORY_SCRIPTS.has(script)).toBe(false);
    }
  });
});

// --- default export wiring ---------------------------------------------------

describe('default export', () => {
  // `session_compact` joined the list on 2026-08-22, once omp v17.4.2 could be inspected
  // directly: its extension registry exposes session_before_compact -> session.compacting ->
  // session_compact, and only the last of those fires AFTER compaction settles. Claude Code
  // reaches the same scripts through a matcher-less SessionStart hook (source: "compact"), so
  // without this sixth registration the omp side silently lost the whole post-compact chain.
  it('is a function that wires the 6 omp events onto pi.on', () => {
    const registered = [];
    const fakePi = {
      on: (eventName) => registered.push(eventName),
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      logger: { warn: () => {} },
    };
    hook(fakePi);
    expect(registered.sort()).toEqual(
      [
        'session.compacting',
        'session_compact',
        'session_start',
        'tool_call',
        'tool_result',
        'turn_start',
      ].sort(),
    );
  });
});
