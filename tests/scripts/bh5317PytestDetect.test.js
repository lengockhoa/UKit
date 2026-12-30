// @test-size small
// test-batches picks pytest for a Python project that has no [tool.pytest] section: pytest listed as a dependency,
// or pytest-style test files next to a Python manifest. A JS or bare project is not read as pytest.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectFrameworks } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const roots = [];
function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5317-py-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const TEST = 'def test_one():\n    assert 1 + 1 == 2\n';

describe('pytest without a [tool.pytest] section', () => {
  it('a PEP 735 dependency group naming pytest', () => {
    expect(detectFrameworks(project({ 'pyproject.toml': '[project]\nname = "a"\n\n[dependency-groups]\ndev = ["pytest>=8"]\n' }))).toEqual(['pytest']);
  });
  it('a Poetry dev group naming pytest', () => {
    expect(detectFrameworks(project({ 'pyproject.toml': '[tool.poetry.group.dev.dependencies]\npytest = "^8.0"\n' }))).toEqual(['pytest']);
  });
  it('a requirements file naming pytest', () => {
    expect(detectFrameworks(project({ 'requirements.txt': 'requests\n', 'requirements-dev.txt': 'pytest==8.3.0\n' }))).toEqual(['pytest']);
    expect(detectFrameworks(project({ 'requirements/test.txt': 'pytest\n' }))).toEqual(['pytest']);
  });
  it('test files under tests/ next to a Python manifest', () => {
    expect(detectFrameworks(project({ 'pyproject.toml': '[project]\nname = "a"\n', 'tests/unit/test_one.py': TEST }))).toEqual(['pytest']);
    expect(detectFrameworks(project({ 'setup.py': 'from setuptools import setup\nsetup()\n', 'test/calc_test.py': TEST }))).toEqual(['pytest']);
  });
});

describe('not read as pytest', () => {
  it('a plugin name alone, or a manifest without tests', () => {
    expect(detectFrameworks(project({ 'requirements.txt': 'pytest-cov\n' }))).toEqual([]);
    expect(detectFrameworks(project({ 'pyproject.toml': '[project]\nname = "a"\n' }))).toEqual([]);
  });
  it('Python test files with no Python manifest, and a vitest project with a stray test file', () => {
    expect(detectFrameworks(project({ 'tests/test_one.py': TEST }))).toEqual([]);
    expect(detectFrameworks(project({ 'package.json': '{"devDependencies":{"vitest":"^2"}}', 'requirements.txt': 'requests\n', 'tests/test_one.py': TEST }))).toEqual(['vitest']);
  });
});
