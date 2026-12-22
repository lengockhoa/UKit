// @test-size medium
// Lane 1: measurements behind the kernel, storage and scheduling decisions. Each case recomputes the claim from the raw recorded
// numbers and checks that the shipped code is what the decision says. The records are the output of the scripts they name.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const read = (f) => JSON.parse(text(f));
const ev = (n) => read(`docs/release/evidence/${n}.json`); const uveEv = (n) => read(`docs/release/uve-evidence/${n}.json`);
const crates = (f) => [...text(f).matchAll(/^name = "([^"]+)"/gm)].map((m) => m[1]);
const dirs = []; afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l1-records-'))); dirs.push(d); return d; };
const bin = resolveHostBinary();
const ask = (input) => { const r = spawnSync(bin, [], { input, encoding: 'utf8', timeout: 60_000 }); return { status: r.status, lines: r.stdout.trim().split('\n').map((l) => JSON.parse(l)) }; };
const near = (a, b, share) => Math.abs(a - b) <= share * b;

describe('kernel decisions', () => {
  it('UVE:110 SHA-256 and BLAKE3 were measured on real files; SHA-256 is kept, and kernel and Node produce the same identity', () => {
    const r = ev('v5-b48-l1-digest-and-ipc-formats'); const d = r.digest;
    expect(d.files).toBeGreaterThan(500); expect(d.blake3Ms).toBeLessThan(d.sha256Ms); // the honest half: BLAKE3 beats the kernel's own build
    expect(d.nodeSha256Ms).toBeLessThan(d.blake3Ms * 1.1); expect(r.nodeBlake3).toEqual([]); // SHA-256 with CPU support does not lose, and Node has no BLAKE3
    expect(text('docs/design/UVE-KERNEL-DECISIONS.md')).toContain('SHA-256 stays the one digest');
    const root = tmp(); fs.writeFileSync(path.join(root, 'a.bin'), 'content é\n');
    const [got] = ask(`${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', op: 'hash', payload: { root, files: ['a.bin'] } })}\n`).lines.slice(-1);
    expect(got.payload.files[0].sha256).toBe(crypto.createHash('sha256').update('content é\n').digest('hex'));
    const lock = crates('native/Cargo.lock'); expect(lock).toContain('sha2'); expect(lock).not.toContain('blake3');
  });

  it('UVE:512 UVE:513 JSON, MessagePack and bincode were measured on the real request; JSON lines stay because a person can read and type them', () => {
    const { ipc } = ev('v5-b48-l1-digest-and-ipc-formats'); const kernel = ev('impact-bench').scale;
    expect(ipc.map((x) => x.tests)).toEqual([10000, 50000, 100000]);
    const cost = (c) => c.encodeMs + c.decodeMs;
    for (const [i, x] of ipc.entries()) {
      expect(x.edges).toBe(kernel[i].edges); // the same request shape as the kernel benchmark
      expect(x.messagepack.bytes).toBeGreaterThan(x.json.bytes * 0.75); expect(x.bincode.bytes).toBeGreaterThan(x.json.bytes * 0.9);
      expect(x.messagepack.decodeMs).toBeGreaterThan(x.json.decodeMs);
      expect(cost(x.json) - cost(x.bincode)).toBeLessThan(kernel[i].native.coldMs * 0.1); // what a binary format could save of a whole call
    }
    const lock = crates('native/Cargo.lock'); for (const c of ['rmp-serde', 'bincode', 'prost']) expect(lock).not.toContain(c);
    // Typed by hand, answered in readable lines; a version nobody speaks is refused by name.
    const root = tmp(); fs.writeFileSync(path.join(root, 'a.txt'), 'x');
    const ok = ask(`{ "v": 2, "requestId": "by-hand", "candidateId": "c", "op": "hash", "payload": { "root": "${root}", "files": ["a.txt"] } }\n`).lines.at(-1);
    expect(ok).toMatchObject({ requestId: 'by-hand', status: 'ok' });
    expect(ask('{"v":9,"requestId":"r","candidateId":"c","op":"hash"}\n').lines.at(-1).error.code).toBe('version-mismatch');
  });

  it('UVE:519 UVE:522 UVE:526 the one native program answers call after call and stays behind for none of them', () => {
    const at = (dir) => fs.readdirSync(path.join(ROOT, dir)).flatMap((c) => [...text(`${dir}/${c}/Cargo.toml`).matchAll(/\[\[bin\]\]\s+name = "([^"]+)"/g)].map((m) => m[1]));
    expect(at('native/crates')).toEqual(['ukit-native']);
    const root = tmp(); fs.writeFileSync(path.join(root, 'a.txt'), 'x'); const copy = path.join(root, `once-${process.pid}${path.extname(bin)}`); fs.copyFileSync(bin, copy); fs.chmodSync(copy, 0o755);
    const req = `${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', op: 'hash', payload: { root, files: ['a.txt'] } })}\n`;
    const answers = Array.from({ length: 6 }, () => { const r = spawnSync(copy, [], { input: req, encoding: 'utf8', timeout: 60_000 }); return [r.status, JSON.parse(r.stdout.trim().split('\n').at(-1)).payload.files[0].sha256]; });
    expect(new Set(answers.map(String))).toEqual(new Set([`0,${crypto.createHash('sha256').update('x').digest('hex')}`]));
    if (process.platform !== 'win32') { const ps = spawnSync('ps', ['-axww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 64 << 20 }); expect(ps.status).toBe(0); expect(ps.stdout.includes(copy)).toBe(false); }
  });

  it('UVE:520 UVE:521 UVE:528 start-up, call cost, memory and repeated calls were measured; retained state saves nothing, so no resident process exists', () => {
    const b = ev('impact-bench'); const i = b.initAndIpc;
    expect(i.handshakeSpawnMs.n).toBeGreaterThanOrEqual(20); expect(i.impactTinyWarmMs.n).toBeGreaterThanOrEqual(30); expect(i.peakRssMB).toBeGreaterThan(0);
    expect(i.handshakeSpawnMs.median).toBeLessThan(i.impactTinyWarmMs.median); // starting the program is the small part of even a tiny call
    for (const s of b.scale) { expect(i.handshakeSpawnMs.median / s.native.warmMedianMs).toBeLessThan(0.01); expect(s.native.warmMedianMs / s.native.coldMs).toBeGreaterThan(0.95); }
    const kernel = ['ukit-core', 'ukit-native'].flatMap((c) => fs.readdirSync(path.join(ROOT, 'native/crates', c, 'src')).filter((n) => n.endsWith('.rs')).map((n) => text(`native/crates/${c}/src/${n}`))).join('\n');
    expect(kernel).toContain('fn '); for (const w of ['TcpListener', 'UnixListener', 'daemonize', 'setsid']) expect(kernel).not.toContain(w);
  });

  it('UVE:538 UVE:542 UVE:543 Salsa and the explicit graph ran the same workload at three sizes; the slower one was not adopted', () => {
    const rows = ev('salsa-vs-explicit'); expect(rows.map((r) => r.nodes)).toEqual([12000, 60000, 120000]);
    for (const r of rows) {
      expect(r.salsaAfterTainted).toBe(r.explicitAffected); // both found the same nodes, so the times are comparable
      expect((r.salsaOneChangeMs * 1000) / r.explicitClosureUs).toBeGreaterThan(30);
    }
    const probe = text('scripts/native/salsa-probe/src/main.rs'); expect(probe).toContain('#[salsa::tracked]'); expect(probe).toContain('explicit_us');
    expect(crates('native/Cargo.lock')).not.toContain('salsa');
  });

  it('UVE:539 Salsa was weighed against several snapshots and projects at once: its results live in one database, UKit state in files per project', () => {
    const doc = text('docs/design/UVE-KERNEL-DECISIONS.md').replace(/\s+/g, ' '); expect(doc).toContain('belongs to the database that computed it'); expect(doc).toContain('one database per snapshot');
    // The premise about Salsa: in the measured probe an input is changed through a mutable borrow of the one database.
    const probe = text('scripts/native/salsa-probe/src/main.rs'); expect(probe).toMatch(/set_hash\(&mut (\w+)\)/); expect(probe).toMatch(/struct Db \{ storage: salsa::Storage<Self> \}/);
    // The premise about UKit: two projects are answered by the same program from one store, and neither sees the state of the other.
    const stateDir = path.join(tmp(), 'state'); const call = (projectId, root) => ask(`${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', projectId, op: 'impact', payload: { root, stateDir, projectId, files: ['src/a.js', 'tests/a.test.js'], edges: [{ from: 'tests/a.test.js', to: '../src/a.js', kind: 'import' }], commit: true } })}\n`).lines.at(-1);
    const make = (v) => { const root = tmp(); fs.mkdirSync(path.join(root, 'src')); fs.mkdirSync(path.join(root, 'tests')); fs.writeFileSync(path.join(root, 'src/a.js'), v); fs.writeFileSync(path.join(root, 'tests/a.test.js'), 't'); return root; };
    const one = make('1'); const two = make('2'); 
    expect([call('one', one), call('two', two), call('one', one)].map((r) => [r.projectId, r.payload.cold, r.payload.changes.modified])).toEqual([['one', true, []], ['two', true, []], ['one', false, []]]);
    fs.writeFileSync(path.join(two, 'src/a.js'), '3'); expect([call('one', one), call('two', two)].map((r) => r.payload.changes.modified)).toEqual([[], ['src/a.js']]);
  });

  it('UVE:540 UVE:541 what survives a process is a file with its own digest; nothing relies on a library keeping memory', () => {
    const root = tmp(); for (const [f, s] of [['src/a.js', '1'], ['tests/a.test.js', '2']]) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); }
    const payload = { root, stateDir: path.join(root, 'state'), files: ['src/a.js', 'tests/a.test.js'], edges: [{ from: 'tests/a.test.js', to: '../src/a.js', kind: 'import' }] };
    const call = (candidateId) => ask(`${JSON.stringify({ v: 2, requestId: candidateId, candidateId, projectId: 'p', op: 'impact', payload })}\n`).lines.at(-1).payload;
    expect(call('one').cold).toBe(true); expect(call('two').cold).toBe(false); // a second process, which shares no memory with the first
    const segs = path.join(root, 'state/cache/segments'); const files = fs.readdirSync(segs).filter((n) => n.endsWith('.json')); expect(files.length).toBeGreaterThan(0);
    for (const n of files) expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(segs, n))).digest('hex')).toBe(n.slice(0, 64));
    for (const n of fs.readdirSync(segs)) fs.renameSync(path.join(segs, n), path.join(root, n)); // take the file away: the knowledge is gone with it
    expect(call('three').cold).toBe(true);
  });

  it('UVE:588 memory per node, memory per edge and query latency at 10,000, 50,000 and 100,000 tests follow from two densities per size', () => {
    const { sizes } = ev('v5-b48-l1-impact-memory'); expect(sizes.map((s) => s.tests)).toEqual([10000, 50000, 100000]);
    for (const s of sizes) {
      const [a, b] = s.arms; expect(a.nodes).toBe(b.nodes); expect(b.edges).toBeGreaterThan(a.edges * 2);
      const perEdge = (b.peakRssBytes - a.peakRssBytes) / (b.edges - a.edges); const perNode = (a.peakRssBytes - perEdge * a.edges) / a.nodes;
      expect([s.bytesPerEdge, s.bytesPerNode]).toEqual([Math.round(perEdge), Math.round(perNode)]); expect(perNode).toBeGreaterThan(0);
      for (const x of s.arms) { expect(x.warmMedianMs).toBeGreaterThan(0); expect(x.oneChangeMs).toBeGreaterThan(0); expect(x.oneChangeAffectedTests).toBeLessThan(s.tests / 100); }
    }
    for (const s of sizes) expect(near(s.bytesPerEdge, sizes[0].bytesPerEdge, 0.25)).toBe(true); // linear, no hidden growth
  });
});

describe('storage, ranking and installation records', () => {
  it('UVE:107 SQLite in WAL mode was tried with two writing processes and a reader wait; it is not used, and the reason is on record', () => {
    const { cells } = read('docs/AI_HANDOFF/archive/cycle-91/inventory/c59-sqlite-spike.json');
    for (const c of ['wal-mode', 'busy-timeout', 'concurrent-writers']) expect(cells[c].verdict).toBe('tested');
    expect(cells['concurrent-writers'].detail).toContain('lost=0'); expect(cells['node-sqlite-availability'].detail).toContain('still experimental'); expect(cells.backup.verdict).toBe('unsupported');
    expect(Object.keys(read('package.json').dependencies).filter((d) => /sqlite/i.test(d))).toEqual([]);
  });

  it('UVE:732 the ranking was replayed on fixed bugs of this repository; it was not better than dependency distance, and the record says so', () => {
    const r = uveEv('rank-eval-2026-12-07'); expect(r.rows).toHaveLength(r.evaluatedCommits); expect(r.evaluatedCommits).toBeGreaterThanOrEqual(30);
    const { combined, dependency, random } = r.summary; expect(dependency.meanAPFD).toBeGreaterThan(random.meanAPFD);
    expect(r.combinedBetterThanDependency).toBe(combined.meanAPFD > dependency.meanAPFD); expect(r.combinedBetterThanDependency).toBe(false);
  });
});

describe('several projects on one machine', () => {
  it('UVE:690 UVE:710 in a real 2.5 GB container four runs at once nearly used up the memory; the shared queue kept it free and was faster', () => {
    const r = ev('uve-coordinator-contention-cgroup-2026-12-08'); expect(r.limits).toContain('--memory 2500m'); expect(r.machine.platform).toBe('linux/arm64');
    const runs = (on) => r.runs.filter((x) => x.coordinated === on); const med = (l, k) => l.map((x) => x[k]).sort((a, b) => a - b)[Math.floor(l.length / 2)];
    const free = runs(false); const queued = runs(true); expect([free.length, queued.length]).toEqual([3, 3]);
    expect([...free, ...queued].every((x) => x.n === 4 && x.failures === 0 && x.timeouts === 0)).toBe(true);
    expect(Math.min(...free.map((x) => x.minAvailMb))).toBeLessThan(200); expect(Math.min(...queued.map((x) => x.minAvailMb))).toBeGreaterThan(1000);
    expect(med(queued, 'peakRssSumMb')).toBeLessThan(med(free, 'peakRssSumMb') / 2); expect(med(queued, 'makespanMs')).toBeLessThan(med(free, 'makespanMs'));
  });

  it('UVE:637 one large batch starts cheaper, but one changed file throws away more of it', () => {
    const { batchSizing: b, modes } = ev('uve-isolation-bench'); const { invalidation: i } = b;
    expect(modes.oneProcessPerBatch.ms).toBeLessThan(modes.freshProcessPerFile.ms / 1.5); // fewer start-ups
    expect(b.largeBatchMsFirst).toBeLessThan(b.smallBatchesTotalMsFirstPass);
    expect(i.rerunLargeBatchFiles).toBe(i.rerunSmallBatchFiles * b.smallBatches); expect(i.rerunLargeBatchMs - i.rerunSmallBatchMs).toBe(i.extraMsForLarge);
    expect(i.extraMsForLarge).toBeGreaterThan(b.smallBatchesTotalMsFirstPass - b.largeBatchMsFirst); // the loss outweighs what the start-ups saved
  });
});
