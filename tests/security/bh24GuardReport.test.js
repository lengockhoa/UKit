// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';
import { assessIncident } from '../../template_project/.claude/ukit/security/incident.mjs';
import { discoverProject } from '../../template_project/.claude/ukit/security/discover.mjs';
import { importReport } from '../../template_project/.claude/ukit/security/import.mjs';
import { PROVIDERS, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('security scan report states', () => {
  it('closes the findings of a file that was deleted since the last scan', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-report-'));
    dirs.push(tmp);
    const root = path.join(tmp, 'proj');
    const home = path.join(tmp, 'home');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(home);
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"x","version":"1.0.0"}\n');
    fs.writeFileSync(path.join(root, 'src/old.js'), `const key = "${'AKIA' + 'Q3EGRIT7MZ5HV2XK'}";\n`);
    const scan = async () => {
      let out = '';
      await main(['scan', '--offline', '--json'], { cwd: root, env: { HOME: home, PATH: process.env.PATH }, homeDir: home, stdout: (s) => { out += s; } });
      return JSON.parse(out).findings.filter((f) => f.location?.file === 'src/old.js');
    };
    const before = await scan();
    expect(before.length).toBeGreaterThan(0);
    fs.rmSync(path.join(root, 'src/old.js'));
    const after = await scan();
    expect(after.map((f) => f.status)).toEqual(before.map(() => 'fixed'));
  }, 60000);

  it.skipIf(process.platform === 'win32')('does not count a semgrep run that could not load its rules as completed', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-semgrep-'));
    dirs.push(tmp);
    const bin = path.join(tmp, 'semgrep');
    const reply = JSON.stringify({ errors: [{ code: 7, level: 'error', message: 'invalid configuration file found' }], results: [] });
    fs.writeFileSync(bin, `#!/bin/sh\ncase "$1" in --version) echo 1.90.0; exit 0;; esac\necho '${reply}'\nexit 7\n`, { mode: 0o755 });
    const semgrep = Object.values(PROVIDERS).find((p) => p.id === 'semgrep');
    const r = await runProvider(semgrep, { root: tmp, bins: { semgrep: bin }, semgrepConfig: '.semgrep.yml' });
    expect(r.status).toBe('failed');
  });

  it('keeps a semgrep run completed when only one of the scanned files timed out', () => {
    const semgrep = Object.values(PROVIDERS).find((p) => p.id === 'semgrep');
    const warned = [];
    const run = (scanned) => semgrep.parse(JSON.stringify({ errors: [{ level: 'error', type: 'Timeout', path: 'a.js' }], results: [], paths: { scanned } }), { root: os.tmpdir(), warn: (w) => warned.push(w) });
    run(['a.js', 'b.js']);
    expect(warned).toEqual([]);
    run(['a.js']);
    expect(warned).toEqual(['unexpected-shape']);
  });
});

describe('cut-off imported reports', () => {
  const item = '<ReportItem pluginID="1" pluginName="Weak TLS" severity="3"></ReportItem>';
  const nessus = `<NessusClientData_v2><Report><ReportHost name="h">${item}</ReportHost></Report></NessusClientData_v2>`;
  it.each([
    ['nessus', nessus.slice(0, nessus.indexOf('</ReportHost>'))],
    ['csv', 'Title,Severity\nWeak TLS,High\n"Old Open'],
    ['csv', 'Title,Severity,Host\nWeak TLS,High,a\nOld Open,Hi'],
    ['burp-html', '<html><head><title>Burp Scanner Report</title></head><body><span class="BODH0" id="1">1. X</span>'],
  ])('warns for %s, so compare does not close findings on it', (format, text) => {
    expect(importReport(text, { format }).warnings.join(' ')).toContain('cut off');
  });

  it.each(['Old Open,Low', 'Old Open', 'Old Open,High,b'])('does not warn for a CSV ending %j without a newline', (row) => {
    expect(importReport(`Title,Severity,Host\nWeak TLS,High,a\n${row}`, { format: 'csv' }).warnings.join(' ')).not.toContain('cut off');
  });

  const burp = '<html><head><title>Burp Scanner Report</title></head><body><span class="BODH0" id="1">1. X</span></body></html>';
  it('accepts blanks and whole comments after the closing html tag', () => {
    expect(importReport(`${burp}\n<!-- a <!-- b -->\n<!-- c -->\n`, { format: 'burp-html' }).warnings.join(' ')).not.toContain('cut off');
  });

  it('reads a page full of unclosed comments in linear time', () => {
    const started = Date.now();
    expect(importReport(burp + '</html><!--'.repeat(20000), { format: 'burp-html' }).warnings.join(' ')).toContain('cut off');
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('does not warn for a complete report', () => {
    expect(importReport(nessus).warnings).toEqual([]);
    const burp = '<html><head><title>Burp Scanner Report</title></head><body><span class="BODH0" id="1">1. X</span></body>';
    for (const end of ['</html>', '</html>\n<!-- saved -->\n', '</html >\x1a']) {
      expect(importReport(burp + end, { format: 'burp-html' }).warnings).toEqual([]);
    }
  });
});

describe('incident assessment of new folders', () => {
  it('names a new CI workflow and script even when their whole folder is untracked', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-incident-'));
    dirs.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    for (const f of ['.github/workflows/x.yml', 'public/up/s.php']) {
      fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), 'x\n');
    }
    const r = await assessIncident(root, { write: false });
    expect(r.evidence.filter((e) => e.kind === 'uncommitted-sensitive-change').map((e) => e.file).sort())
      .toEqual(['.github/workflows/x.yml', 'public/up/s.php']);
  });

  it('keeps the shorter listing and says so when the full one is too large', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-incident-'));
    dirs.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    fs.writeFileSync(path.join(root, 'evil.sh'), 'x\n');
    fs.mkdirSync(path.join(root, 'data'));
    for (let i = 0; i < 20; i += 1) fs.writeFileSync(path.join(root, 'data', `file-${i}.txt`), '');
    const r = await assessIncident(root, { write: false, listingCap: 64 });
    expect(r.evidence.map((e) => e.file)).toContain('evil.sh');
    expect(r.limitations.join(' ')).toMatch(/too many new files/);
  });

  it('does not report an un-ignored virtualenv as a compromise, and says what it skipped', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-incident-'));
    dirs.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    fs.mkdirSync(path.join(root, 'venv/lib'), { recursive: true });
    for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(root, `venv/lib/m${i}.so`), 'x');
    const r = await assessIncident(root, { write: false, discovery: { files: [] } });
    expect(r.evidence).toEqual([]);
    expect(r.limitations.join(' ')).toContain('venv/');
  });

  it('counts every reportable file it skips under a package folder, not only executables', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-incident-'));
    dirs.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    fs.mkdirSync(path.join(root, 'node_modules/p/.husky'), { recursive: true });
    for (const f of ['evil.service', 'a.timer', '.npmrc', '.husky/pre-commit', 'Dockerfile', 'package-lock.json', 'readme.md']) fs.writeFileSync(path.join(root, 'node_modules/p', f), 'x');
    const r = await assessIncident(root, { write: false, discovery: { files: [] } });
    expect(r.limitations.join(' ')).toMatch(/\b6 new executable or sensitive file\(s\)[^]*node_modules\//);
  });
});

describe('mobile discovery', () => {
  it.each([
    ['android', { 'app/src/main/AndroidManifest.xml': '<manifest/>' }, true],
    ['react-native', { 'package.json': '{"dependencies":{"react-native":"0.76.0"}}' }, true],
    ['flutter', { 'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n' }, true],
    ['web', { 'package.json': '{"dependencies":{"react":"19.0.0"}}' }, false],
    ['python comment', { 'requirements.txt': 'flask\n# demo for expo show\n' }, false],
    ['pyproject prose', { 'pyproject.toml': '[project]\ndescription = "backend for a react-native client"\n' }, false],
    ['pom prose', { 'pom.xml': '<description>API for our expo app</description>' }, false],
    ['fixture manifest', { 'tests/fixtures/AndroidManifest.xml': '<manifest/>' }, false],
  ])('%s project: mobile signal', (_name, files, mobile) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-mobile-'));
    dirs.push(root);
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), text);
    }
    expect(discoverProject(root).signals.includes('mobile')).toBe(mobile);
  });
});
