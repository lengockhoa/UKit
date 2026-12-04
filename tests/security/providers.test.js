import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROVIDERS, providerById, selectProviders, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';
import { discoverProject } from '../../template_project/.claude/ukit/security/discover.mjs';
import { planCoverage } from '../../template_project/.claude/ukit/security/registry.mjs';

let root; let bins;
const w = (rel, text = '') => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const fake = (name, js) => { const p = path.join(bins, name); fs.writeFileSync(p, `#!/usr/bin/env node\n${js}\n`, { mode: 0o755 }); return p; };
const posix = process.platform !== 'win32';
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prov-'))); bins = fs.mkdtempSync(path.join(os.tmpdir(), 'bins-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(bins, { recursive: true, force: true }); });
const ctxFor = (extra = {}) => { const discovery = discoverProject(root); return { root, discovery, files: discovery.files, ...extra }; };
const AWS = 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP';

describe('builtin providers', () => {
  it('secrets: vendor token found, snippet redacted, placeholder ignored', async () => {
    w('a.js', `const k = "${AWS}";\nconst pw = "changeme-example-value";\n`);
    w('.env', 'X=1\n');
    const r = await runProvider(providerById('builtin-secrets'), ctxFor());
    expect(r.status).toBe('ok');
    const f = r.findings.find((x) => x.ruleId.startsWith('vendor:'));
    expect(f.confidence).toBe('high');
    expect(JSON.stringify(r.findings)).not.toContain(AWS);
    expect(r.findings.some((x) => x.ruleId === 'env-file-committed')).toBe(true);
    expect(r.findings.some((x) => x.ruleId === 'generic-high-entropy-assignment')).toBe(false);
  });
  it('sast: flags sql concat, exec concat, tls verify off; clean code produces nothing', async () => {
    w('s.js', "db.query(`select * from t where id=${id}`);\nexec('ls ' + dir);\nconst o={rejectUnauthorized:false};\n");
    w('ok.js', "db.query('select 1', []);\n");
    const r = await runProvider(providerById('builtin-sast'), ctxFor());
    expect(r.findings.map((x) => x.ruleId).sort()).toEqual(['js-exec-concat', 'sql-concat', 'tls-verify-off']);
    expect(r.findings.every((x) => x.file === 's.js')).toBe(true);
  });
  it('config: dockerfile, compose, lifecycle, no-lockfile', async () => {
    w('Dockerfile', 'FROM node:latest\nRUN curl http://x | sh\n');
    w('docker-compose.yml', 'services:\n  a:\n    privileged: true\n');
    w('package.json', JSON.stringify({ scripts: { postinstall: 'curl http://x' }, dependencies: { a: '1' } }));
    const ids = (await runProvider(providerById('builtin-config'), ctxFor())).findings.map((x) => x.ruleId);
    for (const i of ['docker-unpinned-base', 'docker-curl-pipe-sh', 'docker-root-user', 'compose-privileged', 'npm-lifecycle-remote', 'manifest-no-lockfile']) expect(ids).toContain(i);
  });
  it('respects the changed set', async () => {
    w('a.js', "exec('x' + y);\n"); w('b.js', "exec('x' + y);\n");
    const r = await runProvider(providerById('builtin-sast'), ctxFor({ changed: ['b.js'] }));
    expect(r.findings.map((f) => f.file)).toEqual(['b.js']);
  });
});

describe('parsers', () => {
  const ctx = () => ({ root, warn: () => {} });
  it('gitleaks: findings, redacted, paths constrained', () => {
    const out = providerById('gitleaks').parse(JSON.stringify([{ RuleID: 'aws-access-token', File: `${root}/a.js`, StartLine: 3, EndLine: 3, Match: 'REDACTED' }, { RuleID: 'x', File: '/etc/passwd' }]), ctx());
    expect(out[0]).toMatchObject({ ruleId: 'aws-access-token', file: 'a.js', line: 3, confidence: 'high', category: 'DAT-HARDCODED-SECRET' });
    expect(out[1].file).toBeUndefined();
  });
  it('osv: advisory ids, severity, fixed version', () => {
    const j = { results: [{ source: { path: `${root}/package-lock.json` }, packages: [{ package: { name: 'lodash', version: '4.0.0', ecosystem: 'npm' }, vulnerabilities: [{ id: 'GHSA-aaaa-bbbb-cccc', aliases: ['CVE-2020-1'], summary: 's', database_specific: { severity: 'HIGH' }, affected: [{ ranges: [{ events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }] }] }] }] };
    const [f] = providerById('osv-scanner').parse(JSON.stringify(j), ctx());
    expect(f).toMatchObject({ severity: 'high', cve: ['CVE-2020-1'], ghsa: ['GHSA-aaaa-bbbb-cccc'], file: 'package-lock.json' });
    expect(f.package).toMatchObject({ name: 'lodash', fixedIn: ['4.17.21'] });
  });
  it('trivy misconfig + vuln; semgrep; zap; sarif', () => {
    const t = { Results: [{ Target: 'Dockerfile', Type: 'dockerfile', Misconfigurations: [{ ID: 'DS002', Title: 'root', Severity: 'HIGH', Message: 'm' }] }, { Target: 'package-lock.json', Type: 'npm', Vulnerabilities: [{ VulnerabilityID: 'CVE-1', PkgName: 'x', InstalledVersion: '1', FixedVersion: '2', Severity: 'CRITICAL' }] }] };
    const tf = providerById('trivy').parse(JSON.stringify(t), ctx());
    expect(tf.map((f) => f.category)).toEqual(['SUP-DOCKERFILE', 'SUP-VULN-DEPS']);
    expect(tf[1].package.fixedIn).toEqual(['2']);
    const sg = providerById('semgrep').parse(JSON.stringify({ results: [{ check_id: 'r', path: 'a.js', start: { line: 2 }, end: { line: 2 }, extra: { message: 'm', severity: 'ERROR' } }] }), ctx());
    expect(sg[0]).toMatchObject({ file: 'a.js', line: 2, severity: 'high' });
    const z = providerById('zap-baseline').parse(JSON.stringify({ site: [{ alerts: [{ pluginid: '10020', name: 'n', riskcode: '2', cweid: '1021' }] }] }), ctx());
    expect(z[0]).toMatchObject({ severity: 'medium', cwe: ['CWE-1021'] });
    const sa = providerById('codeql').parse(JSON.stringify({ runs: [{ tool: { driver: { rules: [{ id: 'js/x', shortDescription: { text: 'T' } }] } }, results: [{ ruleId: 'js/x', level: 'error', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'a.js' }, region: { startLine: 4 } } }] }] }] }), ctx());
    expect(sa[0]).toMatchObject({ title: 'T', file: 'a.js', line: 4 });
  });
  it('malformed output -> [] with warning for every external provider', () => {
    for (const p of PROVIDERS.filter((x) => !x.builtin && !x.textOutput)) { const warns = []; expect(p.parse('{not json', { root, warn: (x) => warns.push(x) })).toEqual([]); expect(warns).toContain('malformed-output'); }
  });
  it('args: no shell strings; betterleaks always disables validation; gitleaks redacts', () => {
    const c = { root };
    const b = providerById('betterleaks').buildArgs(c); expect(b.args).toContain('--validation=false');
    expect(providerById('gitleaks').buildArgs({ root }).args).toContain('--redact');
    expect(providerById('osv-scanner').buildArgs({ root }).args.slice(0, 3)).toEqual(['scan', 'source', '-r']);
    expect(providerById('semgrep').buildArgs({ root, allowNetwork: false }).args).toContain('.semgrep.yml');
    expect(providerById('semgrep').buildArgs({ root, allowNetwork: false }).args).toContain('--metrics=off');
  });
});

describe('selectProviders', () => {
  const sel = (o) => { const discovery = discoverProject(root); const plan = planCoverage({ signals: discovery.signals, availableCaps: new Set(['secrets', 'sast', 'config']) }); return selectProviders({ discovery, plan, ...o }); };
  it('missing tools -> skipped with reasons; builtins still selected (partial, never zero)', () => {
    w('package.json', '{"dependencies":{"express":"4"}}'); w('package-lock.json', '{}'); w('Dockerfile', 'FROM node\n');
    const r = sel({ depth: 'scan', available: [] });
    expect(r.selected.map((s) => s.id)).toEqual(expect.arrayContaining(['builtin-secrets', 'builtin-sast', 'builtin-config']));
    expect(r.skipped.find((s) => s.id === 'osv-scanner').reason).toBe('not-installed');
    expect(r.skipped.find((s) => s.id === 'semgrep').reason).toBe('depth');
    expect(r.skipped.find((s) => s.id === 'npm-audit').reason).toMatch(/needs-network|osv|not-installed/);
  });
  it('one secrets engine; osv preferred over trivy vuln; npm-audit opt-in only without osv', () => {
    w('package.json', '{"dependencies":{"express":"4"}}'); w('package-lock.json', '{}'); w('Dockerfile', 'FROM node\n');
    const r = sel({ available: ['gitleaks', 'betterleaks', 'osv-scanner', 'trivy', 'npm'] });
    const ids = r.selected.map((s) => s.id);
    expect(ids.filter((i) => ['gitleaks', 'betterleaks'].includes(i))).toEqual(['betterleaks']);
    expect(ids).toContain('osv-scanner');
    expect(ids).not.toContain('npm-audit');
    const r2 = sel({ available: ['npm-audit'], allowNetwork: true });
    expect(r2.selected.map((s) => s.id)).toContain('npm-audit');
  });
  it('semgrep only deep and offline only with local rules; zap needs target', () => {
    w('a.js', "app.get('/', (req,res)=>{});\nexpress();\n"); w('.semgrep.yml', 'rules: []');
    expect(sel({ depth: 'deep', available: ['semgrep'] }).skipped.find((s) => s.id === 'semgrep').reason).toBe('needs-network');
    expect(sel({ depth: 'deep', available: ['semgrep'], localRules: true }).selected.map((s) => s.id)).toContain('semgrep');
    expect(sel({ available: ['zap-baseline'] }).skipped.find((s) => s.id === 'zap-baseline')?.reason).toMatch(/needs-authorized-target|no-runtime/);
  });
  it('unsupported stack (no manifests) -> builtins only', () => {
    w('main.zig', 'x');
    const r = sel({ available: ['osv-scanner'] });
    expect(r.selected.every((s) => s.provider.builtin)).toBe(true);
  });
});

describe.skipIf(!posix)('runProvider (fake binaries)', () => {
  const run = (id, extra = {}) => runProvider(providerById(id), ctxFor({ bins: { [id]: path.join(bins, id) }, deadlineMs: 5000, rssIntervalMs: 50, ...extra }));
  it('gitleaks fake writes report file; exit 1 with findings still ok', async () => {
    fake('gitleaks', "const a=process.argv;if(a[2]==='version'){console.log('8.30.1');process.exit(0)}const p=a[a.indexOf('--report-path')+1];require('fs').writeFileSync(p,JSON.stringify([{RuleID:'r',File:'a.js',StartLine:1,EndLine:1}]));process.exit(1)");
    const r = await run('gitleaks');
    expect(r).toMatchObject({ status: 'ok', version: '8.30.1' });
    expect(r.findings).toHaveLength(1);
  });
  it('osv fake via stdout', async () => {
    fake('osv-scanner', "if(process.argv.includes('--version')){console.log('osv-scanner version: 2.7.1');process.exit(0)}console.log(JSON.stringify({results:[{source:{path:'package-lock.json'},packages:[{package:{name:'x',version:'1',ecosystem:'npm'},vulnerabilities:[{id:'GHSA-1',summary:'s'}]}]}]}));process.exit(1)");
    const r = await run('osv-scanner');
    expect(r.status).toBe('ok'); expect(r.findings[0].ghsa).toEqual(['GHSA-1']);
  });
  it('malformed output -> failed; missing tool -> skipped', async () => {
    fake('trivy', "if(process.argv.includes('--version')){console.log('0.77.0');process.exit(0)}console.log('garbage');process.exit(0)");
    expect((await run('trivy')).status).toBe('failed');
    expect((await runProvider(providerById('semgrep'), ctxFor({ bins: { semgrep: path.join(bins, 'nope') } })))).toMatchObject({ status: 'skipped', reason: 'not-installed' });
  });
  it('deadline kills the process group (timeout)', async () => {
    fake('semgrep', "if(process.argv.includes('--version')){console.log('1.0.0');process.exit(0)}(function k(){setTimeout(k,1000)})()");
    const t = Date.now(); const r = await run('semgrep', { deadlineMs: 600 });
    expect(r.status).toBe('timeout'); expect(Date.now() - t).toBeLessThan(4000);
  });
  it('cancellation via AbortSignal and STOP callback', async () => {
    fake('semgrep', "if(process.argv.includes('--version')){console.log('1.0.0');process.exit(0)}(function k(){setTimeout(k,1000)})()");
    const ac = new AbortController(); setTimeout(() => ac.abort(), 400);
    expect((await run('semgrep', { signal: ac.signal, deadlineMs: 8000 })).status).toBe('cancelled');
    let n = 0;
    expect((await run('semgrep', { shouldStop: () => ++n > 5, deadlineMs: 8000 })).status).toBe('cancelled');
    const pre = new AbortController(); pre.abort();
    expect((await runProvider(providerById('builtin-sast'), ctxFor({ signal: pre.signal }))).status).toBe('cancelled');
  });
  it('RSS watchdog kills over-budget process', async () => {
    fake('semgrep', "if(process.argv.includes('--version')){console.log('1.0.0');process.exit(0)}const b=Buffer.alloc(120*1024*1024,1);(function k(){b[0]++;setTimeout(k,50)})()");
    const r = await run('semgrep', { memMb: 60, deadlineMs: 8000 });
    expect(r.status).toBe('oom'); expect(r.peakRssMb).toBeGreaterThan(60);
  });
});
