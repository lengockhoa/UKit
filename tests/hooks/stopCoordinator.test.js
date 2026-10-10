import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

// TASK-025 — Coordinate Stop decisions once.
//
// H17: settings.json registered completion-gate.sh AND task-watchdog.sh on Stop, so the
// two blockers evaluated independently and a single Stop could produce two continuation
// decisions and two state mutations. The coordinator owns ordering + emission only:
// evaluator functions stay independently testable (taskWatchdog.test.js), and every path
// through this file asserts AT MOST ONE decision per Stop.
//
// Matrix under test (task §Test Cases):
//   regression | both policies request block   | one Stop response and one state mutation
//   matrix     | completion only / task only / neither | deterministic owner and reason
//   edge       | one advisory evaluator fails | other evaluator decides; failure verbatim
//   security   | fail-closed blocker fails    | block with redacted infrastructure reason
//   regression | hook deadline hits first    | fail-closed block, never a silent release
//              (fix round 1 — the env-gated deadline used to `process.exit(0)` with no
//               decision, which completion-gate.sh reads as a clean release)

// Resolved from THIS file's location (not process.cwd()): the worktree runner invokes
// vitest with --root from the main repo, so cwd-based roots would read another tree's
// templates and silently test the wrong implementation.
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');

// Deliberately NOT secret-shaped: a synthetic marker proving redaction, nothing else.
const RAW_FAILURE_MARKER = 'RAW_INFRA_ERROR_MARKER_XYZ';

const COMPLETION_BLOCK = {
  kind: 'block',
  reason: 'UKit completion gate: missing verification. Continue working or report a blocker.',
};
const WATCHDOG_BLOCK = {
  kind: 'block',
  reason: 'UKit watchdog: TASK-901 crossed its hard budget (elapsed 31.0min > hardMin 30min).',
};

async function importCoordinator() {
  return import(pathToFileURL(COORDINATOR_MODULE).href);
}

// ─── Pure ordered merge ─────────────────────────────────────────────────────

describe('coordinateStopDecisions (ordered decision merge, TASK-025)', () => {
  it('regression: both policies request block → ONE decision, completion owner, watchdog provenance kept', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: COMPLETION_BLOCK,
      watchdog: WATCHDOG_BLOCK,
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('completion-gate');
    // One Stop response — no second prompt channel.
    expect(merged.systemMessage).toBeUndefined();
    // Provenance: the reason still names both policies.
    expect(merged.reason).toContain('UKit completion gate');
    expect(merged.reason).toContain('task-watchdog also requested a block');
    expect(merged.reason).toContain('TASK-901');
    expect(merged.policies).toEqual(['completion-gate', 'task-watchdog']);
  });

  it('matrix: completion only → deterministic owner and verbatim reason', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({ completion: COMPLETION_BLOCK, watchdog: null });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('completion-gate');
    expect(merged.reason).toBe(COMPLETION_BLOCK.reason);
    expect(merged.policies).toEqual(['completion-gate']);
  });

  it('matrix: task only → deterministic owner and verbatim reason', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({ completion: null, watchdog: WATCHDOG_BLOCK });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('task-watchdog');
    expect(merged.reason).toBe(WATCHDOG_BLOCK.reason);
    expect(merged.policies).toEqual(['task-watchdog']);
  });

  it('matrix: neither policy decides → silent release, no decision, no prompt', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({ completion: { kind: 'complete' }, watchdog: { kind: 'none' } });

    expect(merged.decision).toBeNull();
    expect(merged.systemMessage).toBeUndefined();
    expect(merged.reason).toBeUndefined();
    expect(merged.policyOwner).toBe('none');
  });

  it('advisories from both lanes merge into ONE systemMessage (never two prompts)', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: { kind: 'advisory', systemMessage: 'UKit completion gate: capped, releasing loudly.' },
      watchdog: { kind: 'advisory', systemMessage: '[ukit-watchdog] TASK-901 soft overrun.' },
    });

    expect(merged.decision).toBeNull();
    expect(merged.systemMessage).toContain('capped, releasing loudly');
    expect(merged.systemMessage).toContain('TASK-901 soft overrun');
    expect(merged.policyOwner).toBe('none');
  });

  it('edge: advisory watchdog evaluator fails → completion decides, failure reported verbatim', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: COMPLETION_BLOCK,
      watchdog: null,
      failures: { watchdog: 'watchdog state lock exploded: ELOCKBUSY' },
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('completion-gate');
    expect(merged.systemMessage).toContain('watchdog state lock exploded: ELOCKBUSY');
  });

  it('edge: with nothing to decide, an advisory failure still surfaces verbatim (never silent)', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: { kind: 'complete' },
      watchdog: null,
      failures: { watchdog: 'listInProgressTasks: docs/AI_HANDOFF/tasks vanished mid-run' },
    });

    expect(merged.decision).toBeNull();
    expect(merged.systemMessage).toContain('listInProgressTasks: docs/AI_HANDOFF/tasks vanished mid-run');
  });

  it('security: fail-closed completion blocker fails → block with REDACTED infrastructure reason', async () => {
    const { coordinateStopDecisions, redactInfrastructureReason } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: null,
      watchdog: null,
      failures: { completion: `spawn ENOENT ${RAW_FAILURE_MARKER}` },
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('fail-closed');
    expect(merged.reason).toContain('ukit install');
    expect(merged.reason).not.toContain(RAW_FAILURE_MARKER);
    // The redaction helper itself never repeats its input.
    expect(redactInfrastructureReason(`detail ${RAW_FAILURE_MARKER}`)).not.toContain(RAW_FAILURE_MARKER);
  });

  it('degradation guard: deadline block is a real fail-closed decision with a redacted reason', async () => {
    // Fix round 1 (reviewer critical) at the unit boundary: the emission helper itself
    // must produce a parseable fail-closed Stop decision, and its reason must be a fixed
    // string — never an interpolated error. The deadline path is the last line of defence
    // for the fail-closed blocker, so this contract is asserted directly.
    const { redactDeadlineReason } = await importCoordinator();

    const reason = redactDeadlineReason(`detail ${RAW_FAILURE_MARKER}`);
    expect(reason).toContain('ukit install');
    expect(reason).toContain('fail-closed');
    // Redaction: the helper ignores its input entirely.
    expect(reason).not.toContain(RAW_FAILURE_MARKER);
    // Deterministic — one fixed string, not a template that could drift per call.
    expect(redactDeadlineReason()).toBe(reason);
  });

  it('security: fail-closed failure outranks a watchdog block, provenance still retained', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: null,
      watchdog: WATCHDOG_BLOCK,
      failures: { completion: `boom ${RAW_FAILURE_MARKER}` },
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('fail-closed');
    expect(merged.reason).not.toContain(RAW_FAILURE_MARKER);
    expect(merged.reason).toContain('task-watchdog');
    expect(merged.policies).toEqual(['completion-gate', 'task-watchdog']);
  });

  it('matrix: handoff-cursor only → block owned by handoff-cursor', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: { kind: 'complete' },
      handoff: { kind: 'block', reason: 'UKit handoff run in progress — continue Next: wave 2' },
      watchdog: { kind: 'none' },
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('handoff-cursor');
    expect(merged.reason).toContain('wave 2');
    expect(merged.policies).toEqual(['handoff-cursor']);
  });

  it('matrix: handoff block outranks watchdog block; watchdog provenance kept', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: { kind: 'complete' },
      handoff: { kind: 'block', reason: 'UKit handoff run in progress — Next: R3' },
      watchdog: WATCHDOG_BLOCK,
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('handoff-cursor');
    expect(merged.reason).toContain('task-watchdog also requested a block');
    expect(merged.policies).toEqual(['handoff-cursor', 'task-watchdog']);
  });

  it('matrix: completion block outranks handoff block; handoff provenance kept', async () => {
    const { coordinateStopDecisions } = await importCoordinator();

    const merged = coordinateStopDecisions({
      completion: COMPLETION_BLOCK,
      handoff: { kind: 'block', reason: 'UKit handoff run in progress — Next: R3' },
      watchdog: null,
    });

    expect(merged.decision).toBe('block');
    expect(merged.policyOwner).toBe('completion-gate');
    expect(merged.reason).toContain('handoff-cursor also requested a block');
    expect(merged.policies).toEqual(['completion-gate', 'handoff-cursor']);
  });
});

// ─── CLI sandbox end-to-end ─────────────────────────────────────────────────

describe('stop-coordinator.mjs --evaluate-stop (sandbox end-to-end)', () => {
  let sandbox;
  let coordinatorPath;

  function copyRuntime(name) {
    const dest = path.join(sandbox, '.claude', 'ukit', 'runtime', name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), dest);
    return dest;
  }

  function writeLedgerStub(source) {
    const dest = path.join(sandbox, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, source, 'utf8');
    return dest;
  }

  async function seedWatchdogState({ minAgo, hardBlocks = 0 }) {
    const stateDir = path.join(sandbox, '.ukit', 'storage', 'cache', 'task-watchdog');
    await fsp.mkdir(stateDir, { recursive: true });
    await fsp.writeFile(
      path.join(stateDir, 'state.json'),
      `${JSON.stringify({
        firstSeen: { ['TASK-901']: Date.now() - minAgo * 60_000 },
        hardBlocks: { ['TASK-901']: hardBlocks },
      }, null, 1)}\n`,
      'utf8',
    );
  }

  async function readWatchdogState() {
    const statePath = path.join(sandbox, '.ukit', 'storage', 'cache', 'task-watchdog', 'state.json');
    return JSON.parse(await fsp.readFile(statePath, 'utf8'));
  }

  async function writeTaskFile(id = 'TASK-901', size = 'M') {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, `${id}.md`),
      `# ${id}\n- Status: \`in_progress\`\n- Size: \`${size}\`\n`,
      'utf8',
    );
  }

  function runCoordinator(payload) {
    const result = spawnSync(
      process.execPath,
      [coordinatorPath, '--evaluate-stop'],
      {
        cwd: sandbox,
        env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        input: JSON.stringify(payload),
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    return {
      status: Number.isFinite(result.status) ? result.status : 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  // The hook wrapper always exports UKIT_HOOK_DEADLINE_MS; that is the arm that used to
  // die silently. An explicit deadline is required, and it is deliberately set far
  // below the ledger stub's hang so the coordinator's own timer — not the spawned
  // child — is what ends the run.
  function runCoordinatorWithDeadline(payload, deadlineMs) {
    const result = spawnSync(
      process.execPath,
      [coordinatorPath, '--evaluate-stop'],
      {
        cwd: sandbox,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: sandbox,
          UKIT_HOOK_DEADLINE_MS: String(deadlineMs),
        },
        input: JSON.stringify(payload),
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    return {
      status: Number.isFinite(result.status) ? result.status : 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  function firstJsonLine(stdout) {
    const line = String(stdout || '').split('\n').map((s) => s.trim()).find(Boolean);
    return line ? JSON.parse(line) : null;
  }

  const stopPayload = (sessionId) => ({ hook_event_name: 'Stop', session_id: sessionId });

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-coord-'));
    ['stop-coordinator.mjs', 'task-watchdog.mjs', 'async-lock.mjs'].forEach(copyRuntime);
    coordinatorPath = path.join(sandbox, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs');
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it('regression: both policies request block → one Stop response, one watchdog state mutation', async () => {
    writeLedgerStub(
      `process.stdout.write('${JSON.stringify({
        decision: 'block',
        reason: 'UKit completion gate: missing verification evidence. Continue.',
      })}\\n');\n`,
    );
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 }); // M budget: soft 15 / hard 30 → hard trip

    const result = runCoordinator(stopPayload('sess-A'));

    expect(result.status).toBe(0);
    const lines = result.stdout.trim().split('\n').filter(Boolean);
    expect(lines).toHaveLength(1); // exactly ONE Stop response
    const decision = JSON.parse(lines[0]);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('completion-gate');
    expect(decision.reason).toContain('UKit completion gate');
    expect(decision.reason).toContain('task-watchdog also requested a block');
    // Exactly ONE state mutation: the hard-block counter incremented once, not twice.
    const state = await readWatchdogState();
    expect(state.hardBlocks['TASK-901']).toBe(1);
  }, 30_000);

  it('regression: a legacy double-registered Stop (same session, back to back) stays at one response and one mutation', async () => {
    writeLedgerStub(
      `process.stdout.write('${JSON.stringify({
        decision: 'block',
        reason: 'UKit completion gate: missing verification evidence. Continue.',
      })}\\n');\n`,
    );
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 });

    const first = runCoordinator(stopPayload('sess-dup'));
    const second = runCoordinator(stopPayload('sess-dup'));

    expect(first.status).toBe(0);
    expect(first.stdout.trim()).not.toBe('');
    // Second coordinator invocation for the same Stop event is inert.
    expect(second.status).toBe(0);
    expect(second.stdout.trim()).toBe('');
    const state = await readWatchdogState();
    expect(state.hardBlocks['TASK-901']).toBe(1);
  }, 30_000);

  it('matrix: task-watchdog only (completion silent) → block owned by task-watchdog', async () => {
    writeLedgerStub(''); // silent completion evaluator (routed-complete / unrouted shape)
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 });

    const result = runCoordinator(stopPayload('sess-B'));

    expect(result.status).toBe(0);
    const decision = firstJsonLine(result.stdout);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('task-watchdog');
    expect(decision.reason).toContain('TASK-901-b');
  }, 30_000);

  it('matrix: neither policy decides → silent release (empty stdout, exit 0)', async () => {
    writeLedgerStub('');
    // No in_progress task file, fresh watchdog state → no trip.

    const result = runCoordinator(stopPayload('sess-C'));

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  }, 30_000);

  it('security: crashed completion evaluator → fail-closed block with a redacted reason', async () => {
    writeLedgerStub('process.stderr.write("LEDGER_DETAIL_SHOULD_NOT_LEAK"); process.exit(1);');
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 0 }); // watchdog is fine; the gate is what failed

    const result = runCoordinator(stopPayload('sess-D'));

    expect(result.status).toBe(0);
    const decision = firstJsonLine(result.stdout);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('fail-closed');
    expect(decision.reason).toContain('ukit install');
    expect(decision.reason).not.toContain('LEDGER_DETAIL_SHOULD_NOT_LEAK');
    // Verbatim detail is allowed on stderr (loud), never on the parsed decision.
  }, 30_000);

  it('edge: watchdog evaluator fails (corrupted runtime) → completion decides, failure verbatim in systemMessage', async () => {
    writeLedgerStub(
      `process.stdout.write('${JSON.stringify({
        decision: 'block',
        reason: 'UKit completion gate: missing verification evidence. Continue.',
      })}\\n');\n`,
    );
    fs.writeFileSync(
      path.join(sandbox, '.claude', 'ukit', 'runtime', 'task-watchdog.mjs'),
      'throw new Error("WATCHDOG_EVAL_EXPLODED_MARKER");\n',
      'utf8',
    );

    const result = runCoordinator(stopPayload('sess-E'));

    expect(result.status).toBe(0);
    const decision = firstJsonLine(result.stdout);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('completion-gate');
    expect(decision.systemMessage).toContain('WATCHDOG_EVAL_EXPLODED_MARKER');
  }, 30_000);

  it('event guard: non-Stop events are ignored before any evaluation or state write', async () => {
    writeLedgerStub(
      `process.stdout.write('${JSON.stringify({ decision: 'block', reason: 'should not run' })}\\n');\n`,
    );
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 });

    const result = runCoordinator({ hook_event_name: 'PostToolUse', session_id: 'sess-F' });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
    const state = await readWatchdogState();
    expect(state.hardBlocks['TASK-901']).toBe(0);
  }, 30_000);

  it('regression: completion evaluator hangs past the hook deadline → fail-closed block, not a silent release', async () => {
    // Fix round 1 (reviewer critical): the env-gated deadline used to `process.exit(0)`
    // with no stdout, and completion-gate.sh reads empty stdout + exit 0 as a clean
    // release — so a hung completion evaluator RELEASED Stop instead of blocking it.
    // The deadline must emit the fixed redacted block before it exits.
    //
    // The stub deliberately never exits and never writes: the coordinator's own timer is
    // the only thing that can end this run, and the ledger child it spawns is SIGKILLed
    // by the coordinator's per-child budget (400ms < the deadline). No orphan is left
    // behind, and the assertion runs well after both budgets have elapsed.
    writeLedgerStub('setInterval(() => {}, 1_000);');
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 0 }); // watchdog is healthy; the gate is what hung

    const result = runCoordinatorWithDeadline(stopPayload('sess-H'), 400);

    expect(result.status).toBe(0); // every path exits 0; the block travels on stdout
    const decision = firstJsonLine(result.stdout);
    // Non-negotiable: a wedged fail-closed blocker must never release the stop.
    expect(decision).not.toBeNull();
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('fail-closed');
    expect(decision.reason).toContain('ukit install');
    // Redaction still holds on the deadline path.
    expect(decision.reason).not.toContain('execution-ledger');
  }, 30_000);

  it('regression: deadline path emits exactly one decision and never double-mutates watchdog state', async () => {
    // Companion assertion for the same critical. The deadline fires mid-evaluation, so
    // the watchdog lane may not have run at all — that is fine and honest: the point is
    // that the deadline produces ONE parseable fail-closed decision (pre-fix: zero
    // lines, i.e. a silent release) and that the emit is idempotent — the timer must not
    // bolt a second block onto output main() already wrote.
    writeLedgerStub('setInterval(() => {}, 1_000);');
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 }); // watchdog trips hot if it gets to run

    const result = runCoordinatorWithDeadline(stopPayload('sess-I'), 400);

    expect(result.status).toBe(0);
    const lines = result.stdout.trim().split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    const decision = JSON.parse(lines[0]);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('fail-closed');
    // At most one mutation: the deadline reaps the in-flight evaluator and exits, so the
    // watchdog counter can be 0 (lane never reached) or 1 (lane completed) — never 2.
    const state = await readWatchdogState();
    expect(Number(state.hardBlocks['TASK-901'] || 0)).toBeLessThanOrEqual(1);
  }, 30_000);
});

// ─── Handoff-cursor lane ────────────────────────────────────────────────────

describe('evaluateHandoffCursor (RUN.md stop gate)', () => {
  let sandbox;

  async function writeRunMd(fields) {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
    await fsp.mkdir(dir, { recursive: true });
    const body = Object.entries({ Command: 'handoff-fullstack', ...fields })
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
    await fsp.writeFile(path.join(dir, 'RUN.md'), `${body}\n`, 'utf8');
  }

  async function writeConfig(gate) {
    const dir = path.join(sandbox, '.ukit', 'storage');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, 'config.json'),
      JSON.stringify({ handoff: { fullstack: gate } }),
      'utf8',
    );
  }

  async function writeIndexMd(rows) {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, 'INDEX.md'),
      `${[
        '# Handoff Task Index',
        '',
        '|ID|Title|Priority|Size|Status|Owner|Reviewer|File|',
        '|---|---|---|---|---|---|---|---|',
        ...rows,
      ].join('\n')}\n`,
      'utf8',
    );
  }

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-cursor-'));
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it('matrix: in-flight Phase blocks the stop with the Next step as the reason', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1', Goal: 'ship it' });

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });

    expect(result.kind).toBe('block');
    expect(result.reason).toContain('wave 2 batch 1');
    expect(result.reason).toContain('HANDOFF FULLSTACK COMPLETE');
  });

  describe('session scope (stale RUN.md must not hijack unrelated sessions)', () => {
    async function writeTranscript(lines) {
      const file = path.join(sandbox, 'transcript.jsonl');
      await fsp.writeFile(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
      return file;
    }

    it('releases when the transcript has no handoff-fullstack evidence', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'user', message: { content: 'lap plan cho tinh nang moi' } },
      ]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
    });

    it('still blocks when the session invoked /ukit:handoff-fullstack', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } },
      ]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('still blocks when the session called the handoff-fullstack skill', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'ukit:handoff-fullstack' } }] } },
      ]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('does NOT count marker strings that only appear in tool output or bash commands', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run <command-name>/ukit:handoff-fullstack' }] } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cat .claude/commands/ukit/handoff-fullstack.md' } }] } },
        { type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'PostToolUse', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run' } },
      ]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
    });

    it('still blocks when the session received the resume injection', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run was found on disk.' } },
      ]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('fails closed (blocks) when the transcript is unreadable', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });

      const result = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: path.join(sandbox, 'missing.jsonl') });
      expect(result.kind).toBe('block');
    });

    it('stopGateScope=project restores the legacy repo-wide block', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      await writeConfig({ stopGateScope: 'project' });
      const transcriptPath = await writeTranscript([{ type: 'user', message: { content: 'plan only' } }]);

      expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });
  });

  it('matrix: Phase done releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-' });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('matrix: Phase blocked releases (a genuinely stuck run is a legal final report)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'blocked', Next: '-' });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase done + all(index:all-done) with all-done INDEX releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd([
      '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
      '|TASK-002|b|P1|M|cancelled_superseded|-|-|tasks/TASK-002.md|',
    ]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase done + failing predicate blocks and names the failed term', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd([
      '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
      '|TASK-002|b|P1|M|ready|-|-|tasks/TASK-002.md|',
    ]);

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('index:all-done');
    expect(result.reason).toContain('TASK-002');
  });

  it('predicate: Phase done WITHOUT ExitPredicate defaults to all(index:all-done) over an INDEX backlog', async () => {
    // Goal-completion floor: a run-all goal cannot claim done over an unfinished
    // backlog. The default predicate is stamped as such in the block reason.
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-' });
    await writeIndexMd(['|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|']);

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('index:all-done');
    expect(result.reason).toContain('TASK-001');
    expect(result.reason).toContain('default');
  });

  it('predicate: Phase done without ExitPredicate and NO INDEX.md keeps the legacy release', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-' });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase blocked releases even when the predicate fails (terminal stays terminal)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'blocked', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd(['|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|']);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: git:clean term fails in a non-git sandbox → block, no throw', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(git:clean)' });
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('git:clean');
  });

  it('predicate: git:clean term passes in a clean git sandbox', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    spawnSync('git', ['init', '-q'], { cwd: sandbox });
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(git:clean)' });
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: sandbox });
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x'], { cwd: sandbox });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: malformed ExitPredicate is unsatisfiable → block on done, no throw', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'garbage(((' });

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('ExitPredicate');
  });

  it('predicate: file-exists term passes for a present file and fails for an absent one', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

    await writeRunMd({
      Phase: 'done',
      Next: '-',
      ExitPredicate: 'all(index:all-done, file-exists:docs/AI_HANDOFF/RUN.md)',
    });
    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');

    await writeRunMd({
      Phase: 'done',
      Next: '-',
      ExitPredicate: 'all(index:all-done, file-exists:docs/AI_HANDOFF/MISSING.md)',
    });
    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('file-exists:docs/AI_HANDOFF/MISSING.md');
  });

  it('predicate: file-exists rejects paths escaping the project root', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'file-exists:../../etc/passwd' });
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

    const result = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('file-exists:../../etc/passwd');
  });

  it('predicate: stalled-cursor advisory reports the predicate state', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({
      Phase: 'I3',
      Cursor: 'stuck',
      Next: 'same step',
      ExitPredicate: 'all(index:all-done)',
    });
    await writeIndexMd(['|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|']);
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });

    await evaluateHandoffCursor({ projectRoot: sandbox });
    await evaluateHandoffCursor({ projectRoot: sandbox });
    const third = await evaluateHandoffCursor({ projectRoot: sandbox });
    expect(third.kind).toBe('advisory');
    expect(third.systemMessage).toContain('stalled');
    expect(third.systemMessage).toContain('index:all-done');
  });

  it('edge: absent RUN.md releases — no cursor, no gate', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('edge: malformed RUN.md without a Phase field releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Goal: 'x' });
    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('config: stopGateEnabled=false silences the lane', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Next: 'wave 2' });
    await writeConfig({ stopGateEnabled: false });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('liveness: un-advancing cursor releases after stopGateMaxStalledBlocks', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });

    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('block'); // 1
    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('block'); // 2
    const third = await evaluateHandoffCursor({ projectRoot: sandbox });                // 3 > cap
    expect(third.kind).toBe('advisory');
    expect(third.systemMessage).toContain('stalled');
  });

  it('liveness: an ADVANCING cursor keeps blocking — progress resets the streak', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1', Next: 'wave 2' });
    await evaluateHandoffCursor({ projectRoot: sandbox });
    await evaluateHandoffCursor({ projectRoot: sandbox });
    // Cursor moved: streak resets, the lane must keep blocking, not release.
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 2', Next: 'wave 3' });
    expect((await evaluateHandoffCursor({ projectRoot: sandbox })).kind).toBe('block');
  });

  it('liveness: lock-busy still advances the stall streak to the cap (RC-4)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });

    // A lock held by a live foreign owner (pid 1 is always alive, never reclaimable):
    // every bumpHandoffStallCount acquisition returns busy. Pre-fix that returned null
    // and the release branch required streak !== null — the breaker froze forever.
    const statePath = path.join(sandbox, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
    fs.mkdirSync(`${statePath}.lock`, { recursive: true });
    fs.writeFileSync(
      path.join(`${statePath}.lock`, 'owner'),
      `${JSON.stringify({ pid: 1, token: 'wedged-holder', ts: Date.now() })}\n`,
      'utf8',
    );

    const opts = { projectRoot: sandbox, lockBudgetMs: 60 };
    expect((await evaluateHandoffCursor(opts)).kind).toBe('block'); // tick 1
    expect((await evaluateHandoffCursor(opts)).kind).toBe('block'); // tick 2
    const third = await evaluateHandoffCursor(opts);                // tick 3 > cap
    expect(third.kind).toBe('advisory');
    expect(third.systemMessage).toContain('stalled');

    // The ticks were persisted, not just returned: the streak survives in state.json.
    const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(persisted.handoff.count).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it('sandbox e2e: coordinator blocks a Stop while RUN.md is in flight', async () => {
    // Full path: stop-coordinator.mjs spawned like the hook spawns it, ledger stub
    // silent so only the handoff lane can decide.
    const destDir = path.join(sandbox, '.claude', 'ukit', 'runtime');
    fs.mkdirSync(destDir, { recursive: true });
    for (const name of ['stop-coordinator.mjs', 'task-watchdog.mjs', 'async-lock.mjs']) {
      fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(destDir, name));
    }
    fs.writeFileSync(path.join(destDir, 'execution-ledger.mjs'), '', 'utf8');
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1' });

    const result = spawnSync(
      process.execPath,
      [path.join(destDir, 'stop-coordinator.mjs'), '--evaluate-stop'],
      {
        cwd: sandbox,
        env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-handoff' }),
        encoding: 'utf8',
        timeout: 20_000,
      },
    );

    expect(result.status).toBe(0);
    const line = String(result.stdout).split('\n').map((s) => s.trim()).find(Boolean);
    const decision = JSON.parse(line);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('handoff-cursor');
    expect(decision.reason).toContain('wave 2 batch 1');
  }, 30_000);
});
