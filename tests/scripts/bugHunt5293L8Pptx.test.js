// Regressions for bugs found in the pptx inventory/replace scripts (5.2.93 bug hunt, lane 8).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pptx/scripts');
const dirs = [];

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l8-pptx-'));
  dirs.push(dir);
  return dir;
}

function python(dir, args) {
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });
  expect(res.status, res.stdout + res.stderr).toBe(0);
  return res.stdout;
}

const script = (dir, name, args) => python(dir, [
  '-c',
  "import sys,runpy,os; s=sys.argv[1]; sys.path.insert(0,os.path.dirname(s)); sys.argv=sys.argv[1:]; runpy.run_path(s,run_name='__main__')",
  path.join(SCRIPTS, name),
  ...args,
]);

// One blank slide (title slide for layout 0), then the given python body.
function deck(dir, body, layout = 6) {
  python(dir, ['-c', `from pptx import Presentation
from pptx.util import Inches,Pt
p=Presentation(); s=p.slides.add_slide(p.slide_layouts[${layout}])
${body}
p.save('in.pptx')`]);
  script(dir, 'inventory.py', ['in.pptx', 'inv.json']);
  return JSON.parse(fs.readFileSync(path.join(dir, 'inv.json'), 'utf8'))['slide-0'];
}

function replace(dir, shapeKey, paragraphs) {
  fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify({ 'slide-0': { [shapeKey]: { paragraphs } } }));
  script(dir, 'replace.py', ['in.pptx', 'r.json', 'out.pptx']);
}

describe('pptx inventory', () => {
  it('reports the slide position of a grouped shape', () => {
    const shapes = deck(tmp(), `g=s.shapes.add_group_shape()
g.shapes.add_textbox(Inches(4),Inches(3),Inches(2),Inches(1)).text_frame.text='grouped'`);
    expect(shapes['shape-0']).toMatchObject({ left: 4, top: 3, width: 2, height: 1 });
  });

  it('applies the scale of a resized group', () => {
    const shapes = deck(tmp(), `g=s.shapes.add_group_shape()
g.shapes.add_textbox(Inches(2),Inches(2),Inches(2),Inches(1)).text_frame.text='scaled'
g.left,g.top,g.width,g.height=Inches(1),Inches(1),Inches(4),Inches(2)`);
    expect(shapes['shape-0']).toMatchObject({ left: 1, top: 1, width: 4, height: 2 });
  });

  it('honours explicit zero text margins', () => {
    const shapes = deck(tmp(), `tf=s.shapes.add_textbox(0,0,Inches(4),Inches(0.26)).text_frame
tf.margin_top=tf.margin_bottom=0
tf.text='fits'; tf.paragraphs[0].runs[0].font.size=Pt(18)`);
    expect(shapes['shape-0'].overflow).toBeUndefined();
  });

  const LINES = `tf=s.shapes.add_textbox(0,0,Inches(4),Inches(0.6)).text_frame
para=tf.paragraphs[0]
for i in range(8):
    if i: para.add_line_break()
    r=para.add_run(); r.text='line%d'%i; r.font.size=Pt(18)`;

  it('counts soft line breaks when estimating overflow', () => {
    expect(deck(tmp(), LINES)['shape-0'].overflow?.frame?.overflow_bottom).toBeGreaterThan(1);
  });

  it('keeps a soft line break through replace', () => {
    const dir = tmp();
    deck(dir, LINES);
    replace(dir, 'shape-0', [{ text: 'line0\vline1', font_size: 10 }]);
    const out = python(dir, ['-c', "from pptx import Presentation\nprint(repr(Presentation('out.pptx').slides[0].shapes[0].text_frame.text))"]);
    expect(out.trim()).toBe("'line0\\x0bline1'");
  });

  it('keeps a proportional line spacing on an inherited font size', () => {
    const dir = tmp();
    const shapes = deck(dir, "s.shapes.title.text='Big title'; s.shapes.title.text_frame.paragraphs[0].line_spacing=0.9", 0);
    const [key, shape] = Object.entries(shapes)[0];
    replace(dir, key, shape.paragraphs);
    const out = python(dir, ['-c', "from pptx import Presentation\nprint(Presentation('out.pptx').slides[0].shapes.title.text_frame.paragraphs[0].line_spacing)"]);
    expect(out.trim()).toBe('0.9');
  });
});
