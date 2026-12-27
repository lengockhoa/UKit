// verify settles each finding before the gate reads it: one finding is never "fix-not-verified" and "verified" at once.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';

let root; let home;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'n1-sec-'))); home = fs.mkdtempSync(path.join(os.tmpdir(), 'n1-home-')); });
afterEach(() => { for (const d of [root, home]) fs.rmSync(d, { recursive: true, force: true }); });
const cli = async (...args) => { let out = ''; const code = await main([...args, '--offline', '--json'], { cwd: root, homeDir: home, stdout: (s) => { out += s; } }); return { code, json: JSON.parse(out) }; };
const put = (text) => fs.writeFileSync(path.join(root, 'a.js'), text);
const latest = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/security/reports/latest.json'), 'utf8'));
const LEAK = 'const password = "q8Zr2LmX9vTn4KpW7yBd";\n';
const unverified = (gate) => gate.reasons.filter((x) => x.startsWith('fix-not-verified'));

describe('security verify output', () => {
  it('a verified fix is verified in the gate and in the stored report too', async () => {
    put(LEAK); await cli('scan'); put('const password = process.env.PASSWORD;\n');
    const { json } = await cli('verify');
    expect(json.verified).toEqual([expect.stringMatching(/: verified$/)]);
    for (const report of [json, latest()]) {
      expect(unverified(report.gate)).toEqual([]);
      expect(report.gate.closure).toMatchObject({ FIXED_AND_VERIFIED: 1, unverifiedFixes: 0 });
      expect(report.findings.map((f) => f.status)).toEqual(['verified']);
    }
  });
  it('a failing regression test leaves it unverified everywhere', async () => {
    put(LEAK); await cli('scan'); put('const password = process.env.PASSWORD;\n');
    const { json, code } = await cli('verify', '--test', 'node -e process.exit(1)');
    expect(code).toBe(2);
    expect(json.testExit).toBe(1);
    expect(json.verified).toEqual([expect.stringMatching(/: fixed$/)]);
    expect(unverified(json.gate)).toHaveLength(1);
  });
  it('a finding that came back is reported as confirmed', async () => {
    put(LEAK); await cli('scan'); put('const x = 1;\n'); await cli('scan'); put(LEAK);
    const { json } = await cli('verify');
    expect(json.verified).toEqual([expect.stringMatching(/: (?:confirmed|suspected)$/)]);
    expect(json.gate.closure.open).toBe(1);
  });
});
