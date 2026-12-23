// @test-size medium
// Real-filesystem persistence checks that must hold on Windows, macOS and Linux (run in CI "Native gates" on every OS).
// Exercises real rename-over-existing, open handles during replace, hard-link hand-back, real child-process writers and
// dead-owner reclaim. Assertions branch on process.platform only where the OS legitimately differs.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { computeImpact, gcImpactCache, pinCheckpoint, reclaimLock, sweepTombstones, processStartToken, KEEP_GENERATIONS } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { projectId, writeEvidence, readEvidence, evidenceDir, UVE_SCHEMA } from '../../template_project/.claude/ukit/index/uve.mjs';

const IMPACT_URL = new URL('../../template_project/.claude/ukit/index/lib/impact.mjs', import.meta.url).href;
const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const mk = (prefix = 'w59-per-') => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); tmps.push(d); return d; };
const setup = () => {
  const root = mk();
  fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b');
  return { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] };
};
const cache = (q) => path.join(q.stateDir, 'cache');
const ptrFile = (q) => path.join(cache(q), 'checkpoint-p.json');
const ptr = (q) => JSON.parse(fs.readFileSync(ptrFile(q), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const deadPid = () => Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8', timeout: 30_000 }).stdout);
const repo = (parent, name, pkg) => { const d = path.join(parent, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: pkg })); return d; };
const evid = (root, key, over = {}) => ({ schema: UVE_SCHEMA, key, testFile: 'tests/a.test.js', result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
  receipt: { runId: 'r1', exitCode: 0, resultCount: 1, projectId: projectId(root), partial: false }, ...over });

describe('UVE persistence on the real host filesystem', () => {
  // UVE #103
  it('UVE #103 same-named repos in different directories get different project ids', () => {
    const base = mk();
    const a = repo(path.join(base, 'one'), 'app', 'app'); const b = repo(path.join(base, 'two'), 'app', 'app');
    expect(projectId(a)).toMatch(/^[0-9a-f]{24}$/);
    expect(projectId(a)).not.toBe(projectId(b));
    expect(projectId(a)).toBe(projectId(a));
  });

  // UVE #105
  it('UVE #105 evidence copied from another repo is refused as other-project', () => {
    const base = mk();
    const a = repo(base, 'a', 'app'); const b = repo(base, 'b', 'app');
    writeEvidence(a, evid(a, 'k1'));
    expect(readEvidence(a, 'k1').ok).toBe(true);
    fs.mkdirSync(evidenceDir(b), { recursive: true });
    fs.copyFileSync(path.join(evidenceDir(a), 'k1.json'), path.join(evidenceDir(b), 'k1.json'));
    expect(readEvidence(b, 'k1')).toEqual({ ok: false, reason: 'other-project' });
  });

  // UVE #109
  it('UVE #109 committed segments are content-addressed by the sha256 of their bytes', () => {
    const q = setup(); expect(computeImpact(q).commit).toBe('committed');
    const p = ptr(q); const segFile = path.join(cache(q), p.segment);
    expect(p.segment).toBe(`segments/${p.segmentSha256}.json`);
    expect(sha(fs.readFileSync(segFile))).toBe(p.segmentSha256);
    const before = fs.readdirSync(path.join(cache(q), 'segments'));
    computeImpact(q); // unchanged content => same object, no new segment
    expect(fs.readdirSync(path.join(cache(q), 'segments'))).toEqual(before);
  });

  // UVE #111
  it('UVE #111 pointer replace while a reader holds the old pointer open never exposes a torn pointer', () => {
    const q = setup(); computeImpact(q);
    const old = fs.readFileSync(ptrFile(q), 'utf8');
    const fd = fs.openSync(ptrFile(q), 'r');
    let r;
    try {
      fs.writeFileSync(path.join(q.root, 'b.js'), 'b2');
      r = computeImpact(q);
      const buf = Buffer.alloc(Buffer.byteLength(old));
      fs.readSync(fd, buf, 0, buf.length, 0);
      if (r.commit === 'committed') expect(buf.toString('utf8')).toBe(old); // the open handle keeps the replaced object
    } finally { fs.closeSync(fd); }
    // Any OS: either the new pointer is fully committed or the old one is intact; never a half-written file.
    // POSIX always replaces; win32 may refuse to replace an open target (MoveFileEx), which must surface as 'error'.
    if (process.platform === 'win32') expect(['committed', 'error']).toContain(r.commit); else expect(r.commit).toBe('committed');
    const now = ptr(q);
    if (r.commit === 'committed') expect(now.graphRevision).toBe(2); else expect(fs.readFileSync(ptrFile(q), 'utf8')).toBe(old);
    expect(sha(fs.readFileSync(path.join(cache(q), now.segment)))).toBe(now.segmentSha256);
    expect(fs.readdirSync(cache(q)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  // UVE #111
  it('UVE #111 evidence rewrite over an existing record leaves no tmp file and a verified record', () => {
    const root = repo(mk(), 'r', 'r');
    writeEvidence(root, evid(root, 'k2', { durationMs: 1 }));
    const fd = fs.openSync(path.join(evidenceDir(root), 'k2.json'), 'r');
    let threw = null;
    try { writeEvidence(root, evid(root, 'k2', { durationMs: 2 })); } catch (e) { threw = e; } finally { fs.closeSync(fd); }
    // POSIX replaces under an open handle; win32 may refuse (EPERM/EACCES). Either way the record is whole and verified.
    if (process.platform !== 'win32') expect(threw).toBeNull();
    const got = readEvidence(root, 'k2');
    expect(got.ok).toBe(true); expect(got.record.durationMs).toBe(threw ? 1 : 2);
    // A refused rename (win32 only) may leave its private tmp; it is never read as evidence (.tmp is not <key>.json).
    if (!threw) expect(fs.readdirSync(evidenceDir(root)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  // UVE #112
  it('UVE #112 a truncated evidence file or a partial receipt is never PASS', () => {
    const root = repo(mk(), 'r', 'r');
    writeEvidence(root, evid(root, 'k3'));
    const f = path.join(evidenceDir(root), 'k3.json');
    fs.writeFileSync(f, fs.readFileSync(f).subarray(0, 40));
    expect(readEvidence(root, 'k3')).toEqual({ ok: false, reason: 'unparseable' });
    writeEvidence(root, evid(root, 'k4', { receipt: { runId: 'r', exitCode: 0, resultCount: 1, projectId: projectId(root), partial: true } }));
    expect(readEvidence(root, 'k4')).toEqual({ ok: false, reason: 'receipt-missing-or-partial' });
  });

  // UVE #112
  it('UVE #112 a half-written segment is detected by digest and the run goes cold', () => {
    const q = setup(); computeImpact(q);
    const segFile = path.join(cache(q), ptr(q).segment);
    fs.writeFileSync(segFile, fs.readFileSync(segFile).subarray(0, 20));
    const r = computeImpact({ ...q, persist: false });
    expect(r.cold).toBe(true); expect(r.reasons).toContain('cold-reason:segment-digest-mismatch');
  });

  // UVE #114
  it('UVE #114 a reader pin keeps its segment through GC after newer generations', () => {
    const q = setup(); computeImpact(q);
    const lease = pinCheckpoint(q.stateDir, 'p'); const pinned = JSON.parse(fs.readFileSync(lease, 'utf8')).segmentSha256;
    for (let i = 0; i < KEEP_GENERATIONS + 1; i++) { fs.writeFileSync(path.join(q.root, 'b.js'), `g${i}`); computeImpact(q); }
    gcImpactCache(q.stateDir, 0);
    expect(fs.existsSync(path.join(cache(q), 'segments', `${pinned}.json`))).toBe(true);
    fs.unlinkSync(lease); gcImpactCache(q.stateDir, 0);
    expect(fs.existsSync(path.join(cache(q), 'segments', `${pinned}.json`))).toBe(false);
  });

  // UVE #115
  it('UVE #115 orphaned segments and crashed-reclaimer tombstones are detected and removed', () => {
    const q = setup(); computeImpact(q);
    const orphan = path.join(cache(q), 'segments', `${'0'.repeat(64)}.json`); fs.writeFileSync(orphan, '{}');
    expect(gcImpactCache(q.stateDir, 0)).toBe(1); expect(fs.existsSync(orphan)).toBe(false);
    const lp = path.join(cache(q), 'checkpoint-p.lock');
    const tomb = `${lp}.reclaim.123.${Date.now() - 60_000}.abcdef`; fs.writeFileSync(tomb, '{}');
    expect(sweepTombstones(lp)).toBe(1); expect(fs.existsSync(tomb)).toBe(false);
  });

  // UVE #115
  it('UVE #115 a reclaim that lost the race hands the live lock back with a real hard link', () => {
    const q = setup(); computeImpact(q);
    const lp = path.join(cache(q), 'checkpoint-p.lock');
    fs.writeFileSync(lp, JSON.stringify({ pid: deadPid(), host: os.hostname(), at: 0 }));
    const live = JSON.stringify({ pid: process.pid, host: os.hostname(), token: processStartToken(process.pid), at: Date.now() });
    const ok = reclaimLock(lp, { beforeRename: () => fs.writeFileSync(lp, live) });
    expect(ok).toBe(false);
    expect(fs.readFileSync(lp, 'utf8')).toBe(live);
    expect(fs.readdirSync(cache(q)).filter((n) => n.includes('.reclaim.'))).toEqual([]);
  });

  // UVE #116
  it('UVE #116 a corrupt pointer is rebuilt from project files on the next run', () => {
    const q = setup(); computeImpact(q);
    fs.writeFileSync(ptrFile(q), '{"schema":2,');
    const r1 = computeImpact(q);
    expect(r1.cold).toBe(true); expect(r1.reasons).toContain('cold-reason:checkpoint-corrupt'); expect(r1.commit).toBe('committed');
    const r2 = computeImpact(q);
    expect(r2.cold).toBe(false); expect(r2.metrics.cacheHits).toBe(2);
  });

  // UVE #117
  it('UVE #117 a pointer with an unknown schema is never used as warm state', () => {
    const q = setup(); computeImpact(q);
    const p = ptr(q); fs.writeFileSync(ptrFile(q), JSON.stringify({ ...p, schema: 99 }));
    const r = computeImpact({ ...q, persist: false });
    expect(r.cold).toBe(true); expect(r.reasons).toContain('cold-reason:schema-incompatible');
  });

  // UVE #120
  it('UVE #120 a lock left by a crashed process is reclaimed at once and the commit lands', () => {
    const q = setup(); computeImpact(q);
    const lp = path.join(cache(q), 'checkpoint-p.lock');
    fs.writeFileSync(lp, JSON.stringify({ pid: deadPid(), host: os.hostname(), token: 'gone', at: Date.now() }));
    fs.writeFileSync(path.join(q.root, 'b.js'), 'b3');
    const t0 = Date.now(); const r = computeImpact(q);
    // "At once" = without waiting out the 10 s staleness window; a slow Windows runner may still take >1 s for the work itself.
    expect(r.commit).toBe('committed'); expect(Date.now() - t0).toBeLessThan(5000);
    expect(fs.existsSync(lp)).toBe(false);
    // Start-token pid-reuse guard: unobservable on win32 (dead-pid reclaim only), observable elsewhere.
    if (process.platform === 'win32') expect(processStartToken(process.pid)).toBeNull(); else expect(processStartToken(process.pid)).toMatch(/\S/);
  });

  // UVE #120
  it('UVE #120 concurrent writer processes never tear the checkpoint', async () => {
    const q = setup(); computeImpact(q);
    fs.writeFileSync(path.join(q.root, 'b.js'), 'b-concurrent');
    const script = `import(${JSON.stringify(IMPACT_URL)}).then((m) => { const r = m.computeImpact(JSON.parse(process.argv[1])); process.stdout.write(r.commit); });`;
    const one = () => new Promise((res) => {
      const c = spawn(process.execPath, ['-e', script, JSON.stringify(q)], { stdio: ['ignore', 'pipe', 'inherit'] });
      let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', () => res(out.trim()));
    });
    const commits = await Promise.all(Array.from({ length: 4 }, one));
    expect(commits.filter((c) => !['committed', 'superseded', 'locked'].includes(c)), `commits: ${JSON.stringify(commits)}`).toEqual([]);
    const n = commits.filter((c) => c === 'committed').length;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(ptr(q).graphRevision).toBe(1 + n);
    expect(computeImpact({ ...q, persist: false }).cold).toBe(false);
    expect(fs.readdirSync(cache(q)).filter((x) => x.endsWith('.tmp') || x.endsWith('.lock'))).toEqual([]);
  }, 30_000);
});
