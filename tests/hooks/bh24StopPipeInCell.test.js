import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexStatuses } from '../../template_project/.claude/ukit/index/ready-gate.mjs';
import { indexTaskCells } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

const claude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude');
const HEAD = '| Task | Title | Size | Deps | Status | Owner | Reviewer | Successor |';
const ROWS = {
  'an escaped pipe': '| TASK-001 | parse a \\| b | S | - | done | a | b | - |',
  'a cell ending in a backslash': '| TASK-001 | move C:\\tmp\\| S | - | done | a | b | - |',
};

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-pipe-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe.each(Object.entries(ROWS))('%s in a task table row', (_, row) => {
  const index = () => {
    const dir = path.join(root, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'INDEX.md'), `${HEAD}\n|---|---|---|---|---|---|---|---|\n${row}\n`);
    return dir;
  };

  it('keeps the status column for the coordinator and the ready gate', () => {
    expect(indexTaskCells(row)).toHaveLength(8);
    expect(indexTaskCells(row)[4]).toBe('done');
    expect(indexStatuses(index()).get('TASK-001')).toBe('done');
  });

  it('keeps the status column for the dispatch guard', () => {
    index();
    fs.cpSync(claude, path.join(root, '.claude'), { recursive: true });
    const payload = { hook_event_name: 'PreToolUse', session_id: 's1', cwd: root, tool_name: 'Agent', tool_use_id: 't1', tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001' } };
    const run = spawnSync('bash', [path.join(root, '.claude', 'hooks', 'handoff-model-guard.sh')], { cwd: root, input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, HOME: root, CLAUDE_PROJECT_DIR: root } });
    expect(`${run.stdout}${run.stderr}`).toContain('TASK-001 is already done');
  });
});
