import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkVerifyEnvironment, environmentFailures } from '../../template_project/.claude/ukit/index/uve-preflight.mjs';

let root;
const w = (rel, txt = 'x') => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
const byId = (id) => checkVerifyEnvironment(root).find((c) => c.id === id);

function goodTree() {
  w('.claude/skills/a.md', '# ok');
  w('CLAUDE.md'); w('AGENTS.md');
  w('.ukit/storage/config.json', '{}');
  w('.cache/index/tests-map.json', '{}');
  for (const g of ['meta.json', 'imports.json', 'files.json']) w(`.cache/index/${g}`, '{}');
  fs.mkdirSync(path.join(root, 'node_modules'));
}

beforeEach(() => { root = fs.mkdtempSync(path.join(os.homedir() === '/tmp' ? os.tmpdir() : os.tmpdir(), 'uve-pf-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('uve-preflight', () => {
  it('good tree passes every check except tmp-root when tmpdir is under /tmp', () => {
    goodTree();
    const bad = environmentFailures(root).map((c) => c.id).filter((id) => id !== 'root-not-tmp');
    expect(bad).toEqual([]);
  });

  it('results carry id/ok/detail/remedy and environment class on failure', () => {
    const r = checkVerifyEnvironment(root);
    for (const c of r) expect(c).toHaveProperty('remedy');
    const f = r.find((c) => !c.ok);
    expect(f.class).toBe('environment');
    expect(f.remedy.length).toBeGreaterThan(0);
  });

  it('claude-mirror fails when missing, passes when present', () => {
    expect(byId('claude-mirror').ok).toBe(false);
    goodTree();
    expect(byId('claude-mirror').ok).toBe(true);
  });

  it.each(['{{ project.name }}', '{{project.name}}'])('placeholder %s detected', (ph) => {
    goodTree();
    expect(byId('unresolved-placeholders').ok).toBe(true);
    w('.claude/skills/b.md', `name ${ph}`);
    expect(byId('unresolved-placeholders').ok).toBe(false);
  });

  it.each(['CLAUDE.md', 'AGENTS.md'])('root %s required', (f) => {
    goodTree();
    expect(byId(`root-${f}`).ok).toBe(true);
    fs.rmSync(path.join(root, f));
    expect(byId(`root-${f}`).ok).toBe(false);
  });

  it('ukit-config required', () => {
    goodTree();
    expect(byId('ukit-config').ok).toBe(true);
    fs.rmSync(path.join(root, '.ukit'), { recursive: true });
    expect(byId('ukit-config').ok).toBe(false);
  });

  it('tests-map required', () => {
    goodTree();
    expect(byId('tests-map').ok).toBe(true);
    fs.rmSync(path.join(root, '.cache'), { recursive: true });
    expect(byId('tests-map').ok).toBe(false);
  });

  it('node_modules symlink rejected, real dir accepted', () => {
    goodTree();
    expect(byId('node-modules-symlink').ok).toBe(true);
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-nm-'));
    fs.symlinkSync(target, path.join(root, 'node_modules'));
    expect(byId('node-modules-symlink').ok).toBe(false);
    fs.rmSync(target, { recursive: true, force: true });
  });

  it('root under /tmp or /private/tmp rejected, other root accepted', () => {
    expect(checkVerifyEnvironment('/tmp/x').find((c) => c.id === 'root-not-tmp').ok).toBe(false);
    expect(checkVerifyEnvironment('/private/tmp/x').find((c) => c.id === 'root-not-tmp').ok).toBe(false);
    expect(checkVerifyEnvironment('/Volumes/work/x').find((c) => c.id === 'root-not-tmp').ok).toBe(true);
  });
});
