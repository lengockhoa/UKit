// The "Flatten with pypdf" example of pdf-processing-pro/FORMS.md (5.2.x bug hunt 24).
// pypdf is not part of the test venv, so the reader/writer objects are stand-ins.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const FORMS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pdf-processing-pro/FORMS.md');
const dirs = [];

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const STUB = `
import json
from pypdf.generic import Obj, DictionaryObject, ContentStream

BOX = [0, 0, 20, 20]
STREAMS = {}

def stream(label):
    look = Obj({'/BBox': BOX})
    look.indirect_reference = Obj(idnum=len(STREAMS) + 1)
    STREAMS[look.indirect_reference.idnum] = label
    return look

def widget(y, appearance, **extra):
    entries = {'/Subtype': '/Widget', '/F': 4, '/Rect': [50, y, 70, y + 20], '/AP': Obj({'/N': appearance})}
    entries.update({'/' + key: value for key, value in extra.items()})
    return Obj(entries)

def states(on, ticked, empty):
    return Obj({on: stream(ticked), '/Off': stream(empty)})

class Page(DictionaryObject):
    def get_contents(self): return self.get('/Contents')

SHARED = ContentStream(None, None)
PAGE = Page({'/Contents': SHARED, '/Annots': [
    widget(600, states('/Yes', 'nov ticked', 'nov empty'), AS='/Off'),
    widget(500, states('/email', 'email on', 'email off'), AS='/Off'),
    widget(470, states('/phone', 'phone on', 'phone off'), AS='/phone'),
    widget(400, stream('signature'), Rect=[0.00002, 400, 20.00002, 420]),
    widget(300, stream('hidden'), F=2),
    widget(200, stream('no view'), F=32),
]})

class PdfWriter:
    def __init__(self, clone_from=None):
        self.pages = [PAGE]
        self.root_object = {'/AcroForm': {}}
    def _add_object(self, obj): return obj
    def remove_annotations(self, subtypes): PAGE.pop('/Annots')
    def write(self, path):
        painted = [STREAMS[int(name[5:])] for name in PAGE['/Resources']['/XObject']]
        drawn = PAGE['/Contents'].data.decode()
        print(json.dumps([painted, drawn.count(' Do Q'), 'e-' in drawn, SHARED.data.decode(), sorted(PAGE), list(self.root_object)]))
`;

const GENERIC = `
class Obj(dict):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.__dict__.update(kwargs)
    def get_object(self): return self
class DictionaryObject(Obj): pass
class ContentStream:
    def __init__(self, stream, pdf): self.data = b''
    def set_data(self, data): self.data = data
    def get_data(self): return self.data
NameObject = str
`;

describe('pdf-processing-pro FORMS.md flatten example', () => {
  it('paints the picture each visible widget shows, and no hidden one', () => {
    const blocks = [...fs.readFileSync(FORMS, 'utf8').matchAll(/```python\r?\n([\s\S]*?)```/g)];
    const code = blocks.map((match) => match[1]).find((block) => block.includes('flattened.pdf'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-flatten-'));
    dirs.push(dir);
    fs.mkdirSync(path.join(dir, 'pypdf'));
    fs.writeFileSync(path.join(dir, 'pypdf', '__init__.py'), STUB);
    fs.writeFileSync(path.join(dir, 'pypdf', 'generic.py'), GENERIC);
    const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', 'import sys\nsys.path.insert(0, sys.argv[1])\nexec(sys.argv[2])', dir, code], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout.trim())).toEqual([
      ['nov empty', 'email off', 'phone on', 'signature'], 4, false, '', ['/Contents', '/Resources'], [],
    ]);
  });
});
