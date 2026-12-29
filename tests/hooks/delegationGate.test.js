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
  evaluateFeatureAcceptance,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as playbook from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

// UKit v4 contract: the tier/playbook source-edit veto is retired. A delegated feature-implementation
// run steers the orchestrator toward a Tier 2 worker (guidance + honest acceptance reporting) but never
// refuses an edit, counts violations or mints a run-ending blocker. The only refusal left in this hook
// is the explicit run-owned `Worktree-Policy: existing-only` operation boundary.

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


describe('delegation gate — retired source-edit veto (v4)', () => {
  it('a Tier 3 main Write/Edit/MultiEdit/NotebookEdit of source or test in a delegated run passes with no deny output', async () => {
    for (const [tool, input] of [
      ['Write', { file_path: path.join(root, 'src', 'new.js'), content: 'x' }],
      ['Edit', { file_path: 'src/text.js', old_string: 'a', new_string: 'b' }],
      ['MultiEdit', { file_path: path.join(root, 'test', 'text.test.js'), edits: [] }],
      ['NotebookEdit', { notebook_path: 'src/a.ipynb', new_source: 'x' }],
    ]) {
      const out = await gate(tool, input);
      expect(out, tool).toEqual({ code: 0, stdout: '', stderr: '' });
    }
  });

  it('main and worker Bash writes of source pass; repeated attempts never count, block or end the run', async () => {
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      expect((await gate('Write', { file_path: 'src/new.js', content: 'x' })).code, `attempt ${attempt}`).toBe(0);
    }
    expect((await gate('Bash', { command: "cat > src/text.js <<'EOF'\nexport const a = 1;\nEOF" })).code).toBe(0);
    expect((await gate('Bash', { command: "cat > src/export.js <<'EOF'\nx\nEOF" }, { agentId: 'agent-w1' })).code).toBe(0);
    const l = await ledger();
    expect(l?.delegationViolations ?? undefined).toBeUndefined();
    expect(l?.blocker ?? null).toBeNull();
  });

  it('fails open on garbage input', async () => {
    expect((await runHook({ payload: null, env: {} })).code).toBe(0);
    expect((await runHook(undefined)).code).toBe(0);
  });

  it('the scanner still identifies concrete Bash source writes (ledger attribution)', () => {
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
});

describe('delegation acceptance reporting stays honest (no gate involved)', () => {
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

describe('delegation guidance — real skill-router + hook-chain-runner end to end', () => {
  let dir;
  afterEach(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); dir = null; });

  it('Opus main on a delegated feature: the router steers, the Edit|Write chain does not refuse the inline write', () => {
    dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-gate-e2e-'));
    fs.cpSync(path.join(ROOT, 'template_project', '.claude'), path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ model: 'opus' }));
    fs.cpSync(path.join(ROOT, 'template_user', 'playbooks'), path.join(dir, '.ukit', 'playbooks'), { recursive: true });
    const stage = { stage: 'default' };
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'text.js'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node --test' } }));
    const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, ANTHROPIC_MODEL: '', UKIT_HARNESS: '' };
    const routed = spawnSync('bash', [path.join(dir, '.claude', 'hooks', 'skill-router.sh')], {
      input: JSON.stringify({ session_id: 'e2e-gate', cwd: dir, hook_event_name: 'UserPromptSubmit', prompt: PROMPT }), encoding: 'utf8', timeout: 60000, env,
    });
    expect(routed.stdout).not.toMatch(/Delegation gate:|are refused until/);
    const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'));
    const entry = settings.hooks.PreToolUse.find((e) => e.matcher === 'Edit|Write');
    const command = entry.hooks[0].command.replace(/\$\{CLAUDE_PROJECT_DIR\}/g, dir);
    const edit = spawnSync('bash', ['-c', command], {
      input: JSON.stringify({ session_id: 'e2e-gate', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'text.js'), content: 'export const a = 2;\n' } }),
      encoding: 'utf8', timeout: 90000, env,
    });
    expect(edit.status, edit.stdout + edit.stderr).toBe(0);
    expect(edit.stdout).not.toContain('permissionDecision":"deny');
  });
});
