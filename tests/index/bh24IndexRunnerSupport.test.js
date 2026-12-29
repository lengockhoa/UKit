import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildGraph } from '../../template_project/.claude/ukit/index/uve.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

// The files the runner loads by itself, for a project whose files import nothing.
const support = (files) => [...runnerSupportOf(files)];
function runnerSupportOf(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-support-'));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  // Dot files and CI files are in no index.
  const indexed = Object.keys(files).filter((f) => !f.startsWith('.'));
  return buildGraph(root, { files: indexed.map((filePath) => ({ filePath })), imports: [], meta: {} }).support;
}

describe('files a test runner loads without a test naming them', () => {
  it.each([
    ['pytest.ini', '[pytest]\nDJANGO_SETTINGS_MODULE = proj.settings\n'],
    ['pyproject.toml', '[tool.pytest.ini_options]\nDJANGO_SETTINGS_MODULE = "proj.settings"\n'],
    ['setup.cfg', '[tool:pytest]\naddopts = --ds=proj.settings\n'],
  ])('includes the Django settings module named by %s', (config, text) => {
    expect(support({ [config]: text, 'proj/settings.py': 'DEBUG = True\n' })).toContain('proj/settings.py');
  });

  it.each([
    ['.env', 'DJANGO_SETTINGS_MODULE=proj.settings\n'],
    ['.github/workflows/ci.yml', 'env:\n  DJANGO_SETTINGS_MODULE: proj.settings\n'],
    ['docker-compose.yml', '    - DJANGO_SETTINGS_MODULE=proj.settings\n'],
  ])('finds the settings module named only by %s', (config, text) => {
    expect(support({ [config]: text, 'proj/settings.py': 'DEBUG = True\n' })).toContain('proj/settings.py');
  });

  it('says the settings module is unknown when a Django project names none', () => {
    expect(runnerSupportOf({ 'requirements.txt': 'pytest-django\n', 'proj/settings.py': '' }).unknownSettings).toBe(true);
    expect(runnerSupportOf({ 'requirements.txt': 'flask\n', 'app.py': '' }).unknownSettings).toBe(false);
  });

  it('includes the preset file of a local jest preset folder', () => {
    const files = { 'package.json': '{"jest":{"preset":"./preset"}}', 'preset/jest-preset.js': 'module.exports = {};\n' };

    expect(support(files)).toContain('preset/jest-preset.js');
  });

  it('includes a plugin named with -p in addopts', () => {
    const files = { 'pytest.ini': '[pytest]\naddopts = -q -p fix.db\n', 'fix/__init__.py': '', 'fix/db.py': '' };

    expect(support(files)).toContain('fix/db.py');
  });

  it('includes the preset file of a jest preset written as <rootDir>/name', () => {
    const files = { 'package.json': '{"jest":{"preset":"<rootDir>/preset","roots":["<rootDir>/src"]}}', 'preset/jest-preset.js': 'module.exports = {};\n', 'src/index.js': '' };

    expect(support(files)).toContain('preset/jest-preset.js');
    expect(support(files)).not.toContain('src/index.js');
  });
});
