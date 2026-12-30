// @test-size medium
// A defect report that mentions "text", "comment" or "label" ("crash when pasting text") was classed trivial, so it got
// no bug-fix playbook. It is a bug to reproduce; a typo or a copy change stays trivial. Temp project and HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDefectReportCue } from '../../template_project/.claude/ukit/index/lane-signals.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const ROUTE = path.join(REPO, 'template_project/.claude/ukit/index/route-task.mjs');
const CORE = path.join(REPO, 'template_project/.claude/ukit/runtime/skill-router-core.mjs');
const SRC = path.join(REPO, 'src/index/taskRouting.js');

let dir; let home;
beforeAll(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh5325-td-')));
  home = path.join(dir, 'home');
  fs.mkdirSync(path.join(dir, 'p/src'), { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(dir, 'p/package.json'), '{"name":"demo","scripts":{"test":"vitest run"}}\n');
  fs.writeFileSync(path.join(dir, 'p/src/search.js'), 'export const q = (s) => s.trim();\n');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function route(prompt) {
  const r = spawnSync(process.execPath, [ROUTE, '--root', path.join(dir, 'p'), '--adapter', 'codex', prompt], {
    cwd: path.join(dir, 'p'), encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  const out = `${r.stdout}\n${r.stderr}`;
  const line = (key) => (out.split('\n').find((l) => l.startsWith(`${key}:`)) ?? '').slice(key.length + 1).trim();
  return { task: (/task=([a-z-]+)/.exec(line('summary')) || [])[1], playbook: line('playbook').split(' ')[0] };
}

describe('defect reports that mention text, a comment or a label', () => {
  it.each([
    'Fix the crash when the user pastes text into the search box',
    'The app crashes when a comment has an emoji, please fix it',
    "The label doesn't work on Safari, it throws an exception",
  ])('%s -> bug-fix playbook', (prompt) => {
    expect(route(prompt)).toEqual({ task: 'simple', playbook: 'bug-fix' });
  });

  it.each([
    'Fix the typo in the README title',
    'Change the error message text to Invalid email',
    'fix typo in README label',
  ])('%s stays trivial', (prompt) => {
    expect(route(prompt).task).toBe('trivial');
  });
});

describe('the defect cue', () => {
  it.each([
    ['crash when pasting text', true],
    ['it throws on an empty comment', true],
    ['the toggle stopped working', true],
    ['nút lưu bị lỗi khi nhập text', true],
    ['change the error message text', false],
    ['sửa lỗi chính tả trong label', false],
    ['rename the label to Total', false],
  ])('%s -> %s', (text, expected) => {
    expect(hasDefectReportCue(text)).toBe(expected);
  });

  it('every router copy applies it to the trivial word list', () => {
    for (const file of [ROUTE, CORE, SRC]) expect(fs.readFileSync(file, 'utf8')).toMatch(/hasDefectReportCue\(promptText\) && !hasMechanicalEditCue\(promptText\)/);
  });
});
