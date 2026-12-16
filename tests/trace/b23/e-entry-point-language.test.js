// @test-size medium
// Proves: each real owner entry point (Claude hook, Codex `ukit mission capture`, omp bridge) records its own harness
// without the test passing ukit_harness, and the Vietnamese language decision is recorded on the journaled prompt. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const VI = 'Thêm nút xuất CSV vào trang báo cáo trong src/reports/export.js và giữ nguyên cột email.';
const prompts = (root) => listPrompts(root, readActive(root).activeMissionId);

describe('owner entry point and language decision are recorded by the real adapters', () => {
  it('[V5-20:247] the Claude hook, the Codex capture CLI and the omp bridge each journal the Vietnamese owner prompt with their own engine and lang vi, with no ukit_harness supplied by the caller', async () => {
    const claude = mkRoot();
    const payload = { session_id: 'c-1', hook_event_name: 'UserPromptSubmit', prompt: VI };
    expect('ukit_harness' in payload).toBe(false);
    await runHook({ projectRoot: claude, deadlineMs: 6000, env: {}, payload });
    const codex = mkRoot();
    await runMission({ projectRoot: codex, argv: ['capture', VI], log: () => {} });
    const omp = mkRoot();
    fs.cpSync(path.resolve('template_project/.claude/hooks'), path.join(omp, '.claude/hooks'), { recursive: true });
    fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(omp, '.claude/ukit'), { recursive: true });
    const bridge = await import('../../../template_project/.omp/hooks/pre/ukit-bridge.js');
    const pi = { exec: async (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { cwd: opts.cwd || omp, env: { ...process.env, CLAUDE_PROJECT_DIR: omp }, encoding: 'utf8' }); return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' }; }, sendMessage() {}, logger: { warn() {}, info() {} } };
    await bridge.runBeforeAgentStart(pi, { prompt: VI }, { projectRoot: omp, context: { cwd: omp, sessionManager: { getSessionId: () => 'o-1', getSessionFile: () => path.join(omp, 'o-1.jsonl'), getBranch: () => [] } } });
    const got = { claude: prompts(claude)[0], codex: prompts(codex)[0], omp: prompts(omp)[0] };
    for (const [engine, p] of Object.entries(got)) {
      expect(p, engine).toBeTruthy();
      expect(p).toMatchObject({ engine, lang: 'vi', origin: 'user' });
    }
  });
});
