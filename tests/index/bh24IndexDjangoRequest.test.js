import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadIndex } from '../../template_project/.claude/ukit/index/uve.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const PROJECT = {
  'pytest.ini': '[pytest]\nDJANGO_SETTINGS_MODULE = proj.settings\n',
  'proj/settings.py': 'INSTALLED_APPS = ["shop"]\nMIDDLEWARE = ["shop.mw.Timing"]\nROOT_URLCONF = "proj.urls"\n',
  'proj/urls.py': '',
  'shop/mw.py': 'class Timing: pass\n',
  'shop/links.py': 'from django.urls import reverse\ndef link():\n    return reverse("home")\n',
  'tests/test_client.py': 'def test_c(client):\n    client.get("/")\n',
  'tests/test_link.py': 'from shop.links import link\n',
  'tests/test_fixture.py': 'def test_a(api):\n    pass\n',
  'tests/test_pure.py': 'def test_p():\n    pass\n',
};
const edge = (from, to, raw, optional = true) => ({ from, to, raw, kind: 'py-import', ...(optional ? { optional } : {}) });
const IMPORTS = [
  edge('proj/settings.py', './urls.py', 'proj.urls'),
  edge('proj/settings.py', '../shop/mw.py', 'shop.mw'),
  edge('tests/test_link.py', '../shop/links.py', 'shop.links', false),
];
const conftest = (decorator) => `import pytest\nfrom rest_framework.test import APIClient\n\n${decorator}\ndef api():\n    return APIClient()\n`;

function load(extra, imports = IMPORTS) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-django-'));
  roots.push(root);
  const files = { ...PROJECT, ...extra };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const meta = { schemaVersion: 1, generatedAt: new Date().toISOString() };
  const write = (name, value) => fs.writeFileSync(path.join(root, '.cache', 'index', name), JSON.stringify(value));
  fs.mkdirSync(path.join(root, '.cache', 'index'), { recursive: true });
  write('meta.json', meta);
  write('imports.json', { ...meta, items: imports });
  write('files.json', { ...meta, items: Object.keys(files).map((filePath) => ({ filePath })) });
  return loadIndex(root).imports;
}

const requesters = (imports) => [...new Set(imports.filter((e) => e.raw === 'django-request').map((e) => e.from))].sort();

describe('what Django loads only for a request', () => {
  it('keeps them for every test when a signal receiver asks for a URL', () => {
    const signals = 'from django.urls import reverse\n@receiver(post_save)\ndef on(sender, **kwargs):\n    reverse("home")\n';
    expect(load({ 'shop/signals.py': signals })).toEqual(IMPORTS);
  });

  it('keeps them for every test when the pytest configuration hands a requesting fixture to all of them', () => {
    const extra = { 'pytest.ini': `${PROJECT['pytest.ini']}usefixtures = api\n`, 'tests/conftest.py': conftest('@pytest.fixture') };
    expect(load(extra)).toEqual(IMPORTS);
  });

  it('still moves them when the app list is a sum of written lists', () => {
    const settings = PROJECT['proj/settings.py'].replace('INSTALLED_APPS = ["shop"]', 'LOCAL_APPS = [\n  "shop",  # ours\n]\nINSTALLED_APPS = LOCAL_APPS');
    expect(load({ 'proj/settings.py': settings }).filter((e) => e.from === 'proj/settings.py')).toEqual([]);
  });

  it('moves the URLconf and the middleware from the settings to the tests that can request', () => {
    const imports = load({ 'tests/conftest.py': conftest('@pytest.fixture') });

    expect(imports.filter((e) => e.from === 'proj/settings.py')).toEqual([]);
    expect(requesters(imports)).toEqual(['tests/test_client.py', 'tests/test_fixture.py', 'tests/test_link.py']);
  });

  it.each([
    ['a fixture asks for a fixture that asks for a client', {
      'tests/conftest.py': `${conftest('@pytest.fixture')}@pytest.fixture\ndef page(api):\n    return api.get("/")\n@pytest.fixture\ndef seen(page):\n    return page\n`,
      'tests/test_seen.py': 'def test_s(seen):\n    pass\n',
    }],
    ['the fixture is renamed with name=', {
      'tests/conftest.py': conftest('@pytest.fixture(name="seen")'), 'tests/test_seen.py': 'def test_s(seen):\n    pass\n',
    }],
    ['a plugin file defines the fixture', {
      'tests/plugin.py': conftest('@pytest.fixture').replace('def api', 'def seen'), 'tests/test_seen.py': 'def test_s(seen):\n    pass\n',
    }],
    ['the test renders a template', { 'tests/test_seen.py': 'def test_s():\n    render(None, "a.html")\n' }],
    ['the test imports a view that renders a template', {
      'shop/pages.py': 'def page(request):\n    return render(request, "a.html")\n', 'tests/test_seen.py': 'from shop.pages import page\n',
    }],
    ['the test waits for a fixture by a computed name', { 'tests/test_seen.py': 'def test_s(request):\n    request.getfixturevalue(NAME)\n' }],
    ['the test looks a model up by name', { 'tests/test_seen.py': 'def test_s():\n    apps.get_model("shop", "Item")\n' }],
    ['the test starts the WSGI application', { 'tests/test_seen.py': 'def test_s():\n    get_wsgi_application()\n' }],
    ['the test runs the system checks', { 'tests/test_seen.py': 'def test_s():\n    checks.run_checks()\n' }],
  ])('counts the test as one that can request when %s', (_name, extra) => {
    const imports = [...IMPORTS, edge('tests/test_seen.py', '../shop/pages.py', 'shop.pages', false)];
    expect(requesters(load(extra, imports))).toContain('tests/test_seen.py');
  });

  it.each([
    ['an autouse fixture uses a client', { 'tests/conftest.py': conftest('@pytest.fixture(autouse=True)') }],
    ['a module reverses a URL while loading', { 'shop/links.py': 'from django.urls import reverse\nHOME = reverse("home")\n' }],
    ['the app list is built from a variable', { 'proj/settings.py': PROJECT['proj/settings.py'].replace('["shop"]', '["django"] + LOCAL') }],
    ['the app list is changed by a call', { 'proj/settings.py': `${PROJECT['proj/settings.py']}INSTALLED_APPS.append("blog")\n` }],
    ['a comment in the app list closes a bracket', { 'proj/settings.py': PROJECT['proj/settings.py'].replace('["shop"]', '[\n  # [docs]\n  "shop",\n]') }],
  ])('keeps them loaded for every test when %s', (_name, extra) => {
    expect(load(extra)).toEqual(IMPORTS);
  });
});
