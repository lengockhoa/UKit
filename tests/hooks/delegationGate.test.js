import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runHook, scanBashMutations, isSourceTarget } from '../../template_project/.claude/hooks/delegation-gate.mjs';
import {
  recordExecutionReceipt,
  readExecutionLedger,
  evaluateCompletion,
  evaluateFeatureAcceptance,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as playbook from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

// P0 — host-native delegation enforcement. The Tier 3 main must not implement a delegated
// feature-implementation task inline. Claude Code stamps `agent_id` on every subagent tool payload;
// that, not model text, separates main from worker. Block-level tests drive the real gate module and
// the real ledger; the end-to-end block drives the real skill-router + hook-chain-runner.

describe('existing-only worktree dispatch policy', () => {
  it.each(['claude-code', 'omp', 'codex'])('enforces a runner-owned restrictive policy without a planning cursor on %s', async (harness) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-runner-policy-'));
    try {
      const invoke = (tool_name, tool_input) => runHook({ projectRoot: dir, env: { UKIT_HARNESS: harness, UKIT_WORKTREE_POLICY: 'existing-only' }, payload: { tool_name, tool_input } });
      expect((await invoke('Agent', { isolation: 'remote' })).code).toBe(2);
      expect((await invoke('Task', { tasks: [{ isolation: 'worktree' }] })).code).toBe(2);
      expect((await invoke('Bash', { command: 'git worktree add /tmp/forbidden' })).code).toBe(2);
      expect((await invoke('Agent', { subagent_type: 'Explore' })).code).toBe(0);
      expect(fs.existsSync(path.join(dir, 'docs/AI_HANDOFF/RUN.md'))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['claude-code', 'omp', 'codex'])('refuses direct allocation on %s even with task exceptions', async (harness) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-allocation-gate-'));
    try {
      fs.mkdirSync(path.join(dir, 'docs/AI_HANDOFF'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), 'Worktree-Policy: existing-only\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025\n');
      for (const command of ['git worktree add -b handoff/task-003 .worktrees/task-003 main', 'git -C /tmp/p worktree add /tmp/x', 'git worktree remove .worktrees/task-001']) {
        const result = await runHook({ projectRoot: dir, env: { UKIT_HARNESS: harness }, payload: { tool_name: 'Bash', tool_input: { command } } });
        expect(result.code, command).toBe(2);
      }
      expect((await runHook({ projectRoot: dir, payload: { tool_name: 'Agent', tool_input: { isolation: 'worktree', prompt: 'TASK-003' } } })).code).toBe(2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it('refuses all dispatches when the run policy is unreadable', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-unreadable-policy-'));
    try {
      fs.mkdirSync(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), { recursive: true });
      const result = await runHook({ projectRoot: dir, payload: { tool_name: 'Agent', tool_input: { subagent_type: 'Explore' } } });
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('refusing all Agent/Task dispatches');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('honors an existing-only policy with a trailing owner comment', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-comment-policy-'));
    try {
      fs.mkdirSync(path.join(dir, 'docs/AI_HANDOFF'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), 'Worktree-Policy: existing-only # owner restriction\n');
      const result = await runHook({ projectRoot: dir, payload: { tool_name: 'Task', tool_input: { isolation: 'worktree' } } });
      expect(result.code).toBe(2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it.each(['claude-code', 'omp', 'codex'])('refuses isolation before dispatch on %s, including read-only investigators', async (harness) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-isolation-policy-'));
    try {
      fs.mkdirSync(path.join(dir, 'docs/AI_HANDOFF'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), 'Phase: blocked\nWorktree-Policy: existing-only\n');
      const invoke = (input) => runHook({ projectRoot: dir, env: { UKIT_HARNESS: harness }, payload: { tool_name: 'Agent', tool_input: input } });
      expect((await invoke({ subagent_type: 'Explore', isolation: 'worktree' })).code).toBe(2);
      expect((await invoke({ tasks: [{ agent: 'investigator', isolation: 'worktree' }] })).code).toBe(2);
      expect((await invoke({ subagent_type: 'Explore' })).code).toBe(0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TASK = 'task-gate-A';
const SESSION = 'sess-gate';
const PROMPT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'pilot-ellipsize-feature-prompt.txt'), 'utf8');

let root;
let useId = 0;

const routeState = (over = {}) => ({
  sessionId: SESSION,
  taskInstanceId: TASK,
  requestKey: 'req-gate',
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build',
    taskType: 'non-trivial',
    playbookId: 'feature-implementation',
    playbookReason: 'task-type-match',
    tierLane: { mainTier: 'smart', executorTier: 'code', delegationRequired: true },
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    ...(over.routeSummary || {}),
  },
  ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'routeSummary')),
});

const seed = (over) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(routeState(over)));
};
const write = (rel, text = 'export const x = 1;\n') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

const gate = (toolName, toolInput, { agentId, env = {} } = {}) => runHook({
  payload: {
    hook_event_name: 'PreToolUse', tool_name: toolName, session_id: SESSION, cwd: root,
    tool_use_id: `pre-${++useId}`, tool_input: toolInput,
    ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
  },
  projectRoot: root,
  env: { CLAUDE_PROJECT_DIR: root, UKIT_HOOK_CHAIN_RUNNER: '1', ...env },
  deadlineMs: 8000,
});
const decision = (out) => (out.stdout ? JSON.parse(out.stdout).hookSpecificOutput : null);

const record = (toolName, toolInput, { output = { output: 'ok' }, agentId, harness = 'claude-code' } = {}) => recordExecutionReceipt({
  projectRoot: root,
  payload: {
    hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: `tu-${++useId}`,
    tool_input: toolInput, tool_response: output,
    ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
  },
  harness,
});
const workerEdit = (agentId, rel) => { write(rel); return record('Edit', { file_path: rel }, { agentId }); };
const handback = (agentId) => record('Agent', {
  subagent_type: 'feature-implementer', description: 'implement', prompt: `[ukit-task ${TASK}] [ukit-steps implement,verify] implement`,
}, { output: { agentId, content: [{ type: 'text', text: 'Implemented.' }], totalDurationMs: 900, totalToolUseCount: 3 } });
const ledger = () => readExecutionLedger(root, { session_id: SESSION });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-gate-'));
  seed();
  write('src/text.js');
  write('test/text.test.js', "import test from 'node:test';\n");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('delegation gate — main thread (scenarios 1, 2, 5)', () => {
  it('S1: a Tier 3 main Write/Edit/MultiEdit/NotebookEdit of source or test is refused with a corrective Tier 2 instruction', async () => {
    for (const [tool, input] of [
      ['Write', { file_path: path.join(root, 'src', 'new.js'), content: 'x' }],
      ['Edit', { file_path: 'src/text.js', old_string: 'a', new_string: 'b' }],
    ]) {
      const out = await gate(tool, input);
      expect(out.code, tool).toBe(2);
      const d = decision(out);
      expect(d).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' });
      expect(d.permissionDecisionReason).toMatch(/Agent tool.*feature-implementer/);
      expect(d.permissionDecisionReason).toContain(`[ukit-task ${TASK}]`);
      expect(d.permissionDecisionReason).toMatch(/bare test runner.*no pipe, tail, grep or compound command/);
    }
    const l = await ledger();
    expect(l.delegationViolations.count).toBe(2); // bounded, counted per refused attempt
    // The limit-th refusal is the explicit BLOCKED one (MultiEdit goes through the same gate).
    const last = decision(await gate('MultiEdit', { file_path: path.join(root, 'test', 'text.test.js'), edits: [] }));
    expect(last.permissionDecisionReason).toMatch(/BLOCKED.*"test\/text\.test\.js"/);
  });

  it('S1: outside a chain (direct host) the refusal is exit 0 + deny JSON, never `ask`', async () => {
    const out = await gate('Write', { file_path: 'src/new.js', content: 'x' }, { env: { UKIT_HOOK_CHAIN_RUNNER: '' } });
    expect(out.code).toBe(0);
    expect(decision(out).permissionDecision).toBe('deny');
  });

  it('S2: a main Bash heredoc / redirect / tee / sed -i / script write of source is refused', async () => {
    const heredoc = await gate('Bash', { command: "cat > src/text.js <<'EOF'\nexport const a = 1;\nEOF" });
    expect(heredoc.code).toBe(2);
    expect(decision(heredoc).permissionDecision).toBe('deny');
    for (const command of [
      "cat <<'EOF' >> src/text.js\nmore\nEOF",
      'echo "export const b = 2;" > src/index.js',
      'printf x | tee src/index.js',
      "sed -i '' 's/a/b/' src/text.js",
      "node -e \"require('fs').writeFileSync('src/index.js','x')\"",
      "python3 - <<'PY'\nopen('src/index.py','w').write('x')\nPY",
      'cp /tmp/staged.js src/index.js',
      'bash -c "echo x > src/index.js"',
    ]) {
      expect(scanBashMutations(command, { projectRoot: root, cwd: root }).length, command).toBeGreaterThan(0);
    }
  });

  it('S5: repeated invalid main writes end in an explicit BLOCKED, never a loop and never an allow', async () => {
    const reasons = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const out = await gate('Write', { file_path: 'src/new.js', content: 'x' });
      expect(out.code, `attempt ${attempt}`).toBe(2); // no deny-once-allow-second bypass
      reasons.push(decision(out).permissionDecisionReason);
    }
    expect(reasons[0]).toMatch(/attempt 1 of 3/);
    expect(reasons[1]).toMatch(/attempt 2 of 3/);
    expect(reasons[2]).toMatch(/BLOCKED/);
    expect(reasons[5]).toMatch(/BLOCKED/);
    const l = await ledger();
    expect(l.delegationViolations).toMatchObject({ count: 3, blocked: true }); // counting stops at the limit
    expect(l.blocker).toMatchObject({ kind: 'delegation-required', visible: true });
    // The Stop gate ends the run as blocked instead of continuing it.
    const done = evaluateCompletion({ state: routeState(), ledger: l, cwd: root });
    expect(done).toMatchObject({ continue: false, complete: false, outcome: 'blocked' });
    expect(done.reason).toMatch(/delegation-required-not-performed/);
    // Acceptance never reports PASS for a blocked delegation.
    const acceptance = evaluateFeatureAcceptance({ state: routeState(), ledger: l, cwd: root });
    expect(acceptance.verdict).toBe('NOT_PASS');
    expect(acceptance.reasons).toContain('delegation-violation-blocked');
  });

  it('the blocker is sticky: later edits and a worker dispatch do not clear it', async () => {
    for (let i = 0; i < 3; i += 1) await gate('Write', { file_path: 'src/new.js', content: 'x' });
    await workerEdit('agent-w1', 'src/export.js');
    await handback('agent-w1');
    const l = await ledger();
    expect(l.blocker).toMatchObject({ kind: 'delegation-required' });
  });
});

describe('delegation gate — workers and legitimate operations (scenarios 3, 4, 12)', () => {
  it('S3: a native Tier 2 worker (host agent_id) edits source freely; the orchestrator may integrate after its handback', async () => {
    expect((await gate('Write', { file_path: 'src/export.js', content: 'x' }, { agentId: 'agent-w1' })).code).toBe(0);
    expect((await gate('Edit', { file_path: 'test/export.test.js', old_string: 'a', new_string: 'b' }, { agentId: 'agent-w1' })).code).toBe(0);
    expect((await ledger())?.delegationViolations).toBeUndefined();
    // Claim-only handback (no attributed worker write) is no delegation path.
    await handback('agent-w0');
    expect((await gate('Write', { file_path: 'src/x.js', content: 'x' })).code).toBe(2);
    // Evidenced worker work + handback is.
    await workerEdit('agent-w1', 'src/export.js');
    await handback('agent-w1');
    expect((await gate('Edit', { file_path: 'src/export.js', old_string: 'x', new_string: 'y' })).code).toBe(0);
  });

  it('S3: a worker Bash heredoc/redirect write is refused and steered to Edit/Write; worker tests and reads pass', async () => {
    const out = await gate('Bash', { command: "cat > src/export.js <<'EOF'\nx\nEOF" }, { agentId: 'agent-w1' });
    expect(out.code).toBe(2);
    expect(decision(out).permissionDecisionReason).toMatch(/Edit or Write tool/);
    expect((await gate('Bash', { command: 'yarn test' }, { agentId: 'agent-w1' })).code).toBe(0);
    expect((await gate('Bash', { command: 'cat src/text.js' }, { agentId: 'agent-w1' })).code).toBe(0);
    expect((await ledger())?.delegationViolations).toBeUndefined(); // worker steering is not a main violation
  });

  it('S4: reads, test runs, docs/bookkeeping/scratch writes and unrelated ops pass', async () => {
    for (const command of [
      'yarn test', 'npm test', 'npm test 2>&1 | tail -5', 'node --test test/*.test.js', 'cat src/text.js', 'grep -rn "a" src',
      'git status --short', 'git diff', 'ls -la > /dev/null', 'echo hi > /tmp/scratch.txt', 'echo note >> docs/WORKLOG.md',
      "cat > docs/notes.md <<'EOF'\nnotes\nEOF", 'echo x > README.md', 'node -e "console.log(1)"', 'mkdir -p src/lib', 'echo $HOME > "$OUT"',
      "node -e \"process.stdout.write('x')\"", 'echo a > .ukit/storage/note.json', 'git commit -m "feat: x"',
    ]) {
      expect((await gate('Bash', { command })).code, command).toBe(0);
    }
    for (const file of ['docs/WORKLOG.md', 'README.md', '.claude/ukit/skill-router-state.json', '/tmp/elsewhere/a.js', 'node_modules/x/index.js']) {
      expect((await gate('Write', { file_path: file, content: 'x' })).code, file).toBe(0);
    }
    expect((await gate('Read', { file_path: 'src/text.js' })).code).toBe(0);
    expect((await ledger())?.delegationViolations).toBeUndefined();
  });

  it('S12: only a delegated feature-implementation run is gated (READ_ONLY, other playbooks, Tier 2 main, host overrides)', async () => {
    const src = { file_path: 'src/new.js', content: 'x' };
    seed({ routeSummary: { playbookId: null, tierLane: undefined } });
    expect((await gate('Write', src)).code).toBe(0);
    seed({ routeSummary: { playbookId: 'bug-fix', tierLane: { mainTier: 'smart', delegationRequired: true } } });
    expect((await gate('Write', src)).code).toBe(0);
    seed({ routeSummary: { tierLane: { mainTier: 'code' } } });
    expect((await gate('Write', src)).code).toBe(0); // Tier 2 main implements itself
    seed();
    expect((await gate('Write', src, { env: { UKIT_HARNESS: 'omp' } })).code).toBe(0); // identity unverifiable there
    expect((await gate('Write', src, { env: { UKIT_HARNESS: 'codex' } })).code).toBe(0);
    expect((await gate('Write', src, { env: { UKIT_DELEGATION_GATE: 'off' } })).code).toBe(0); // user override
    write('.ukit/storage/config.json', JSON.stringify({ orchestration: { delegationGate: false } }));
    expect((await gate('Write', src)).code).toBe(0);
    fs.rmSync(path.join(root, '.ukit'), { recursive: true });
    expect((await gate('Write', src)).code).toBe(2); // sanity: gated again once the override is gone
  });

  it('fails open on garbage input (an advisory gate never wedges the session)', async () => {
    expect((await runHook({ payload: null, env: {} })).code).toBe(0);
    expect((await runHook(undefined)).code).toBe(0);
    seed();
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), '{not json');
    expect((await gate('Write', { file_path: 'src/new.js', content: 'x' })).code).toBe(0);
  });
});

describe('delegation gate — task scoping (scenario 7) and evidence integrity (8, 11, P0-C/D)', () => {
  it('S7: a new task starts from zero — old violations, blocker and worker evidence do not transfer', async () => {
    for (let i = 0; i < 3; i += 1) await gate('Write', { file_path: 'src/new.js', content: 'x' });
    expect((await ledger()).blocker).toBeTruthy();
    seed({ taskInstanceId: 'task-gate-B', requestKey: 'req-gate-B' });
    const out = await gate('Write', { file_path: 'src/new.js', content: 'x' });
    const d = decision(out);
    expect(d.permissionDecisionReason).toMatch(/attempt 1 of 3/); // counter did not carry over
    const l = await ledger();
    expect(l.taskInstanceId).toBe('task-gate-B');
    expect(l.delegationViolations.count).toBe(1);
    expect(l.blocker ?? null).toBeNull();
    // The old task's evidenced worker does not unlock the new task either.
    seed();
    await workerEdit('agent-old', 'src/export.js');
    await handback('agent-old');
    seed({ taskInstanceId: 'task-gate-C', requestKey: 'req-gate-C' });
    expect((await gate('Write', { file_path: 'src/new.js', content: 'x' })).code).toBe(2);
  });

  it('S11/foreign: a receipt marked for another task is rejected and never unlocks the gate', async () => {
    await workerEdit('agent-w1', 'src/export.js');
    const rejected = await record('Agent', {
      subagent_type: 'feature-implementer', prompt: '[ukit-task task-other] implement',
    }, { output: { agentId: 'agent-w1', content: [{ type: 'text', text: 'done' }] } });
    expect(rejected.rejected).toBe(true);
    expect((await gate('Write', { file_path: 'src/new.js', content: 'x' })).code).toBe(2);
  });

  it('P0-C: a worker whose only change is a Bash heredoc/redirect delta is not evidenced → NOT_PASS', async () => {
    let run = playbook.foldPlaybookRun(null, { kind: 'write', success: true, file: 'bash-workspace:abc123', agentId: 'agent-w1' }, { seq: 1 });
    run = playbook.foldPlaybookRun(run, {
      kind: 'handback', success: true,
      handback: playbook.buildHandbackRecord({
        toolInput: { subagent_type: 'feature-implementer', prompt: `[ukit-task ${TASK}] implement` },
        toolResponse: { agentId: 'agent-w1', content: [{ type: 'text', text: 'All tests pass.' }] }, projectRoot: root,
      }),
    }, { seq: 2 });
    const workers = playbook.assessWorkers(run);
    expect(workers.workers[0].state).toBe('bash-unattributed');
    expect(workers.evidenced).toBe(false);
    const verdict = playbook.evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, cwd: root, delegationRequired: true });
    expect(verdict.verdict).toBe('NOT_PASS');
    expect(verdict.reasons).toContain('worker-bash-write-unattributed');
  });

  it('P0-C: a pipe-wrapped test command is never integration verification; the bare runner exit status is', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await handback('agent-w1');
    await record('Bash', { command: 'yarn vitest run tests/a | tail -5' }, { output: { output: 'pass', exitCode: 0 } });
    let acceptance = evaluateFeatureAcceptance({ state: routeState(), ledger: await ledger(), cwd: root });
    expect(acceptance.facts.integration.status).not.toBe('verified');
    await record('Bash', { command: 'yarn vitest run tests/a' }, { output: { output: 'pass', exitCode: 0 } });
    acceptance = evaluateFeatureAcceptance({ state: routeState(), ledger: await ledger(), cwd: root });
    expect(acceptance.facts.integration.status).toBe('verified');
  });
});

describe('isSourceTarget', () => {
  it('protects project source/test only', () => {
    const ctx = { projectRoot: '/proj', cwd: '/proj' };
    for (const p of ['src/a.js', './test/a.test.js', '/proj/lib/x.ts', 'package.json']) expect(isSourceTarget(p, ctx), p).toBe(true);
    for (const p of ['docs/a.md', 'README.md', '.claude/x.json', '.git/HEAD', 'node_modules/a.js', '/tmp/a.js', '../other/a.js', '/dev/null', '$OUT', '~/a.js', 'dist/a.js', '']) expect(isSourceTarget(p, ctx), p).toBe(false);
  });
});

describe('delegation gate — real skill-router + hook-chain-runner end to end (scenarios 1, 2, 6, 12)', () => {
  let dir;
  const made = [];
  afterEach(() => { while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true }); });

  function project(model) {
    dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-gate-e2e-'));
    made.push(dir);
    fs.cpSync(path.join(ROOT, 'template_project', '.claude'), path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ model }));
    fs.cpSync(path.join(ROOT, 'template_user', 'playbooks'), path.join(dir, '.ukit', 'playbooks'), { recursive: true });
    const stage = { stage: 'default' };
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'text.js'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node --test' } }));
    return dir;
  }
  const env = (extra = {}) => ({ ...process.env, CLAUDE_PROJECT_DIR: dir, ANTHROPIC_MODEL: '', UKIT_HARNESS: '', ...extra });
  const submit = (prompt) => spawnSync('bash', [path.join(dir, '.claude', 'hooks', 'skill-router.sh')], {
    input: JSON.stringify({ session_id: 'e2e-gate', cwd: dir, hook_event_name: 'UserPromptSubmit', prompt }), encoding: 'utf8', timeout: 60000, env: env(),
  });
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
  // The settings.json chains, taken from the shipped template so the wiring itself is under test.
  const chain = (matcher, event) => {
    const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'));
    const entry = settings.hooks.PreToolUse.find((e) => e.matcher === matcher);
    const command = entry.hooks[0].command.replace(/\$CLAUDE_PROJECT_DIR/g, dir);
    return spawnSync('bash', ['-c', command], {
      input: JSON.stringify({ session_id: 'e2e-gate', cwd: dir, hook_event_name: 'PreToolUse', ...event }), encoding: 'utf8', timeout: 90000, env: env(),
    });
  };

  it('Opus main: Edit|Write and Bash chains refuse inline source writes; MultiEdit chain too; docs and reads pass', () => {
    project('opus');
    expect(submit(PROMPT).stdout).toMatch(/Delegation gate:/);
    const first = state();
    const edit = chain('Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'text.js'), content: 'export const a = 2;\n' } });
    expect(edit.status, edit.stdout + edit.stderr).toBe(0); // --emit-verdict: the host reads the deny JSON
    expect(edit.stdout).toContain('"permissionDecision":"deny"');
    expect(edit.stdout).toContain('delegation gate');
    const bash = chain('Bash', { tool_name: 'Bash', tool_input: { command: "cat > src/text.js <<'EOF'\nexport const a = 3;\nEOF" } });
    expect(bash.status).toBe(0);
    expect(bash.stdout).toContain('"permissionDecision":"deny"');
    expect(fs.readFileSync(path.join(dir, 'src', 'text.js'), 'utf8')).toBe('export const a = 1;\n');
    // S6: the router re-ran inside the Edit chain and the obligation survived it.
    expect(state().taskInstanceId).toBe(first.taskInstanceId);
    expect(state().routeSummary.tierLane.delegationRequired).toBe(true);
    const multi = chain('MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'MultiEdit', tool_input: { file_path: path.join(dir, 'src', 'text.js'), edits: [] } });
    expect(multi.stdout).toContain('permissionDecision":"deny');
    // Unrelated operations are not blocked (S12).
    const docs = chain('Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'docs', 'WORKLOG.md'), content: '# w\n' } });
    expect(docs.stdout).not.toContain('permissionDecision":"deny');
    const test = chain('Bash', { tool_name: 'Bash', tool_input: { command: 'yarn test' } });
    expect(test.stdout).not.toContain('delegation gate');
    // A worker (host agent_id) writes through the very same chain.
    const worker = chain('Edit|Write', {
      tool_name: 'Write', agent_id: 'agent-native-1', agent_type: 'feature-implementer',
      tool_input: { file_path: path.join(dir, 'src', 'text.js'), content: 'export const a = 4;\n' },
    });
    expect(worker.stdout).not.toContain('permissionDecision":"deny');
  });

  it('Sonnet main and a read-only prompt are never gated', () => {
    project('sonnet');
    submit(PROMPT);
    const write = chain('Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'text.js'), content: 'x' } });
    expect(write.stdout).not.toContain('permissionDecision":"deny');
    project('opus');
    submit('Explain how src/text.js works. Do not change anything.');
    const readOnly = chain('Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'text.js'), content: 'x' } });
    expect(readOnly.stdout).not.toContain('delegation gate');
  });
});
