// fill_pdf_form_with_annotations.py on rotated pages (5.2.x bug hunt 24).
// pypdf is not part of the test venv, so page, reader and writer are stand-ins.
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
class Box:
    def __init__(self, left, bottom, width, height):
        self.left, self.bottom, self.width, self.height = left, bottom, width, height
class Obj(dict):
    def get_object(self): return self
class Page(dict):
    def __init__(self, rotation):
        super().__init__({'/Annots': [Obj({'/Rect': [30, 720, 230, 780]})]})
        self.rotation, self.mediabox = rotation, Box(10, 20, 600, 800)
    def transfer_rotation_to_content(self):
        w, h = self.mediabox.width, self.mediabox.height
        if self.rotation % 180: w, h = h, w
        self.rotation, self.mediabox = 0, Box(0, 0, w, h)
PAGES = []
ADDED = []
class PdfReader:
    def __init__(self, path): self.pages = PAGES
class PdfWriter:
    def append(self, reader): self.pages = reader.pages
    def add_annotation(self, page_number, annotation): ADDED.append(annotation)
    def write(self, stream): pass
`;

function fill(rotation) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-rotated-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, 'pypdf'));
  fs.writeFileSync(path.join(dir, 'pypdf', '__init__.py'), STUB);
  fs.writeFileSync(path.join(dir, 'pypdf', 'annotations.py'), 'def FreeText(**kwargs): return kwargs\n');
  fs.writeFileSync(path.join(dir, 'pypdf', 'generic.py'), 'NameObject = str\nRectangleObject = list\n');
  const [width, height] = rotation % 180 ? [800, 600] : [600, 800];
  const fields = {
    pages: [{ page_number: 1, image_width: width, image_height: height }],
    form_fields: [{ page_number: 1, entry_bounding_box: [40, 50, 240, 80], entry_text: { text: 'Johnson' } }],
  };
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', `import sys,json
sys.path[:0]=[sys.argv[1], sys.argv[2]]
import pypdf
pypdf.PAGES.append(pypdf.Page(int(sys.argv[4])))
import fill_pdf_form_with_annotations as script
open('f.json','w').write(sys.argv[3])
script.fill_pdf_form('in.pdf', 'f.json', 'out.pdf')
print(json.dumps([list(pypdf.ADDED[0]['rect']), list(pypdf.PAGES[0]['/Annots'][0]['/Rect'])]))`, dir, SCRIPTS, JSON.stringify(fields), String(rotation)], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });
  expect(res.status, res.stderr).toBe(0);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

describe('pdf fill_pdf_form_with_annotations.py on a rotated page', () => {
  it.each([
    [90, [40, 520, 240, 550], [700, 380, 760, 580]],
    [180, [40, 720, 240, 750], [380, 40, 580, 100]],
    [270, [40, 520, 240, 550], [40, 20, 100, 220]],
  ])('/Rotate %i places the text where the page image shows the box and moves the links with the page', (rotation, text, link) => {
    expect(fill(rotation)).toEqual([text, link]);
  });
});
