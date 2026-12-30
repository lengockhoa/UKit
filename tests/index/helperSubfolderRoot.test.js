import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEMPLATE_UKIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit');

// An installed project: <root>/.claude/ukit/index (copied from the template) + .ukit marker.
let root;
let sub;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-subroot-')));
  fs.cpSync(TEMPLATE_UKIT, path.join(root, '.claude/ukit'), { recursive: true });
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.js'), 'export function foo() { return 1; }\n');
  sub = path.join(root, 'pkg', 'deep dir');
  fs.mkdirSync(sub, { recursive: true });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const run = (script, args) => spawnSync(process.execPath, [path.join(root, '.claude/ukit/index', script), ...args], { cwd: sub, encoding: 'utf8', timeout: 60000 });

describe('index helpers run from a sub-folder of the project', () => {
  it('query-index finds the project symbol and leaves no stray state in the sub-folder', () => {
    const r = run('query-index.mjs', ['foo']);
    expect(r.stdout).toContain('src/a.js');
    expect(fs.readdirSync(sub)).toEqual([]);
  });

  it('resolve-context turns a cwd-relative --target into the project-relative path', () => {
    const r = run('resolve-context.mjs', ['--target', '../../src/a.js']);
    expect(r.stdout).toContain('primaryTargets: src/a.js');
    expect(r.stdout).toContain('export function foo()');
  });

  it('query-index takes a query that begins with -- as text, not as a flag', () => {
    const r = run('query-index.mjs', ['--max-old-space-size foo']);
    expect(r.stderr).not.toContain('Usage:');
    expect(r.stdout).toContain('src/a.js');
  });

  it('safe-patch edits a sibling file named relative to the sub-folder and leaves no stray .ukit there', () => {
    const r = run('safe-patch.mjs', ['--file', '../../src/a.js', '--anchor', 'foo', '--old', 'return 1', '--new', 'return 2']);
    expect(r.stderr).not.toContain('escapes project root');
    expect(fs.readFileSync(path.join(root, 'src/a.js'), 'utf8')).toContain('return 2');
    expect(fs.readdirSync(sub)).toEqual([]);
  });
});
