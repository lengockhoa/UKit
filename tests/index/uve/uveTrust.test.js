// WP-09 trust-boundary tests (docs/design/UVE-THREAT-MODEL.md): forged or tampered state is rejected, never trusted.
// Category: integration (fs, tmp project per test, torn down). ~30 cases with it.each expansion, no timers, no child processes.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeEvidence, readEvidence, evidenceDir, integrityOf, projectId, evaluateGate, readGate, gatePath, resolveImpact, UVE_SCHEMA } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { computeImpact } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { readFrames, makeRequest, MAX_MESSAGE_BYTES } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { answer } from '../../helpers/uveBatchWorker.js';
import { buildPrompt } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { makeProject, BASIC } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults } from '../../helpers/uveGateLedger.mjs';

const KEY = 'a'.repeat(64);
const cleanups = [];
afterEach(() => { while (cleanups.length) cleanups.pop()(); });
const mk = () => { const p = makeProject(BASIC); cleanups.push(p.cleanup); return p; };
const mkOutside = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-out-')); cleanups.push(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const rec = (p, over = {}) => ({ schema: UVE_SCHEMA, key: KEY, testFile: 'tests/a.test.js', result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
  receipt: { runId: 'r1', exitCode: 0, resultCount: 1, projectId: projectId(p.root), partial: false }, ...over });
const rawWrite = (p, key, obj) => { const d = evidenceDir(p.root); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${key}.json`), JSON.stringify(obj)); };
const symlinkOk = process.platform !== 'win32';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

describe('evidence store: forged records', () => {
  it('a hand-written pass record with no integrity is rejected', () => {
    const p = mk(); rawWrite(p, KEY, rec(p));
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'integrity-mismatch' });
  });
  it('a forged record with a recomputed integrity but no UVE receipt is rejected', () => {
    const p = mk(); const f = rec(p, { receipt: null }); f.integrity = integrityOf(f); rawWrite(p, KEY, f);
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'receipt-missing-or-partial' });
  });
  it('a record copied from another project is rejected even with a valid integrity', () => {
    const p = mk(); const f = rec(p); f.receipt.projectId = 'f'.repeat(24); f.integrity = integrityOf(f); rawWrite(p, KEY, f);
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'other-project' });
  });
  it('flipping a receipt field of a genuine record breaks the integrity check', () => {
    const p = mk(); const good = writeEvidence(p.root, rec(p));
    expect(readEvidence(p.root, KEY).ok).toBe(true);
    rawWrite(p, KEY, { ...good, receipt: { ...good.receipt, resultCount: 999 } });
    expect(readEvidence(p.root, KEY).reason).toBe('integrity-mismatch');
  });
});

describe('gate.json: tampered rules hash', () => {
  // Open the gate the real way (shadow ledger -> gate --evaluate): readGate also requires evidence ids present in the ledger.
  const seed = async (p) => { writeShadow(p.root, goodResults()); const r = await evaluateGate(p.root, { nativeProbe: async () => true }); expect(r.open).toBe(true); };
  it('a rulesHash edited without re-signing fails the integrity check', async () => {
    const p = mk(); await seed(p); const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    expect(readGate(p.root).open).toBe(true);
    fs.writeFileSync(gatePath(p.root), JSON.stringify({ ...g, rulesHash: '0'.repeat(64) }));
    expect(readGate(p.root)).toMatchObject({ open: false, reason: expect.stringMatching(/schema\/integrity/) });
  });
  it('a re-signed gate recorded against other rules stays closed; forged seeded=0 stays closed', async () => {
    const p = mk(); await seed(p); const g = JSON.parse(fs.readFileSync(gatePath(p.root), 'utf8'));
    const other = { ...g, rulesHash: sha('old-rules') }; other.integrity = integrityOf(other);
    fs.writeFileSync(gatePath(p.root), JSON.stringify(other));
    expect(readGate(p.root)).toMatchObject({ open: false, reason: expect.stringMatching(/different selection rules/) });
    const forged = { ...g, missed: 0, seeded: 0 };
    forged.integrity = integrityOf(forged); fs.writeFileSync(gatePath(p.root), JSON.stringify(forged));
    expect(readGate(p.root).open).toBe(false);
  });
});

describe('absolute / .. keys in persisted state', () => {
  it.each(['../escape', 'ABS', 'a/b', '..', 'a\\b', ''])('evidence key %j is refused on write and on read, nothing is written', (raw) => {
    const p = mk(); const out = mkOutside();
    const bad = raw === 'ABS' ? path.join(out, 'x') : raw;
    expect(() => writeEvidence(p.root, rec(p, { key: bad }))).toThrow(/unsafe/);
    expect(readEvidence(p.root, bad)).toMatchObject({ ok: false, reason: 'unsafe-key' });
    expect(fs.readdirSync(out)).toEqual([]);
    expect(fs.existsSync(path.join(p.root, '.ukit', 'storage', 'uve', 'escape.json'))).toBe(false);
  });
  it('impact checkpoint entries keyed by an absolute or .. path are never hashed or trusted', () => {
    const p = mk(); const out = mkOutside(); fs.writeFileSync(path.join(out, 'secret.js'), 'x');
    const stateDir = path.join(p.root, '.state'); const req = { root: p.root, projectId: 'p', stateDir, files: ['src/leaf.js'], edges: [], changed: [] };
    computeImpact(req);
    const seg = Buffer.from(JSON.stringify({ schema: 2, entries: { 'p:src/leaf.js': 'h', 'p:/etc/hosts': 'h', 'p:../outside.js': 'h', [`p:${path.join(out, 'secret.js')}`]: 'h' } }));
    const digest = sha(seg); fs.mkdirSync(path.join(stateDir, 'cache', 'segments'), { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'cache', 'segments', `${digest}.json`), seg);
    const pp = path.join(stateDir, 'cache', 'checkpoint-p.json'); const ptr = JSON.parse(fs.readFileSync(pp, 'utf8'));
    fs.writeFileSync(pp, JSON.stringify({ ...ptr, segmentSha256: digest, segment: `segments/${digest}.json` }));
    const r = computeImpact({ ...req, persist: false });
    expect(r.reasons).toEqual(expect.arrayContaining(['unreadable-path:/etc/hosts', 'unreadable-path:../outside.js', `unreadable-path:${path.join(out, 'secret.js')}`]));
    expect(r.uncertain).toBe(true);
  });
});

describe.runIf(symlinkOk)('symlinked state dir', () => {
  it('evidence store behind a symlink to outside the project is not written or read', () => {
    const p = mk(); const out = mkOutside();
    fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true });
    fs.symlinkSync(out, path.join(p.root, '.ukit', 'storage', 'uve'));
    expect(() => writeEvidence(p.root, rec(p))).toThrow(/unsafe/);
    fs.mkdirSync(path.join(out, 'evidence'), { recursive: true });
    const f = rec(p); f.integrity = integrityOf(f); fs.writeFileSync(path.join(out, 'evidence', `${KEY}.json`), JSON.stringify(f)); // a valid record planted outside
    expect(readEvidence(p.root, KEY)).toMatchObject({ ok: false, reason: 'unsafe-store' });
    expect(fs.readdirSync(path.join(out, 'evidence'))).toEqual([`${KEY}.json`]);
  });
  it('the native impact state dir behind a symlink is refused before any request is sent', async () => {
    const p = mk(); const out = mkOutside(); let called = false;
    fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true });
    fs.symlinkSync(out, path.join(p.root, '.ukit', 'storage', 'uve'));
    const r = await resolveImpact({ root: p.root, changed: ['src/leaf.js'], index: p.index(), nativeImpactImpl: async () => { called = true; return { ok: true }; } });
    expect(r).toMatchObject({ ok: false, reason: 'state-dir-unsafe' }); expect(called).toBe(false); expect(fs.readdirSync(out)).toEqual([]);
  });
});

describe('worker control channel: forged frames', () => {
  const req = makeRequest({ adapter: 'vitest', tests: ['t1', 't2'] });
  const ids = { protocol: 1, requestId: req.requestId, attemptId: req.attemptId, actionId: req.actionId, snapshotId: req.snapshotId, candidateId: req.candidateId };
  const lines = (...fr) => `${fr.map((f) => JSON.stringify(f)).join('\n')}\n`;
  const good = [{ ...ids, type: 'chunk', seq: 0, results: [{ id: 't1', outcome: 'passed' }, { id: 't2', outcome: 'passed' }] }, { ...ids, type: 'final', status: 'ok', chunks: 1, executed: ['t1', 't2'] }];
  it('control: the untampered stream is accepted', () => { expect(answer(req, lines(...good)).status).toBe('ok'); });
  it.each([
    ['a final frame for another candidate', [good[0], { ...good[1], candidateId: 'cand-evil' }], /no final frame/],
    ['a replayed stream from another request', good.map((f) => ({ ...f, requestId: 'req-old' })), /no final frame/],
    ['a second (forged) final frame', [...good, { ...good[1], status: 'ok' }], /more than one final/],
    ['a final that claims ok with fewer executed ids', [good[0], { ...good[1], executed: ['t1'] }], /incomplete scope/],
    ['an ok final contradicting a failed result', [{ ...good[0], results: [{ id: 't1', outcome: 'failed' }, { id: 't2', outcome: 'passed' }] }, good[1]], /contradicts failing/],
    ['a forged timeout final status', [good[0], { ...good[1], status: 'timeout' }], /invalid final status/],
    ['a chunk gap', [{ ...good[0], seq: 1 }, good[1]], /chunks incomplete/],
  ])('%s is rejected as infra-failure', (_n, frames, re) => {
    const r = answer(req, lines(...frames));
    expect(r.status).toBe('infra-failure'); expect(r.error).toMatch(re);
  });
  it('unknown frame types, non-v1 protocol, malformed and oversize lines never reach the verdict', () => {
    const big = JSON.stringify({ ...ids, type: 'progress', pad: 'x'.repeat(MAX_MESSAGE_BYTES) });
    const text = `${JSON.stringify({ ...ids, type: 'exec', cmd: 'x' })}\n${JSON.stringify({ ...ids, protocol: 2, type: 'final', status: 'ok' })}\n{nope\n${big}\n`;
    const r = readFrames(text, req);
    expect(r.frames).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual(['unknown frame type "exec"', 'not a v1 frame', 'malformed JSON', 'oversize frame']);
  });
});

describe('semantic prompt inputs', () => {
  it('absolute, .. and sensitive paths, and secret-bearing snippets are withheld from the prompt', () => {
    const p = mk();
    const leaked = `const t = "${'ghp_'}${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}";`; // vendor-format token built at runtime
    const { statePacket, withheld } = buildPrompt({ root: p.root, change: { paths: ['/etc/passwd', '../x.js', 'src/top.js', '.env', 'src/mid.js'] }, universe: ['tests/a.test.js'],
      snippets: { 'src/top.js': 'export const t = 1;', 'src/mid.js': leaked } });
    expect(statePacket.paths).toEqual(['src/top.js', 'src/mid.js']);
    expect(Object.keys(statePacket.excerpts)).toEqual(['src/top.js']);
    expect(withheld.length).toBe(4);
  });
});
