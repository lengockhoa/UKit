import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease } from '../../scripts/release/staged-release-core.mjs';

const PKG = '@x/pkg';
const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-conf-')); dirs.push(d); return path.join(d, 'ledger.json'); };

function stub({ registryIntegrity = null, onNext = true } = {}) {
  const s = { versions: new Set(registryIntegrity ? [V] : []), tags: registryIntegrity && onNext ? { next: V } : {}, calls: [] };
  const npm = (args) => {
    s.calls.push(args.join(' '));
    if (args[0] === 'view' && args[2] === 'version') return s.versions.has(args[1].split('@').pop()) ? { status: 0, stdout: `${V}\n` } : { status: 1, stdout: '' };
    if (args[0] === 'view' && args[2] === 'dist.integrity') return registryIntegrity ? { status: 0, stdout: `${registryIntegrity}\n` } : { status: 1, stdout: '' };
    if (args[0] === 'view' && args[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (args[0] === 'publish') { s.versions.add(V); s.tags[args[2]] = V; return { status: 0, stdout: '' }; }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}
const ok = () => ({ ok: true });
const go = (npm, ledgerPath, integrity) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, verify: ok, integrity });

describe('staged release integrity conflict', () => {
  it('existing version with different integrity and no intent is a precise conflict, never published over', () => {
    const { s, npm } = stub({ registryIntegrity: 'sha512-REGISTRY' });
    const r = go(npm, ledgerFile(), 'sha512-LOCAL');
    expect(r.ok).toBe(false);
    expect(r.stage).toBe('publish-next');
    expect(r.reason).toContain('conflict');
    expect(r.reason).toContain('sha512-REGISTRY');
    expect(r.reason).toContain('sha512-LOCAL');
    expect(s.calls.some((c) => c.startsWith('publish'))).toBe(false);
    expect(s.calls.some((c) => c.startsWith('dist-tag'))).toBe(false);
  });

  it('existing version with matching integrity and no intent is still refused without conflict wording', () => {
    const { s, npm } = stub({ registryIntegrity: 'sha512-SAME' });
    const r = go(npm, ledgerFile(), 'sha512-SAME');
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('without a ledger intent');
    expect(r.reason).not.toContain('conflict');
    expect(s.calls.some((c) => c.startsWith('publish'))).toBe(false);
  });

  it('the publish intent records channel and artifact integrity before the publish effect', () => {
    const f = ledgerFile();
    let seenDuringPublish = null;
    const { npm: base } = stub();
    const npm = (args) => {
      if (args[0] === 'publish') seenDuringPublish = JSON.parse(fs.readFileSync(f, 'utf8')).steps['publish-next'];
      return base(args);
    };
    const r = go(npm, f, 'sha512-LOCAL');
    expect(r.ok).toBe(true);
    expect(seenDuringPublish).toMatchObject({ channel: 'next', integrity: 'sha512-LOCAL' });
    expect(seenDuringPublish.receipt).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).steps['publish-next'].integrity).toBe('sha512-LOCAL');
  });
});
