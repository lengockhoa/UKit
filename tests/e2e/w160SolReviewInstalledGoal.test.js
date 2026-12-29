// @test-size medium
// V5-02 #243: an equivalent scoped /ukit:sol-review task in a disposable INSTALLED consumer, with Goal activation recorded.
// Install path: installGolden() = one real `ukit install --tools=claude` of this checkout into a throwaway project with an
// isolated HOME (the npm-pack harness would add a tarball build + dependency install for the same installed-hook surface;
// `ukit install` copies the identical template assets, so the cheaper real-install path is used).
// The reviewer host is a FAKE codex on PATH (version/help/login/exec stubs): no model ran, no verdict here comes from a model.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disposeGolden, hookCommand, installGolden, runInstalledHook } from './journeys/_harness.js';

const GOAL = 'Add a CSV export to src/report.js';
const FAKE_CODEX = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') { console.log('OK'); process.exit(0); }
process.exit(1);
`;

let sb;
let run;
const readEvents = () => {
  const dir = path.join(sb.project, '.ukit', 'storage', 'mission');
  const m = fs.readdirSync(dir).find((n) => n.startsWith('M-'));
  return fs.readFileSync(path.join(dir, m, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
};

beforeAll(() => {
  sb = installGolden('claude');
  const bin = path.join(sb.project, 'fakebin');
  const codexHome = path.join(sb.base, 'codexhome');
  fs.mkdirSync(bin); fs.mkdirSync(codexHome);
  fs.writeFileSync(path.join(bin, 'codex'), FAKE_CODEX, { mode: 0o755 });
  fs.writeFileSync(path.join(codexHome, 'config.toml'), '[models.unic-sol]\nx = 1\n');
  fs.writeFileSync(path.join(sb.project, '.gitignore'), 'fakebin/\n.ukit/\n.claude/\n.omp\n.codex/\n.agents/\nCLAUDE.md\nAGENTS.md\n');
  fs.writeFileSync(path.join(sb.project, 'a.txt'), 'x\n');
  for (const a of [['init', '-q'], ['add', '.'], ['-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i']]) spawnSync('git', a, { cwd: sb.project });
  sb.env.PATH = `${bin}${path.delimiter}${sb.env.PATH}`;
  sb.env.CODEX_HOME = codexHome;

  const expansion = runInstalledHook(sb, 'UserPromptExpansion', '^(ukit:)?sol-review$', { expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: GOAL });
  const submit = runInstalledHook(sb, 'UserPromptSubmit', null, { prompt: `/ukit:sol-review ${GOAL}` });
  // The host fires every matching PreToolUse entry: the `.*` stop gate, then the Agent/Task chain.
  const anyTool = runInstalledHook(sb, 'PreToolUse', '.*', { tool_name: 'Agent', tool_use_id: 'd1', tool_input: { description: 'd1', prompt: 'edit src/report.js' } });
  const agent = runInstalledHook(sb, 'PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: 'd1', tool_input: { description: 'd1', prompt: 'edit src/report.js' } });
  run = { expansion, submit, anyTool, agent };
}, 240_000);
afterAll(() => disposeGolden(sb));

const solState = () => JSON.parse(fs.readFileSync(path.join(sb.project, '.ukit/storage/sol-review/e2e-session.json'), 'utf8'));

describe('V5-02 #243 scoped sol-review in a disposable installed consumer', { timeout: 60_000 }, () => {
  it('runs the hooks registered in the consumer settings.json from the consumer copies, not the repo template', () => {
    for (const [event, matcher] of [['UserPromptExpansion', '^(ukit:)?sol-review$'], ['UserPromptSubmit', null], ['PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task']]) {
      const cmd = hookCommand(sb, event, matcher);
      expect(cmd).toContain('${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs');
      expect(cmd).not.toContain(path.resolve(import.meta.dirname, '../..'));
    }
    const runner = path.join(sb.project, '.claude/ukit/runtime/hook-chain-runner.mjs');
    const gate = path.join(sb.project, '.claude/hooks/sol-review-gate.mjs');
    for (const f of [runner, gate]) {
      expect(fs.lstatSync(f).isSymbolicLink()).toBe(false);
      expect(fs.realpathSync(f).startsWith(fs.realpathSync(sb.project))).toBe(true);
    }
    expect(fs.realpathSync(sb.project).startsWith(fs.realpathSync(sb.base))).toBe(true);
  });

  it('admits the scoped command through the installed expansion hook and writes the consumer-local task', () => {
    expect(run.expansion.status).toBe(0);
    expect(run.expansion.stdout).toMatch(/ukit sol-review ACTIVE/);
    const st = solState();
    const task = st.tasks[st.activeTaskId];
    expect(task.goal).toBe(GOAL);
    expect(task.goals).toEqual([{ text: GOAL, source: 'sol-review' }]);
    expect(task).toMatchObject({ cancelled: false, final: null });
    expect(fs.realpathSync(st.worktree)).toBe(fs.realpathSync(sb.project));
  });

  it('records the prompt, requirement, one goal.activate and the dispatch in order', () => {
    expect(run.submit.status).toBe(0);
    expect(run.agent.status).toBe(0);
    expect(run.agent.json?.hookSpecificOutput?.permissionDecision).not.toBe('deny');
    const ev = readEvents();
    const order = ev.map((e) => e.kind).filter((k) => ['prompt', 'req.add', 'goal.activate', 'dispatch'].includes(k));
    expect(order).toEqual(['prompt', 'req.add', 'goal.activate', 'dispatch']);
    expect(ev.find((e) => e.kind === 'req.add').data.req.text).toBe(`/ukit:sol-review ${GOAL}`);
  });

  it('binds exactly one goal.activate to the mission/session and the dispatch of this task', () => {
    const ev = readEvents();
    const acts = ev.filter((e) => e.kind === 'goal.activate');
    expect(acts).toHaveLength(1);
    const act = acts[0];
    const dispatches = ev.filter((e) => e.kind === 'dispatch');
    expect(dispatches).toHaveLength(1);
    expect(act.data.goalId).toBeTruthy();
    expect(dispatches[0].data).toMatchObject({ toolUseId: 'd1', host: 'claude' });
    expect(dispatches[0].data.goalId).toBe(act.data.goalId);
    expect(act.data.engine).toBe('claude');
    expect(act.sessionKey).toBe(dispatches[0].sessionKey);
    const prompt = ev.find((e) => e.kind === 'prompt');
    expect(act.data.promptId).toBe(prompt.data?.promptId ?? prompt.promptId ?? act.data.promptId);
    expect(act.ts).toBeGreaterThanOrEqual(prompt.ts);
  });

  it('records the honest goal support: ukit-continuation with an unknown native goal state (claude, no native goal set)', () => {
    const act = readEvents().find((e) => e.kind === 'goal.activate');
    expect(act.data.support).toMatchObject({ host: 'claude', mode: 'ukit-continuation', operation: 'dispatchStart' });
    expect(act.data.support.fallbackReason).toBe('native-state-unknown');
  });

  it('keeps the sol-review task scoped to the goal after dispatch (no reviewer verdict: fake codex only)', () => {
    const st = solState();
    const task = st.tasks[st.activeTaskId];
    expect(task.goal).toBe(GOAL);
    expect(Object.keys(st.tasks)).toHaveLength(1);
    // The fake codex answers `exec` with a bare "OK" and never ran a model, so no review verdict may be recorded.
    expect(task.final).toBe(null);
  });
});
