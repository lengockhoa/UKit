import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPTS = path.join(REPO, 'template_project', '.claude', 'skills', '_shared', 'ooxml', 'scripts');
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const hasLxml = spawnSync(PYTHON, ['-c', 'import lxml.etree'], { timeout: 30000 }).status === 0;

const CHECK = `
import sys, pathlib, tempfile
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
from validation.docx import DOCXSchemaValidator
with tempfile.TemporaryDirectory() as work:
    root = pathlib.Path(work)
    (root / "word").mkdir()
    (root / "word" / "document.xml").write_text('<d xmlns="urn:x"><!-- note --><?pi x?><p/></d>')
    sys.exit(0 if DOCXSchemaValidator(root, root / "o.docx").validate_unique_ids() else 1)
`;

describe.skipIf(!hasLxml)('docx validation of a part holding an XML comment', () => {
  it('passes the unique ID check', () => {
    const run = spawnSync(PYTHON, ['-I', '-c', CHECK, SCRIPTS], { encoding: 'utf8', timeout: 60000 });
    expect(run.stdout + run.stderr).not.toContain('not iterable');
    expect(run.status).toBe(0);
  });
});
