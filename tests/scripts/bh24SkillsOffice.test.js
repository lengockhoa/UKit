// Regressions for bugs found in the shipped docx / pptx / pdf skills (5.2.x bug hunt 24).
// python-docx and defusedxml are not part of the test venv: documents are written
// by hand and defusedxml is a stand-in over the standard parsers.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills');
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const dirs = [];

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function write(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

// A temp dir holding the docx skill the way it is installed (ooxml linked in).
function workdir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-office-'));
  dirs.push(dir);
  write(dir, {
    'shim/defusedxml/__init__.py': '',
    'shim/defusedxml/minidom.py': 'from xml.dom.minidom import parse, parseString\n',
    'shim/defusedxml/sax.py': 'from xml.sax import make_parser\n',
  });
  fs.cpSync(path.join(SKILLS, 'docx/scripts'), path.join(dir, 'docx/scripts'), { recursive: true });
  fs.cpSync(path.join(SKILLS, '_shared/ooxml'), path.join(dir, 'docx/ooxml'), { recursive: true });
  return dir;
}

function py(dir, code, args = []) {
  const prelude = `import sys\nsys.path[:0]=[${JSON.stringify(path.join(dir, 'shim'))}, ${JSON.stringify(path.join(dir, 'docx'))}]\n`;
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', prelude + code, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  });
  expect(res.status, res.stderr).toBe(0);
  return res.stdout;
}

const xml = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;

function unpackedDocx(dir, body, parts = {}) {
  write(path.join(dir, 'un'), {
    '[Content_Types].xml': xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'),
    'word/document.xml': xml(`<w:document xmlns:w="${W_NS}"><w:body>${body}</w:body></w:document>`),
    'word/settings.xml': xml(`<w:settings xmlns:w="${W_NS}"></w:settings>`),
    'word/_rels/document.xml.rels': xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'settings', 'settings.xml')}</Relationships>`),
    ...parts,
  });
}

const run = (text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;

describe('docx document.py', () => {
  it('marks a new paragraph copied from one with Word 2023 run properties', () => {
    const dir = workdir();
    const out = py(dir, `
from scripts.document import DocxXMLEditor
print(DocxXMLEditor.suggest_paragraph('<w:p><w:pPr><w:rPr><w14:ligatures w14:val="standardContextual"/></w:rPr></w:pPr><w:r><w:t>New item, m²:120</w:t></w:r></w:p>'))
`);
    expect(out).toContain('<w14:ligatures w14:val="standardContextual"/></w:rPr></w:pPr><w:ins><w:r>');
    expect(out).not.toContain('xmlns');
  });

  it('deletes a paragraph with a hyperlink without putting the link inside w:del', () => {
    const dir = workdir();
    unpackedDocx(dir, `<w:p>${run('See ')}<w:hyperlink w:anchor="top">${run('the appendix')}</w:hyperlink><w:fldSimple w:instr="PAGE">${run('7')}</w:fldSimple>${run(' here.')}</w:p>`);
    const out = py(dir, `
from scripts.document import Document
doc = Document('un')
editor = doc['word/document.xml']
editor.suggest_deletion(editor.get_node(tag='w:p'))
dom = editor.dom
print(sum(len(d.getElementsByTagName('w:hyperlink')) + len(d.getElementsByTagName('w:fldSimple')) for d in dom.getElementsByTagName('w:del')))
print(''.join(t.firstChild.data for t in dom.getElementsByTagName('w:delText')))
print(len(dom.getElementsByTagName('w:t')), len(dom.getElementsByTagName('w:del')))
`);
    expect(out.trim().split('\n').slice(-3)).toEqual(['0', 'See the appendix7 here.', '0 4']);
  });

  it('replies to a comment that has no w14:paraId', () => {
    const dir = workdir();
    unpackedDocx(dir, `<w:p><w:commentRangeStart w:id="0"/>${run('Due in 30 days.')}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>`, {
      'word/comments.xml': xml(`<w:comments xmlns:w="${W_NS}"><w:comment w:id="0" w:author="Ann"><w:p>${run('Please check')}</w:p></w:comment></w:comments>`),
    });
    const out = py(dir, `
from scripts.document import Document
doc = Document('un')
doc.reply_to_comment(parent_comment_id=0, text='Checked')
ids = [c.getElementsByTagName('w:p')[-1].getAttribute('w14:paraId') for c in doc['word/comments.xml'].dom.getElementsByTagName('w:comment')]
entries = doc['word/commentsExtended.xml'].dom.getElementsByTagName('w15:commentEx')
print(all(ids), [e.getAttribute('w15:paraId') for e in entries] == ids)
print(entries[-1].getAttribute('w15:paraIdParent') == ids[0])
`);
    expect(out.trim().split('\n').slice(-2)).toEqual(['True True', 'True']);
  });
  it('keeps the field instruction element right when a field is deleted or restored', () => {
    const dir = workdir();
    const fld = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const field = (tag) => `${fld('begin')}<w:r><w:${tag}> PAGE </w:${tag}></w:r>${fld('end')}`;
    unpackedDocx(dir, `<w:p><w:del w:id="7" w:author="Ann">${field('delInstrText')}</w:del></w:p>`
      + `<w:p><w:ins w:id="8" w:author="Ann">${field('instrText')}</w:ins></w:p><w:p>${field('instrText')}</w:p>`);
    const out = py(dir, `
from scripts.document import Document
editor = Document('un')['word/document.xml']
first, second, third = editor.dom.getElementsByTagName('w:p')
editor.revert_deletion(first)
editor.revert_insertion(second)
editor.suggest_deletion(third)
for node in (first.getElementsByTagName('w:ins')[0], second.getElementsByTagName('w:del')[0], third):
    print(len(node.getElementsByTagName('w:instrText')), len(node.getElementsByTagName('w:delInstrText')))
`);
    expect(out.trim().split('\n').slice(-3)).toEqual(['1 0', '0 1', '0 1']);
  });

  it('never puts w:del inside a run whose text box holds a hyperlink', () => {
    const dir = workdir();
    const box = `<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:textbox><w:txbxContent><w:p><w:hyperlink w:anchor="top">${run('link')}</w:hyperlink></w:p></w:txbxContent></v:textbox></w:pict></w:r>`;
    unpackedDocx(dir, `<w:p>${run('A ')}${box}${run(' end')}</w:p>`);
    const out = py(dir, `
from scripts.document import Document
editor = Document('un')['word/document.xml']
editor.suggest_deletion(editor.dom.getElementsByTagName('w:p')[0])
print(sum(len(r.getElementsByTagName('w:del')) for r in editor.dom.getElementsByTagName('w:r')))
`);
    expect(out.trim().split('\n').pop()).toBe('0');
  });

  it('does not repeat text-box text when a deletion is rejected', () => {
    const dir = workdir();
    const gone = (text) => `<w:r><w:delText xml:space="preserve">${text}</w:delText></w:r>`;
    const box = `<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:textbox><w:txbxContent><w:p>${gone('box')}</w:p></w:txbxContent></v:textbox></w:pict></w:r>`;
    unpackedDocx(dir, `<w:p><w:del w:id="1" w:author="Ann">${gone('A ')}${box}${gone(' end')}</w:del></w:p>`);
    const out = py(dir, `
from scripts.document import Document
editor = Document('un')['word/document.xml']
editor.revert_deletion(editor.dom.getElementsByTagName('w:p')[0])
print(''.join(t.firstChild.data for t in editor.dom.getElementsByTagName('w:t')))
`);
    expect(out.trim().split('\n').pop()).toBe('A box end');
  });

  it('gives the deleted list number of a paragraph an id and an author', () => {
    const dir = workdir();
    unpackedDocx(dir, `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run('Item')}</w:p>`);
    const out = py(dir, `
from scripts.document import Document
editor = Document('un', author='Claude')['word/document.xml']
editor.suggest_deletion(editor.get_node(tag='w:p'))
marker = editor.dom.getElementsByTagName('w:rPr')[0].getElementsByTagName('w:del')[0]
print(bool(marker.getAttribute('w:id')), marker.getAttribute('w:author'))
`);
    expect(out.trim().split('\n').pop()).toBe('True Claude');
  });
});

describe('ooxml unpack.py and pack.py', () => {
  it.each(['utf-16', 'iso-8859-1'])('handle an XML part encoded as %s', (encoding) => {
    const dir = workdir();
    const scripts = path.join(SKILLS, '_shared/ooxml/scripts');
    const out = py(dir, `
import os, runpy, sys, zipfile
encoding, scripts = sys.argv[1], sys.argv[2]
part = ('<?xml version="1.0" encoding="%s"?><a>caf\\u00e9</a>' % encoding).encode(encoding)
with zipfile.ZipFile('in.docx', 'w') as z:
    z.writestr('customXml/item1.xml', part)
sys.argv = ['unpack.py', 'in.docx', 'un']
runpy.run_path(os.path.join(scripts, 'unpack.py'), run_name='__main__')
os.makedirs('src/customXml')
open('src/customXml/item1.xml', 'wb').write(part)
sys.path.insert(0, scripts)
from pack import condense_xml
condense_xml('src/customXml/item1.xml')
from xml.dom.minidom import parse
for name in ('un/customXml/item1.xml', 'src/customXml/item1.xml'):
    print(ascii(parse(name).documentElement.firstChild.data.strip()))
`, [encoding, scripts]);
    expect(out.trim().split('\n').slice(-2)).toEqual(["'caf\\xe9'", "'caf\\xe9'"]);
  });
});

describe('ooxml parts holding UTF-8 under another declared encoding', () => {
  it.each(['ascii', 'ISO-8859-1', 'UTF-16'])('keep their text when declared %s', (encoding) => {
    const dir = workdir();
    const scripts = path.join(SKILLS, '_shared/ooxml/scripts');
    const out = py(dir, `
import os, runpy, sys, zipfile
encoding, scripts = sys.argv[1], sys.argv[2]
part = ('<?xml version="1.0" encoding="%s"?><a>caf\\u00e9</a>' % encoding).encode('utf-8')
with zipfile.ZipFile('in.docx', 'w') as z:
    z.writestr('customXml/item1.xml', part)
sys.argv = ['unpack.py', 'in.docx', 'un']
runpy.run_path(os.path.join(scripts, 'unpack.py'), run_name='__main__')
os.makedirs('src/customXml')
open('src/customXml/item1.xml', 'wb').write(part)
sys.path.insert(0, scripts)
from pack import condense_xml
condense_xml('src/customXml/item1.xml')
from xml.dom.minidom import parse
for name in ('un/customXml/item1.xml', 'src/customXml/item1.xml'):
    print(ascii(parse(name).documentElement.firstChild.data.strip()))
`, [encoding, scripts]);
    expect(out.trim().split('\n').slice(-2)).toEqual(["'caf\\xe9'", "'caf\\xe9'"]);
  });
});

describe('pdf forms.md', () => {
  it('names scripts that exist', () => {
    const doc = fs.readFileSync(path.join(SKILLS, 'pdf/forms.md'), 'utf8');
    const named = [...doc.matchAll(/python (scripts\/[\w.]+)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(5);
    expect(named.filter((name) => !fs.existsSync(path.join(SKILLS, 'pdf', name)))).toEqual([]);
  });
});

describe('skill scripts on the Python macOS ships (3.9)', () => {
  it('use no newer syntax', () => {
    const dir = workdir();
    const out = py(dir, `
import ast, pathlib, sys
for file in pathlib.Path(sys.argv[1]).rglob('*.py'):
    try:
        ast.parse(file.read_bytes(), feature_version=(3, 9))
    except SyntaxError as error:
        print(file.name, error.msg)
print('checked')
`, [SKILLS]);
    expect(out.trim()).toBe('checked');
  });
});

describe('ooxml round trips with escaped control characters', () => {
  it('keep line breaks and tabs in attributes and carriage returns in text', () => {
    const dir = workdir();
    unpackedDocx(dir, '<w:p><w:r><w:pict descr="one&#10;two&#9;three&#13;four"/></w:r><w:r><w:t>first&#13;second</w:t></w:r></w:p>');
    const out = py(dir, `
import os, runpy, sys, zipfile
from xml.dom.minidom import parseString
scripts = sys.argv[1]
def run(script, *args):
    sys.argv = [script, *args]
    runpy.run_path(os.path.join(scripts, script), run_name='__main__')
with zipfile.ZipFile('in.docx', 'w') as z:
    z.write('un/word/document.xml', 'word/document.xml')
run('unpack.py', 'in.docx', 'out')
from scripts.utilities import XMLEditor
editor = XMLEditor('out/word/document.xml')
editor.save()
editor.save()
run('pack.py', 'out', 'back.docx', '--force')
dom = parseString(zipfile.ZipFile('back.docx').read('word/document.xml'))
print(ascii(dom.getElementsByTagName('w:pict')[0].getAttribute('descr')))
print(ascii(dom.getElementsByTagName('w:t')[0].firstChild.data))
`, [path.join(SKILLS, '_shared/ooxml/scripts')]);
    expect(out.trim().split('\n').slice(-2)).toEqual(["'one\\ntwo\\tthree\\rfour'", "'first\\rsecond'"]);
  });
});

describe('docx ooxml.md picture example', () => {
  it('neither overwrites a picture nor lists png twice', () => {
    const md = fs.readFileSync(path.join(SKILLS, 'docx/ooxml.md'), 'utf8');
    const example = md.slice(md.indexOf('### Inserting Images'), md.indexOf('### Getting Nodes'));
    expect(example).toContain('taken = {f.lower() for f in os.listdir(media_dir)}');
    expect(example).toContain("while f'image{n}.png' in taken");
    expect(example).toContain("d.getAttribute('Extension').lower() == 'png'");
    expect(example).not.toMatch(/media\/image1\.png|docPr id="1"/);
  });
});
