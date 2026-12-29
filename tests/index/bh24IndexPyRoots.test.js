import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { extractPolyglotImports, resolvePolyglotImports } from '../../template_project/.claude/ukit/index/lib/polyglot-imports.mjs';

// The project files a test file links to, and the imports left unresolved.
function resolve(code, files, config = {}, from = 'tests/test_x.py') {
  const sources = { [from]: code, ...Object.fromEntries(Object.entries(config).filter(([f]) => f.endsWith('.py'))) };
  const edges = Object.entries(sources).flatMap(([f, text]) => extractPolyglotImports(f, text));
  const out = resolvePolyglotImports(edges, new Set([from, ...files, ...Object.keys(sources)]), { readText: (f) => config[f] ?? null });
  const own = out.filter((e) => e.from === from);
  return {
    links: [...new Set(own.filter((e) => e.to.startsWith('.') && !e.uncertain).map((e) => path.posix.join(path.posix.dirname(from), e.to)))].sort(),
    uncertain: own.filter((e) => e.uncertain).map((e) => e.raw),
  };
}

const app = ['backend/app/__init__.py', 'backend/app/m.py'];

describe('Python imports from a root other than the importer\'s own folders', () => {
  it.each([
    ['pytest pythonpath or sys.path', 'from app.m import V\n', app, 'backend/app/m.py'],
    ['a sub-project', 'import app.m\n', ['services/a/app/__init__.py', 'services/a/app/m.py'], 'services/a/app/m.py'],
    ['a Django folder', 'from shop.models import V\n', ['web/manage.py', 'web/shop/__init__.py', 'web/shop/models.py'], 'web/shop/models.py'],
    ['a literal mock.patch target', 'mock.patch("svc.V", 2)\n', ['src2/svc.py'], 'src2/svc.py'],
    ['a literal import_module', 'importlib.import_module("svc")\n', ['src2/svc.py'], 'src2/svc.py'],
    ['a pytest_plugins declaration', 'pytest_plugins = ["plug.fixtures"]\n', ['lib/plug/__init__.py', 'lib/plug/fixtures.py'], 'lib/plug/fixtures.py'],
  ])('links the file reached through %s', (_name, code, files, target) => {
    expect(resolve(code, files).links).toContain(target);
  });

  it('follows a setuptools package-dir that renames the package', () => {
    const files = ['impl/__init__.py', 'impl/m.py'];
    for (const config of [
      { 'pyproject.toml': '[tool.setuptools]\npackage-dir = {"mypkg" = "impl"}\n' },
      { 'setup.cfg': '[options]\npackage_dir =\n    mypkg = impl\n' },
      { 'pyproject.toml': '[tool.setuptools.package-dir]\nmypkg = "impl"\n' },
      { 'pyproject.toml': '[tool.setuptools]\npackage-dir.mypkg = "impl"\n' },
      { 'pyproject.toml': '[tool.hatch.build.targets.wheel.sources]\n"impl" = "mypkg"\n' },
    ]) expect(resolve('from mypkg.m import V\n', files, config).links).toContain('impl/m.py');
  });

  it.each([
    ['pytest.ini', { 'pytest.ini': '[pytest]\npythonpath = backend\n' }],
    ['a conftest.py that edits sys.path', { 'tests/conftest.py': 'import sys\nsys.path.insert(0, "backend")\n' }],
  ])('keeps the root package and the one %s may put first', (_name, config) => {
    const { links } = resolve('from app.m import V\n', ['app/__init__.py', 'app/m.py', ...app], config);

    expect(links).toEqual(expect.arrayContaining(['app/m.py', 'backend/app/m.py']));
  });

  it('marks a submodule missing from such a root as unresolved, not external', () => {
    expect(resolve('import app.gone\n', app).uncertain).toEqual(['app.gone']);
  });

  it('adds no link for the standard library or a third-party package', () => {
    const files = ['tools/logging.py', 'lib/pkg/__init__.py', 'lib/pkg/requests.py'];

    expect(resolve('import logging\nimport requests\nimport os.path\n', files)).toEqual({ links: [], uncertain: [] });
  });
});

describe('one answer per folder', () => {
  it('serves two importers of a folder without carrying one file\'s sys.path edit to the other', () => {
    const files = ['app/__init__.py', 'app/m.py', 'other/app/__init__.py', 'other/app/m.py'];
    const sources = { 't/a.py': 'from app.m import V\n', 't/b.py': 'import sys\nsys.path.insert(0, "other")\nfrom app.m import V\n', 't/c.py': 'from app.m import V\n' };
    const edges = Object.entries(sources).flatMap(([f, text]) => extractPolyglotImports(f, text));
    const out = resolvePolyglotImports(edges, new Set([...files, ...Object.keys(sources)]), { readText: () => null });
    const linked = (from) => [...new Set(out.filter((e) => e.from === from && e.to.startsWith('.')).map((e) => path.posix.join('t', e.to)))].sort();

    expect(linked('t/a.py')).toEqual(linked('t/c.py'));
    expect(linked('t/b.py')).toContain('other/app/m.py');
    expect(linked('t/a.py')).not.toContain('other/app/m.py');
  });
});
