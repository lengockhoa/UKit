// The office scripts say why a file cannot be opened (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-office-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

// The test venv does not carry defusedxml.
const stub = path.join(dir, 'stub', 'defusedxml');
fs.mkdirSync(stub, { recursive: true });
fs.writeFileSync(path.join(stub, '__init__.py'), '');
fs.writeFileSync(path.join(stub, 'minidom.py'), 'from xml.dom.minidom import parse, parseString\n');
fs.writeFileSync(path.join(dir, 'locked.pptx'), Buffer.concat([Buffer.from('D0CF11E0A1B11AE1', 'hex'), Buffer.alloc(512)]));

const RUN = `import sys,runpy,os
script=sys.argv[2]
sys.path.insert(0,os.path.dirname(script))
sys.path.append(sys.argv[1])
sys.argv=sys.argv[2:]
runpy.run_path(script,run_name='__main__')`;

describe('office scripts on a password-protected file', () => {
  it.each([
    ['_shared/ooxml/scripts/unpack.py', ['locked.pptx', 'out']],
    ['_shared/ooxml/scripts/validate.py', ['.', '--original', 'locked.pptx']],
    ['pptx/scripts/inventory.py', ['locked.pptx', 'inventory.json']],
    ['pptx/scripts/rearrange.py', ['locked.pptx', 'out.pptx', '0']],
  ])('%s names the password', (script, args) => {
    const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', RUN, path.dirname(stub), path.join(SKILLS, script), ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain('password protected');
    expect(res.stderr).not.toContain('Traceback');
  });
});

const run = (script, args) => spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', RUN, path.dirname(stub), path.join(SKILLS, script), ...args], {
  cwd: dir,
  encoding: 'utf8',
  timeout: 60_000,
  env: { ...process.env, HOME: dir, USERPROFILE: dir },
});

// A package holding one part, written without pack.py so that bad parts get through.
function zipPart(name, xml) {
  fs.writeFileSync(path.join(dir, `${name}.xml`), xml);
  const res = spawnSync(cachedTestPythonSite().python, ['-I', '-c',
    'import sys,zipfile; zipfile.ZipFile(sys.argv[1], "w").write(sys.argv[2], "sheet1.xml")', `${name}.xlsx`, `${name}.xml`], { cwd: dir, encoding: 'utf8' });
  expect(res.status, res.stderr).toBe(0);
  return `${name}.xlsx`;
}

describe('office scripts on a very large part', () => {
  const rows = '<row/>'.repeat(1_800_000);

  it('unpacks and packs it byte for byte instead of building a DOM', () => {
    const sheet = `<sheetData>${rows}<!--kept--></sheetData>`;
    fs.mkdirSync(path.join(dir, 'in'));
    fs.writeFileSync(path.join(dir, 'in', 'sheet1.xml'), sheet);
    const packed = run('_shared/ooxml/scripts/pack.py', ['in', 'big.xlsx', '--force']);
    expect(packed.status, packed.stderr).toBe(0);
    const unpacked = run('_shared/ooxml/scripts/unpack.py', ['big.xlsx', 'out']);
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(unpacked.stdout).toContain('Not reformatted');
    expect(fs.readFileSync(path.join(dir, 'out', 'sheet1.xml'), 'utf8')).toBe(sheet);
  });

  // The stand-in defusedxml refuses nothing, so these refusals are the scripts' own.
  it.each([
    ['entity', `<!DOCTYPE r [<!ENTITY a "b">]><r>&a;${rows}</r>`, 'declares the XML entity'],
    ['malformed', `<r>${rows}`, 'not well-formed'],
  ])('refuses a large %s part in unpack.py and pack.py', (name, xml, message) => {
    const unpacked = run('_shared/ooxml/scripts/unpack.py', [zipPart(name, xml), `${name}-out`]);
    expect(unpacked.status).toBe(1);
    expect(unpacked.stderr).toContain(message);
    const packed = run('_shared/ooxml/scripts/pack.py', [`${name}-out`, `${name}-packed.xlsx`, '--force']);
    expect(packed.status).toBe(1);
    expect(packed.stderr).toContain(message);
    expect(fs.existsSync(path.join(dir, `${name}-packed.xlsx`))).toBe(false);
  });

  it('keeps the original bytes of a part that only indentation takes over the limit', () => {
    const sheet = `${'<a>'.repeat(40)}${'<b/>'.repeat(150_000)}${'</a>'.repeat(40)}`;
    const unpacked = run('_shared/ooxml/scripts/unpack.py', [zipPart('deep', sheet), 'deep-out']);
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(unpacked.stdout).toContain('edit it with a script');
    expect(fs.readFileSync(path.join(dir, 'deep-out', 'sheet1.xml'), 'utf8')).toBe(sheet);
  });

  it('rewrites a large hand-edited part that holds UTF-8 under an ascii declaration', () => {
    fs.mkdirSync(path.join(dir, 'edited'));
    fs.writeFileSync(path.join(dir, 'edited', 'sheet1.xml'), `<?xml version="1.0" encoding="ascii"?><r><t>Việt</t>${'<row/>'.repeat(10)}<t>${'x'.repeat(11_000_000)}</t></r>`);
    const packed = run('_shared/ooxml/scripts/pack.py', ['edited', 'edited.xlsx', '--force']);
    expect(packed.status, packed.stderr).toBe(0);
    const unpacked = run('_shared/ooxml/scripts/unpack.py', ['edited.xlsx', 'edited-out']);
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'edited-out', 'sheet1.xml'), 'utf8')).toContain('<t>Việt</t>');
  });
});

describe('validate.py without defusedxml', () => {
  it('imports pack.py and still names the password', () => {
    const res = run('_shared/ooxml/scripts/validate.py', ['.', '--original', 'locked.pptx']);
    const alone = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); import pack',
      path.join(SKILLS, '_shared/ooxml/scripts')], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
    expect(alone.status, alone.stderr).toBe(0);
    expect(res.stderr + res.stdout).toContain('password protected');
  });
});
