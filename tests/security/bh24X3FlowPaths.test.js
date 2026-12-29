import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { classifyPath, loadRegistry } from '../../template_project/.claude/ukit/security/protect.mjs';
import { assessIncident } from '../../template_project/.claude/ukit/security/incident.mjs';
import { providerById } from '../../template_project/.claude/ukit/security/providers.mjs';

const BOM = '﻿';
let root;
const put = (rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e', ...args], { cwd: root, stdio: 'pipe' });
const manifestOf = (dir, report) => JSON.parse(fs.readFileSync(path.join(dir, report.manifestPath), 'utf8')).files;

beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x3-paths-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('protected paths', () => {
  it.each(['src/cafe*/**', 'src/cafe?/**', 'src/caf??/**', 'src/caf?/**'])('%s covers a decomposed accented folder', (glob) => {
    const registry = { protected: [glob], businessLogic: [], unprotected: ['src/**'] };
    expect(classifyPath('src/caf\u00e9/a.js'.normalize('NFD'), registry)).toBe('protected');
  });

  it.each(['NFC', 'NFD'])('a protected accented folder covers its %s spelling', (form) => {
    const registry = { protected: ['src/tính-giá/**'.normalize('NFC')], businessLogic: [], unprotected: ['src/**'] };
    expect(classifyPath('src/tính-giá/a.js'.normalize(form), registry)).toBe('protected');
  });

  it('reads a registry saved with a byte order mark', () => {
    put('.ukit/security/protected-core.json', BOM + JSON.stringify({ version: 1, protected: ['src/core/**'], unprotected: ['src/**'] }));
    const registry = loadRegistry(root);
    expect(classifyPath('src/ui/a.js', registry)).toBe('unprotected');
    expect(classifyPath('src/core/a.js', registry)).toBe('protected');
  });
});

describe('incident evidence', () => {
  it('hashes files git names from a repository root above the assessed folder', async () => {
    git('init', '-q');
    put('apps/web/package-lock.json', '{}');
    put('other/yarn.lock', '');
    git('add', '.');
    git('commit', '-qm', 'x');
    put('apps/web/run.sh', 'x');
    const web = path.join(root, 'apps/web');
    const files = manifestOf(web, await assessIncident(web));
    expect(files.map((f) => f.path).sort()).toEqual(['../../other/yarn.lock', 'package-lock.json', 'run.sh']);
    expect(files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
  });

  it('hashes an accented path found in the git history', async () => {
    git('init', '-q');
    put('dịch-vụ/yarn.lock', 'x');
    git('add', '.');
    git('commit', '-qm', 'x');
    const [file] = manifestOf(root, await assessIncident(root));
    expect(file.path.normalize('NFC')).toBe('dịch-vụ/yarn.lock'.normalize('NFC'));
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('package.json saved with a byte order mark', () => {
  beforeEach(() => {
    put('package.json', BOM + JSON.stringify({ scripts: { postinstall: 'node -e "fetch(1)"' }, dependencies: { a: 'git+https://example.invalid/a.git' } }));
  });

  it('still yields lifecycle-script evidence', async () => {
    const report = await assessIncident(root, { write: false });
    expect(report.evidence.map((e) => e.kind)).toContain('lifecycle-script');
  });

  it('still goes through the configuration rules', async () => {
    const files = ['package.json'];
    const found = await providerById('builtin-config').run({ root, files, discovery: { files, components: [{ kind: 'node', manifests: ['package.json'], lockfiles: [] }] } });
    expect(found.map((f) => f.ruleId)).toContain('dep-nonregistry-source');
  });
});
