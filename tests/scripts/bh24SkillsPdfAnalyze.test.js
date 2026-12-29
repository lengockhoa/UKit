// pdf-processing-pro/scripts/analyze_form.py on hierarchical field names (5.2.x bug hunt 24).
// pypdf is not part of the test venv, so the reader is a stand-in.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pdf-processing-pro/scripts');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-analyze-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const STUB = `
addr = {'/T': 'addr', '/FT': '/Tx', '/Ff': 2, '/MaxLen': 33}
class Node(dict):
    def get_object(self): return self
city = Node({'/T': 'city', '/Parent': addr, '/V': 'Hanoi'})
addr['/Kids'] = [city]
class PdfReader:
    def __init__(self, path): self.pages = [1]
    def get_fields(self): return {'addr': Node(addr), 'addr.city': city}
`;

describe('pdf-processing-pro analyze_form.py', () => {
  it('lists a child field with the type and flags of its parent, and not the parent', () => {
    fs.writeFileSync(path.join(dir, 'pypdf.py'), STUB);
    fs.writeFileSync(path.join(dir, 'form.pdf'), '');
    const res = spawnSync(cachedTestPythonSite().python, ['-I', '-B', '-c', `import sys,runpy
sys.path.insert(0,sys.argv[1])
sys.argv=[sys.argv[2],'form.pdf']
runpy.run_path(sys.argv[0],run_name='__main__')`, dir, path.join(SCRIPTS, 'analyze_form.py')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual({
      'addr.city': { name: 'addr.city', type: 'text', required: true, readonly: false, value: 'Hanoi', max_length: 33 },
    });
  });
});
