// Regression tests for independent-review findings: secret masking, verify/merge coverage, approve hash, target authorization.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startIntel, makeProject, run } from './_cli.js';
import { normalize, mergeState } from '../../template_project/.claude/ukit/security/findings.mjs';
import { providerById } from '../../template_project/.claude/ukit/security/providers.mjs';

let intel; let p;
beforeEach(async () => { intel = await startIntel(); });
afterEach(async () => { await intel.close(); p?.cleanup(); });
const LITERAL = 'Qw9xLp2Rt7Zk4Vb1';
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

describe('secret values never reach stored output', () => {
  it('generic assignment value is absent from every file under .ukit/storage/security', async () => {
    p = makeProject({ extra: { 'src/cfg.js': `const dbPassword = "${LITERAL}";\n`, 'Dockerfile': `FROM node:22\nUSER node\nENV API_SECRET ${LITERAL}zz\n` } });
    const r = await run(p, ['scan', '--json']);
    const f = r.json.findings.find((x) => x.location?.file === 'src/cfg.js' && x.checkId === 'DAT-HARDCODED-SECRET');
    expect(f).toBeTruthy(); expect(f.evidence.snippet).toContain('[REDACTED]'); expect(f.evidence.snippetHash).toMatch(/^[0-9a-f]{64}$/);
    for (const file of walk(path.join(p.root, '.ukit/storage/security'))) expect(fs.readFileSync(file, 'utf8')).not.toContain(LITERAL);
  });
  it('gitleaks/trivy/imported secrets keep only a hash', async () => {
    const raw = providerById('gitleaks').parse(JSON.stringify([{ RuleID: 'x', File: 'a.js', StartLine: 1, Match: `k = ${LITERAL}`, Secret: LITERAL }]), { root: '/r' });
    expect(JSON.stringify(raw)).not.toContain(LITERAL); expect(raw[0].snippetHash).toMatch(/^[0-9a-f]{64}$/);
    p = makeProject();
    const rep = path.join(p.root, 'trivy.json');
    fs.writeFileSync(rep, JSON.stringify({ Results: [{ Target: 'a.js', Secrets: [{ RuleID: 'k', Title: 't', Severity: 'HIGH', StartLine: 1, Match: `key=${LITERAL}` }] }] }));
    const r = await run(p, ['import', 'trivy.json', '--format', 'trivy', '--json']);
    expect(r.out).not.toContain(LITERAL);
    for (const file of walk(path.join(p.root, '.ukit/storage/security'))) expect(fs.readFileSync(file, 'utf8')).not.toContain(LITERAL);
  });
});

describe('closing findings requires the producing provider to have run', () => {
  const f = normalize([{ providerId: 'gitleaks', ruleId: 'r', category: 'DAT-HARDCODED-SECRET', file: 'a.js', line: 1, snippet: 'x', severity: 'high', confidence: 'high' }], {})[0];
  it('mergeState keeps status when its provider did not complete', () => {
    expect(mergeState([f], [], { completedProviders: new Set(['builtin-sast']) })[0].status).toBe('confirmed');
    expect(mergeState([f], [], { completedProviders: new Set(['gitleaks']) })[0].status).toBe('fixed');
  });
  it('batch complete does not verify an intel finding when intel was incomplete', async () => {
    p = makeProject({ registry: { version: 1, protected: ['src/core/**'], businessLogic: [], unprotected: ['src/**', 'package.json', 'package-lock.json'], confirmedBy: 'owner', confirmedAt: '2026-12-01' } });
    intel.publish();
    const s = await run(p, ['scan', '--json']);
    const dep = s.json.findings.find((x) => x.package?.name === 'rsc-pkg');
    expect(dep).toBeTruthy();
    intel.fail = true; intel.advisories = {};
    fs.writeFileSync(path.join(p.root, 'package.json'), '{"name":"shop","version":"1.0.0"}\n');
    const r = await run(p, ['scan', '--refresh', '--json']);
    const after = r.json.findings.find((x) => x.id === dep.id);
    expect(after.status).not.toMatch(/fixed|verified/);
  });
});

describe('batch approve is hash-bound', () => {
  it('refuses without --hash or with a wrong one (exit 4, shows expected), accepts the right one', async () => {
    p = makeProject();
    const s = await run(p, ['scan', '--json']); const b = s.json.proposal.batches.find((x) => x.class === 'A');
    const none = await run(p, ['batch', 'approve', b.id, '--by', 'owner']);
    expect(none.code).toBe(4); expect(none.out).toContain(b.hash);
    expect((await run(p, ['batch', 'approve', b.id, '--hash', 'bad', '--by', 'owner'])).code).toBe(4);
    expect((await run(p, ['batch', 'approve', b.id, '--hash', b.hash, '--by', 'owner'])).code).toBe(0);
  });
});

describe('--target authorization before zap', () => {
  it('unauthorized target: zap skipped with reason, never executed; runtime not tested', async () => {
    p = makeProject();
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-bin-')); const marker = path.join(bin, 'ran');
    fs.writeFileSync(path.join(bin, 'zap-baseline.py'), `#!/bin/sh\necho "$@" > "${marker}"\necho 2.15.0\n`, { mode: 0o755 });
    try {
      const r = await run(p, ['deep', '--target', 'http://203.0.113.9', '--active', '--json'], { env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
      expect(r.json.skipped.some((x) => x.id === 'zap-baseline' && x.reason === 'unauthorized-target')).toBe(true);
      expect(fs.existsSync(marker)).toBe(false);
      expect(r.json.coverage.filter((c) => c.status === 'tested').some((c) => (c.via || []).includes('runtime'))).toBe(false);
    } finally { fs.rmSync(bin, { recursive: true, force: true }); }
  });
  it('zap adapter refuses buildArgs without ctx.targetAuthorized', () => {
    expect(() => providerById('zap-baseline').buildArgs({ target: 'http://x', tmpDir: os.tmpdir() })).toThrow(/unauthorized-target/);
  });
});
