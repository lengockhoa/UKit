import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');

function route(prompt, i) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-neg-'));
  fs.mkdirSync(path.join(tmp, '.claude/skills/postgres'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.claude/skills/postgres/SKILL.md'), '---\nname: postgres\n---\n');
  fs.mkdirSync(path.join(tmp, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/route-catalog.mjs'), path.join(tmp, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/lane-signals.mjs'), path.join(tmp, '.claude/ukit/index/lane-signals.mjs'));
  try {
    execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp }, input: JSON.stringify({ session_id: `s${i}`, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch { /* hook degrades to exit 0 */ }
  const s = JSON.parse(fs.readFileSync(path.join(tmp, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const names = (s.activeSkills || []).map((x) => x.name || x.id || x.path).join('+');
  fs.rmSync(tmp, { recursive: true, force: true });
  return { rc: s.routingContext || {}, names };
}

describe('routing negation / intent table', () => {
  it.each([
    ['Hi', false, false],
    ['View the logs', false, false],
    ['Chỉ tạo plan, không implement', false, true],
    ['Do not implement, fix or refactor', false, false],
    ['No changes to the source', false, false],
    ['Không được sửa code', false, false],
    ['Create a plan only, do not implement', false, true],
  ])('%s -> mutationOrder=%s planOnly=%s', (prompt, mut, plan) => {
    const { rc } = route(prompt, prompt.length);
    expect(Boolean(rc.mutationOrder)).toBe(mut);
    expect(Boolean(rc.planOnly)).toBe(plan);
  });

  it('keeps real mutation orders', () => {
    for (const p of ['Add a column of buttons to this table', 'Sửa cột so_created_date trong SQL view', 'Lên plan rồi sửa luôn']) {
      expect(route(p, p.length).rc.mutationOrder).toBe(true);
    }
  });

  it('generic UI words do not activate the postgres skill; real SQL does', () => {
    expect(route('Add a column of buttons to this table', 1).names).not.toMatch(/postgres/);
    expect(route('Sửa cột so_created_date trong SQL view', 2).names).toMatch(/postgres/);
  });
});
