// @test-size medium
// Proves: the project-owner instructions (PROJECT_IMPORTANT.md) reach the agent on every normal entry path -- Claude session,
// Claude subagent, omp session_start (real bridge), Codex (AGENTS.md names the file, which exists) -- and are not
// re-injected on tool/Stop paths. Cases: 1 (single end-to-end journey over one temp project).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const TPL = path.resolve('template_project');
const MARK = 'OWNER-MARKER-7f3a-ship-order';
const HEADER = '<ukit_project_important source="PROJECT_IMPORTANT.md"';
let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

function seedProject() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b25-instr-'));
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  for (const h of ['project-important.sh', 'project-important-subagent.mjs']) fs.copyFileSync(path.join(TPL, '.claude', 'hooks', h), path.join(root, '.claude', 'hooks', h));
  fs.cpSync(path.join(TPL, '.claude', 'ukit', 'runtime'), path.join(root, '.claude', 'ukit', 'runtime'), { recursive: true, filter: (src) => !fs.statSync(src).isDirectory() || src.endsWith('runtime') });
  fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), `Owner rule ${MARK}: always ship.\n`, 'utf8');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# repo rules\n', 'utf8');
  fs.copyFileSync(path.join(TPL, 'AGENTS.md'), path.join(root, 'AGENTS.md'));
}

describe('instructions are read along each affected normal entry path', () => {
  it('Claude session, Claude subagent, omp session_start and Codex AGENTS.md each load the owner instructions, and tool/Stop paths do not re-inject them', async () => {
    seedProject();
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    const runner = path.join(root, '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');

    // Claude session: real SessionStart chain runner over the shipped hook; hook is wired first.
    const settings = JSON.parse(fs.readFileSync(path.join(TPL, '.claude', 'settings.json'), 'utf8'));
    const chain = settings.hooks.SessionStart[0].hooks[0].command;
    expect(chain.indexOf('project-important.sh')).toBeGreaterThan(-1);
    expect(chain.indexOf('project-important.sh')).toBeLessThan(chain.indexOf('auto-prune-bash.sh'));
    const session = spawnSync('node', [runner, '--emit-verdict', '-', `${path.join(root, '.claude', 'hooks', 'project-important.sh')}:8`], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: root }), env, encoding: 'utf8', timeout: 20_000,
    });
    expect(session.status).toBe(0);
    expect(session.stdout).toContain(HEADER);
    expect(session.stdout).toContain(MARK);

    // Claude subagent: SubagentStart step through the chain runner hands the same marker over.
    const sub = spawnSync('node', [runner, '--emit-verdict', '-', `${path.join(root, '.claude', 'hooks', 'project-important-subagent.mjs')}:8`], {
      input: JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'bug-debugger', cwd: root }), env, encoding: 'utf8', timeout: 20_000,
    });
    expect(sub.status).toBe(0);
    const ctx = JSON.parse(sub.stdout).hookSpecificOutput.additionalContext;
    expect(ctx).toContain(HEADER);
    expect(ctx).toContain(MARK);

    // omp: the real bridge session_start lane runs the shipped chain; the marker is delivered as hook context.
    const bridge = await import(pathToFileURL(path.join(TPL, ".omp", "hooks", "pre", "ukit-bridge.js")).href);
    const sent = [];
    const pi = {
      exec: async (cmd, args, opts = {}) => {
        const r = spawnSync(cmd, args, { cwd: opts.cwd || root, env, encoding: 'utf8' });
        return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
      },
      sendMessage: (m) => sent.push(m), logger: { warn() {}, info() {} },
    };
    const ctxObj = { cwd: root, sessionManager: { getSessionId: () => 'o-1', getSessionFile: () => path.join(root, 'o-1.jsonl'), getBranch: () => [] } };
    await bridge.runSessionStart(pi, {}, { projectRoot: root, context: ctxObj });
    expect(sent.map((m) => String(m.content)).join('\n')).toContain(MARK);

    // Codex: AGENTS.md (loaded natively) tells the agent to read PROJECT_IMPORTANT.md, and that file exists in the project.
    const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
    expect(agents).toMatch(/When running in Codex, read and follow the root\s+`PROJECT_IMPORTANT\.md`/);
    expect(fs.readFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), 'utf8')).toContain(MARK);

    // Applicable only: not re-injected on tool, prompt or Stop paths (Claude settings and omp chains).
    for (const ev of ['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'Stop']) {
      expect(JSON.stringify(settings.hooks[ev] ?? [])).not.toContain('project-important');
    }
    for (const lane of ['tool_call', 'tool_result', 'before_agent_start', 'session_stop']) {
      expect(JSON.stringify(bridge.HOOK_EVENT_MAP[lane] ?? [])).not.toContain('project-important');
    }
  });
});
