// Regressions for bugs found in the pdf form scripts (5.2.93 bug hunt, lane 8).
// pypdf is not part of the test venv, so the reader is a stand-in object.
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

function fieldInfo(fields, annotations) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l8-pdf-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, 'pypdf'));
  fs.writeFileSync(path.join(dir, 'pypdf', '__init__.py'), 'class PdfReader: pass\n');
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', `import sys,json
sys.path[:0]=[sys.argv[1], sys.argv[2]]
from extract_form_field_info import get_field_info
class Ref(dict):
    def get_object(self): return self
class Reader:
    def get_fields(self):
        fields=json.loads(sys.argv[3])
        for f in (fields or {}).values():
            if '/Kids' in f: f['/Kids']=[Ref(k) for k in f['/Kids']]
        return fields
    pages=[{'/Annots': json.loads(sys.argv[4])}]
print(json.dumps(get_field_info(Reader())))`, dir, SCRIPTS, JSON.stringify(fields), JSON.stringify(annotations)], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });
  expect(res.status, res.stderr).toBe(0);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

const RECT = [10, 100, 110, 120];

describe('pdf extract_form_field_info.py', () => {
  it('reads plain-string choice options', () => {
    const [field] = fieldInfo(
      { color: { '/FT': '/Ch', '/_States_': ['Red', 'B'] } },
      [{ '/T': 'color', '/Rect': RECT }],
    );
    expect(field.choice_options).toEqual([{ value: 'Red', text: 'Red' }, { value: 'B', text: 'B' }]);
  });

  it('lists a text field that has several widgets', () => {
    const fields = fieldInfo(
      { name: { '/FT': '/Tx', '/Kids': [{}, {}] } },
      [{ '/Parent': { '/T': 'name' }, '/Rect': RECT }],
    );
    expect(fields.map((f) => f.field_id)).toEqual(['name']);
  });

  it('keeps a radio group whose radio flag sits on the parent field', () => {
    const widget = { '/Parent': { '/T': 'pick' }, '/Rect': RECT, '/AP': { '/N': { '/Yes': 1, '/Off': 1 } } };
    const [field] = fieldInfo(
      { pick: { '/FT': '/Btn', '/Kids': [{}, {}], '/Parent': { '/Ff': 1 << 15 } } },
      [widget, widget],
    );
    expect(field.type).toBe('radio_group');
  });

  it('returns no fields for a PDF without a form', () => {
    expect(fieldInfo(null, [])).toEqual([]);
  });
});

describe('pdf scripts and UTF-8 JSON', () => {
  it.skipIf(process.platform === 'win32')('check_bounding_boxes reads UTF-8 under a non-UTF-8 locale', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l8-pdf-'));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, 'f.json'), JSON.stringify({ form_fields: [{ description: 'Họ tên', page_number: 1, label_bounding_box: [0, 0, 1, 1], entry_bounding_box: [2, 2, 40, 40] }] }));
    const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', path.join(SCRIPTS, 'check_bounding_boxes.py'), 'f.json'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir, LANG: 'en_US.US-ASCII', LC_ALL: 'en_US.US-ASCII' },
    });
    expect(res.status, res.stderr).toBe(0);
  });
});

describe('pdf fill_pdf_form_with_annotations.py', () => {
  it('adds the mediabox origin to annotation rectangles', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l8-pdf-'));
    dirs.push(dir);
    // pypdf stand-in: one page whose mediabox starts at (100, 300).
    fs.mkdirSync(path.join(dir, 'pypdf'));
    fs.writeFileSync(path.join(dir, 'pypdf', '__init__.py'), `class Box: left,bottom,width,height=100,300,200,200
class Page: mediabox=Box()
class PdfReader:
    def __init__(self,p): self.pages=[Page()]
class PdfWriter:
    def append(self,r): pass
    def add_annotation(self,page_number,annotation): print('RECT',list(annotation['rect']))
    def write(self,f): pass
`);
    fs.writeFileSync(path.join(dir, 'pypdf', 'annotations.py'), 'def FreeText(**kw): return kw\n');
    fs.writeFileSync(path.join(dir, 'f.json'), JSON.stringify({ pages: [{ page_number: 1, image_width: 200, image_height: 200 }], form_fields: [{ page_number: 1, entry_bounding_box: [10, 20, 110, 40], entry_text: { text: 'hi' } }] }));
    const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', `import sys,runpy
sys.path.insert(0,sys.argv[1]); script=sys.argv[2]; sys.argv=[script,'in.pdf','f.json','out.pdf']
runpy.run_path(script,run_name='__main__')`, dir, path.join(SCRIPTS, 'fill_pdf_form_with_annotations.py')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
    expect(res.stdout, res.stderr).toContain('RECT [110.0, 460.0, 210.0, 480.0]');
  });
});
