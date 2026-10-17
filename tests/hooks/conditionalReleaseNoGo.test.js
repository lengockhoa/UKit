import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const prompt = 'Implement source code and git push. Run yarn release:verify. If verification PASS release and publish. If verification FAIL do not publish.';
const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');
const catalog = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');

describe('conditional release native receipt lifecycle', () => {
  it.each([
    ['failed preflight', 'yarn release:verify', 1, true],
    ['passed preflight', 'yarn release:verify', 0, false],
    ['arbitrary failure', 'yarn test', 1, false],
    ['masked failure', 'yarn release:verify | tail -1', 1, false],
    ['missing exit status', 'yarn release:verify', undefined, false],
  ])('%s', async (_name, command, exitCode, noGo) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-release-no-go-'));
    try {
      fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
      fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# debugging');
      fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
      fs.copyFileSync(catalog, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
      const r = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'conditional', prompt }), encoding: 'utf8' });
      expect(r.status).toBe(0);
      const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
      expect(state.routeSummary.executionContract.releasePolicy).toEqual({ kind: 'conditional-release', preflight: 'yarn release:verify' });
      const receipt = async (tool_name, tool_input, tool_response) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'conditional', tool_name, tool_input, tool_response } });
      await receipt('Write', { file_path: path.join(root, 'src/a.js') }, 'ok');
      await receipt('Bash', { command }, { ...(exitCode === undefined ? {} : { exit_code: exitCode }), stdout: 'fixture preflight result' });
      const ledger = await readExecutionLedger(root, { session_id: 'conditional' });
      const result = evaluateCompletion({ state, ledger, cwd: root });
      expect(result.releaseOutcome === 'RELEASE_NO_GO').toBe(noGo);
      expect(result.complete).not.toBe(true);
      expect(evaluateCompletion({ state, ledger, cwd: root })).toEqual(result);
      if (noGo) {
        expect(result.continue).toBe(false);
        expect(result.reason).toContain('No release was completed');
        expect(evaluateCompletion({ state: { ...state, taskInstanceId: 'new-task' }, ledger, cwd: root }).releaseOutcome).toBeUndefined();
        const contract = state.routeSummary.executionContract;
        expect(evaluateCompletion({ state: { ...state, routeSummary: { ...state.routeSummary, executionContract: { ...contract, releasePolicy: null } } }, ledger, cwd: root }).releaseOutcome).toBeUndefined();
        expect(evaluateCompletion({ state, ledger: { ...ledger, writeSucceeded: false, bankedWrites: {}, directWrite: false }, cwd: root }).releaseOutcome).toBeUndefined();
      }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('no prose-only waiver and no policy for unconditional release', () => {
    expect(classifyTaskSemantics({ promptText: 'Implement code and git push then publish unconditionally; yarn release:verify failed NO-GO' }).releasePolicy).toBeUndefined();
  });
});
