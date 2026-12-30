// In an installed project docs/AI_HANDOFF/SPEC.md is the shipped template itself and no
// template_project/ copy exists, so the handoff spec gate must recognise the untouched template
// from its own placeholders — not by comparing against a repo-only path. Shipped handoff
// agents/commands must not point at template_project/docs/AI_HANDOFF/SPEC.md either.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';

const REPO = path.resolve(import.meta.dirname, '../..');
const TP = path.join(REPO, 'template_project');
const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

function installedProject(spec) {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5318-spec-'));
  dirs.push(proj);
  fs.cpSync(path.join(TP, '.claude/hooks'), path.join(proj, '.claude/hooks'), { recursive: true });
  fs.cpSync(path.join(TP, '.claude/ukit/runtime'), path.join(proj, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'docs/AI_HANDOFF/PLAN.md'), '# PLAN\n\n## Planner Report\n\nPLANNER_MODEL: claude-opus-4\n');
  if (spec !== null) fs.writeFileSync(path.join(proj, 'docs/AI_HANDOFF/SPEC.md'), spec);
  return proj;
}

function createTask(proj) {
  const payload = { session_id: 'bh5318', hook_event_name: 'PreToolUse', cwd: proj, tool_name: 'Write',
    tool_input: { file_path: path.join(proj, 'docs/AI_HANDOFF/tasks/TASK-001.md'), content: '# TASK-001\n\nTarget File: src/a.js\n' } };
  const r = spawnSync('bash', [path.join(proj, '.claude/hooks/handoff-model-guard.sh')], {
    cwd: proj, input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: proj } });
  return { code: r.status, advised: /SPEC\.md is missing or still the untouched template/.test(`${r.stdout}${r.stderr}`) };
}

const TEMPLATE = fs.readFileSync(path.join(TP, 'docs/AI_HANDOFF/SPEC.md'), 'utf8');

describe('handoff spec gate in an installed project', () => {
  it('advises when SPEC.md is still the untouched installed template', () => {
    expect(createTask(installedProject(TEMPLATE))).toEqual({ code: 0, advised: true });
  });
  it('stays silent for a filled spec and still advises when SPEC.md is missing', () => {
    const filled = `# SPEC — widget export\n\n## 1. Problem and context\n\nUsers cannot export widgets. ${'Detail. '.repeat(80)}\n`;
    expect(createTask(installedProject(filled))).toEqual({ code: 0, advised: false });
    expect(createTask(installedProject(null))).toEqual({ code: 0, advised: true });
  });
});

describe('shipped handoff docs name only installed paths', () => {
  it.each([
    '.claude/agents/handoff-planner.md',
    '.omp/agents/handoff-planner.md',
    '.claude/commands/ukit/handoff-create.md',
    '.claude/commands/ukit/handoff-fullstack.md',
    '.claude/hooks/handoff-model-guard.sh',
  ])('%s does not reference template_project/docs/AI_HANDOFF/SPEC.md', (rel) => {
    expect(fs.readFileSync(path.join(TP, rel), 'utf8')).not.toContain('template_project/docs/AI_HANDOFF/SPEC.md');
  });
});
