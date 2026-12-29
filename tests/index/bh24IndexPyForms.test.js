// Import forms and module strings that left a test reported unaffected by a change to a module it loads.
import { describe, expect, it } from 'vitest';
import { extractPolyglotImports, resolvePolyglotImports } from '../../template_project/.claude/ukit/index/lib/polyglot-imports.mjs';

const targets = (test, text, files, readText = () => null) => resolvePolyglotImports(
  extractPolyglotImports(test, text), new Set([test, ...files]), { readText },
).map((edge) => edge.to);

describe('a Python import of svc.py', () => {
  it.each([
    'import os; import svc\n',
    'import os; import sys; import svc\n',
    'import sys\nif sys.version_info[0] > (2): import svc\n',
    'try: from svc import V\nexcept ImportError: V = 0\n',
    'import os, \\\n    svc\n',
    "A = '\"\"\"'\nimport svc\nB = '\"\"\"'\n",
    'def test_a(monkeypatch):\n    monkeypatch.setattr("svc.V", 3)\n',
    '@patch.dict("svc.V", {"a": 1})\ndef test_a(): pass\n',
    '@patch.multiple("svc", V=2)\ndef test_a(): pass\n',
    '@patch(target="svc.V", new=2)\ndef test_a(): pass\n',
    'svc = pytest.importorskip("svc")\n',
    'def test_a(): runpy.run_module("svc")\n',
  ])('is linked for %j', (text) => {
    expect(targets('tests/test_x.py', text, ['svc.py'])).toContain('../svc.py');
  });

  it.each([
    'pytest_plugins: list[str] = ["fix.db"]\n',
    'pytest_plugins = [\n  # db [x]\n  "fix.db",\n]\n',
  ])('reads the plugin list %j', (text) => {
    expect(targets('conftest.py', text, ['fix/db.py'])).toContain('./fix/db.py');
  });

  it('reads a long line of statements once', () => {
    const started = Date.now();
    extractPolyglotImports('a.py', `${'import os; '.repeat(40000)}\n`);
    // Rescanning the line for every `;` took minutes; one pass takes well under a second.
    expect(Date.now() - started).toBeLessThan(10000);
  });

  it('reads a module name outside ASCII', () => {
    expect(targets('tests/test_x.py', 'from dịch import V\n', ['dịch.py'])).toContain('../dịch.py');
  });

  it('does not take the test folder that mirrors a package for that package', () => {
    const files = ['app/__init__.py', 'tests/__init__.py', 'tests/app/__init__.py'];
    expect(targets('tests/app/test_x.py', 'from app import V\n', files)).toContain('../../app/__init__.py');
  });

  it('follows a sys.path taken with from-import', () => {
    const files = ['conftest.py', 'proj/lib/__init__.py', 'proj/lib/svc.py'];
    const imports = [
      ...extractPolyglotImports('conftest.py', 'from sys import path\npath.insert(0, "proj/lib")\n'),
      ...extractPolyglotImports('tests/test_x.py', 'import svc\n'),
    ];
    const edges = resolvePolyglotImports(imports, new Set([...files, 'tests/test_x.py']), { readText: () => null });
    expect(edges.map((edge) => edge.to)).toContain('../proj/lib/svc.py');
  });
});
