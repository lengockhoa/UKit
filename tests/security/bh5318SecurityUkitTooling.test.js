// UKit's own installed tooling (recorded in .claude/ukit/.ukit/install.json) is not the project's code:
// it is protected from edits, so findings in it could never be fixed and kept every project's gate at FAIL.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';

let root; let home;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh5318-sec-'))); home = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5318-home-')); });
afterEach(() => { for (const d of [root, home]) fs.rmSync(d, { recursive: true, force: true }); });
const cli = async (...args) => { let out = ''; const code = await main([...args, '--offline', '--json'], { cwd: root, homeDir: home, stdout: (s) => { out += s; } }); return { code, json: JSON.parse(out) }; };
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const RISKY = "import fs from 'node:fs';\nexport function h(req) {\n  return fs.readFileSync(req.query.file, 'utf8');\n}\n";
// outside .claude/ukit (always skipped as UKit runtime), so these cases test the install-manifest lane on its own
const MANAGED = '.claude/hooks/ukit-helper.mjs';
const manifest = () => put('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files: [{ p: MANAGED, t: 'config', h: 'x' }, { p: '.codex/ukit', t: 'link' }] }));
const files = (json) => json.findings.map((f) => f.location?.file);

describe('security scan leaves UKit tooling out', () => {
  it('skips manifest-listed UKit files but still scans the owner code and owner hooks', async () => {
    put('package.json', '{"name":"p","version":"1.0.0"}\n');
    manifest(); put(MANAGED, RISKY); put('src/api.js', RISKY); put('.claude/hooks/own-hook.mjs', RISKY);
    const { json } = await cli('quick');
    expect(files(json)).not.toContain(MANAGED);
    expect(files(json)).toEqual(expect.arrayContaining(['src/api.js', '.claude/hooks/own-hook.mjs']));
  });

  it('drops findings an older scan raised in UKit tooling and keeps scanning it without a manifest', async () => {
    put('package.json', '{"name":"p","version":"1.0.0"}\n');
    put(MANAGED, RISKY);
    const first = await cli('quick');
    expect(files(first.json)).toContain(MANAGED); // no install manifest: nothing is treated as UKit tooling
    manifest();
    const second = await cli('quick');
    expect(files(second.json)).not.toContain(MANAGED);
    const gate = await cli('gate');
    expect(JSON.stringify(gate.json)).not.toContain(MANAGED);
  });
});
