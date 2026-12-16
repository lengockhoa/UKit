// @test-size small
// Batch 22 lane 5: regression tests for known verification-environment failure classes (UVE-P2 §14),
// driven through the real uve-preflight checks on a temp tree. 6 cases, temp fs only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkVerifyEnvironment, nestedSourceCopies } from '../../../template_project/.claude/ukit/index/uve-preflight.mjs';

let root;
const w = (rel, txt = 'x') => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
const check = (id) => checkVerifyEnvironment(root).find((c) => c.id === id);
// Token assembled at runtime: the installer renders the literal in every shipped file.
const TOKEN = ['{', '{ project.name }', '}'].join('');

function goodTree() {
  w('package.json', JSON.stringify({ name: 'pf-fixture', version: '1.0.0' }));
  w('.claude/skills/a.md', '# ok');
  w('.claude/settings.json', '{"model":"opus"}');
  w('CLAUDE.md'); w('AGENTS.md');
  w('.ukit/storage/config.json', '{}');
  for (const f of ['tests-map.json', 'meta.json', 'imports.json', 'files.json']) w(`.cache/index/${f}`, '{}');
}

beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'b22-pf-')); goodTree(); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('preflight detects known verification-environment failure classes', () => {
  // UVE-P2 L309
  it('a nested copy of the source tree at its own absolute path inside the root is reported', () => {
    expect(check('nested-source-copy').ok).toBe(true);
    const nested = path.join(root, path.resolve(root).replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, ''));
    fs.mkdirSync(nested, { recursive: true });
    const c = check('nested-source-copy');
    expect(c).toMatchObject({ ok: false, class: 'environment' });
    expect(c.detail).toContain(path.resolve(root).replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '').split(/[\\/]/)[0]);
    // The remedy never tells an agent to delete without the owner's confirmation.
    expect(c.remedy).toMatch(/owner/);
    expect(c.remedy).toMatch(/confirm/);
  });

  it('same-named dist/ and app/ folders (publish output, Electron app) are not reported as nested copies', () => {
    w('dist/package.json', JSON.stringify({ name: 'pf-fixture', version: '1.0.0' }));
    w('app/package.json', JSON.stringify({ name: 'pf-fixture', version: '1.0.0' }));
    expect(check('nested-source-copy').ok).toBe(true);
    // Single-segment root (container WORKDIR /app with a real app/ folder) is never a nested copy.
    const spy = vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    try {
      expect(nestedSourceCopies(path.resolve('/app'))).toEqual([]);
      expect(nestedSourceCopies(path.resolve('/srv/app'))).toEqual([path.resolve('/srv/app').replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '').split(/[\\/]/)[0]]);
    } finally { spy.mockRestore(); }
  });

  // UVE-P2 L312
  it('an unexpanded project-name placeholder in managed instructions is reported', () => {
    expect(check('unresolved-placeholders').ok).toBe(true);
    w('.claude/skills/b.md', `name ${TOKEN}`);
    const c = check('unresolved-placeholders');
    expect(c.ok).toBe(false);
    expect(c.detail).toContain(path.join('.claude', 'skills', 'b.md'));
  });

  // UVE-P2 L312
  it('an unexpanded placeholder in managed configuration (settings.json) is reported', () => {
    w('.claude/settings.json', `{"statusLine":"${TOKEN}"}`);
    const c = check('unresolved-placeholders');
    expect(c.ok).toBe(false);
    expect(c.detail).toContain(path.join('.claude', 'settings.json'));
  });

  // UVE-P2 L312
  it('a placeholder inside a nested checkout under .claude/worktrees is not this tree\'s managed config', () => {
    w('.claude/worktrees/agent-x/template_project/.claude/settings.json', `{"n":"${TOKEN}"}`);
    expect(check('unresolved-placeholders').ok).toBe(true);
    w('.claude/ukit/config.yml', `name: ${TOKEN}\n`);
    expect(check('unresolved-placeholders').ok).toBe(false);
  });

  // UVE-P2 L313
  it('each missing generated index file (meta, imports, files) is reported with the refresh remedy', () => {
    expect(check('index-generated').ok).toBe(true); // counterfactual: a complete index passes
    for (const f of ['meta.json', 'imports.json', 'files.json']) {
      const p = path.join(root, '.cache', 'index', f);
      const saved = fs.readFileSync(p);
      fs.rmSync(p);
      const c = check('index-generated');
      expect(c, f).toMatchObject({ ok: false, class: 'environment' });
      expect(c.detail).toContain(`.cache/index/${f}`);
      expect(c.remedy).toContain('refresh-index');
      fs.writeFileSync(p, saved);
      expect(check('index-generated').ok, f).toBe(true);
    }
  });
});
