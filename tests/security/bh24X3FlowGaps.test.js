import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { acquireTool } from '../../template_project/.claude/ukit/security/acquire.mjs';
import { providerById, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';
import { assessIncident } from '../../template_project/.claude/ukit/security/incident.mjs';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x3-gaps-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const value = () => crypto.randomBytes(18).toString('base64url');
const filesOf = (id, report) => providerById(id).parse(JSON.stringify(report), { root }).map((f) => f.file);
const secrets = async (name, content) => {
  fs.writeFileSync(path.join(root, name), content);
  const r = await runProvider(providerById('builtin-secrets'), { root, files: [name] });
  return { found: r.findings.map((f) => `${f.ruleId}:${f.line}`), warnings: r.warnings };
};
const longLine = () => `var a="${'x '.repeat(1200)}";secret="${value()}";`;

it('keeps the file of a checkov finding, with or without the absolute path', () => {
  const report = (extra) => ({ results: { failed_checks: [{ check_id: 'CKV_1', file_path: '/infra/main.tf', ...extra }] } });
  expect(filesOf('checkov', report({ file_abs_path: path.join(root, 'infra/main.tf') }))).toEqual(['infra/main.tf']);
  expect(filesOf('checkov', report({}))).toEqual(['infra/main.tf']);
  expect(filesOf('checkov', report({ file_path: '/../x.tf' }))).toEqual([undefined]);
});

it('keeps the file of a grype folder scan and names no project file for an image scan', () => {
  const report = (type) => ({ source: { type }, matches: [{ vulnerability: { id: 'CVE-2024-0001' }, artifact: { name: 'a', version: '1', locations: [{ path: '/web/yarn.lock' }] } }] });
  expect(filesOf('grype', report('directory'))).toEqual(['web/yarn.lock']);
  expect(filesOf('grype', report('image'))).toEqual([undefined]);
});

it('reports every value assigned to the same name, once per value', async () => {
  const [a, b] = [value(), value()];
  const line = (v) => `x = { secret: "${v}" }\n`;
  expect((await secrets('c.js', line(a) + line(b) + line(a))).found).toEqual(['generic-high-entropy-assignment:1', 'generic-high-entropy-assignment:2']);
});

it('reads a dotenv file saved as UTF-16', async () => {
  const text = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`SECRET="${value()}"\r\n`, 'utf16le')]);
  expect((await secrets('.env', text)).found).toEqual(['env-file-committed:1', 'generic-high-entropy-assignment:1']);
});

it('says which files the secret scan did not read in full', async () => {
  expect((await secrets('long.js', longLine())).warnings).toEqual(['1 file(s) have lines over 500 characters, checked only in part: long.js']);
  expect((await secrets('big.js', '// filler\n'.repeat(120000))).warnings).toEqual(['1 file(s) over 1 MiB were not read by the builtin checks: big.js']);
  expect((await secrets('ok.js', 'const a = 1;\n')).warnings).toEqual([]);
  expect((await secrets('README.md', longLine())).warnings).toEqual([]);
});

it('shows the gap in the first scan, in a scan answered from the cache and in an incident report', async () => {
  fs.writeFileSync(path.join(root, 'long.js'), longLine());
  const homeDir = path.join(root, 'home');
  const gap = '1 file(s) have lines over 500 characters, checked only in part: long.js';
  for (let i = 0; i < 2; i++) {
    let out = '';
    await main(['scan', '--offline'], { cwd: root, homeDir, env: { PATH: '' }, stdout: { write: (s) => { out += s; } } });
    expect(out).toContain(`warning: ${gap}`);
  }
  expect((await assessIncident(root, { write: false })).limitations).toContain(gap);
});

it('installs a tool once when several runs download it together, and replaces a damaged install', async () => {
  const body = Buffer.from('#!/bin/sh\necho demo 1.0\n');
  const waiting = []; let together = 4;
  const server = http.createServer((req, res) => { waiting.push(res); if (waiting.length === together) for (const r of waiting.splice(0)) r.end(body); });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const before = process.env.UKIT_SECURITY_TEST_BASEURL;
  process.env.UKIT_SECURITY_TEST_BASEURL = `http://127.0.0.1:${server.address().port}`;
  try {
    const pins = { demo: { version: '1.0', binary: 'demo', raw: true, base: '', assets: { 'linux-x64': ['demo.bin', crypto.createHash('sha256').update(body).digest('hex')] } } };
    const install = () => acquireTool('demo', { toolsDir: path.join(root, 'tools'), platform: 'linux', arch: 'x64', pins });
    const all = await Promise.all(Array.from({ length: together }, install));
    expect(all.map((r) => r.ok)).toEqual([true, true, true, true]);
    fs.writeFileSync(all[0].path, 'damaged');
    together = 1;
    expect((await install()).ok).toBe(true);
    expect(fs.readFileSync(all[0].path)).toEqual(body);
    // a run that is replacing the same damaged folder makes a removal in place fail
    const finalDir = path.dirname(all[0].path); const { rmSync } = fs;
    vi.spyOn(fs, 'rmSync').mockImplementation((p, o) => { if (p === finalDir) throw Object.assign(new Error('ENOTEMPTY'), { code: 'ENOTEMPTY' }); return rmSync(p, o); });
    fs.writeFileSync(all[0].path, 'damaged');
    expect((await install()).ok).toBe(true);
    expect(fs.readFileSync(all[0].path)).toEqual(body);
    expect(fs.readdirSync(path.join(root, 'tools'))).toEqual(['demo']);
  } finally {
    vi.restoreAllMocks();
    if (before === undefined) delete process.env.UKIT_SECURITY_TEST_BASEURL; else process.env.UKIT_SECURITY_TEST_BASEURL = before;
    await new Promise((ok) => { server.close(ok); server.closeAllConnections?.(); });
  }
});
