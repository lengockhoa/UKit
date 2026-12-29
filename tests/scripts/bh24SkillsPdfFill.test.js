// Regressions for fill_fillable_fields.py (5.2.x bug hunt 24).
// pypdf is not part of the test venv, so reader and writer are stand-in objects
// that match field names the way pypdf does (full name or last part).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pdf/scripts');
const dirs = [];

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const STUB = `
class Obj(dict):
    def get_object(self): return self
class Page(dict):
    def raw_get(self, key): return self[key]
def full(a):
    names = []
    while a:
        if a.get('/T'): names.append(a['/T'])
        a = a.get('/Parent')
    return '.'.join(reversed(names))
PAGES = []
class PdfReader:
    def __init__(self, path): self.pages = PAGES
    def get_fields(self): return FIELDS
class PdfWriter:
    def __init__(self, clone_from): self.pages = clone_from.pages
    def update_page_form_field_values(self, page, values, auto_regenerate):
        for a in page.get('/Annots', []):
            owner = a if '/T' in a else a['/Parent']
            for name, value in values.items():
                if name in (full(owner), owner.get('/T')):
                    a['set'] = value
    def set_need_appearances_writer(self, flag): pass
    def write(self, stream): pass
`;

function fill(setup, values) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-pdf-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, 'pypdf'));
  fs.writeFileSync(path.join(dir, 'pypdf', '__init__.py'), STUB);
  fs.writeFileSync(path.join(dir, 'pypdf', 'generic.py'), 'NameObject = str\nArrayObject = list\n');
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', `import sys,json
sys.path[:0]=[sys.argv[1], sys.argv[2]]
import pypdf
from pypdf import Obj, Page
${setup}
import fill_fillable_fields
open('v.json','w').write(sys.argv[3])
fill_fillable_fields.fill_pdf_fields('in.pdf', 'v.json', 'out.pdf')
print(json.dumps([[a.get('set') for a in p['/Annots']] for p in pypdf.PAGES]))`, dir, SCRIPTS, JSON.stringify(values)], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });
  expect(res.status, res.stderr).toBe(0);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

describe('pdf fill_fillable_fields.py', () => {
  it('does not write a value into a nested field that shares the last name part', () => {
    const written = fill(`
pypdf.FIELDS = {'name': {'/FT': '/Tx'}, 'spouse.name': {'/FT': '/Tx'}}
spouse = Obj({'/T': 'spouse'})
pypdf.PAGES.append(Page({'/Annots': [Obj({'/T': 'name', '/Rect': [0, 20, 9, 29]}), Obj({'/T': 'name', '/Parent': spouse, '/Rect': [0, 0, 9, 9]})]}))
`, [{ field_id: 'name', page: 1, value: 'Alice' }]);
    expect(written).toEqual([['Alice', null]]);
  });

  it('updates the radio buttons of a group on every page', () => {
    const written = fill(`
group = Obj({'/T': 'color'})
kids = [Obj({'/Parent': group, '/Rect': [0, 0, 9, 9], '/AP': {'/N': {'/' + n: 1, '/Off': 1}}}) for n in ('red', 'blue')]
pypdf.FIELDS = {'color': {'/FT': '/Btn', '/Kids': kids}}
pypdf.PAGES.extend(Page({'/Annots': [kid]}) for kid in kids)
`, [{ field_id: 'color', page: 1, value: '/blue' }]);
    expect(written).toEqual([['/blue'], ['/blue']]);
  });

  it('lets a checkbox shown on two pages be unticked', () => {
    const written = fill(`
box = Obj({'/T': 'subscribe'})
kids = [Obj({'/Parent': box, '/Rect': [0, 0, 9, 9], '/AP': {'/N': {'/Yes': 1, '/Off': 1}}}) for _ in range(2)]
pypdf.FIELDS = {'subscribe': {'/FT': '/Btn', '/Kids': kids}}
pypdf.PAGES.extend(Page({'/Annots': [kid]}) for kid in kids)
`, [{ field_id: 'subscribe', page: 1, value: '/Off' }]);
    expect(written).toEqual([['/Off'], ['/Off']]);
  });
});
