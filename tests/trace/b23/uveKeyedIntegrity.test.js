// @test-size small
// Proves UVE evidence/gate integrity is HMAC-keyed by a per-install secret OUTSIDE the store (real write/read in temp HOME+project). 9 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeEvidence, readEvidence, evidenceDir, integrityOf, integrityKeyPath, projectId, evaluateGate, readGate, gatePath, canonical, UVE_SCHEMA } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, BASIC } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults } from '../../helpers/uveGateLedger.mjs';

const KEY = 'b'.repeat(64);
let home; let saved; let p;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-home-'));
  saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
  p = makeProject(BASIC);
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  p.cleanup(); fs.rmSync(home, { recursive: true, force: true });
});
const plainSha = (rec) => { const { integrity, ...b } = rec; return crypto.createHash('sha256').update(canonical(b)).digest('hex'); }; // eslint-disable-line no-unused-vars
const rec = (over = {}) => ({ schema: UVE_SCHEMA, key: KEY, testFile: 'tests/a.test.js', result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
  receipt: { runId: 'r1', exitCode: 0, resultCount: 1, projectId: projectId(p.root), partial: false }, ...over });
const rawWrite = (obj) => { const d = evidenceDir(p.root); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${KEY}.json`), JSON.stringify(obj)); };
const storeFiles = () => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.push(f); } }; walk(path.join(p.root, '.ukit')); return out; };

describe('keyed UVE integrity (b23)', () => {
  it('keyed-valid record is accepted across two separate reads and the key lives outside the store', () => {
    writeEvidence(p.root, rec());
    expect(readEvidence(p.root, KEY).ok).toBe(true);
    expect(readEvidence(p.root, KEY).ok).toBe(true);
    const keyFile = integrityKeyPath();
    expect(keyFile.startsWith(home)).toBe(true);
    expect(path.relative(p.root, keyFile).startsWith('..')).toBe(true);
    const secret = fs.readFileSync(keyFile, 'utf8').trim();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== 'win32') expect(fs.statSync(keyFile).mode & 0o077).toBe(0);
  });
  it('keyed secret never appears in evidence files, receipts or the package file list', () => {
    writeEvidence(p.root, rec());
    const secret = fs.readFileSync(integrityKeyPath(), 'utf8').trim();
    for (const f of storeFiles()) expect(fs.readFileSync(f, 'utf8')).not.toContain(secret);
    const root = path.resolve(import.meta.dirname, '../../..');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.files.some((f) => /uve-integrity|\.ukit\/?$/.test(f))).toBe(false); // key is under $HOME/.ukit, never under a packaged dir
    expect(fs.existsSync(path.join(root, '.ukit', 'uve-integrity.key'))).toBe(false);
  });
  it('plain-sha256 forged record with a hand-built receipt is rejected (store-only writer defeated)', () => {
    writeEvidence(p.root, rec()); // key now exists
    const f = rec(); f.integrity = plainSha(f); rawWrite(f);
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'legacy-integrity' });
  });
  it('edited body of a genuine keyed record is rejected even when the integrity string is carried over', () => {
    const good = writeEvidence(p.root, rec());
    rawWrite({ ...good, durationMs: 999 });
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'integrity-mismatch' });
  });
  it('record signed with a different key is rejected', () => {
    const good = writeEvidence(p.root, rec());
    const body = { ...good }; delete body.integrity;
    const other = `hmac1:${crypto.createHmac('sha256', 'c'.repeat(64)).update(canonical(body)).digest('hex')}`;
    rawWrite({ ...body, integrity: other });
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'integrity-mismatch' });
  });
  it('missing key never proves an old record, and a new key is created for new records only', () => {
    writeEvidence(p.root, rec());
    fs.rmSync(integrityKeyPath());
    expect(readEvidence(p.root, KEY).ok).toBe(false);
    expect(fs.existsSync(integrityKeyPath())).toBe(false); // reading does not mint a key
    writeEvidence(p.root, rec({ key: 'n'.repeat(64) }));
    expect(fs.existsSync(integrityKeyPath())).toBe(true);
    expect(readEvidence(p.root, 'n'.repeat(64)).ok).toBe(true);
    expect(readEvidence(p.root, KEY).ok).toBe(false); // old record stays unproven (re-run), not re-signed
    expect(JSON.parse(fs.readFileSync(path.join(evidenceDir(p.root), `${KEY}.json`), 'utf8')).integrity).toMatch(/^hmac1:/);
  });
  it('unreadable key file (a directory) never proves PASS and does not crash', () => {
    writeEvidence(p.root, rec());
    fs.rmSync(integrityKeyPath()); fs.mkdirSync(integrityKeyPath());
    expect(readEvidence(p.root, KEY).ok).toBe(false);
  });
  it('legacy unkeyed record is not trusted as proof and is not silently re-signed', () => {
    writeEvidence(p.root, rec()); // key exists
    const legacy = rec(); legacy.integrity = plainSha(legacy); rawWrite(legacy);
    const before = fs.readFileSync(path.join(evidenceDir(p.root), `${KEY}.json`), 'utf8');
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'legacy-integrity' });
    expect(fs.readFileSync(path.join(evidenceDir(p.root), `${KEY}.json`), 'utf8')).toBe(before);
  });
  it('re-signed forged gate with plausible fields (plain sha256) is refused while the genuine gate opens', async () => {
    writeShadow(p.root, goodResults());
    expect((await evaluateGate(p.root, { nativeProbe: async () => true })).open).toBe(true);
    expect(readGate(p.root).open).toBe(true);
    const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    expect(g.integrity).toMatch(/^hmac1:/);
    const forged = { ...g, missed: 0, seeded: 5 }; forged.integrity = plainSha(forged);
    fs.writeFileSync(gatePath(p.root), JSON.stringify(forged));
    expect(readGate(p.root)).toMatchObject({ open: false, reason: expect.stringMatching(/schema\/integrity/) });
    expect(integrityOf(forged)).not.toBe(forged.integrity); // only the key holder can mint a valid one
  });
});
