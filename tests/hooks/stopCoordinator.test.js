import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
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

  async function seedOwnedRun(sessionId) {
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    const identity = { sessionId, taskInstanceId: 'fixture-task', routeGeneration: 'fixture-generation', runId: 'fixture-run' };
    await bindHandoffRun({ projectRoot: sandbox, ...identity });
    const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
    await fsp.mkdir(routeDir, { recursive: true });
    await fsp.writeFile(path.join(routeDir, `${sessionId}.json`), JSON.stringify({ ...identity, handoffRunId: identity.runId }));
    const cursorDir = path.join(sandbox, 'docs/AI_HANDOFF');
    await fsp.mkdir(cursorDir, { recursive: true });
    await fsp.writeFile(path.join(cursorDir, 'RUN.md'), `Command: handoff-fullstack\nRunId: ${identity.runId}\n`);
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
    ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-provenance.mjs'].forEach(copyRuntime);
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

    await seedOwnedRun('sess-A');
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

  it('regression: a legacy double-registered Stop (same session, back to back) replays its safety response with one mutation', async () => {
    writeLedgerStub(
      `process.stdout.write('${JSON.stringify({
        decision: 'block',
        reason: 'UKit completion gate: missing verification evidence. Continue.',
      })}\\n');\n`,
    );
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 });

    await seedOwnedRun('sess-dup');
    const first = runCoordinator(stopPayload('sess-dup'));
    const second = runCoordinator(stopPayload('sess-dup'));

    expect(first.status).toBe(0);
    expect(first.stdout.trim()).not.toBe('');
    // Evaluator mutations are deduped; the host must still receive the block.
    expect(second.status).toBe(0);
    expect(JSON.parse(second.stdout).decision).toBe('block');
    expect(JSON.parse(second.stdout).reason).toBe(JSON.parse(first.stdout).reason);
    const state = await readWatchdogState();
    expect(state.hardBlocks['TASK-901']).toBe(1);
  }, 30_000);

  it.each(['workspace', 'HEAD'])('re-evaluates successful Stop after %s changes inside the dedupe window', (changed) => {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: sandbox, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    let originalHead;
    if (changed === 'HEAD') {
      git('init', '-q');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'baseline');
      originalHead = git('rev-parse', 'HEAD');
    }
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.existsSync('changed')) process.stdout.write(JSON.stringify({ decision: 'block', reason: 'candidate changed' }));`);
    expect(runCoordinator(stopPayload('currency')).stdout.trim()).toBe('');
    fs.writeFileSync(path.join(sandbox, 'changed'), changed);
    if (changed === 'HEAD') {
      git('add', 'changed');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'new candidate');
      expect(git('rev-parse', 'HEAD')).not.toBe(originalHead);
    }
    expect(firstJsonLine(runCoordinator(stopPayload('currency')).stdout)?.reason).toContain('candidate changed');
  });

  it('invalidates a cached BLOCK when tracked workspace content changes', () => {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: sandbox, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
    };
    fs.writeFileSync(path.join(sandbox, 'candidate.txt'), 'before');
    git('init', '-q'); git('add', 'candidate.txt');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline');
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.readFileSync('candidate.txt', 'utf8') === 'before') process.stdout.write(JSON.stringify({ decision: 'block', reason: 'old candidate' }));`);
    expect(firstJsonLine(runCoordinator(stopPayload('blocked-currency')).stdout)?.decision).toBe('block');
    fs.writeFileSync(path.join(sandbox, 'candidate.txt'), 'after');
    expect(runCoordinator(stopPayload('blocked-currency')).stdout.trim()).toBe('');
  });

  it('invalidates a cached BLOCK when existing untracked candidate content changes', () => {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: sandbox, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
    };
    git('init', '-q');
    fs.writeFileSync(path.join(sandbox, 'baseline.txt'), 'baseline');
    git('add', 'baseline.txt');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline');
    fs.writeFileSync(path.join(sandbox, 'candidate.txt'), 'before');
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.readFileSync('candidate.txt', 'utf8') === 'before') process.stdout.write(JSON.stringify({ decision: 'block', reason: 'old untracked candidate' }));`);
    const payload = stopPayload('untracked-currency');
    expect(firstJsonLine(runCoordinator(payload).stdout)?.decision).toBe('block');
    fs.writeFileSync(path.join(sandbox, 'candidate.txt'), 'after');
    expect(runCoordinator(payload).stdout.trim()).toBe('');
  });

  it('invalidates cached BLOCK when an existing handoff task changes without directory metadata changing', () => {
    const tasks = path.join(sandbox, 'docs/AI_HANDOFF/tasks');
    fs.mkdirSync(tasks, { recursive: true });
    fs.writeFileSync(path.join(tasks, 'TASK-901.md'), 'pending');
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.readFileSync('docs/AI_HANDOFF/tasks/TASK-901.md', 'utf8') === 'pending') process.stdout.write(JSON.stringify({ decision: 'block', reason: 'task pending' }));`);
    const payload = stopPayload('task-child-currency');
    expect(firstJsonLine(runCoordinator(payload).stdout)?.reason).toContain('task pending');
    const before = fs.statSync(tasks, { bigint: true });
    fs.writeFileSync(path.join(tasks, 'TASK-901.md'), 'done');
    const after = fs.statSync(tasks, { bigint: true });
    expect(after.mtimeNs).toBe(before.mtimeNs);
    expect(runCoordinator(payload).stdout.trim()).toBe('');
  });

  it('does not bind an evaluated BLOCK to a candidate changed during evaluation', () => {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: sandbox, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
    };
    fs.writeFileSync(path.join(sandbox, 'candidate.txt'), 'before');
    git('init', '-q'); git('add', 'candidate.txt');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline');
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.readFileSync('candidate.txt', 'utf8') === 'before') {
        fs.writeFileSync('candidate.txt', 'after');
        process.stdout.write(JSON.stringify({ decision: 'block', reason: 'evaluated old candidate' }));
      }`);
    const payload = stopPayload('evaluation-race');
    expect(firstJsonLine(runCoordinator(payload).stdout)?.reason).toContain('evaluated old candidate');
    expect(runCoordinator(payload).stdout.trim()).toBe('');
  });

  it('does not rebind old BLOCK to a receipt arriving during evaluation', () => {
    const ledger = path.join(sandbox, '.ukit/storage/cache/exec-ledger/receipt-race.json');
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    fs.writeFileSync(ledger, JSON.stringify({ writeSucceeded: false }));
    writeLedgerStub(`import fs from 'node:fs';
      const ledgerPath = '.ukit/storage/cache/exec-ledger/receipt-race.json';
      if (!JSON.parse(fs.readFileSync(ledgerPath, 'utf8')).writeSucceeded) {
        fs.writeFileSync(ledgerPath, JSON.stringify({ writeSucceeded: true }));
        process.stdout.write(JSON.stringify({ decision: 'block', reason: 'evaluated before receipt' }));
      }`);
    const payload = stopPayload('receipt-race');
    expect(firstJsonLine(runCoordinator(payload).stdout)?.reason).toContain('evaluated before receipt');
    expect(runCoordinator(payload).stdout.trim()).toBe('');
  });

  it('repeats explicit user pause without turning the second callback into a block', () => {
    writeLedgerStub('throw new Error("pause must precede evaluation");');
    const transcript = path.join(sandbox, 'pause.jsonl');
    fs.writeFileSync(transcript, `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'Pause the run' } })}\n`);
    const payload = { ...stopPayload('pause-duplicate'), transcript_path: transcript };
    for (let index = 0; index < 2; index += 1) {
      const decision = firstJsonLine(runCoordinator(payload).stdout);
      expect(decision?.policyOwner).toBe('user-interruption');
      expect(decision?.decision).not.toBe('block');
    }
  });

  it('keeps interleaved session claims independent without duplicate evaluator mutations', () => {
    writeLedgerStub(`import fs from 'node:fs';
      fs.appendFileSync('evaluations', 'evaluated\\n');
      process.stdout.write(JSON.stringify({ decision: 'block', reason: 'missing proof' }));`);
    for (const session of ['session-A', 'session-B', 'session-A']) {
      expect(firstJsonLine(runCoordinator(stopPayload(session)).stdout)?.decision).toBe('block');
    }
    expect(fs.readFileSync(path.join(sandbox, 'evaluations'), 'utf8').trim().split('\n')).toHaveLength(2);
  });

  it.each([250, 2500])('concurrent callbacks cannot duplicate an evaluator running for %ims', async (delay) => {
    writeLedgerStub(`import fs from 'node:fs';
      fs.appendFileSync('evaluations', 'evaluated\\n');
      fs.writeFileSync('entered', 'yes');
      await new Promise(resolve => setTimeout(resolve, ${delay}));
      process.stdout.write(JSON.stringify({ decision: 'block', reason: 'missing proof' }));`);
    const payload = stopPayload('concurrent');
    if (delay > 2000) {
      expect(spawnSync('git', ['init', '-q'], { cwd: sandbox }).status).toBe(0);
      fs.writeFileSync(path.join(sandbox, '.git/info/exclude'), '*\n');
      expect(spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'baseline'], { cwd: sandbox }).status).toBe(0);
    }
    const firstArgs = delay > 2000 ? ['--input-type=module', '-e', `
      const { runStopCoordinator } = await import(${JSON.stringify(new URL(`file://${coordinatorPath}`).href)});
      const payload = ${JSON.stringify(payload)};
      const result = await runStopCoordinator({ projectRoot: ${JSON.stringify(sandbox)}, payload, rawInput: JSON.stringify(payload), ledgerBudgetMs: 4000 });
      process.stdout.write(JSON.stringify(result.merged));
    `] : [coordinatorPath, '--evaluate-stop'];
    const first = spawn(process.execPath, firstArgs, {
      cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const settled = new Promise((resolve, reject) => {
      let stdout = '';
      first.stdout.on('data', chunk => { stdout += chunk; });
      first.on('error', reject);
      first.on('close', code => resolve({ code, stdout }));
    });
    first.stdin.end(JSON.stringify(payload));
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(path.join(sandbox, 'entered')) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(fs.existsSync(path.join(sandbox, 'entered'))).toBe(true);
    if (delay > 2000) {
      await new Promise(resolve => setTimeout(resolve, 2100));
      const state = JSON.parse(fs.readFileSync(path.join(sandbox, '.ukit/storage/cache/stop-coordinator/state.json'), 'utf8'));
      expect(Object.values(state.stopClaims).some(claim => claim.pid === first.pid && !claim.decision), JSON.stringify(state)).toBe(true);
    }
    const duplicate = runCoordinator(payload);
    const original = await settled;
    expect(original.code).toBe(0);
    expect(firstJsonLine(original.stdout)?.decision).toBe('block');
    expect(firstJsonLine(duplicate.stdout)?.decision).toBe('block');
    expect(fs.readFileSync(path.join(sandbox, 'evaluations'), 'utf8').trim().split('\n'), duplicate.stderr).toHaveLength(1);
  });

  it('native Stop blocks without invoking the evaluator when claim ownership is unavailable', () => {
    writeLedgerStub(`import fs from 'node:fs'; fs.writeFileSync('unexpected-evaluation', 'ran');`);
    const statePath = path.join(sandbox, '.ukit/storage/cache/stop-coordinator/state.json');
    fs.mkdirSync(`${statePath}.lock`, { recursive: true });
    fs.writeFileSync(path.join(`${statePath}.lock`, 'owner'), JSON.stringify({ pid: process.pid, token: 'held', ts: Date.now() }));
    const result = runCoordinator(stopPayload('claim-lock-busy'));
    expect(result.status).toBe(0);
    expect(firstJsonLine(result.stdout)?.decision).toBe('block');
    expect(firstJsonLine(result.stdout)?.policyOwner).toBe('stop-coordinator');
    expect(fs.existsSync(path.join(sandbox, 'unexpected-evaluation'))).toBe(false);
    expect(fs.existsSync(statePath)).toBe(false);
  });

  it('sessionId currency includes its actual ledger rather than the default ledger', () => {
    const ledger = path.join(sandbox, '.ukit/storage/cache/exec-ledger/alias-ledger.json');
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    fs.writeFileSync(ledger, 'pending');
    writeLedgerStub(`import fs from 'node:fs';
      if (fs.readFileSync('.ukit/storage/cache/exec-ledger/alias-ledger.json', 'utf8') === 'pending') process.stdout.write(JSON.stringify({ decision: 'block', reason: 'pending alias receipt' }));`);
    const payload = { hook_event_name: 'Stop', sessionId: 'alias-ledger' };
    expect(firstJsonLine(runCoordinator(payload).stdout)?.decision).toBe('block');
    fs.writeFileSync(ledger, 'complete');
    expect(runCoordinator(payload).stdout.trim()).toBe('');
  });

  it('sessionId callbacks do not inherit another sessionId block', () => {
    writeLedgerStub(`import fs from 'node:fs';
      let input = ''; for await (const chunk of process.stdin) input += chunk;
      const payload = JSON.parse(input);
      if (payload.sessionId === 'alias-A') process.stdout.write(JSON.stringify({ decision: 'block', reason: 'session A missing proof' }));`);
    expect(firstJsonLine(runCoordinator({ hook_event_name: 'Stop', sessionId: 'alias-A' }).stdout)?.decision).toBe('block');
    expect(runCoordinator({ hook_event_name: 'Stop', sessionId: 'alias-B' }).stdout.trim()).toBe('');
  });

  it('repeats quota pause without creating an in-flight dedupe block', () => {
    writeLedgerStub('');
    const payload = { ...stopPayload('quota-duplicate'), error: { message: '429 rate limit exceeded' } };
    for (let index = 0; index < 2; index += 1) {
      expect(firstJsonLine(runCoordinator(payload).stdout)?.policyOwner).toBe('quota-pause');
    }
  });

  it('matrix: task-watchdog only (completion silent) → block owned by task-watchdog', async () => {
    writeLedgerStub(''); // silent completion evaluator (routed-complete / unrouted shape)
    await writeTaskFile('TASK-901');
    await seedWatchdogState({ minAgo: 35 });

    await seedOwnedRun('sess-B');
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

  it('uiux verify reminder: released stop with unverified UI edits blocks ONCE per task; re-entrant stop never', async () => {
    writeLedgerStub('');
    const uiux = path.join(sandbox, '.claude', 'ukit', 'uiux', 'stop-reminder.mjs');
    fs.mkdirSync(path.dirname(uiux), { recursive: true });
    fs.copyFileSync(path.join(PROJECT_ROOT, 'template_project/.claude/ukit/uiux/stop-reminder.mjs'), uiux);
    const idx = path.join(sandbox, '.claude', 'ukit', 'index', 'route-catalog.mjs');
    fs.mkdirSync(path.dirname(idx), { recursive: true });
    fs.copyFileSync(path.join(PROJECT_ROOT, 'template_project/.claude/ukit/index/route-catalog.mjs'), idx);
    fs.mkdirSync(path.join(sandbox, '.claude/skills/uiux'), { recursive: true });
    fs.writeFileSync(path.join(sandbox, '.claude/skills/uiux/SKILL.md'), '# uiux\n');
    expect(spawnSync('git', ['init', '-q'], { cwd: sandbox }).status).toBe(0);
    fs.writeFileSync(path.join(sandbox, 'index.html'), '<p>x</p>');

    const reentrant = firstJsonLine(runCoordinator({ ...stopPayload('sess-UI'), stop_hook_active: true }).stdout);
    expect(reentrant?.policyOwner).not.toBe('uiux-verify-reminder');

    const first = firstJsonLine(runCoordinator(stopPayload('sess-UI')).stdout);
    expect(first?.decision).toBe('block');
    expect(first?.policyOwner).toBe('uiux-verify-reminder');
    expect(first?.reason).toContain('index.html');
    await new Promise((resolve) => setTimeout(resolve, 2100)); // past the double-Stop dedupe window
    const second = runCoordinator(stopPayload('sess-UI'));
    expect(firstJsonLine(second.stdout)?.policyOwner).not.toBe('uiux-verify-reminder');
  }, 40_000);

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
    const body = Object.entries({ Command: 'handoff-fullstack', RunId: 'cursor-fixture-run', ...fields })
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
    await fsp.writeFile(path.join(dir, 'RUN.md'), `${body}\n`, 'utf8');
  }

  async function evaluateOwnedCursor(options) {
    const provenance = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    const ownership = await provenance.resolveCursorApplicability({ projectRoot: sandbox, sessionId: 'cursor-fixture' });
    const { evaluateHandoffCursor } = await importCoordinator();
    return evaluateHandoffCursor({ ...options, ownership });
  }

  async function switchToUnrelatedTask() {
    const file = path.join(sandbox, '.ukit/storage/cache/route-state/cursor-fixture.json');
    const route = JSON.parse(await fsp.readFile(file, 'utf8'));
    await fsp.writeFile(file, JSON.stringify({ ...route, taskInstanceId: 'other-task', routeGeneration: 'other-generation' }));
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

  beforeEach(async () => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-cursor-'));
    const identity = { sessionId: 'cursor-fixture', taskInstanceId: 'cursor-task', routeGeneration: 'cursor-generation', runId: 'cursor-fixture-run' };
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    await bindHandoffRun({ projectRoot: sandbox, ...identity });
    const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
    await fsp.mkdir(routeDir, { recursive: true });
    await fsp.writeFile(path.join(routeDir, 'cursor-fixture.json'), JSON.stringify({ ...identity, handoffRunId: identity.runId }));
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it('matrix: in-flight Phase blocks the stop with the Next step as the reason', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1', Goal: 'ship it' });

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });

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

      await switchToUnrelatedTask();
      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
    });

    it('still blocks when the session invoked /ukit:handoff-fullstack', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } },
      ]);

      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('still blocks when the session called the handoff-fullstack skill', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'ukit:handoff-fullstack' } }] } },
      ]);

      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('does NOT count marker strings that only appear in tool output or bash commands', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run <command-name>/ukit:handoff-fullstack' }] } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cat .claude/commands/ukit/handoff-fullstack.md' } }] } },
        { type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'PostToolUse', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run' } },
      ]);

      await switchToUnrelatedTask();
      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
    });

    it('still blocks when the session received the resume injection', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      const transcriptPath = await writeTranscript([
        { type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME \u2014 an unfinished handoff-fullstack run was found on disk.' } },
      ]);

      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });

    it('fails closed (blocks) when the transcript is unreadable', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });

      const result = await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath: path.join(sandbox, 'missing.jsonl') });
      expect(result.kind).toBe('block');
    });

    it('stopGateScope=project restores the legacy repo-wide block', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
      await writeConfig({ stopGateScope: 'project' });
      const transcriptPath = await writeTranscript([{ type: 'user', message: { content: 'plan only' } }]);

      expect((await evaluateOwnedCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
    });
  });

  it('matrix: Phase done releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-' });

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('matrix: Phase blocked releases (a genuinely stuck run is a legal final report)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'blocked', Next: '-' });

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase done + all(index:all-done) with all-done INDEX releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd([
      '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
      '|TASK-002|b|P1|M|cancelled_superseded|-|-|tasks/TASK-002.md|',
      '|TASK-002-R1|b-recovery|P1|M|done|-|-|tasks/TASK-002-R1.md|',
    ]);

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase done + failing predicate blocks and names the failed term', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd([
      '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
      '|TASK-002|b|P1|M|ready|-|-|tasks/TASK-002.md|',
    ]);

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('index:all-done');
    expect(result.reason).toContain('TASK-002');
  });

  it('predicate: a needs_breakdown row keeps Phase done pending — the run cannot exit over planning work', async () => {
    // Create-gates regression (roadmap-create, 2026-10-24): tasks are born
    // needs_breakdown and only flip to ready after validator + review. If the stop gate
    // treated that row as finished work, a planning-only run could claim Phase: done over
    // tasks that never became executable. Behavioural, via the real cursor evaluator —
    // not satisfiable by prose in any doc. (FS-04: the row is needs-planning — kept
    // open, never delivered/done, and never executor-executable.)
    const { evaluateHandoffCursor, classifyTaskStatus } = await importCoordinator();
    expect(classifyTaskStatus('needs_breakdown', 'TASK-002')).toBe('needs-planning');

    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(index:all-done)' });
    await writeIndexMd([
      '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
      '|TASK-002|b|P1|M|needs_breakdown|-|-|tasks/TASK-002.md|',
    ]);

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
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

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('index:all-done');
    expect(result.reason).toContain('TASK-001');
    expect(result.reason).toContain('default');
  });

  it('predicate: Phase done without ExitPredicate and NO INDEX.md keeps the legacy release', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-' });

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: Phase blocked releases even when the predicate fails (terminal stays terminal)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'blocked', Next: '-', ExitPredicate: 'all(index:all-done)' });
    // TASK-001 is READY but depends on the blocked TASK-000 (dependencies live in the task file,
    // not in INDEX), so no executable row remains and the blocked run stays terminal.
    await writeIndexMd([
      '|TASK-000|b|P1|M|blocked|-|-|tasks/TASK-000.md|',
      '|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|',
    ]);
    const tasksDir = path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks');
    await fsp.mkdir(tasksDir, { recursive: true });
    await fsp.writeFile(path.join(tasksDir, 'TASK-000.md'), '# TASK-000\n\n## Dependencies\n\n- (none)\n', 'utf8');
    await fsp.writeFile(path.join(tasksDir, 'TASK-001.md'), '# TASK-001\n\n## Dependencies\n\n- TASK-000\n', 'utf8');

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: git:clean term fails in a non-git sandbox → block, no throw', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'all(git:clean)' });
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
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

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('predicate: malformed ExitPredicate is unsatisfiable → block on done, no throw', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'garbage(((' });

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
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
    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');

    await writeRunMd({
      Phase: 'done',
      Next: '-',
      ExitPredicate: 'all(index:all-done, file-exists:docs/AI_HANDOFF/MISSING.md)',
    });
    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('file-exists:docs/AI_HANDOFF/MISSING.md');
  });

  it('predicate: file-exists rejects paths escaping the project root', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'done', Next: '-', ExitPredicate: 'file-exists:../../etc/passwd' });
    await writeIndexMd(['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

    const result = await evaluateOwnedCursor({ projectRoot: sandbox });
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

    await evaluateOwnedCursor({ projectRoot: sandbox });
    await evaluateOwnedCursor({ projectRoot: sandbox });
    const third = await evaluateOwnedCursor({ projectRoot: sandbox });
    expect(third.kind).toBe('advisory');
    expect(third.systemMessage).toContain('stalled');
    expect(third.systemMessage).toContain('index:all-done');
  });

  it('edge: absent RUN.md releases — no cursor, no gate', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('edge: malformed RUN.md without a Phase field releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Goal: 'x' });
    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('config: stopGateEnabled=false silences the lane', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Next: 'wave 2' });
    await writeConfig({ stopGateEnabled: false });

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('none');
  });

  it('liveness: un-advancing cursor releases after stopGateMaxStalledBlocks', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });

    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('block'); // 1
    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('block'); // 2
    const third = await evaluateOwnedCursor({ projectRoot: sandbox });                // 3 > cap
    expect(third.kind).toBe('advisory');
    expect(third.systemMessage).toContain('stalled');
  });

  it('liveness: an ADVANCING cursor keeps blocking — progress resets the streak', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1', Next: 'wave 2' });
    await evaluateOwnedCursor({ projectRoot: sandbox });
    await evaluateOwnedCursor({ projectRoot: sandbox });
    // Cursor moved: streak resets, the lane must keep blocking, not release.
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 2', Next: 'wave 3' });
    expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('block');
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
    expect((await evaluateOwnedCursor(opts)).kind).toBe('block'); // tick 1
    expect((await evaluateOwnedCursor(opts)).kind).toBe('block'); // tick 2
    const third = await evaluateOwnedCursor(opts);                // tick 3 > cap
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
    for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-provenance.mjs']) {
      fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(destDir, name));
    }
    fs.writeFileSync(path.join(destDir, 'execution-ledger.mjs'), '', 'utf8');
    const identity = { sessionId: 'sess-handoff', taskInstanceId: 'cursor-task', routeGeneration: 'cursor-generation', runId: 'cursor-run' };
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    await bindHandoffRun({ projectRoot: sandbox, ...identity });
    const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
    await fsp.mkdir(routeDir, { recursive: true });
    await fsp.writeFile(path.join(routeDir, 'sess-handoff.json'), JSON.stringify({ ...identity, handoffRunId: identity.runId }));
    await writeRunMd({ RunId: identity.runId, Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1' });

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

  // ─── FS-04: needs_breakdown is PLANNING work, not executor work ────────────
  // A task row with Status `needs_breakdown` has not passed validator + plan
  // review: its actor is the planner/review gate (/ukit:handoff-create
  // resume-gates), never the executor — handoff-implement only picks `ready`
  // rows. Classifying it `dispatchable` made the Phase:blocked gate count it as
  // executor-executable, so the Stop ordered "execute the executable row(s)" on
  // the one row the executor refuses → deadlock until a liveness cap falsely
  // released the run.
  describe('needs_breakdown cursor-lane behaviour (FS-04)', () => {
    it('sandbox: Phase blocked + ONLY needs_breakdown rows → advisory release naming the planner action; obligation persisted, Phase untouched', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'blocked', Next: '-' });
      await writeIndexMd(['|TASK-001|a|P1|M|needs_breakdown|-|-|tasks/TASK-001.md|']);

      const result = await evaluateOwnedCursor({ projectRoot: sandbox });

      // Defined terminal outcome: no infinite executor block, no silent completion.
      expect(result.kind).toBe('advisory');
      expect(result.systemMessage).toContain('TASK-001=needs_breakdown');
      expect(result.systemMessage).toContain('/ukit:handoff-create resume-gates (validator + plan review)');
      expect(result.systemMessage).not.toContain('execute the executable row(s)');
      // The obligation is durable: RUN.md carries the unfinished marker (existing
      // writer, the same `Paused: yes` contract the resume hook honours) and the
      // Phase line is never flipped to done.
      const run = await fsp.readFile(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
      expect(run).toMatch(/^Paused: yes$/m);
      expect(run).toMatch(/^Phase: blocked$/m);
    });

    it('sandbox: Phase blocked + needs_breakdown AND an executable ready row → still blocks the executor, and names the planning rows', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'blocked', Next: '-' });
      await writeIndexMd([
        '|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|',
        '|TASK-002|b|P1|M|needs_breakdown|-|-|tasks/TASK-002.md|',
      ]);

      const result = await evaluateOwnedCursor({ projectRoot: sandbox });

      // TASK-001 (no task file → deps fail closed) is real executor work: the run stays open.
      expect(result.kind).toBe('block');
      expect(result.reason).toContain('TASK-001=ready');
      // The executable-rows list must name ONLY the executor row: TASK-002 travels in the
      // planning note instead ("needs_breakdown row(s) (TASK-002=needs_breakdown) are NOT
      // executor-executable"), never inside "still executable (...)".
      expect(result.reason).toMatch(/still executable \(TASK-001=ready\)/);
      expect(result.reason).not.toMatch(/still executable \([^)]*TASK-002/);
      expect(result.reason).toContain('TASK-002=needs_breakdown');
      expect(result.reason).toContain('/ukit:handoff-create resume-gates (validator + plan review)');
    });

    it('sandbox: Phase in_progress + ONLY needs_breakdown rows → block names the planner action instead of the executor Next step', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1' });
      await writeIndexMd(['|TASK-001|a|P1|M|needs_breakdown|-|-|tasks/TASK-001.md|']);

      const result = await evaluateOwnedCursor({ projectRoot: sandbox });

      expect(result.kind).toBe('block');
      expect(result.reason).toContain('TASK-001=needs_breakdown');
      expect(result.reason).toContain('/ukit:handoff-create resume-gates (validator + plan review)');
      // The generic executor CONTINUE text must not order work the executor refuses.
      expect(result.reason).not.toContain('`Next:` step exactly');
    });
  });

  // ─── FS-05: loop-liveness releases persist the unfinished-run marker ───────
  // When the gate releases a stop after maxStalledBlocks / maxAttemptsPerFailure
  // while work is still open, the session may end as if the run were complete.
  // The release must persist a durable "unfinished" marker the later resume path
  // honours (the existing `Paused: yes` RUN.md contract), and Phase is never set
  // to done.
  describe('loop-liveness releases persist the unfinished-run marker (FS-05)', () => {
    it('stalled-cursor cap release marks RUN.md `Paused: yes` (Phase untouched) and says the run is unfinished', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
      await writeConfig({ stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });

      expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('block');
      expect((await evaluateOwnedCursor({ projectRoot: sandbox })).kind).toBe('block');
      const third = await evaluateOwnedCursor({ projectRoot: sandbox });
      expect(third.kind).toBe('advisory');
      expect(third.systemMessage).toContain('unfinished');
      const run = await fsp.readFile(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
      expect(run).toMatch(/^Paused: yes$/m);
      expect(run).toMatch(/^Phase: I3$/m); // never `Phase: done`
    });

    it('maxAttemptsPerFailure release marks RUN.md `Paused: yes` too', async () => {
      const { evaluateHandoffCursor } = await importCoordinator();
      await writeRunMd({ Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
      await writeIndexMd(['|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|']);
      const opts = { projectRoot: sandbox, completionKind: 'block' };

      expect((await evaluateOwnedCursor(opts)).kind).toBe('block'); // failingCount 1
      const second = await evaluateOwnedCursor(opts); // failingCount 2 >= cap 2 → release
      expect(second.kind).toBe('advisory');
      expect(second.systemMessage).toContain('TASK-001');
      expect(second.systemMessage).toContain('unfinished');
      const run = await fsp.readFile(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
      expect(run).toMatch(/^Paused: yes$/m);
    });
  });
});

// ─── FS-04 unit seam: classification + goal derivation ──────────────────────

describe('needs_breakdown is needs-planning, not dispatchable (FS-04)', () => {
  it('classifyTaskStatus gives needs_breakdown its own needs-planning class', async () => {
    const { classifyTaskStatus } = await importCoordinator();
    expect(classifyTaskStatus('needs_breakdown', 'TASK-002')).toBe('needs-planning');
    // Sibling review-loop statuses stay dispatchable: their actor is the executor
    // (fix pass) or the executor's own report — the contract names only
    // needs_breakdown as planner-gated.
    expect(classifyTaskStatus('changes_requested', 'TASK-002')).toBe('dispatchable');
    expect(classifyTaskStatus('needs_executor_report', 'TASK-002')).toBe('dispatchable');
    expect(classifyTaskStatus('ready', 'TASK-002')).toBe('dispatchable');
  });

  it('deriveGoalStatus: only-needs_breakdown pending rows are BLOCKED, never COMPLETED or next-cycle', async () => {
    const { deriveGoalStatus } = await importCoordinator();
    const goal = deriveGoalStatus({
      runCursor: { phase: 'blocked' },
      tasks: [
        { id: 'TASK-001', status: 'needs_breakdown' },
        { id: 'TASK-002', status: 'needs_breakdown' },
      ],
    });
    expect(goal.status).toBe('BLOCKED'); // run open, nothing executor-executable
    expect(goal.nextCycle).toBe(false);
    expect(goal.reasons.join(' ')).toContain('TASK-001');
    // The reason must name the planning action, not an executor order.
    expect(goal.reasons.join(' ')).toContain('/ukit:handoff-create resume-gates');
  });
});

// ─── FS-06: module entry point ──────────────────────────────────────────────
// Importing stop-coordinator.mjs (omp bridge, tests) must never run main():
// with sibling runtime files missing, an import-time main() would emit a
// fail-closed block JSON on stdout of an unrelated process. The inverse also
// holds: a DIRECT run — including through a renamed symlink — must run main()
// so the fail-closed blocker can never degrade to a silent release.

describe('stop-coordinator.mjs entry point (FS-06)', () => {
  let sandbox;
  let runtimeDir;

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-entry-'));
    runtimeDir = path.join(sandbox, '.claude', 'ukit', 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    // Only the STATIC import graph: async-lock.mjs + handoff-task-scope.mjs.
    // Everything else (execution-ledger, task-watchdog, …) is deliberately
    // absent — the fail-closed path under test.
    for (const name of ['stop-coordinator.mjs', 'async-lock.mjs', 'handoff-task-scope.mjs']) {
      fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(runtimeDir, name));
    }
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  function nodeRun(args, input = '') {
    return spawnSync(process.execPath, args, {
      cwd: sandbox,
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
      input,
      encoding: 'utf8',
      timeout: 20_000,
    });
  }

  it('import prints nothing and exits 0, even with sibling runtime files missing', () => {
    const modulePath = path.join(runtimeDir, 'stop-coordinator.mjs');
    const result = nodeRun([
      '-e',
      `await import(${JSON.stringify(modulePath)}); process.stdout.write('IMPORT_RAN');`,
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('IMPORT_RAN'); // no decision JSON, no fail-closed block
  });

  it('direct node run with missing siblings emits the fail-closed block', () => {
    const result = nodeRun([path.join(runtimeDir, 'stop-coordinator.mjs'), '--evaluate-stop']);
    expect(result.status).toBe(0);
    const line = String(result.stdout).split('\n').map((s) => s.trim()).find(Boolean);
    expect(line).toBeTruthy();
    const decision = JSON.parse(line);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('fail-closed');
  });

  it('direct run through a renamed SYMLINK still emits the fail-closed block (never a silent release)', () => {
    const linkPath = path.join(sandbox, 'stop-gate-link.mjs');
    fs.symlinkSync(path.join(runtimeDir, 'stop-coordinator.mjs'), linkPath);
    const result = nodeRun([linkPath, '--evaluate-stop']);
    expect(result.status).toBe(0);
    const line = String(result.stdout).split('\n').map((s) => s.trim()).find(Boolean);
    expect(line).toBeTruthy();
    const decision = JSON.parse(line);
    expect(decision.decision).toBe('block');
    expect(decision.policyOwner).toBe('fail-closed');
  });
});
