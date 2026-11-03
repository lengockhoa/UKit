// REAL child-process integration for the coordinator-down UNKNOWN stop lifecycle.
// Unlike tests/hooks/ompCoordinatorUnavailableStop.test.js (vi.mock + vi.resetModules,
// which recreate only the MODULE inside the vitest process), every case here runs the
// bridge in SEPARATE node processes against a sandbox project whose
// .claude/ukit/runtime/stop-coordinator.mjs is genuinely corrupt (the real
// partial-install failure shape), so loadStopCoordinatorModule really fails.
// Pins: per-key SHARDED durable storage (one <sha256(session+task)>.json per key, so a
// locked-out writer can never lose another session's record); turn-evidence logical-stop
// identity inside one process; anti-wedge release for a foreign process's record; the
// bounded lock budget degrades unlocked without losing other keys; and persisted state
// leaks no session/task/reason text.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { migrateMarkerStore } from '../../src/core/markerStoreMigration.js';

const ROOT = path.resolve('template_project');
const RUNTIME = path.join(ROOT, '.claude/ukit/runtime');
const CATALOG = path.join(ROOT, '.claude/ukit/index/route-catalog.mjs');
const INTENT = path.join(ROOT, '.claude/ukit/index/publication-intent.mjs');
const BRIDGE_REL = path.join('.omp/hooks/pre/ukit-bridge.js');
const SHARDS_REL = path.join('.ukit/storage/cache/omp-bridge-unknown-ownership');
const MARKERS_REL = path.join('.ukit/storage/cache/omp-bridge-unknown-markers');
const RUN_ID = `handoff-${'1'.repeat(64)}`;

let root;
function makeProject() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-coord-down-proc-'));
  fs.mkdirSync(path.join(root, '.omp/hooks/pre'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(INTENT, path.join(root, '.claude/ukit/index/publication-intent.mjs'));
  // The REAL failure shape: the module exists but cannot load.
  fs.writeFileSync(path.join(root, '.claude/ukit/runtime/stop-coordinator.mjs'), "throw new Error('simulated corrupt install: stop-coordinator unavailable');\n");
  fs.copyFileSync(path.join(ROOT, BRIDGE_REL), path.join(root, BRIDGE_REL));
  fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), [
    `RunId: ${RUN_ID}`, 'Command: handoff-fullstack', 'Goal: g', 'Base: main',
    'Phase: build', 'Cursor: c', 'Next: TASK-082 do the work', '',
  ].join('\n'));
  // Child probe: a SCRIPT of steps in ONE process, verdicts on stdout.
  //   "stop"  → runSessionStop once        "turn" → runBeforeAgentStart once
  // A "turn" re-injects the last block reason, exactly as the host delivers a
  // gate continuation (own-continuation → system origin → task identity retained).
  fs.writeFileSync(path.join(root, 'stop-probe.mjs'), [
    'const [bridgePath, projectRoot, stepsRaw, sessionsRaw] = process.argv.slice(2);',
    'const steps = JSON.parse(stepsRaw);',
    'const sessionIds = JSON.parse(sessionsRaw);',
    'const mod = await import(bridgePath);',
    "const pi = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: () => {}, logger: { warn() {}, info() {} } };",
    'const contextOf = (id) => ({ cwd: projectRoot, sessionManager: { getSessionId: () => id, getSessionFile: () => projectRoot + "/" + id + ".jsonl" } });',
    'let lastBlockReason = "";',
    'const verdicts = [];',
    'for (const step of steps) {',
    '  for (const sessionId of sessionIds) {',
    '    if (step === "turn") {',
    '      await mod.runBeforeAgentStart(pi, { prompt: lastBlockReason || "continue the previous task" }, { projectRoot, context: contextOf(sessionId) });',
    '      continue;',
    '    }',
    '    const out = await mod.runSessionStop(pi, { type: "session_stop", session_id: sessionId }, {',
    '      projectRoot,',
    '      context: contextOf(sessionId),',
    '    });',
    '    const verdict = out && out.decision === "block" ? "block" : "release";',
    '    if (out && out.reason) lastBlockReason = out.reason;',
    '    verdicts.push(sessionId + ":" + verdict);',
    '  }',
    '}',
    'process.stdout.write(JSON.stringify({ verdicts }));',
    '',
  ].join('\n'));
  // Two-instance probe: THIS process is bridge instance A (long-lived — its in-proc
  // caches survive across steps). A "foreign-stop" step spawns a SEPARATE node process
  // (instance B: fresh module state, a different process tag) running this same probe
  // with a single stop, so both instances share the project's durable marker store
  // exactly as two live omp bridge instances on one project would.
  fs.writeFileSync(path.join(root, 'two-instance-probe.mjs'), [
    "import { spawn } from 'node:child_process';",
    "import fs from 'node:fs';",
    'const [bridgePath, projectRoot, planRaw] = process.argv.slice(2);',
    'const plan = JSON.parse(planRaw);',
    'const mod = await import(bridgePath);',
    "const pi = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: () => {}, logger: { warn() {}, info() {} } };",
    'const contextOf = (id) => ({ cwd: projectRoot, sessionManager: { getSessionId: () => id, getSessionFile: () => projectRoot + "/" + id + ".jsonl" } });',
    'const runForeignStop = (session) => new Promise((resolve, reject) => {',
    '  const child = spawn(process.execPath, [process.argv[1], bridgePath, projectRoot, JSON.stringify([{ op: "stop", session }])], { cwd: projectRoot, timeout: 60000 });',
    "  let out = ''; let err = '';",
    '  child.stdout.on("data", (d) => { out += d; });',
    '  child.stderr.on("data", (d) => { err += d; });',
    '  child.on("error", reject);',
    '  child.on("close", (code) => code === 0 ? resolve(JSON.parse(out)) : reject(new Error("instance-B probe exited " + code + ": " + err.slice(0, 300))));',
    '});',
    'const verdicts = [];',
    'for (const step of plan) {',
    '  if (step.op === "storage-error") {',
    '    const original = fs.promises.stat;',
    '    fs.promises.stat = async (...args) => { if (String(args[0]).endsWith(".release")) { const e = new Error("denied"); e.code = "EACCES"; throw e; } return original(...args); };',
    '    continue;',
    '  }',
    '  if (step.op === "turn") {',
    '    await mod.runBeforeAgentStart(pi, { prompt: step.prompt || "continue the previous task" }, { projectRoot, context: contextOf(step.session) });',
    '    continue;',
    '  }',
    '  if (step.op === "foreign-stop") {',
    '    const res = await runForeignStop(step.session);',
    '    verdicts.push(...res.verdicts);',
    '    continue;',
    '  }',
    '  const out = await mod.runSessionStop(pi, { type: "session_stop", session_id: step.session }, { projectRoot, context: contextOf(step.session) });',
    '  verdicts.push(step.session + ":" + (out && out.decision === "block" ? "block" : "release"));',
    '}',
    'process.stdout.write(JSON.stringify({ verdicts }));',
    '',
  ].join('\n'));
}
// steps: array like ['stop'] or ['stop','stop','turn','stop']; sessions: one probe run for each listed session, in order.
const probe = (steps, sessions = ['S9']) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(root, 'stop-probe.mjs'), path.join(root, BRIDGE_REL), root, JSON.stringify(steps), JSON.stringify(sessions)], { timeout: 60000 });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.on('error', reject);
  child.on('close', (code) => {
    if (code !== 0) return reject(new Error(`probe exited ${code}: ${err.slice(0, 400)}`));
    try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(`bad probe output: ${out.slice(0, 200)} / ${err.slice(0, 200)}`)); }
  });
});
// plan: array of {op:'stop'|'turn'|'foreign-stop', session}; ONE long-lived instance A
// executes every step directly, and each foreign-stop step runs the stop in a REAL
// second process (independent bridge instance B) sharing the same durable marker store.
const probe2 = (plan) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(root, 'two-instance-probe.mjs'), path.join(root, BRIDGE_REL), root, JSON.stringify(plan)], { timeout: 120000 });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.on('error', reject);
  child.on('close', (code) => {
    if (code !== 0) return reject(new Error(`two-instance probe exited ${code}: ${err.slice(0, 400)}`));
    try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(`bad probe output: ${out.slice(0, 200)} / ${err.slice(0, 200)}`)); }
  });
});
const keyHashOf = (sessionId, taskIdentity = RUN_ID) => crypto.createHash('sha256').update(`${sessionId}\u0000${taskIdentity}`).digest('hex');
const markerNames = () => (fs.existsSync(path.join(root, MARKERS_REL)) ? fs.readdirSync(path.join(root, MARKERS_REL)) : []);
const markerFor = (sessionId, kind = 'block') => markerNames().find((n) => n.startsWith(`${keyHashOf(sessionId)}.`) && n.endsWith(`.${kind}`));
const readMarker = (sessionId, kind = 'block') => JSON.parse(fs.readFileSync(path.join(root, MARKERS_REL, markerFor(sessionId, kind)), 'utf8'));
const HEX64 = /^[0-9a-f]{64}$/;

beforeEach(makeProject);
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('coordinator-down UNKNOWN lifecycle across REAL processes', () => {
  it('process recreation: child 1 blocks once, a fresh process releases the identical repeat (anti-wedge, sticky)', async () => {
    expect((await probe(['stop'])).verdicts).toEqual(['S9:block']);
    expect(readMarker('S9', 'block')).toMatchObject({ v: 2 });
    expect(markerFor('S9', 'release')).toBeUndefined();
    // A genuinely new PROCESS has no turn evidence; another process's block fails anti-wedge:
    // release once, and the release is a sticky marker.
    expect((await probe(['stop'])).verdicts).toEqual(['S9:release']);
    expect(markerFor('S9', 'release')).toBeDefined();
  });

  it('duplicate same-stop callbacks inside ONE process retain the block; the continuation turn then releases', async () => {
    const verdicts = (await probe(['stop', 'stop', 'turn', 'stop'])).verdicts;
    expect(verdicts).toEqual(['S9:block', 'S9:block', 'S9:release']);
  });

  it('two overlapping processes on ONE key: exactly one block marker is created; the racing twin releases; no temp file leaks', async () => {
    const [a, b] = await Promise.all([probe(['stop']), probe(['stop'])]);
    // Exclusive link() publication: only one process creates the .block name. The loser either
    // loses the create and re-reads the winner's marker (foreign → release), or reads it directly.
    expect([...a.verdicts, ...b.verdicts].sort()).toEqual(['S9:block', 'S9:release']);
    const keyBlocks = markerNames().filter((n) => n.startsWith(keyHashOf('S9') + '.') && n.endsWith('.block'));
    expect(keyBlocks).toHaveLength(1);
    expect(markerNames().filter((n) => n.includes('.tmp-'))).toEqual([]);
    expect(readMarker('S9', 'block')).toMatchObject({ v: 2 });
  });

  it('distinct concurrent sessions do not lose each other: both block markers survive', async () => {
    const [a, b] = await Promise.all([probe(['stop'], ['S9']), probe(['stop'], ['S10'])]);
    expect(a.verdicts).toEqual(['S9:block']);
    expect(b.verdicts).toEqual(['S10:block']);
    expect(readMarker('S9', 'block')).toMatchObject({ v: 2 });
    expect(readMarker('S10', 'block')).toMatchObject({ v: 2 });
  });

  it('persisted state leaks no session id, task identity or reason text (hashed marker names, body only v/p/k)', async () => {
    await probe(['stop', 'turn', 'stop']);
    const names = markerNames();
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).toMatch(/^[0-9a-f]{64}\.[0-9a-f]{64}\.(block|release)$/);
      const raw = fs.readFileSync(path.join(root, MARKERS_REL, name), 'utf8');
      expect(raw).not.toContain('S9');
      expect(raw).not.toContain('stop coordinator unavailable');
      expect(raw).not.toContain('handoff-');
      expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['k', 'p', 'v']);
    }
  });

  it('release-only saturation preserves every release and releases repeated new callbacks', async () => {
    fs.mkdirSync(path.join(root, MARKERS_REL), { recursive: true });
    const seeded = new Map();
    for (let i = 0; i < 512; i += 1) {
      const name = crypto.createHash('sha256').update(`release-key-${i}`).digest('hex') + '.' + crypto.createHash('sha256').update(`release-sig-${i}`).digest('hex') + '.release';
      const body = JSON.stringify({ v: 2, p: 'previous', k: 0 });
      fs.writeFileSync(path.join(root, MARKERS_REL, name), body);
      seeded.set(name, body);
    }
    expect((await probe(['stop', 'turn', 'stop'], ['returning'])).verdicts).toEqual(['returning:release', 'returning:release']);
    expect((await probe(['stop'], ['returning'])).verdicts).toEqual(['returning:release']);
    expect(markerNames().sort()).toEqual([...seeded.keys()].sort());
    for (const [name, body] of seeded) expect(fs.readFileSync(path.join(root, MARKERS_REL, name), 'utf8')).toBe(body);
  });

  it('cross-process cap: at capacity two real processes RELEASE new UNKNOWN stops (fail-open), remove no marker, leak no temp file', async () => {
    // Saturated admission invariant: no pathname delete of a final marker, so every
    // pre-filled marker survives byte-for-byte. New sessions at capacity are fail-open released
    // (no completion claim) and create nothing durable, so saturation cannot wedge a stop.
    fs.mkdirSync(path.join(root, MARKERS_REL), { recursive: true });
    const seeded = new Map();
    for (let i = 0; i < 512; i += 1) {
      const name = i.toString(16).padStart(64, '0') + '.' + crypto.createHash('sha256').update('pre' + i).digest('hex') + '.block';
      const body = JSON.stringify({ v: 2, p: 'pre', k: 0 });
      fs.writeFileSync(path.join(root, MARKERS_REL, name), body);
      seeded.set(name, body);
    }
    const [a, b] = await Promise.all([probe(['stop'], ['N1', 'N2']), probe(['stop'], ['N3', 'N4'])]);
    expect([...a.verdicts, ...b.verdicts].sort()).toEqual(['N1:release', 'N2:release', 'N3:release', 'N4:release']);
    const names = markerNames();
    expect(names.filter((n) => n.includes('.tmp-'))).toEqual([]);
    expect(names.sort()).toEqual([...seeded.keys()].sort());
    for (const [name, body] of seeded) {
      expect(fs.readFileSync(path.join(root, MARKERS_REL, name), 'utf8')).toBe(body);
    }
  }, 120000);

  it('releases degraded when the initial release-marker stat fails', async () => {
    const { verdicts } = await probe2([
      { op: 'storage-error' },
      { op: 'stop', session: 'S9' },
    ]);
    expect(verdicts).toEqual(['S9:release']);
    expect(markerFor('S9', 'block')).toBeUndefined();
  });

  it('releases degraded when marker storage becomes inaccessible after a cached block', async () => {
    const { verdicts } = await probe2([
      { op: 'stop', session: 'S9' },
      { op: 'storage-error' },
      { op: 'stop', session: 'S9' },
    ]);
    expect(verdicts).toEqual(['S9:block', 'S9:release']);
  });

  it('stale cached block (P0): a LIVE instance never overrides another instance\'s durable release (first→repeat→release)', async () => {
    // Exact two-instance sequence on ONE key:
    //   1. instance A (alive across every step) records 'first' → block; it caches r:0.
    //   2. instance B (a REAL separate process) sees A's foreign block and durably
    //      releases this exact evidence (sticky .release marker written, stop released).
    //   3. A's next identical stop has NO new turn evidence, so its cached r:0 record
    //      alone would decide 'duplicate' (block retained) — overriding B's durable
    //      release forever, since no turn can advance A's counter while the host idles.
    // The durable release outranks the cached block: step 3 must RELEASE.
    const { verdicts } = await probe2([
      { op: 'stop', session: 'S9' },          // A: 'first' → block
      { op: 'foreign-stop', session: 'S9' },  // B: foreign block → release + durable .release
      { op: 'stop', session: 'S9' },          // A: cached block, no new turn → honor the durable release
    ]);
    expect(verdicts).toEqual(['S9:block', 'S9:release', 'S9:release']);
    expect(markerFor('S9', 'release')).toBeDefined();
    expect(markerFor('S9', 'block')).toBeDefined();
  }, 120000);

  describe('after marker-store migration (real bridge processes, isolated store)', () => {
    const seedBlock = (sessionId) => {
      // Exactly what an old writer left: a foreign block for the identity the next stop will compute is unknowable
      // in advance, so run a real bridge stop first, then migrate that real store.
      return probe(['stop'], [sessionId]);
    };
    const migrate = () => migrateMarkerStore({ projectRoot: root, apply: true, attestWritersStopped: true, observeMs: 50 });

    it('a migrated block releases exactly like the foreign block it replaces, without a new block or a re-created store', async () => {
      expect((await seedBlock('S9')).verdicts).toEqual(['S9:block']);
      const result = await migrate();
      expect(result).toMatchObject({ ok: true, status: 'migrated', blocks: 1 });
      expect(markerFor('S9', 'block')).toBeUndefined();
      expect((await probe(['stop'], ['S9'])).verdicts).toEqual(['S9:release']);
      expect((await probe(['stop'], ['S9'])).verdicts).toEqual(['S9:release']);
      expect(markerNames().every((n) => n.endsWith('.release'))).toBe(true);
      // isolation: another session still gets its own first block
      expect((await probe(['stop'], ['S10'])).verdicts).toEqual(['S10:block']);
    });

    it('a stop that runs while the store path is fenced (migration interrupted) fails open: release, no crash, nothing created', async () => {
      await seedBlock('S9');
      await expect(migrateMarkerStore({ projectRoot: root, apply: true, attestWritersStopped: true, observeMs: 50, hooks: { step: (n) => { if (n === 'fenced') throw new Error('crash'); } } })).rejects.toThrow('crash');
      expect(fs.statSync(path.join(root, MARKERS_REL)).isFile()).toBe(true);
      expect((await probe(['stop', 'turn', 'stop'], ['S9', 'S11'])).verdicts.every((v) => v.endsWith(':release'))).toBe(true);
      expect(fs.statSync(path.join(root, MARKERS_REL)).isFile()).toBe(true);
      // resume completes and the bridge is stable afterwards
      expect(await migrate()).toMatchObject({ ok: true, status: 'migrated' });
      expect((await probe(['stop'], ['S9'])).verdicts).toEqual(['S9:release']);
      expect(fs.statSync(path.join(root, MARKERS_REL)).isDirectory()).toBe(true);
    });
  });
});
