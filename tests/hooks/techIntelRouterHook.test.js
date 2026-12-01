// Black-box: the shipped skill-router names the technical-intelligence skill for natural-language
// artifact questions (no mention of LeanREA/REA), and stays silent for ordinary/source prompts.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve('.');
let tmp;
beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tirouter-')));
  for (const d of ['hooks', 'ukit', 'skills']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(tmp, '.claude', d), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: tmp });
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
const route = (prompt) => execFileSync(path.join(tmp, '.claude/hooks/skill-router.sh'), [], {
  cwd: tmp, encoding: 'utf8',
  env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h'), UKIT_HOOK_DEADLINE_MS: '20000' },
  input: JSON.stringify({ session_id: `ti-${++n}`, hook_event_name: 'UserPromptSubmit', prompt }),
});
const SKILL = '.claude/skills/technical-intelligence/SKILL.md';

describe('skill-router → technical-intelligence (fixture)', () => {
  it.each([
    'how does this app really work? I only have the app.asar',
    'Tìm hiểu xem file app.asar này thực sự hoạt động thế nào',
    'How does this minified dist/bundle.min.js really work internally?',
    'Tại sao bản mới của thư viện này lại xử lý khác, so sánh hai bản build',
  ])('routes: %s', (p) => { expect(route(p)).toContain(SKILL); }, 60000);

  it.each([
    'how does src/a.js work?',
    'what is the capital of France?',
    'fix typo in README',
    'add a new endpoint POST /users in src/api.js',
  ])('does not route: %s', (p) => { expect(route(p)).not.toContain(SKILL); }, 60000);

  it('autoRoute=false in project config disables it', () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ techIntel: { autoRoute: false } }));
    try { expect(route('how does this app really work? I only have the app.asar')).not.toContain(SKILL); }
    finally { fs.rmSync(path.join(tmp, '.ukit/storage/config.json')); }
  }, 60000);
});
