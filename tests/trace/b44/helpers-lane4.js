// helpers-lane4.js — b44 LANE 4 (class=test, mixed lane: V5-07 ×12 + V5-13 ×4 + V5-11 ×3 + V5-08 ×1).
// TEST class: each row's ledger gap names "no test asserts" — closure is the missing asserting test
// itself. Every row drives REAL entry points (child processes, temp project roots/HOMEs, real
// scripts and real module surfaces) and asserts every operative clause of its master sentence on
// the recorded/measured output. NO registry/publish dependence (packed-tarball install only); no
// invented numbers — an unmeasured value stays UNKNOWN with its named prerequisite.
//
// Grammar mirrors tests/trace/b43/helpers-lane1.js (proven b43 mixed-lane grammar): SENTENCES keyed
// by the FULL item id ('V5-07:068', …); every driving test is it(rowTitle('<V5-XX:NNN>',
// SENTENCES['<V5-XX:NNN>'], …)); rowTitle byte-checks the sentence and throws on drift; the module
// load hard-asserts the sha triple (embedded SHAS == lane4-rows.json textSha == sha16 of the master
// sentence) for all 20 keys before any test runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = path.join(ROOT, 'docs', 'release', 'v5-trace');
export const BATCH_DIR = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b44';
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const HOST_ID = `${os.hostname()}|${process.platform}|node-${process.versions.node}`;

// Real entry points the lane drives (pool-plan-b44.md lane 4 surfaces).
export const SOL_ENTRY = '.claude/ukit/runtime/sol-review.mjs';
export const GATES_ENTRY = 'scripts/bench/speed-compare.mjs';
export const POST_EDIT_ENTRY = '.claude/ukit/index/post-edit-verify.mjs';
export const TEST_BATCHES_ENTRY = '.claude/ukit/index/test-batches.mjs';
export const PREBUILDS_ENTRY = 'src/native/prebuilds.js';

// --- core utilities ---------------------------------------------------------------------------
export const must = (cond, msg) => { if (!cond) throw new Error(`[b44-lane4] ${msg}`); };
export const tail = (s, n = 500) => String(s || '').split('\n').filter(Boolean).slice(-4).join('\n').slice(-n);
export const sha256Hex = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
export const sha256FileSync = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const wsOf = (s) => String(s).replace(/\s+/g, ' ').trim();
export const sha16 = (s) => sha256Hex(wsOf(s)).slice(0, 16);
export const medianOf = (xs) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const memoizeAsync = (fn) => {
  // Cache only a resolved value: a rejected drive is re-run by the next row so one transient
  // failure does not poison the whole lane.
  let value = null;
  let pending = null;
  return () => {
    if (value !== null) return Promise.resolve(value);
    if (!pending) {
      pending = Promise.resolve().then(fn).then((v) => { value = v; return v; }, (e) => { pending = null; throw e; });
    }
    return pending;
  };
};
export const tmpTracker = () => {
  const dirs = [];
  return {
    root(label) {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `b44-lane4-${label}-`)));
      dirs.push(dir);
      return dir;
    },
    clear() { for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } dirs.length = 0; },
  };
};
export const writeArtifact = (name, data) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(p, JSON.stringify({ writtenAt: new Date().toISOString(), lane: 'lane4', batch: 'b44', ...data }, null, 2));
  return p;
};
export const gitCommit = () => {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  must(r.status === 0, `git rev-parse HEAD must resolve in the repo (status ${r.status}) ${tail(r.stderr)}`);
  return String(r.stdout).trim();
};

// Real module surfaces of the repo (imported in-process, memoized per test-file process).
const solMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, SOL_ENTRY)).href));
const scMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, GATES_ENTRY)).href));
const pevMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, POST_EDIT_ENTRY)).href));
const tbMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, TEST_BATCHES_ENTRY)).href));
const preMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, PREBUILDS_ENTRY)).href));
export const sol = () => solMod();
export const sc = () => scMod();
export const pev = () => pevMod();
export const tb = () => tbMod();
export const pre = () => preMod();

// --- SENTENCES: byte-exact master sentences, keyed FULL ITEM ID (mixed lane) -------------------
export const SENTENCES = {
  'V5-07:068': 'Keep the owner of review packet and exact candidate responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-07:080': 'Use the repository’s real schema and entry points for review packet and exact candidate where their semantics are sufficient.',
  'V5-07:099': 'Keep the owner of review timing and applicability responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-07:110': 'Use the repository’s real schema and entry points for finding quality and identity where their semantics are sufficient.',
  'V5-07:122': 'Reproduce or evaluate a material finding with repository evidence.',
  'V5-07:124': 'Make the scoped implementation change through its primary or assigned code owner.',
  'V5-07:129': 'Keep the owner of primary remediation and closure responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-07:160': 'Keep the owner of stale candidates and targeted follow-up responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-07:171': 'Use the repository’s real schema and entry points for missing reviewer and bounded recovery where their semantics are sufficient.',
  'V5-07:190': 'Keep the owner of authority and independence responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-07:232': 'Use the repository’s real schema and entry points for integrated review and elapsed time where their semantics are sufficient.',
  'V5-07:300': 'Verify existing policy and decision points uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-13:226': 'Report open compatibility, unsupported platform, or proof gaps accurately.',
  'V5-13:227': 'Give the owner a concrete before-and-after summary in Vietnamese.',
  'V5-13:234': 'Reassess the chosen change for final Lean acceptance if it expands affected callers, supported behavior, or owner authority.',
  'V5-13:235': 'Scope final Lean acceptance to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-11:160': 'Keep the owner of exact release candidate responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-11:225': 'Check exact performance and platform coverage before reporting.',
  'V5-11:234': 'Reassess the chosen change for delivery audit and final status if it expands affected callers, supported behavior, or owner authority.',
  'V5-08:121': '[Implement Session takeover and fencing] Establish the current implementation and expected effect of active controller lease or equivalent.',
};

// textSha16 from the batch 44 lane4-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  'V5-07:068': 'f61067cdc51db96b',
  'V5-07:080': 'd572746348e5702c',
  'V5-07:099': '014f50ff1acdd5a2',
  'V5-07:110': 'c65611cae6aba64e',
  'V5-07:122': '52016db61c41b69f',
  'V5-07:124': 'f92c0ace74797317',
  'V5-07:129': '858e3a08a6e043f5',
  'V5-07:160': '2ad39dd9e97804b1',
  'V5-07:171': '13bf612209870c68',
  'V5-07:190': '2a5693c313eabbc3',
  'V5-07:232': 'fc719fa2ed559ff9',
  'V5-07:300': '292e5aebe92bb475',
  'V5-13:226': '4731b4b58e55cd50',
  'V5-13:227': '7ed844320ee1ed17',
  'V5-13:234': '0ef9aefccde45869',
  'V5-13:235': '96e198122d147730',
  'V5-11:160': '907f8c906a76c37d',
  'V5-11:225': 'ca6c4c0e6d09d6ad',
  'V5-11:234': '5ccf52ac3e8dd35e',
  'V5-08:121': '8ea0ae2722498a9e',
};

// Module-load triple check: embedded SHAS == rows-file textSha == sha16 of the master sentence.
const ROWS = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, 'lane4-rows.json'), 'utf8'));
must(Array.isArray(ROWS) && ROWS.length === 20, `lane4-rows.json must carry 20 rows (got ${Array.isArray(ROWS) ? ROWS.length : typeof ROWS})`);
const ROWS_SHA = new Map(ROWS.map((r) => [r.item, r.textSha]));
must(ROWS_SHA.size === 20, 'lane4-rows.json item ids must be unique');
for (const [item, sentence] of Object.entries(SENTENCES)) {
  must(ROWS_SHA.has(item), `lane4-rows.json has no row for ${item}`);
  must(SHAS[item] === ROWS_SHA.get(item), `embedded sha mismatch for ${item}: ${SHAS[item]} vs rows ${ROWS_SHA.get(item)}`);
  must(sha16(sentence) === SHAS[item], `sha16(SENTENCES['${item}']) = ${sha16(sentence)} !== ${SHAS[item]} (sentence drift)\n  got:  ${JSON.stringify(sentence)}`);
}
for (const item of ROWS_SHA.keys()) must(SENTENCES[item], `SENTENCES is missing batch row ${item}`);

export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  must(registered, `no SENTENCES entry for '${item}' (mixed-lane table is keyed the full item id)`);
  must(String(sentence) === registered, `assertSentence: sentence for ${item} differs from the SENTENCES entry (byte-exactness guard)\n  got:  ${JSON.stringify(String(sentence))}\n  want: ${JSON.stringify(registered)}`);
  must(sha16(registered) === SHAS[item], `assertSentence: sha16 of the ${item} sentence does not match the batch textSha16`);
  return registered;
};

// Driving-title grammar (pool-plan-b44.md lane 4, mixed lane): the it() title byte-contains the
// lane item tag and the exact master sentence; the third argument names the real drive.
export const rowTitle = (item, sentence, drive) => {
  assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `rowTitle('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `[V5-b44-lane4:${item}] ${SENTENCES[item]} — ${drive}`;
};
export const title = rowTitle; // b42/b43 single-lane grammar mirror (same guard, same title)

export const ledgerRow = (item) => {
  const [ws, num] = String(item).split(':');
  const ledger = JSON.parse(fs.readFileSync(path.join(TRACE_DIR, `${ws}.json`), 'utf8'));
  const row = (ledger.requirements || []).find((r) => String(r.id) === String(num));
  must(row, `ledger ${ws}.json has no requirement row ${num}`);
  return row;
};

export const expectRowIdentity = (item, titleString, file) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${item}: ledger textSha ${row.textSha} !== embedded ${SHAS[item]}`);
  must(typeof titleString === 'string' && titleString.includes(`V5-b44-lane4:${item}`), `${item}: title must carry the lane item tag`);
  must(titleString.includes(SENTENCES[item]), `${item}: title must byte-contain the master sentence`);
  return { ledgerStatus: row.status, file };
};
export const expectGapTie = (item) => {
  const row = ledgerRow(item);
  must(row.status === 'partial', `${item}: ledger status ${row.status} must be partial`);
  must(String(row.gap || '').toLowerCase().includes('assert'), `${item}: gap must name the missing-asserting-test gap (got ${String(row.gap || '').slice(0, 120)})`);
};

// --- real child-process drive: the two sides of the measured comparison ------------------------
export const SIDE_SRC = `
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
const mode = process.env.B44_MODE; const rounds = Number(process.env.B44_ROUNDS || 24);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b44-lane4-side-'));
const file = path.join(tmp, 'input.bin');
const buf = Buffer.alloc(64 * 1024);
for (let i = 0; i < buf.length; i++) buf[i] = (i * 17 + 3) & 0xff;
fs.writeFileSync(file, buf);
const t0 = performance.now();
let reReads = 0; let digest = '';
if (mode === 'read-each') {
  for (let i = 0; i < rounds; i++) { const data = fs.readFileSync(file); reReads += 1; digest = crypto.createHash('sha256').update(data).update(String(i)).digest('hex'); }
} else {
  const data = fs.readFileSync(file); reReads = 1;
  for (let i = 0; i < rounds; i++) { digest = crypto.createHash('sha256').update(data).update(String(i)).digest('hex'); }
}
const wallMs = Math.round((performance.now() - t0) * 100) / 100;
const ru = process.resourceUsage();
const out = { mode, rounds, wallMs, reReads, digest, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: Math.round(ru.userCPUTime / 10) / 100, cpuSystemMs: Math.round(ru.systemCPUTime / 10) / 100 } };
fs.rmSync(tmp, { recursive: true, force: true });
console.log('B44_JSON:' + JSON.stringify(out));
`;

export const runNode = (src, env = {}, timeoutMs = 60_000) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', src], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: timeoutMs });
  const line = String(r.stdout || '').split('\n').find((l) => l.startsWith('B44_JSON:'));
  return { status: r.status, stderr: String(r.stderr || ''), stdout: String(r.stdout || ''), json: line ? JSON.parse(line.slice('B44_JSON:'.length)) : null };
};

const SAMPLE_N = 3;
export const sampleDrive = memoizeAsync(async () => {
  const run = (mode) => runNode(SIDE_SRC, { B44_MODE: mode, B44_ROUNDS: '24' });
  const baseRuns = []; const candRuns = [];
  for (let i = 0; i < SAMPLE_N; i++) {
    const b = run('read-each');
    must(b.status === 0 && b.json, `the read-each side child must run for real (status ${b.status}) ${tail(b.stderr)}`);
    const c = run('read-once');
    must(c.status === 0 && c.json, `the read-once side child must run for real (status ${c.status}) ${tail(c.stderr)}`);
    baseRuns.push(b.json); candRuns.push(c.json);
  }
  must(baseRuns.every((b) => b.reReads === 24) && candRuns.every((c) => c.reReads === 1), 'the read-each side must really re-read the fixture every round and the read-once side must read it once');
  must(baseRuns.every((b) => /^[0-9a-f]{64}$/.test(b.digest)) && candRuns.every((c) => /^[0-9a-f]{64}$/.test(c.digest)), 'both sides must do the same real hashing work (64-hex digest per round)');
  must(baseRuns.every((b) => Number.isFinite(b.resource.peakRssBytes) && b.resource.peakRssBytes > 0), 'each real side must report its own measured resource usage');
  return { baseRuns, candRuns };
});

// --- gates drive: the real scripts/bench/speed-compare.mjs gates over real measured sides -------
export const gatesDrive = memoizeAsync(async () => {
  const g = await sc();
  const d = await sampleDrive();
  const commit = gitCommit();
  const candidateFp = sha256Hex(SIDE_SRC);
  must(/^[0-9a-f]{64}$/.test(candidateFp), 'the candidate fingerprint must be a sha256 of the real side workload');
  const workload = { command: 'node --input-type=module -e <b44 lane4 side workload>', testScope: 'tests/trace/b44 lane4 side workload', inputFixture: '64KiB generated input.bin', outputObligations: ['sha256 digest of the input per round'] };
  const auths = ['b44-lane4-drive']; const criteria = ['measured-on-this-host']; const cacheState = 'warm';
  const mkRec = (runs, ref) => g.baselineRecord({
    workload, selectedChecks: ['side-run'], acceptedEvidence: [{ check: 'side-run', ref, ok: true }],
    provenance: { commit, candidate: candidateFp }, cacheState, host: HOST_ID, config: `rounds=${runs[0].rounds}`,
    authorizations: auths, releaseCriteria: criteria, samplesMs: runs.map((r) => r.wallMs), operationRef: ref,
  });
  const baseline = mkRec(d.baseRuns, 'b44-lane4:side:read-each');
  const candidate = mkRec(d.candRuns, 'b44-lane4:side:read-once');
  const claim = g.speedClaim({ claim: 'read-once digest chain is not slower than read-each on the same workload', baseline, candidate });
  must(claim.status === 'measured', `the real measured sides must produce a measured speed claim (got ${JSON.stringify(claim)})`);
  const resB = g.resourceRecord({ ...d.baseRuns[0].resource, operationRef: 'b44-lane4:side:read-each' });
  const resC = g.resourceRecord({ ...d.candRuns[0].resource, operationRef: 'b44-lane4:side:read-once' });
  const resClaim = g.resourceClaim({ claim: 'resource usage of the side workload', baseline: resB, candidate: resC });
  must(resClaim.status === 'measured', 'the resource gate must be measured from the real child resource usage');
  const rwB = g.repeatedWorkRecord({ counts: { fixtureReads: d.baseRuns.reduce((s, r) => s + r.reReads, 0) }, operationRef: 'b44-lane4:side:read-each' });
  const rwC = g.repeatedWorkRecord({ counts: { fixtureReads: d.candRuns.reduce((s, r) => s + r.reReads, 0) }, operationRef: 'b44-lane4:side:read-once' });
  const rwClaim = g.repeatedWorkClaim({ claim: 'redundant fixture re-reads across the real samples', baseline: rwB, candidate: rwC });
  must(rwClaim.status === 'measured' && rwClaim.verdict === 'less-duplicate-work', `the candidate must show less duplicate work on the real counts (got ${JSON.stringify(rwClaim)})`);
  const record = g.comparisonRecord({ time: claim, resource: resClaim, repeatedWork: rwClaim });
  must(record.complete === true && record.kind === 'measured-comparison-record', 'the composed comparison record must be complete (all three gates measured)');
  // Open gates: a missing measurement stays open with its named prerequisite, never 0.
  const openClaim = g.speedClaim({ claim: 'claim without any baseline', baseline: null, candidate: null });
  const openResource = g.resourceClaim({ claim: 'one-sided resource claim', baseline: resB, candidate: null });
  const openRepeated = g.repeatedWorkClaim({ claim: 'one-sided repeated-work claim', baseline: rwB, candidate: null });
  const openRow = g.comparisonRow({ metric: 'side wall ms', baseline: null, candidate: { value: d.candRuns[0].wallMs, operationRef: 'b44-lane4:side:read-once' } });
  const unfair = g.compareRuns(baseline, { ...candidate, authorizations: ['different-role'] });
  const unfairCriteria = g.compareRuns(baseline, { ...candidate, releaseCriteria: ['other-criteria'] });
  const unmeasured = g.compareRuns(baseline, { ...candidate, samplesMs: [] });
  const varUnobserved = g.variability([]);
  const varStable = g.variability(d.baseRuns.map((r) => r.wallMs));
  const baseMedian = medianOf(d.baseRuns.map((r) => r.wallMs));
  const candMedian = medianOf(d.candRuns.map((r) => r.wallMs));
  const approach = g.chooseApproach([
    { name: 'read-once', isolatedMs: d.candRuns[0].wallMs, totalMs: candMedian, endToEndProof: 'pass' },
    { name: 'read-each', isolatedMs: d.baseRuns[0].wallMs, totalMs: baseMedian, endToEndProof: 'pass' },
    { name: 'isolated-only', isolatedMs: d.baseRuns[0].wallMs, endToEndProof: 'missing' },
  ]);
  const eligibleNames = approach.rows.filter((r) => r.eligible).map((r) => r.name);
  const argmin = eligibleNames.reduce((best, n) => {
    const v = n === 'read-once' ? candMedian : baseMedian;
    const bv = best === null ? Infinity : (best === 'read-once' ? candMedian : baseMedian);
    return v < bv ? n : best;
  }, null);
  must(approach.chosen === argmin, `chooseApproach must pick the verified end-to-end minimum on the real totals (chosen ${approach.chosen}, argmin ${argmin})`);
  must(approach.rows.find((r) => r.name === 'isolated-only').why.some((w) => w.includes('end-to-end proof missing')), 'the unproven option must lose with the concrete reason');
  const gate = g.optimizationGate({ baseline, task: { id: 'b44-side-task', entry: 'node --input-type=module -e <b44 side workload>' }, bottleneck: 'fixture-read', observedStages: ['fixture-read', 'sha256'] });
  must(gate.allowed === true && gate.missing.length === 0, `the real optimization gate must allow the measured bottleneck (got ${JSON.stringify(gate)})`);
  const gateMissing = g.optimizationGate({ baseline: { samplesMs: [d.baseRuns[0].wallMs] }, task: {}, bottleneck: 'not-observed', observedStages: ['sha256'] });
  must(gateMissing.allowed === false && gateMissing.missing.some((m) => m.includes('reproducible baseline (at least two recorded runs)')), 'a single-sample baseline must be named as missing');
  must(gateMissing.missing.length === 3, `every unmet precondition must be named (got ${JSON.stringify(gateMissing.missing)})`);
  return {
    commit, candidateFp, samples: { n: SAMPLE_N, baseWallMs: d.baseRuns.map((r) => r.wallMs), candWallMs: d.candRuns.map((r) => r.wallMs) },
    claim, resClaim, rwClaim: { status: rwClaim.status, verdict: rwClaim.verdict, totals: rwClaim.totals }, record: { complete: record.complete, gates: Object.fromEntries(Object.entries(record.gates).map(([k, v]) => [k, { status: v.status, verdict: v.verdict ?? null, baselineRef: v.baselineRef ?? null, candidateRef: v.candidateRef ?? null, prerequisite: v.prerequisite ?? null }])) },
    open: { claim: openClaim, resource: openResource, repeated: openRepeated, row: openRow },
    unfair: unfair.reasons, unfairCriteria: unfairCriteria.reasons, unmeasured: unmeasured.verdict, varUnobserved, varStable: { n: varStable.n, status: varStable.status, median: varStable.median },
    approach: { chosen: approach.chosen, expectedArgmin: argmin, looksFasterButLost: approach.looksFasterButLost ?? [], rows: approach.rows.map((r) => ({ name: r.name, totalMs: r.totalMs, isolatedMs: r.isolatedMs, eligible: r.eligible, why: r.why })) },
    gate: { allowed: gate.allowed, missing: gate.missing }, gateMissing,
  };
});

// --- fingerprint drive: exact candidate identity over a real temp git repo ---------------------
export const fingerprintDrive = memoizeAsync(async () => {
  const s = await sol();
  const t = tmpTracker();
  const root = t.root('fp');
  const g = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  must(g(['init', '-q']).status === 0, 'git init must succeed in the temp fingerprint repo');
  g(['config', 'user.email', 'b44-lane4@example.invalid']); g(['config', 'user.name', 'b44-lane4']);
  must(g(['commit', '--allow-empty', '-m', 'base']).status === 0, 'the empty base commit must succeed');
  const file = path.join(root, 'candidate.txt');
  fs.writeFileSync(file, 'candidate content v1\n');
  const fp1 = await s.currentFingerprint(root);
  must(/^[0-9a-f]{64}$/.test(fp1), `currentFingerprint must return a sha256 candidate fingerprint (got ${JSON.stringify(fp1)})`);
  fs.writeFileSync(file, 'candidate content v2 — expanded scope\n');
  const fp2 = await s.currentFingerprint(root);
  must(/^[0-9a-f]{64}$/.test(fp2) && fp2 !== fp1, 'a changed candidate must change the fingerprint');
  fs.writeFileSync(file, 'candidate content v1\n');
  const fp3 = await s.currentFingerprint(root);
  must(fp3 === fp1, 'restoring the exact candidate bytes must restore the exact fingerprint');
  const out = { v1: fp1, v2: fp2, restored: fp3 };
  t.clear();
  return out;
});

// --- lock drive: canonical-state ownership, fencing and real takeover timing -------------------
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };

export const lockDrive = memoizeAsync(async () => {
  const s = await sol();
  const t = tmpTracker();
  const root = t.root('lock');
  const statePath = path.join(root, 'state.json');
  const lockPath = `${statePath}.lock`;
  const dead = spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });
  must(Number.isInteger(dead.pid) && !pidAlive(dead.pid), 'the takeover fixture needs a provably dead holder pid');
  fs.writeFileSync(lockPath, JSON.stringify({ pid: dead.pid, host: os.hostname(), token: 'dead-holder' }));
  const past = new Date(Date.now() - 30_000);
  fs.utimesSync(lockPath, past, past);
  must(s._stealLockForTest(lockPath) === true, 'a lock whose holder is provably dead must be stealable (session takeover)');
  must(!fs.existsSync(lockPath), 'the stolen dead lock must be gone');
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'live-owner' }));
  must(s._stealLockForTest(lockPath) === false, 'a live holder is never robbed — the owner keeps the canonical lock');
  const prevWait = process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS;
  process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS = '250';
  const t0 = Date.now();
  let err = null;
  try { s._withLockForTest(statePath, () => { throw new Error('the fenced waiter must never enter the critical section'); }); } catch (e) { err = e; }
  const waited = Date.now() - t0;
  if (prevWait === undefined) delete process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS; else process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS = prevWait;
  must(err && err.code === 'SOL_LOCK_TIMEOUT', `a live holder must fence the waiter out with SOL_LOCK_TIMEOUT (got ${err ? `${err.code || ''} ${err.message}` : 'no error'})`);
  must(waited >= 200, `the waiter must really wait the configured timing bound (waited ${waited}ms)`);
  must(fs.existsSync(lockPath) && JSON.parse(fs.readFileSync(lockPath, 'utf8')).token === 'live-owner', 'the live owner lock must survive the fenced waiter intact');
  fs.rmSync(lockPath);
  let ran = false;
  s._withLockForTest(statePath, () => { ran = true; });
  must(ran && !fs.existsSync(`${statePath}.lock`), 'after release the next owner acquires the lock and the lock is cleaned up');
  const out = { takeoverOfDeadHolder: true, liveHolderNeverRobbed: true, fencedWaitMs: waited, timeoutCode: 'SOL_LOCK_TIMEOUT' };
  t.clear();
  return out;
});

// --- packet drive: canonical task state, roles, scoped evidence, real counters -----------------
export const packetDrive = memoizeAsync(async () => {
  const s = await sol();
  const t = tmpTracker();
  const root = t.root('packet');
  const owner = 'owner-canonical';
  const role = 'role-advisor';
  const claim = s.claimExpansion(root, { sessionId: owner });
  must(claim && claim.seq === 1 && Number.isFinite(claim.at), `the owner expansion claim must be recorded (got ${JSON.stringify(claim)})`);
  const goal = 'Ship the scoped Safe Patch delta gate fix with a real failing-test receipt.';
  must(s.writeActivation(root, { sessionId: owner, goal, claim }) === true, 'the owner activation must be written under its own claim');
  const st = s.readSolState(root, owner);
  must(st && st.activeTaskId === 'pending' && st.tasks.pending && st.tasks.pending.goals[0]?.text === goal, 'the canonical task state must carry the owner goal');
  must(st.worktree === fs.realpathSync(root), `the canonical state must bind the real worktree (got ${JSON.stringify(st.worktree)})`);
  must(s.readSolState(root, role) === null, 'another role/session must not read the owner session state (fenced canonical state)');
  const roleClaim = s.claimExpansion(root, { sessionId: role });
  must(roleClaim && roleClaim.seq === 1, 'the other role gets its own claim sequence in its own canonical state');
  must(s.readSolState(root, owner).expansionSeq === 1, 'the other role claim must not move the owner canonical state');
  const finding = { ref: 'F-b44-1', status: 'open', severity: 'major', blocking: true, root_cause: 'gate skipped', issue: 'delta gate skipped without a recorded reason', evidence: 'verifyPostEdit returned skipped with reason no-backup on the drive project', new_evidence: '', verify: 'run verifyPostEdit twice and inspect the backup manifest' };
  const solReply = { verdict: 'CẦN SỬA', grounds: ['the gate skipped with no recorded reason'], findings: [finding] };
  must(s.validateVerdict('final', solReply) === true, 'the advisor reply must validate against the real FINAL schema');
  must(s.validateVerdict('final', { ...solReply, verdict: 'ĐỒNG Ý' }) === false, 'a plan verdict must not validate in the final phase (the schema separates the roles)');
  must(s.validateVerdict('final', { ...solReply, findings: [{ ...finding, extra: 'x' }] }) === false, 'a finding outside the real schema keys must be rejected');
  must(s.validateVerdict('plan', { ...solReply, verdict: 'PHẢN BIỆN' }) === true, 'the plan phase accepts its own real verdict vocabulary');
  const evidence = 'real drive receipt: verifyPostEdit returned status skipped with reason no-backup on the b44 lane4 temp project';
  must(s.validateCounter([{ id: 'F-b44-1', decision: 'REJECTED_WITH_EVIDENCE', evidence }]) === null, 'the primary may reject a finding only with real evidence (scoped contribution accepted)');
  must(String(s.validateCounter([{ id: 'F-b44-1', decision: 'REJECTED_WITH_EVIDENCE', evidence: 'stub' }])).includes('requires evidence'), 'a stub evidence string must be rejected and name the evidence prerequisite');
  must(typeof s.validateCounter([{ id: 'F-b44-1', decision: 'REJECTED_WITH_EVIDENCE', evidence }, { id: 'F-b44-1', decision: 'ACCEPTED' }]) === 'string', 'duplicate finding ids in one counter must be rejected (finding identity enforced)');
  must(typeof s.validateCounter([{ id: 'F-b44-1', decision: 'NOT_A_DECISION' }]) === 'string', 'an unknown decision must be rejected');
  s.revokeActivation(root, { sessionId: owner, claim });
  const after = s.readSolState(root, owner);
  must(after.tasks.pending.cancelled === true && after.tasks.pending.cancelReason === 'owner-stop', 'owner STOP must cancel the pending activation with the owner-stop reason');
  must(s.isSolTaskOpen(after.tasks.pending) === false, 'a cancelled task is closed');
  must(s.activeFor(root, owner, 'pending') === null, 'a cancelled task is no longer active');
  const ob = s.solObligations(root, owner, 'pending');
  must(ob && ob.active === false && Array.isArray(ob.missing) && ob.missing.length === 0, `Sol obligations must stay advisory with no missing gate (got ${JSON.stringify(ob)})`);
  const out = { claimSeq: claim.seq, goal, worktreeBound: true, fencing: true, ownerStop: 'owner-stop', advisory: { active: ob.active, missing: ob.missing, advisoryOnly: ob.advisoryOnly ?? null }, verdicts: { final: solReply.verdict, plan: 'PHẢN BIỆN' } };
  t.clear();
  return out;
});

// --- timing drive: elapsed time computed only from real persisted timestamps --------------------
export const timingDrive = memoizeAsync(async () => {
  const s = await sol();
  const t0 = Date.now();
  await sleep(30);
  const t1 = Date.now();
  await sleep(10);
  const now2 = Date.now();
  const advisor = (calls, findings) => ({ s1: { calls, findings } });
  const measured = {
    schema: 3, sessionId: 'timing-drive',
    tasks: { t1: { jobs: [
      { id: 'j1', phase: 'plan', status: 'done', startedAt: new Date(t0).toISOString(), endedAt: new Date(t1).toISOString() },
      { id: 'j2', phase: 'final', status: 'running', startedAt: new Date(t1).toISOString() },
    ] } },
    advisor: advisor([
      { id: 'c1', stage: 'advise', status: 'done', at: new Date(t0).toISOString(), ms: 42 },
      { id: 'c2', stage: 'advise', status: 'done', at: new Date(t1).toISOString(), ms: 7 },
    ], [
      { id: 'F-1', status: 'resolved', firstSeen: new Date(t0).toISOString(), at: new Date(t1).toISOString() },
      { id: 'F-2', status: 'open', firstSeen: new Date(t1).toISOString() },
    ]),
  };
  const timing = s.computeSolTiming(measured, { now: now2 });
  const expectedReviewMs = (t1 - t0) + (now2 - t1) + 42 + 7;
  must(timing.rounds.length === 4, `the real timing must cover every recorded round (got ${timing.rounds.length})`);
  const j1 = timing.rounds.find((r) => r.id === 'j1');
  must(j1.ms === t1 - t0, `the finished job span must equal the real elapsed time (${j1?.ms} vs ${t1 - t0})`);
  must(timing.rounds.find((r) => r.id === 'j2').ms === now2 - t1, 'the still-running job must be closed with the passed now, never invented');
  must(timing.reviewMs === expectedReviewMs, `the review total must be the real composed span (${timing.reviewMs} vs ${expectedReviewMs})`);
  must(timing.remediation.find((r) => r.id === 'F-1').ms === t1 - t0, 'the closed finding must report its real open→close span');
  must(timing.missing.some((m) => m.kind === 'remediation' && m.id === 'F-2' && m.need.includes('--resolve/--dismiss')), 'an open finding must be named as missing with its exact prerequisite');
  must(timing.unknown.rounds === 0 && timing.totalMs === timing.reviewMs + timing.remediationMs, `the total composes the real measured parts (total ${timing.totalMs})`);
  const unmeasuredState = {
    schema: 3, sessionId: 'timing-drive',
    tasks: { t1: { jobs: [{ id: 'j2', phase: 'final', status: 'running', startedAt: new Date(t1).toISOString() }] } },
    advisor: advisor([{ id: 'c2', stage: 'advise', status: 'done', at: new Date(t1).toISOString() }], []),
  };
  const un = s.computeSolTiming(unmeasuredState);
  const unRounds = un.rounds.filter((r) => r.ms === null);
  must(unRounds.length === 2 && un.unknown.rounds === 2, `unmeasured rounds stay null and counted, never 0 (got ${un.unknown.rounds})`);
  const needs = un.missing.filter((m) => m.kind === 'round').map((m) => m.need);
  must(needs.includes('job endedAt (the round must finish) or a still-running job with now') && needs.includes('recorded call ms (the call must finish)'), `each missing observation names its exact prerequisite (got ${JSON.stringify(needs)})`);
  const noNow = s.computeSolTiming({ schema: 3, tasks: { t1: { jobs: [{ id: 'j3', phase: 'plan', status: 'running', startedAt: new Date(t0).toISOString() }] } } });
  must(noNow.rounds[0].ms === null, 'a running job without now stays unmeasured (never 0)');
  const noNowNeed = noNow.missing.find((m) => m.kind === 'round').need;
  must(noNowNeed.includes('job endedAt (the round must finish) or a still-running job with now'), 'the unmeasured job must carry its exact prerequisite');
  return {
    reviewMs: timing.reviewMs, remediationMs: timing.remediationMs, totalMs: timing.totalMs, job1Ms: j1.ms, expectedReviewMs,
    missing: timing.missing, unknown: timing.unknown,
    unmeasured: { unknownRounds: un.unknown.rounds, roundMsNull: unRounds.length, needs },
    noNowMs: noNow.rounds[0].ms, noNowNeed,
  };
});

// --- post-edit drive: the real Safe Patch post-edit gate over a real scoped edit ----------------
export const postEditDrive = memoizeAsync(async () => {
  const p = await pev();
  const t = tmpTracker();
  const root = t.root('postedit');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'backups', '2026-12-21'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { enabled: true, backupEnabled: true } }));
  const before = 'export const answer = 41;\n';
  const after = 'export const answer = 42;\n';
  fs.writeFileSync(path.join(root, 'src', 'lib.js'), before);
  const blob = path.join(root, '.ukit', 'storage', 'backups', '2026-12-21', 'src-lib.js.before');
  fs.writeFileSync(blob, before);
  const manifestPath = path.join(root, '.ukit', 'storage', 'backups', '2026-12-21', 'manifest.jsonl');
  const entry = { event: 'pre-edit', file: 'src/lib.js', rollbackPath: blob, beforeHash: sha256Hex(before), timestamp: new Date().toISOString() };
  fs.writeFileSync(manifestPath, `${JSON.stringify(entry)}\n`);
  const noFile = await p.verifyPostEdit({ projectRoot: root, payload: {} });
  must(noFile.status === 'skipped' && noFile.reason === 'no-file', `a payload without a file must be skipped with no-file (got ${JSON.stringify(noFile)})`);
  fs.writeFileSync(path.join(root, 'src', 'lib.js'), after);
  const ok = await p.verifyPostEdit({ projectRoot: root, payload: { file_path: 'src/lib.js' } });
  must(ok.status === 'ok' && ok.file === 'src/lib.js', `the real gate must verify the scoped edit (got ${JSON.stringify(ok)})`);
  must(ok.delta.changedLines === 2 && ok.delta.hunkCount === 1 && ok.delta.algorithm === 'lcs', `the real delta must be measured (one-line replacement = one removed + one added; got ${JSON.stringify(ok.delta)})`);
  must(Array.isArray(ok.riskLabels) && typeof ok.message === 'string' && ok.message.startsWith('OK:') && ok.message.includes('src/lib.js'), `the gate must announce the verified scope with real risk labels (got ${JSON.stringify({ labels: ok.riskLabels, message: ok.message })})`);
  const rows = fs.readFileSync(manifestPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const post = rows[rows.length - 1];
  must(post.event === 'post-edit' && post.afterHash === sha256Hex(after) && post.beforeHash === sha256Hex(before), 'the gate must append a real post-edit audit row binding before/after hashes');
  const consumed = await p.verifyPostEdit({ projectRoot: root, payload: { file_path: 'src/lib.js' } });
  must(consumed.status === 'skipped' && consumed.reason === 'no-backup', `the consumed baseline must not be resurrected (got ${JSON.stringify(consumed)})`);
  fs.writeFileSync(manifestPath, `${JSON.stringify({ ...entry, beforeHash: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' })}\n`);
  fs.writeFileSync(path.join(root, 'src', 'lib.js'), `${after}export const extra = 1;\n`);
  const stale = await p.verifyPostEdit({ projectRoot: root, payload: { file_path: 'src/lib.js' } });
  must(stale.status === 'skipped' && stale.reason === 'no-backup', `a corrupt baseline hash must be treated as missing, never diffed against wrong content (got ${JSON.stringify(stale)})`);
  const sel = await p.selectTestsForEdit(root, 'src/lib.js');
  must(sel && typeof sel.ok === 'boolean' && typeof sel.authority === 'string' && sel.authority.length > 0 && Array.isArray(sel.tests), `test selection must report its real authority (got ${JSON.stringify(sel)})`);
  must(sel.ok === false ? sel.tests.length === 0 : sel.tests.length >= 0, 'a degraded selection must not fabricate tests');
  const outside = path.join(os.tmpdir(), `b44-lane4-outside-${Date.now()}.js`);
  let escaped = null;
  try { await p.verifyPostEdit({ projectRoot: root, payload: { file_path: outside } }); } catch (e) { escaped = e; }
  must(escaped && String(escaped.message).includes('Path escapes project root'), `a path outside the project root must be refused (got ${escaped ? escaped.message : 'no error'})`);
  const out = {
    ok: { status: ok.status, file: ok.file, delta: ok.delta, riskLabels: ok.riskLabels, message: ok.message },
    auditRow: { event: post.event, beforeHash: post.beforeHash, afterHash: post.afterHash },
    consumedReason: consumed.reason, staleBaselineReason: stale.reason,
    selection: { ok: sel.ok, authority: sel.authority, tests: sel.tests.length },
    outsideRefusal: String(escaped.message).trim(),
  };
  t.clear();
  return out;
});

// --- pack drive: real packed-tarball installed-consumer flow over a temp HOME -------------------
export const packDrive = memoizeAsync(async () => {
  const t = tmpTracker();
  const dir = t.root('pack');
  const ext = path.join(dir, 'ext');
  const consumer = path.join(dir, 'consumer');
  const home = path.join(dir, 'home');
  fs.mkdirSync(ext, { recursive: true }); fs.mkdirSync(consumer, { recursive: true }); fs.mkdirSync(home, { recursive: true });
  const pk = spawnSync('npm', ['pack', '--pack-destination', dir, ROOT], { encoding: 'utf8', cwd: dir, timeout: 240_000 });
  must(pk.status === 0, `npm pack must succeed: ${tail(pk.stderr)}`);
  const tgzName = String(pk.stdout).trim().split('\n').filter(Boolean).pop();
  const tgzPath = path.join(dir, tgzName);
  must(fs.existsSync(tgzPath) && /\.tgz$/.test(tgzName), `the packed tarball must exist (${tgzName})`);
  const tgzSha = sha256FileSync(tgzPath);
  const tar = spawnSync('tar', ['-xzf', tgzName, '-C', 'ext'], { encoding: 'utf8', cwd: dir, timeout: 120_000 });
  must(tar.status === 0, `the packed tarball must extract: ${tail(tar.stderr)}`);
  const pkgDir = path.join(ext, 'package');
  const srcGate = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
  const instGate = path.join(pkgDir, 'scripts', 'bench', 'speed-compare.mjs');
  const bytesEqual = fs.readFileSync(srcGate).equals(fs.readFileSync(instGate));
  const shippedEntries = { gate: fs.existsSync(path.join(pkgDir, 'scripts', 'bench', 'speed-compare.mjs')), prebuilds: fs.existsSync(path.join(pkgDir, 'src', 'native', 'prebuilds.js')) };
  const inst = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel', 'error', tgzPath], { encoding: 'utf8', cwd: consumer, env: { ...process.env, HOME: home }, timeout: 300_000 });
  must(inst.status === 0, `the packed package must really install into the temp consumer: ${tail(inst.stderr)}`);
  const instPkg = JSON.parse(fs.readFileSync(path.join(consumer, 'node_modules', '@ngockhoale', 'ukit', 'package.json'), 'utf8'));
  const srcVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const instGateAbs = path.join(consumer, 'node_modules', '@ngockhoale', 'ukit', 'scripts', 'bench', 'speed-compare.mjs');
  const run = runNode(`
import * as sc from ${JSON.stringify(instGateAbs)};
const v = sc.variability([10, 12, 11]);
const row = sc.comparisonRow({ metric: 'installed gate drive', baseline: null, candidate: null });
console.log('B44_JSON:' + JSON.stringify({ n: v.n, status: v.status, rowStatus: row.status }));
`, {}, 60_000);
  must(run.status === 0 && run.json, `the INSTALLED gate module must really run (status ${run.status}) ${tail(run.stderr)}`);
  const out = { tgzName, tgzSha, bytesEqual, shippedEntries, install: { exit: inst.status, version: instPkg.version, sourceVersion: srcVersion }, installedGateRun: run.json };
  t.clear();
  return out;
});

// --- platform drive: real native prebuild target coverage --------------------------------------
export const platformDrive = memoizeAsync(async () => {
  const p = await pre();
  const targetKey = (t) => (typeof t === 'string' ? t : p.prebuildKeyFor(t));
  const keys = p.NATIVE_TARGETS.map(targetKey);
  must(Array.isArray(p.NATIVE_TARGETS) && p.NATIVE_TARGETS.length >= 1, 'the real native target list must be non-empty');
  must(Object.isFrozen(p.NATIVE_TARGETS), 'the target list is a frozen policy constant');
  must(keys.every((k) => typeof k === 'string' && k.length > 0) && new Set(keys).size === keys.length, `every supported platform must resolve to a distinct key (got ${JSON.stringify(keys)})`);
  const hostKey = p.prebuildKeyFor({});
  must(typeof hostKey === 'string' && hostKey.length > 0, `the host platform must resolve to a real key (got ${JSON.stringify(hostKey)})`);
  const unsupported = p.prebuildKeyFor({ platform: 'sunos', arch: 'x64' });
  must(unsupported === null, `an unsupported platform must report null, never a silently supported key (got ${JSON.stringify(unsupported)})`);
  must(p.findTarget('sunos-x64') === null && p.findTarget(keys[0]) !== null, 'target lookup resolves only the shipped keys');
  must(p.binaryNameFor('win32') === 'ukit-native.exe' && p.binaryNameFor('darwin') === 'ukit-native', 'the binary name policy must hold per platform');
  must(p.NATIVE_PROTOCOL === 1, 'the native protocol constant must be the real one');
  const out = { targets: p.NATIVE_TARGETS.map((x) => (typeof x === 'string' ? x : { ...x })), keys, hostKey, unsupported, findUnsupported: p.findTarget('sunos-x64'), protocol: p.NATIVE_PROTOCOL };
  return out;
});

// --- batches drive: the real test-batches policy/inventory/planning surface ---------------------
export const batchesDrive = memoizeAsync(async () => {
  const b = await tb();
  const t = tmpTracker();
  const root = t.root('batches');
  fs.mkdirSync(path.join(root, 'tests', 'unit'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'e2e'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests', 'unit', 'a.test.js'), '// @test-size small\nimport { it } from "node:test";\nit("a1", () => {});\n');
  fs.writeFileSync(path.join(root, 'tests', 'e2e', 'login.spec.js'), '// @test-size large\nimport { it } from "node:test";\nit("e1", () => {});\n');
  const unitCat = b.classifyFile('tests/unit/a.test.js');
  const e2eCat = b.classifyFile('tests/e2e/login.spec.js');
  must(unitCat === 'unit' && e2eCat === 'e2e', `the real classifier must map the fixture paths (got ${unitCat}/${e2eCat})`);
  const sizes = b.readDeclaredSizes(root, ['tests/unit/a.test.js', 'tests/e2e/login.spec.js']);
  must(sizes.get('tests/unit/a.test.js') === 'small' && sizes.get('tests/e2e/login.spec.js') === 'large', `declared @test-size must be read from the real files (got ${JSON.stringify([...sizes])})`);
  must(b.categoryFor('tests/e2e/login.spec.js', {}, 'large') === 'e2e', 'a declared large size on an e2e path stays e2e');
  must(b.categoryFor('tests/unit/a.test.js', {}, 'large') === 'app-heavy', 'a declared large size maps to app-heavy');
  const files = ['tests/unit/a.test.js', 'tests/unit/b.test.js', 'tests/e2e/login.spec.js'];
  const tests = [];
  for (const f of files) for (let i = 1; i <= 3; i++) tests.push({ id: `${f}::case-${i}`, file: f });
  for (let i = 1; i <= 50; i++) tests.push({ id: 'tests/unit/big.test.js::case-' + i, file: 'tests/unit/big.test.js' });
  const inventory = b.buildInventory({ files: [...files, 'tests/unit/big.test.js'], tests });
  must(inventory.files.length === 4 && inventory.files[0] === 'tests/e2e/login.spec.js', `the real manifest must sort files deterministically (got ${JSON.stringify(inventory.files)})`);
  must(inventory.ids.length === 59 && inventory.duplicates.length === 0, `the inventory must count the real collected ids (got ${inventory.ids?.length})`);
  const oversized = b.oversizedFiles(inventory, b.BUDGETS);
  const big = oversized.find((o) => o.file === 'tests/unit/big.test.js');
  must(big && big.category === 'unit' && big.cases === 50 && big.budget === b.BUDGETS.unit.file, `the oversized fixture must be flagged with its real budget (got ${JSON.stringify(big)})`);
  const batches = b.planBatches(inventory, { workers: 1 });
  must(Array.isArray(batches) && batches.length >= 1 && batches.every((x) => Array.isArray(x.files) && x.files.length >= 1), `the real planner must produce batches (got ${JSON.stringify(batches?.slice(0, 2))})`);
  const planCheck = b.verifyPlan(inventory, batches);
  must(planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0, `every file must land in exactly one batch (got ${JSON.stringify(planCheck)})`);
  must(batches.some((x) => JSON.stringify(x.files) === JSON.stringify(['tests/e2e/login.spec.js'])), 'e2e must stay a solo batch');
  must(b.EXIT.PASS === 0 && b.EXIT.FAIL === 1 && b.BUDGETS.unit.file === 40 && b.TIME_BUDGETS_MS.integration === 10_000, 'the real policy constants must hold');
  const out = { classification: { unit: unitCat, e2e: e2eCat }, declared: Object.fromEntries(sizes), inventory: { files: inventory.files, ids: inventory.ids.length }, oversized: oversized.map((o) => ({ file: o.file, category: o.category, cases: o.cases, budget: o.budget })), batches: batches.map((x) => ({ index: x.index, files: x.files })), planInvariant: planCheck, budgets: { unitFile: b.BUDGETS.unit.file, integrationMs: b.TIME_BUDGETS_MS.integration, exit: { pass: b.EXIT.PASS, fail: b.EXIT.FAIL } } };
  t.clear();
  return out;
});

// --- proof-parity drive: real delivery-audit reconciliation on the real gates -------------------
export const proofParityDrive = memoizeAsync(async () => {
  const g = await sc();
  const inv = (entries) => Object.fromEntries(entries.map(([id, status, proof]) => [id, { status, proof }]));
  const before = inv([['R-1', 'done', ['receipt r1']], ['R-2', 'done', ['receipt r2']], ['R-3', 'partial', ['receipt r3']]]);
  const afterExpanded = inv([['R-1', 'done', ['receipt r1']], ['R-2', 'partial', ['receipt r2']], ['R-3', 'partial', ['receipt r3']], ['R-4', 'partial', ['receipt r4']]]);
  const rec1 = g.reconcileInventories(before, afterExpanded);
  must(rec1.parity === false && rec1.regressed.includes('R-2') && rec1.added.includes('R-4'), `the expanded change must re-evaluate its proof (got ${JSON.stringify(rec1)})`);
  const fp1 = sha256Hex('candidate v1');
  const fp2 = sha256Hex('candidate v2 — expanded callers');
  const verBefore = { verifier: 'node:test', candidate: fp1, verdict: 'PASS', checks: { gate: 'pass', bench: 'pass' } };
  const verSame = { verifier: 'node:test', candidate: fp1, verdict: 'PASS', checks: { gate: 'pass', bench: 'pass' } };
  const verExpanded = { verifier: 'node:test', candidate: fp2, verdict: 'FAIL', checks: { gate: 'pass', bench: 'fail', extra: 'pass' } };
  const verDropped = { verifier: 'node:test', candidate: fp2, verdict: 'PASS', checks: { gate: 'pass' } };
  const sameCand = g.compareVerifierRuns(verBefore, verSame);
  must(sameCand.parity === false && sameCand.reasons.includes('both runs are on the same candidate'), `same-candidate verifier runs must be refused (got ${JSON.stringify(sameCand)})`);
  const expanded = g.compareVerifierRuns(verBefore, verExpanded);
  must(expanded.parity === false && expanded.reasons.some((r) => r.includes('newly failing on candidate: bench')), `the newly failing check must be named (got ${JSON.stringify(expanded)})`);
  const dropped = g.compareVerifierRuns(verBefore, verDropped);
  must(dropped.parity === false && dropped.reasons.some((r) => r.includes('checks not run on candidate: bench')), `a dropped check must be named (got ${JSON.stringify(dropped)})`);
  const pp1 = g.proofParity({ inventories: { before, after: afterExpanded }, verifierRuns: { before: verBefore, after: verExpanded } });
  must(pp1.parity === false && pp1.reasons.length >= 2, `the delivery audit must compose the real reasons (got ${JSON.stringify(pp1)})`);
  const afterRestored = inv([['R-1', 'done', ['receipt r1']], ['R-2', 'done', ['receipt r2']], ['R-3', 'partial', ['receipt r3']], ['R-4', 'done', ['receipt r4']]]);
  const rec2 = g.reconcileInventories(before, afterRestored);
  const pp2 = g.proofParity({ inventories: { before, after: afterRestored }, verifierRuns: { before: verBefore, after: { verifier: 'node:test', candidate: fp2, verdict: 'PASS', checks: { gate: 'pass', bench: 'pass' } } } });
  must(pp2.parity === true && pp2.reasons.length === 0, `after the corrective change the proof must match again (got ${JSON.stringify(pp2)})`);
  must(rec2.regressed.length === 0, 'the restored inventory must not regress any requirement');
  const out = { expanded: { reconcile: rec1, verifier: expanded, dropped: dropped.reasons, proofParity: pp1 }, sameCandidate: sameCand.reasons, restored: { reconcile: rec2, proofParity: pp2 } };
  return out;
});
