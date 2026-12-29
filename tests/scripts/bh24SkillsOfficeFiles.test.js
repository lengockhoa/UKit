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

describe('office scripts on a very large part', () => {
  it('unpacks and packs it byte for byte instead of building a DOM', () => {
    const run = (script, args) => spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', RUN, path.dirname(stub), path.join(SKILLS, script), ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
    const sheet = `<sheetData>${'<row/>'.repeat(1_800_000)}<!--kept--></sheetData>`;
    fs.mkdirSync(path.join(dir, 'in'));
    fs.writeFileSync(path.join(dir, 'in', 'sheet1.xml'), sheet);
    const packed = run('_shared/ooxml/scripts/pack.py', ['in', 'big.xlsx', '--force']);
    expect(packed.status, packed.stderr).toBe(0);
    const unpacked = run('_shared/ooxml/scripts/unpack.py', ['big.xlsx', 'out']);
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(unpacked.stdout).toContain('Not reformatted');
    expect(fs.readFileSync(path.join(dir, 'out', 'sheet1.xml'), 'utf8')).toBe(sheet);
  });
});
