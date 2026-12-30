// project-intel collect without git: UKit's own root entries (.claude, .codex, .omp, AGENTS.md, CLAUDE.md) are not project files.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect } from '../../template_project/.claude/ukit/index/project-intel.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-nogit-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

describe('collect without git', () => {
  it('counts the project, not the UKit files install put at the root', () => {
    w('package.json', '{"name":"ng","version":"1.0.0"}');
    w('src/index.js', 'export const a = 1;\n');
    w('.claude/ukit/index/x.mjs', 'export const x = 1;\n');
    w('.claude/skills/pdf/scripts/a.py', 'print(1)\n');
    w('.codex/README.md', '# codex\n');
    w('.omp/hooks/pre/ukit-bridge.js', 'module.exports = 1;\n');
    w('AGENTS.md', '# rules\n');
    w('CLAUDE.md', '# rules\n');
    w('packages/web/.claude/own.js', 'export const own = 1;\n'); // not the root: still the project's
    const c = collect(root);
    expect(c.vcs.type).toBe('none');
    expect(c.inventory.files).toBe(3);
    expect(c.inventory.languages).toEqual({ JavaScript: 2 });
    expect(Object.keys(c.inventory.topDirs).sort()).toEqual(['(root)', 'packages', 'src']);
  });
});
