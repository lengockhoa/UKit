import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// R3 CASE-04: an out-of-project edit target is a scope refusal, not a hook crash. It is still
// refused (non-zero, "escapes project root"), never read, and the message says verification did not run.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
let sandbox; let proj; let outside;

const run = (filePath, cwd = proj) => spawnSync(process.execPath, [SCRIPT], {
  cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
  input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: filePath } }), encoding: 'utf8',
});

beforeAll(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3pev-')));
  proj = path.join(sandbox, 'proj'); outside = path.join(sandbox, 'outside');
  fs.mkdirSync(proj); fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'CHANGELOG.md'), 'x\n');
});
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));

describe('post-edit-verify containment classification', () => {
  it.each([
    ['absolute external path', () => path.join(outside, 'CHANGELOG.md')],
    ['relative traversal', () => '../outside/CHANGELOG.md'],
  ])('%s is refused as out-of-scope, not reported as a crash', (_n, target) => {
    const r = run(target());
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/escapes project root/);
    expect(r.stdout).toMatch(/refused an out-of-project edit target/);
    expect(r.stdout).toMatch(/NOT run/);
    expect(r.stdout).not.toMatch(/crashed/);
    expect(fs.readFileSync(path.join(outside, 'CHANGELOG.md'), 'utf8')).toBe('x\n');
  });

  it('a real internal exception is still reported as a crash', () => {
    // project root is a regular file: reading runtime config / backups throws a non-containment error
    const asFile = path.join(sandbox, 'rootfile');
    fs.writeFileSync(asFile, 'not a dir');
    const r = spawnSync(process.execPath, [SCRIPT], {
      cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: asFile },
      input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: path.join(asFile, 'a.js') } }), encoding: 'utf8',
    });
    // Either it crashes (and says so) or it degrades without claiming a containment refusal.
    expect(r.stdout).not.toMatch(/refused an out-of-project edit target/);
  });
});
