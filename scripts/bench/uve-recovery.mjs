#!/usr/bin/env node
// UVE recovery benchmark (reqs 679, 680, 782, 783, 786): state loss, corruption, concurrent recovery.
//   node scripts/bench/uve-recovery.mjs [--files 2000] [--writers 6] [--engine js|native|both] [--out <file>] [--keep]
// Pure node (no engine-specific hooks): runs the same under Claude Code, Codex and omp.
// SIMULATED, not real: "full system restart" = SIGKILL of every writer process group (no flush, no atexit) + a fresh
// recovery process (cold V8/heap/page tables). The OS file cache is only dropped when `purge` (macOS) or
// /proc/sys/vm/drop_caches (Linux) is usable without a password; otherwise cacheDropped=false is recorded. No reboot,
// no power loss, no disk-level fsync-loss simulation. Engine "native" drives the shipped ukit-native binary; "js" the twin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(HERE), '../..');
const IMPACT = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/index/lib/impact.mjs')).href;
const PID = 'bench';

// ---- shared -----------------------------------------------------------------------------------------------------
let NATIVE_RSS_MB = 0; // peak RSS of the native child processes (via /usr/bin/time) seen by this worker
async function runImpact(engine, bin, q, extra = {}) {
  if (engine === 'native') {
    const tm = process.platform === 'darwin' ? ['-l'] : process.platform === 'linux' ? ['-v'] : null;
    const r = spawnSync(tm ? '/usr/bin/time' : bin, tm ? [...tm, bin] : [], { input: `${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', projectId: q.projectId, op: 'impact', payload: { ...q, ...extra } })}\n`, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120_000 });
    if (r.status !== 0 || !r.stdout) throw new Error(`native failed: ${r.signal ?? r.status}`);
    const m = process.platform === 'darwin' ? /(\d+)\s+maximum resident set size/.exec(r.stderr) : /Maximum resident set size \(kbytes\): (\d+)/.exec(r.stderr);
    if (m) NATIVE_RSS_MB = Math.max(NATIVE_RSS_MB, +(Number(m[1]) / (process.platform === 'darwin' ? 1048576 : 1024)).toFixed(1));
    return JSON.parse(r.stdout.trim().split('\n').pop()).payload;
  }
  const { computeImpact } = await import(IMPACT);
  return computeImpact({ ...q, ...extra });
}

// ---- worker modes (child processes of this same file) ------------------------------------------------------------
if (process.argv[2] === '--worker') {
  const cfg = JSON.parse(process.argv[4]);
  const t0 = process.hrtime.bigint();
  if (process.argv[3] === 'writer') {
    // Mutates one file and commits in a loop until killed or `rounds` done.
    for (let i = 0; i < (cfg.rounds ?? 1e9); i++) {
      if (cfg.mutate) fs.writeFileSync(path.join(cfg.q.root, cfg.mutate), `v-${cfg.tag}-${i}`);
      await runImpact(cfg.engine, cfg.bin, cfg.q);
      if (i === 0) process.stdout.write('ready\n');
    }
  } else if (process.argv[3] === 'recover') {
    // Retries while another owner lock is held (a killed owner's lock is broken only after its stale timeout).
    let r; let attempts = 0;
    do { r = await runImpact(cfg.engine, cfg.bin, cfg.q); attempts += 1; if (r.commit === 'locked') await new Promise((s) => setTimeout(s, 500)); }
    while (r.commit === 'locked' && attempts < 40);
    const ru = process.resourceUsage();
    process.stdout.write(`${JSON.stringify({ result: r, attempts, wallMs: Number(process.hrtime.bigint() - t0) / 1e6, maxRssMB: cfg.engine === 'native' ? NATIVE_RSS_MB : +(ru.maxRSS / 1024).toFixed(1), cpuMs: +((ru.userCPUTime + ru.systemCPUTime) / 1000).toFixed(1) })}\n`);
  }
  process.exit(0);
}

// ---- consistency checks ------------------------------------------------------------------------------------------
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export function checkState(q, allowedHashes = {}) {
  const cd = path.join(q.stateDir, 'cache'); const out = { ok: true, problems: [] };
  const bad = (m) => { out.ok = false; out.problems.push(m); };
  let p; try { p = JSON.parse(fs.readFileSync(path.join(cd, `checkpoint-${q.projectId}.json`), 'utf8')); } catch { bad('pointer-unreadable'); return out; }
  out.generation = p.graphRevision;
  if (!Number.isInteger(p.graphRevision) || p.graphRevision < 1) bad('generation-invalid');
  let seg; try { seg = fs.readFileSync(path.join(cd, p.segment)); } catch { bad('segment-missing'); return out; }
  if (sha(seg) !== p.segmentSha256) bad('segment-digest-mismatch');
  const entries = JSON.parse(seg.toString('utf8')).entries ?? {};
  for (const f of q.files) {
    const have = entries[`${q.projectId}:${f}`];
    const now = sha(fs.readFileSync(path.join(q.root, f)));
    const allowed = allowedHashes[f];
    if (allowed ? !allowed.has(have) : have !== now) bad(`entry-mismatch:${f}`);
  }
  if (/"(pass|passed|fail|failed|status)"/i.test(seg.toString('utf8'))) bad('segment-contains-test-evidence');
  out.stray = fs.readdirSync(cd).filter((n) => n.endsWith('.tmp') || n.endsWith('.lock'));
  return out;
}
export function evidenceHonest(r) { return r.evidence?.testResults === null && r.evidence?.source === 'graph-state-only' && (r.provenUnaffected ?? []).length === 0; }

// ---- project + scenarios -----------------------------------------------------------------------------------------
function makeProject(base, n) {
  const root = path.join(base, 'proj'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const files = []; const edges = [];
  for (let i = 0; i < n; i++) {
    const f = `src/m${i}.js`; fs.writeFileSync(path.join(root, f), `export const m${i} = ${i}; // ${'x'.repeat(2000)}\n`); files.push(f);
    edges.push({ from: f, to: `./m${(i * 7 + 1) % n}`, kind: 'import' });
  }
  return { root: fs.realpathSync(root), stateDir: path.join(base, 'state'), projectId: PID, edges, files };
}
const cacheDir = (q) => path.join(q.stateDir, 'cache');
const ptr = (q) => path.join(cacheDir(q), `checkpoint-${PID}.json`);

function dropFsCache() {
  if (process.platform === 'darwin') { const r = spawnSync('sudo', ['-n', 'purge'], { encoding: 'utf8', timeout: 30_000 }); return r.status === 0 ? { dropped: true, method: 'sudo -n purge' } : { dropped: false, reason: 'purge needs password/root' }; }
  if (process.platform === 'linux') { try { fs.writeFileSync('/proc/sys/vm/drop_caches', '3'); return { dropped: true, method: 'drop_caches' }; } catch { return { dropped: false, reason: 'drop_caches needs root' }; } }
  return { dropped: false, reason: `unsupported platform ${process.platform}` };
}

function child(mode, cfg, { detached = false } = {}) {
  const c = spawn(process.execPath, [HERE, '--worker', mode, JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'], detached });
  let out = ''; c.stdout.on('data', (d) => { out += d; });
  const done = new Promise((res) => c.on('close', (code, sig) => res({ code, sig, out })));
  const ready = new Promise((res) => { const iv = setInterval(() => { if (out.includes('ready') || out.includes('{')) { clearInterval(iv); res(); } }, 5); c.on('close', () => { clearInterval(iv); res(); }); });
  return { c, done, ready };
}
const killGroup = (c) => { try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch { /* gone */ } } };
const recover = async (cfg) => { const { done } = child('recover', cfg); const r = await done; return JSON.parse(r.out.trim().split('\n').pop()); };
const ms = (t0) => +(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1);

async function scenarioKill(base, o) { // (a)
  const q = makeProject(base, o.files);
  await runImpact(o.engine, o.bin, q); // baseline generation 1
  const cfgs = Array.from({ length: o.writers }, (_, i) => child('writer', { engine: o.engine, bin: o.bin, q, mutate: `src/m${i}.js`, tag: i }, { detached: true }));
  await Promise.all(cfgs.map((x) => x.ready));
  await new Promise((s) => setTimeout(s, 150)); // let them be mid-update
  const tKill = process.hrtime.bigint();
  for (const x of cfgs) killGroup(x.c);
  await Promise.all(cfgs.map((x) => x.done));
  const killMs = ms(tKill);
  const before = fs.readdirSync(cacheDir(q)).filter((n) => n.endsWith('.lock') || n.endsWith('.tmp'));
  const cache = dropFsCache();
  const stateAfterKill = checkState(q); // entries may lag files: only structure matters here
  const rec = await recover({ engine: o.engine, bin: o.bin, q });
  const after = checkState(q);
  return { scenario: 'kill-all-then-recover', filesCount: o.files, writers: o.writers, killMs, leftoverBeforeRecovery: before, fsCache: cache,
    structureAfterKill: { ok: stateAfterKill.problems.filter((p) => !p.startsWith('entry-mismatch')).length === 0, problems: stateAfterKill.problems.filter((p) => !p.startsWith('entry-mismatch')).slice(0, 5) },
    recovery: { wallMs: rec.wallMs, attempts: rec.attempts, maxRssMB: rec.maxRssMB, cpuMs: rec.cpuMs, cold: rec.result.cold, commit: rec.result.commit, reasons: rec.result.reasons.filter((r) => r.startsWith('cold')) },
    consistent: after.ok, problems: after.problems.slice(0, 5), generation: after.generation, strayAfter: after.stray, evidenceHonest: evidenceHonest(rec.result) };
}

async function scenarioDelete(base, o) { // (b)
  const q = makeProject(base, o.files);
  await runImpact(o.engine, o.bin, q);
  const warm = await recover({ engine: o.engine, bin: o.bin, q });
  const segs = fs.readdirSync(path.join(cacheDir(q), 'segments')).length;
  fs.rmSync(cacheDir(q), { recursive: true, force: true }); // disposable cache objects: pointer, segments, leases
  const rec = await recover({ engine: o.engine, bin: o.bin, q });
  const after = checkState(q);
  return { scenario: 'delete-cache-then-rebuild', filesCount: o.files, segmentsDeleted: segs, warmWallMs: warm.wallMs,
    recovery: { wallMs: rec.wallMs, maxRssMB: rec.maxRssMB, cpuMs: rec.cpuMs, cold: rec.result.cold, commit: rec.result.commit, generation: rec.result.state.graphRevision },
    consistent: after.ok, problems: after.problems.slice(0, 5), evidenceHonest: evidenceHonest(rec.result) };
}

async function scenarioCorrupt(base, o) { // (c)
  const q = makeProject(base, o.files);
  await runImpact(o.engine, o.bin, q);
  const cases = {
    'pointer-truncated': () => fs.writeFileSync(ptr(q), fs.readFileSync(ptr(q)).subarray(0, 40)),
    'pointer-garbage': () => fs.writeFileSync(ptr(q), '{x'),
    'segment-bitflip': () => { const p = JSON.parse(fs.readFileSync(ptr(q), 'utf8')); const f = path.join(cacheDir(q), p.segment); const b = fs.readFileSync(f); b[b.length >> 1] ^= 0x01; fs.writeFileSync(f, b); },
    'segment-deleted': () => { const p = JSON.parse(fs.readFileSync(ptr(q), 'utf8')); fs.unlinkSync(path.join(cacheDir(q), p.segment)); },
  };
  const results = [];
  for (const [name, corrupt] of Object.entries(cases)) {
    await runImpact(o.engine, o.bin, q); // ensure a valid checkpoint exists
    corrupt();
    const rec = await recover({ engine: o.engine, bin: o.bin, q });
    const after = checkState(q);
    const reason = rec.result.reasons.find((r) => r.startsWith('cold-reason:')) ?? null;
    results.push({ corruption: name, detected: rec.result.cold === true && rec.result.uncertain === true, reason, wallMs: rec.wallMs, maxRssMB: rec.maxRssMB, commit: rec.result.commit,
      provenUnaffected: rec.result.provenUnaffected.length, rebuiltConsistent: after.ok, problems: after.problems.slice(0, 3), evidenceHonest: evidenceHonest(rec.result) });
  }
  return { scenario: 'corrupt-checkpoint-detect-full-rebuild', filesCount: o.files, results };
}

async function scenarioConcurrent(base, o) { // (d)
  const q = makeProject(base, o.files);
  await runImpact(o.engine, o.bin, q);
  const p = JSON.parse(fs.readFileSync(ptr(q), 'utf8')); fs.writeFileSync(ptr(q), JSON.stringify(p).slice(0, 30)); // corrupt: recovery starts here
  const mutated = q.files.slice(0, o.writers); const allowed = {};
  for (const f of mutated) allowed[f] = new Set([sha(fs.readFileSync(path.join(q.root, f)))]);
  const rounds = 3; const t0 = process.hrtime.bigint();
  const ws = Array.from({ length: o.writers }, (_, i) => child('recover', { engine: o.engine, bin: o.bin, q }));
  const mut = Array.from({ length: o.writers }, (_, i) => child('writer', { engine: o.engine, bin: o.bin, q, mutate: mutated[i], tag: i, rounds }));
  const rs = (await Promise.all(ws.map((w) => w.done))).map((r) => JSON.parse(r.out.trim().split('\n').pop()));
  await Promise.all(mut.map((w) => w.done));
  const wall = ms(t0);
  for (let i = 0; i < o.writers; i++) for (let k = 0; k < rounds; k++) allowed[mutated[i]].add(sha(`v-${i}-${k}`));
  const commits = rs.map((r) => r.result.commit);
  const after = checkState(q, allowed);
  const final = await recover({ engine: o.engine, bin: o.bin, q });
  return { scenario: 'concurrent-writers-during-recovery', filesCount: o.files, recoverers: o.writers, mutators: o.writers, wallMs: wall,
    commitCounts: commits.reduce((a, c) => ({ ...a, [c]: (a[c] ?? 0) + 1 }), {}), maxRssMBPerProc: Math.max(...rs.map((r) => r.maxRssMB)), sumCpuMs: +rs.reduce((a, r) => a + r.cpuMs, 0).toFixed(1),
    generationAfter: after.generation, transactionallyConsistent: after.ok, problems: after.problems.slice(0, 5), strayAfter: after.stray,
    postRaceWarmRead: { cold: final.result.cold, wallMs: final.wallMs }, evidenceHonest: rs.every((r) => evidenceHonest(r.result)) };
}

async function scenarioDeadLock(base, o) { // (e) req 667: lock left by a SIGKILLed owner (dead pid, this host)
  const q = makeProject(base, o.files);
  await runImpact(o.engine, o.bin, q);
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8', timeout: 30_000 });
  fs.writeFileSync(path.join(cacheDir(q), `checkpoint-${PID}.lock`), JSON.stringify({ pid: Number(dead.stdout), host: os.hostname(), token: 'dead', at: Date.now() }));
  fs.writeFileSync(path.join(q.root, 'src/m0.js'), 'changed'); // force a commit so the lock matters
  const rec = await recover({ engine: o.engine, bin: o.bin, q });
  const after = checkState(q);
  return { scenario: 'dead-owner-lock-reclaim', filesCount: o.files, recovery: { wallMs: rec.wallMs, attempts: rec.attempts, commit: rec.result.commit, maxRssMB: rec.maxRssMB }, consistent: after.ok, problems: after.problems.slice(0, 3), strayAfter: after.stray };
}

// ---- main --------------------------------------------------------------------------------------------------------
if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const files = Number(opt('--files', 2000)); const writers = Number(opt('--writers', 6)); const engineOpt = opt('--engine', 'both');
  const { resolveHostBinary } = await import(pathToFileURL(path.join(ROOT, 'tests/native/helpers/hostBinary.js')).href);
  const nativeBin = process.platform === 'win32' ? null : resolveHostBinary();
  const engines = (engineOpt === 'both' ? ['js', 'native'] : [engineOpt]).filter((e) => e === 'js' || nativeBin);
  const out = opt('--out', path.join(ROOT, `docs/release/uve-evidence/recovery-${new Date().toISOString().slice(0, 10)}.json`));
  const result = { generatedAt: new Date().toISOString(), host: { platform: process.platform, arch: process.arch, cpus: os.cpus().length, node: process.version },
    simulated: 'full system restart = SIGKILL of all writer process groups + fresh recovery process; OS file cache dropped only if recorded fsCache.dropped=true; no reboot/power-loss',
    nativeBinary: nativeBin ? path.basename(nativeBin) : null, engines: {} };
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uve-recovery-'));
  try {
    for (const engine of engines) {
      const o = { files, writers, engine, bin: nativeBin }; const runs = [];
      for (const [name, fn] of [['kill', scenarioKill], ['delete', scenarioDelete], ['corrupt', scenarioCorrupt], ['concurrent', scenarioConcurrent], ['deadlock', scenarioDeadLock]]) {
        const base = path.join(tmpRoot, `${engine}-${name}`); fs.mkdirSync(base, { recursive: true });
        try { runs.push(await fn(base, o)); } catch (e) { runs.push({ scenario: name, error: String(e.message ?? e) }); }
      }
      result.engines[engine] = runs;
    }
  } finally { if (!argv.includes('--keep')) fs.rmSync(tmpRoot, { recursive: true, force: true }); }
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}
