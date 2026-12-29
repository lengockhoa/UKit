import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { extractPolyglotImports, resolvePolyglotImports } from '../../template_project/.claude/ukit/index/lib/polyglot-imports.mjs';

// The project files one file links to.
function links(from, code, files) {
  const out = resolvePolyglotImports(extractPolyglotImports(from, code), new Set([from, ...files]), { readText: () => null });
  return out.filter((e) => e.to.startsWith('.') && !e.uncertain).map((e) => path.posix.join(path.posix.dirname(from), e.to));
}

const shop = ['shop/__init__.py', 'shop/apps.py', 'shop/models.py', 'shop/mw.py', 'shop/urls.py', 'jobs/__init__.py', 'jobs/tasks.py'];

describe('Python modules a framework is given as strings', () => {
  it.each([
    ['INSTALLED_APPS', 'proj/settings.py', 'INSTALLED_APPS = ["shop"]\n', 'shop/models.py'],
    ['an AppConfig path', 'proj/settings.py', 'INSTALLED_APPS += ("shop.apps.ShopConfig",)\n', 'shop/models.py'],
    ['MIDDLEWARE', 'proj/settings.py', 'MIDDLEWARE = ["shop.mw.Timing"]\n', 'shop/mw.py'],
    ['ROOT_URLCONF in a settings folder', 'proj/settings/base.py', 'ROOT_URLCONF = "shop.urls"\n', 'shop/urls.py'],
    ['include()', 'proj/routes.py', 'path("", include("shop.urls"))\n', 'shop/urls.py'],
    ['celery autodiscovery', 'proj/app.py', 'app.autodiscover_tasks(["jobs"])\n', 'jobs/tasks.py'],
    ['DJANGO_SETTINGS_MODULE', 'run.py', 'os.environ.setdefault("DJANGO_SETTINGS_MODULE", "shop.urls")\n', 'shop/urls.py'],
    ['os.environ assignment', 'run.py', 'os.environ["DJANGO_SETTINGS_MODULE"] = "shop.urls"\n', 'shop/urls.py'],
    ['a uvicorn target', 'run.py', 'uvicorn.run("shop.mw:app")\n', 'shop/mw.py'],
  ])('links the module named by %s', (_name, from, code, target) => {
    expect(links(from, code, shop)).toContain(target);
  });

  it('reads neither a dotted string in ordinary code nor an include() of a plain word', () => {
    expect(links('lexer.py', 'KEY = "shop.models"\nrules = [include("jobs")]\n', shop)).toEqual([]);
  });
});
