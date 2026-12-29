// Regressions for bugs found in the shipped skill scripts (5.2.93 bug hunt, lane 8).
import { describe, it, expect, afterAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills');
const posix = process.platform !== 'win32';
const dirs = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l8-skill-'));
  dirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

// Stand-ins for dependencies the test venv does not carry.
function stubs() {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'defusedxml'));
  fs.writeFileSync(path.join(root, 'defusedxml', '__init__.py'), '');
  fs.writeFileSync(path.join(root, 'defusedxml', 'minidom.py'), 'from xml.dom.minidom import parse, parseString\n');
  fs.writeFileSync(path.join(root, 'defusedxml', 'sax.py'), 'from xml.sax import make_parser\n');
  return root;
}

const RUN = `import sys,runpy,os
extra,script=sys.argv[1],sys.argv[2]
sys.path.insert(0,os.path.dirname(script))
if extra: sys.path.append(extra)
sys.argv=[script]+sys.argv[3:]
runpy.run_path(script,run_name='__main__')`;

function py(dir, code, args = [], env = {}) {
  return spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', code, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir, ...env },
  });
}

const run = (dir, script, args, { extra = '', env } = {}) =>
  py(dir, RUN, [extra, path.join(SKILLS, script), ...args], env);

describe('pptx rearrange.py', () => {
  it('duplicates a slide with its hyperlink and background', () => {
    const dir = tmp();
    const made = py(dir, `from pptx import Presentation
from pptx.util import Inches
from pptx.dml.color import RGBColor
p=Presentation(); s=p.slides.add_slide(p.slide_layouts[1])
f=s.background.fill; f.solid(); f.fore_color.rgb=RGBColor(0x11,0x22,0x33)
r=s.shapes.add_textbox(0,0,Inches(3),Inches(1)).text_frame.paragraphs[0].add_run(); r.text='link'
r.hyperlink.address='https://example.com/x'
p.save('in.pptx')`);
    expect(made.status, made.stderr).toBe(0);
    const res = run(dir, 'pptx/scripts/rearrange.py', ['in.pptx', 'out.pptx', '0,0']);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const check = py(dir, `from pptx import Presentation
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
for s in Presentation('out.pptx').slides:
    bad=[v for e in s._element.iter() for k,v in e.attrib.items() if k.startswith(R) and v not in s.part.rels]
    print(len(bad), s._element.cSld.bg is not None)`);
    expect(check.stdout.trim().split(/\r?\n/)).toEqual(['0 True', '0 True']);
  });
});

describe('webapp-testing with_server.py', () => {
  it.skipIf(!posix)('stops the server it started once the command ends', async () => {
    const dir = tmp();
    const port = await new Promise((resolve) => {
      const probe = net.createServer().listen(0, () => {
        const { port: free } = probe.address();
        probe.close(() => resolve(free));
      });
    });
    fs.writeFileSync(path.join(dir, 'srv.py'), `import os,socket,signal,sys
signal.alarm(20)
open('pid','w').write(str(os.getpid()))
s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); s.bind(('127.0.0.1',int(sys.argv[1]))); s.listen()
while True: s.accept()[0].close()
`);
    const res = run(dir, 'webapp-testing/scripts/with_server.py', [
      '--server', `exec "${cachedTestPythonSite().python}" -I srv.py ${port} >/dev/null 2>&1`,
      '--port', String(port), '--', 'true',
    ]);
    const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
    const running = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    await vi.waitFor(() => { if (running()) throw new Error('still running'); }, { timeout: 5000, interval: 20 }).catch(() => {});
    const alive = running();
    if (alive) process.kill(pid, 'SIGKILL');
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(alive).toBe(false);
  });
});

describe('ooxml pack.py', () => {
  it.skipIf(!posix)('keeps an existing output file when validation fails', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'in', 'word'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'in', 'word', 'document.xml'), '<?xml version="1.0"?><a><b/></a>');
    fs.writeFileSync(path.join(dir, 'report.docx'), 'ORIGINAL');
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.writeFileSync(path.join(dir, 'bin', 'soffice'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const res = run(dir, '_shared/ooxml/scripts/pack.py', ['in', 'report.docx'], {
      extra: stubs(),
      env: { PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}` },
    });
    expect(res.status, res.stderr).toBe(1);
    expect(fs.readFileSync(path.join(dir, 'report.docx'), 'utf8')).toBe('ORIGINAL');
  });

  it.skipIf(!posix)('writes into an existing output, keeping its mode and following a link', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'in'));
    fs.writeFileSync(path.join(dir, 'in', 'part.xml'), '<?xml version="1.0"?><a/>');
    fs.writeFileSync(path.join(dir, 'real.docx'), 'OLD', { mode: 0o600 });
    fs.symlinkSync('real.docx', path.join(dir, 'link.docx'));
    const res = run(dir, '_shared/ooxml/scripts/pack.py', ['in', 'link.docx', '--force'], { extra: stubs() });
    expect(res.status, res.stderr).toBe(0);
    expect(fs.lstatSync(path.join(dir, 'link.docx')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'real.docx')).subarray(0, 2).toString()).toBe('PK');
    expect(fs.statSync(path.join(dir, 'real.docx')).mode & 0o777).toBe(0o600);
  });

  it('keeps whitespace-only text in delText, instrText and xlsx t', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'in'));
    fs.writeFileSync(path.join(dir, 'in', 'part.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<r xmlns:w="urn:w">
  <w:delText> </w:delText>
  <w:instrText> </w:instrText>
  <t> </t>
</r>`);
    const res = run(dir, '_shared/ooxml/scripts/pack.py', ['in', 'out.docx', '--force'], { extra: stubs() });
    expect(res.status, res.stderr).toBe(0);
    const xml = py(dir, "import zipfile\nprint(zipfile.ZipFile('out.docx').read('part.xml').decode())").stdout;
    for (const element of ['<w:delText> </w:delText>', '<w:instrText> </w:instrText>', '<t> </t>']) {
      expect(xml).toContain(element);
    }
  });
});

describe('docs-manager init-project-docs.sh', () => {
  it.skipIf(!posix)('finds the templates of a project-local install', () => {
    const dir = tmp();
    const project = path.join(dir, 'project');
    fs.cpSync(path.join(SKILLS, 'docs-manager'), path.join(project, '.claude/skills/docs-manager'), { recursive: true });
    const res = spawnSync('bash', ['.claude/skills/docs-manager/init-project-docs.sh', 'Demo', 'me'], {
      cwd: project,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, HOME: dir },
    });
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(fs.existsSync(path.join(project, 'docs/PROJECT.md'))).toBe(true);
  });
});

// A minimal unpacked .docx whose only comment part is comments.xml.
const DOCX = `import sys,os,re
sys.path[:0]=[sys.argv[1]+'/docx', sys.argv[1]+'/_shared']; sys.path.append(sys.argv[2])
from scripts.document import Document
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
W14='http://schemas.microsoft.com/office/word/2010/wordml'
R='http://schemas.openxmlformats.org/package/2006/relationships'
O='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
C='application/vnd.openxmlformats-officedocument.wordprocessingml.'
def w(p,s):
    os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w').write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s)
over=''.join(f'<Override PartName="/word/{n}.xml" ContentType="{C}{t}+xml"/>' for n,t in [('document','document.main'),('settings','settings'),('comments','comments')])
w('src/[Content_Types].xml', f'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>{over}</Types>')
w('src/_rels/.rels', f'<Relationships xmlns="{R}"><Relationship Id="rId1" Type="{O}/officeDocument" Target="word/document.xml"/></Relationships>')
w('src/word/_rels/document.xml.rels', f'<Relationships xmlns="{R}"><Relationship Id="rId1" Type="{O}/settings" Target="settings.xml"/><Relationship Id="rId2" Type="{O}/comments" Target="comments.xml"/></Relationships>')
w('src/word/document.xml', f'<w:document xmlns:w="{W}" xmlns:w14="{W14}"><w:body><w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Hello</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p></w:body></w:document>')
w('src/word/settings.xml', f'<w:settings xmlns:w="{W}"><w:defaultTabStop w:val="720"/></w:settings>')
w('src/word/comments.xml', f'<w:comments xmlns:w="{W}" xmlns:w14="{W14}"><w:comment w:id="0" w:author="A" w:date="2020-01-01T00:00:00Z" w:initials="A"><w:p w14:paraId="11111111"><w:r><w:t>first</w:t></w:r></w:p><w:p w14:paraId="22222222"><w:r><w:t>last</w:t></w:r></w:p></w:comment></w:comments>')
`;

describe('docx Document', () => {
  it('saves a new comment in a file that only had comments.xml', () => {
    const dir = tmp();
    const res = py(dir, `${DOCX}
doc=Document('src')
p=doc['word/document.xml'].get_node(tag='w:p', contains='Hello')
doc.add_comment(p,p,'new'); doc.save('out')`, [SKILLS, stubs()]);
    expect(res.status, res.stdout + res.stderr).toBe(0);
  });

  it('threads a reply on the last paragraph of the parent comment', () => {
    const dir = tmp();
    const res = py(dir, `${DOCX}
doc=Document('src'); doc.reply_to_comment(0,'re'); doc.save('out',validate=False)
print(re.findall('paraIdParent="([0-9A-F]+)"', open('out/word/commentsExtended.xml').read()))`, [SKILLS, stubs()]);
    expect(res.stdout, res.stderr).toContain("['22222222']");
  });

  it('finds text whose space sits in its own run', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'a.xml'), `<?xml version="1.0"?>
<w:document xmlns:w="urn:w"><w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:t>world</w:t></w:r></w:p></w:document>`);
    const res = py(dir, `import sys; sys.path[:0]=[sys.argv[1]+'/docx', sys.argv[1]+'/_shared']; sys.path.append(sys.argv[2])
from scripts.utilities import XMLEditor
print(XMLEditor('a.xml').get_node(tag='w:p', contains='Hello world').tagName)`, [SKILLS, stubs()]);
    expect(res.stdout.trim(), res.stderr).toBe('w:p');
  });
});

describe('ooxml reference validation', () => {
  const R = 'http://schemas.openxmlformats.org/package/2006/relationships';
  it.each([
    ['an absolute part name', '<Relationship Id="rId1" Type="t/a" Target="/word/document.xml"/>'],
    ['an external file link', '<Relationship Id="rId1" Type="t/a" Target="word/document.xml"/><Relationship Id="rId2" Type="t/hyperlink" Target="file:///C:/x/y.xlsx" TargetMode="External"/>'],
  ])('accepts %s', (_name, relationships) => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'u', '_rels'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'u', 'word'));
    fs.writeFileSync(path.join(dir, 'u', 'word', 'document.xml'), '<a/>');
    fs.writeFileSync(path.join(dir, 'u', '_rels', '.rels'), `<Relationships xmlns="${R}">${relationships}</Relationships>`);
    const res = py(dir, `import sys; sys.path.insert(0, sys.argv[1]+'/_shared/ooxml/scripts')
from validation.base import BaseSchemaValidator
print(BaseSchemaValidator('u','o.docx').validate_file_references())`, [SKILLS]);
    expect(res.stdout.trim(), res.stderr).toBe('True');
  });
});

describe('docx validation output', () => {
  it('prints the paragraph summary on a cp1252 stdout', () => {
    const dir = tmp();
    const res = py(dir, `import sys,io; sys.path.insert(0, sys.argv[1]+'/_shared/ooxml/scripts')
sys.stdout=io.TextIOWrapper(sys.stdout.buffer, encoding='cp1252')
from validation.docx import DOCXSchemaValidator as V
v=V.__new__(V); v.count_paragraphs_in_original=lambda:1; v.count_paragraphs_in_unpacked=lambda:2
v.compare_paragraph_counts()`, [SKILLS]);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain('Paragraphs: 1 -> 2 (+1)');
  });
});
