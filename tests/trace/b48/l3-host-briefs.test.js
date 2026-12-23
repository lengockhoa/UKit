// @test-size small
// The lane and the files of a worker on omp and Codex, whose dispatch shapes differ from Claude Code's. Every brief below was sent by the
// real host in one session on the packed UKit (omp 18.20.0, codex-cli 0.172.0); there both were recorded in the wrong lane. Cases: 4
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

const send = async (harness, tool_name, tool_input) => {
  const root = mkRoot();
  await dispatchStep({ projectRoot: root, config: { orchestration: { criticalFreeMb: 0 } }, payload: { session_id: 's', ukit_harness: harness, hook_event_name: 'PreToolUse', tool_name, tool_use_id: 't', tool_input } });
  return goalStatus(root, ensureMission({ projectRoot: root, sessionKey: 's' }).missionId, 's').dispatches;
};
const AUDIT = '# Target\n- docs/TASKS.md (read-only)\n- src/ (read-only: a.js, b.js, any other files)\n- README.md existence (read-only check)\n\n# Change\nFor each entry in docs/TASKS.md, check whether the code in src/ already satisfies it:\n- "add() in src/a.js returns the sum" — read src/a.js and check add()\n- "mul() in src/b.js returns the product" — read src/b.js and check mul()\n- "README.md exists" — check file existence at repo root\n\n# Acceptance\nReport per entry: DONE-IN-SRC (with one-line evidence: the actual expression read from the file) or NOT-DONE. Output format per your lane: STATUS/MODEL_HINT/SUMMARY/CHANGES (expect CHANGES: none)/NEXT. Zero mutations; if you find yourself about to edit, stop and HAND_BACK.';
const READ = '# Goal\nRead-only audit: determine which entries in docs/TASKS.md are already satisfied by the current code in src/. Report only — change nothing.\n\n# Contract\n- Read-only. No edits, no writes, no side effects.\n- Do NOT modify docs/TASKS.md or any file.';
const FIX = '# Target\n- src/b.js (only file)\n\n# Change\n`exports.mul = (a, b) => a + b;` is wrong — mul() must return the product. Fix the single expression (e.g. `a * b`). Keep export shape unchanged.\n\n# Acceptance\nAfter the edit, self-verify in your lane if you can (node one-liner or test/one.js `node test/one.js b.js mul 4 3 12`); report STATUS/FILES_CHANGED/VERIFICATION. Do NOT commit. Do NOT touch src/a.js or docs.';
afterEach(cleanRoots);

describe('host-shaped briefs', { timeout: 30000 }, () => {
  it('V5-05:422 omp: a read-only contract beside the task keeps the worker out of the write lanes and off the files', async () => {
    const [d] = await send('omp', 'Task', { context: READ, tasks: [{ agent: 'ukit-small-task-maintainer', effort: 'lo', task: AUDIT }] });
    expect(d).toMatchObject({ lane: 'informational' }); expect(d.laneReason).toMatch(/read-only/); expect(d.files ?? []).toEqual([]);
  });
  it('omp: a contract that limits an edit is no read-only contract, so the fixer still owns its file', async () => {
    const [d] = await send('omp', 'Task', { context: '# Goal\nFix the bug in src/b.js: mul(a, b) must return the product, not the sum.\n\n# Contract\n- Only file in scope: src/b.js.\n- No tests to add, no unrelated changes, no commit.', tasks: [{ agent: 'feature-implementer', effort: 'lo', task: FIX }] });
    expect(d.lane).toMatch(/^(tiny|local)-fix$/); expect(d.files).toContain('src/b.js');
  });
  it('V5-05:422 Codex: the role that opens the note decides the lane as an agent name does on the other hosts', async () => {
    const note = 'Fix add() in src/a.js to return the sum. Preserve any correct existing working-tree fix. No commit.';
    const [codex] = await send('codex', 'Agent', { description: `feature-implementer: ${note}`, prompt: `feature-implementer: ${note}` });
    const [claude] = await send('claude-code', 'Agent', { subagent_type: 'feature-implementer', description: 'fix add', prompt: note });
    expect(codex).toMatchObject({ lane: 'local-fix', files: ['src/a.js'] }); expect(codex.lane).toBe(claude.lane);
  });
  it('Codex: a role name later in the note is only mentioned', async () => {
    const [d] = await send('codex', 'Agent', { description: 'x', prompt: 'Find out why the feature-implementer: line in docs/agents.md is wrong. Read-only, report only.' });
    expect(d.lane).not.toMatch(/fix|build|edit/);
  });
});
