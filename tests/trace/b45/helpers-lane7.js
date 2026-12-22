// @test-size medium
// Self-contained helpers for the batch-45 lane 7 rows (installed-consumer verify-step evidence over
// the REAL npm registry — LIVE class). Pattern mirrors the b44 lane-7 machinery (reused by pattern,
// re-implemented locally — never imported across batch dirs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence, flip-safe
// gap ties, and memoized real drives shared by the per-row cases.
//
// The b45 lane-7 rows close against the REAL published package (5.2.83 was on npm at pool time;
// dist-tags latest may move). Every channel binding is BUMP-TOLERANT: the live latest is resolved at
// runtime from `npm view` (semverAtLeast against the pool stamp, never exact-equality on latest),
// while installs pin the RESOLVED latest — so equality on the installed copy is honest.
// The 10 V5-11 rows (330-339) drive the installed clean-managed-runtime surfaces over the real
// registry: receipt/actual-result/scope reconciliation on the real update route, one intended active
// runtime + the native zstd segment implementation, real case selection/scope inspection, package
// contents + installed adapter baseline match across two independent installs, error/wait/recovery
// capture, proof rechecked after a corrective change, the ordinary installed path, reevaluation
// under a real npm downgrade, the open-until-observed expectation, and the user-facing diagnostics
// (route stdout, resume verdict, installed CLI, doctor). The 10 V5-19 rows (334-341,343,344) drive
// the INSTALLED CLI's missing-data and support-truth surfaces: honest empty-store statuses, no_data
// renderings + exact verdict causes, the doctor's explicit unknown metrics, the redaction chain
// (observed gate -> normal log -> rotated segment -> support bundle, the raw secret never surfaces),
// and the typed denial of an unauthorized cross-run lookup through the installed resolver.
//
// Drives (memoized promise singletons — one real run shared by the rows that need it):
//   (i)    registryFacts / registryVersions: real read-only npm views.
//   (ii)   exactInstallDrive: `npm i -g @ngockhoale/ukit@<resolved latest>` from the REAL registry
//          into a clean temp consumer; hermetic HOME seeded with template_user/playbooks.
//   (iii)  updateRouteDrive: real published predecessor installed, preserved state seeded BEFORE the
//          supported `ukit update --no-install` route over the real registry, a full state baseline
//          checkpoint captured before the route and byte-compared after, then the resume path.
//   (iv)   reevaluateDrive: route -> REAL npm downgrade (material input change) -> route again.
//   (v)    telemetryConsumerDrive: a real observability store + goal-fold (fresh running job + a
//          7h-stalled running job) read by the INSTALLED CLI; support bundle exported into the
//          isolated HOME; human-mode CLI output captured.
//   (vi)   emptyConsumerDrive: a fresh consumer with no store — honest unobservable-part statuses,
//          the usage readiness verdict, human-mode no_data renderings, and an empty-store
//          export-support bundle (support truth with missing data).
//   (vii)  mutationRecoveryDrive: validator-gated scoped fixture store, failure injection (corrupt
//          line -> typed read gap), recovery, user memory through the installed CLI.
//   (viii) nativeSegmentDrive: the installed copy's own segment writer + rotator over a temp root —
//          the native zstd implementation observed on the real sealed segment.
//   (ix)   contentsBaselineDrive: TWO independent installs of the pinned published version into two
//          clean temp prefixes — package contents inventories byte-equal, installed file count
//          against the registry's dist.fileCount, installed adapters present, and the installed
//          adapters' structural CLI behavior byte-matched over identical seeded stores.
//   (x)    doctorDrive: real `ukit install` into a temp project via the installed bin, then doctor
//          before/after a material input change (the store appears) — unknown metrics stay explicit,
//          the permission report stays actionable, --json structured.
//   (xi)   noDataRecheckDrive: empty-store no_data renderings + exact verdict causes, then a real
//          corrective change (validator-gated data enters the store), then the fresh re-read.
//   (xii)  redactionDrive: raw secret -> installed observed gate -> normal log -> rotated segment ->
//          support bundle; every real byte scanned; raw-secret bypass rejected by the support gate.
//   (xiii) crossTaskDrive: the installed resolver's typed denials (unauthorized/cross_run/redacted/
//          path_escape/missing) + the authorized owner success with matching sha256.
// Every number comes from the real run — tests assert structural properties, never invented values.
// Each driving test persists one evidence artifact per row
// (docs/release/evidence/v5-batch45-lane7-<V5-XX>-<NNN>.json) and validates it back.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const PKG = '@ngockhoale/ukit';
// Pool-time npm dist-tags latest (published). Installs pin the RESOLVED live latest; channel/latest
// bindings stay bump-tolerant (semverAtLeast) everywhere else.
export const POOL_STAMP = '5.2.83';
export const LANE = 7;

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b45 lane7 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding: between runs the registry channel may move past the recorded pool
// candidate. The honest invariant is "at or ahead — never behind"; exact-version binding stays on
// the pinned install / installed package identity that carries its own version.
export const semverAtLeast = (v, min) => {
  const seg = (s) => String(s).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const a = seg(v);
  const b = seg(min);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
};

export const compareSemver = (a, b) => {
  const seg = (s) => s.split('.').map((n) => parseInt(n, 10) || 0);
  const [a1, a2, a3] = seg(a);
  const [b1, b2, b3] = seg(b);
  return a1 - b1 || a2 - b2 || a3 - b3;
};

// ---------------------------------------------------------------------------
// Ledger rows, master sentences, flip-safe gap ties, driving titles.
// ---------------------------------------------------------------------------
// Master sentences (exact) — keyed the FULL item id (mixed-lane grammar). Each entry byte-equals the
// row's master sentence in pool-plan-b45.md §Lane 7 and hashes to that row's textSha16.
export const SENTENCES = {
  'V5-11:330': 'Reconcile receipt, actual result, and requested scope before finalizing clean managed runtime and prebuilt matrix.',
  'V5-11:331': 'Capture one intended active runtime and correct native implementation with a direct reference to the actual observed operation.',
  'V5-11:332': 'Inspect real case selection and result scope before calling clean managed runtime and prebuilt matrix verified.',
  'V5-11:333': 'Match the behavior of package contents and installed adapters to its baseline where compatibility or measured improvement is claimed.',
  'V5-11:334': 'Capture actual error, wait, or recovery status if clean managed runtime and prebuilt matrix cannot reach its passing outcome.',
  'V5-11:335': 'Recheck accepted proof for package contents and installed adapters after a corrective change instead of reusing a result invalidated by that change.',
  'V5-11:336': 'Use the ordinary installed path for clean managed runtime and prebuilt matrix where source-level tests would miss packaging or adapter behavior.',
  'V5-11:337': 'Reevaluate one intended active runtime and correct native implementation if material inputs change before final integration.',
  'V5-11:338': 'Treat an effect claimed for clean managed runtime and prebuilt matrix as open until the actual authoritative result can be observed.',
  'V5-11:339': 'Confirm the relevant user-facing result or supported diagnostic of package contents and installed adapters is usable in the normal workflow.',
  'V5-19:334': 'Capture actual error, wait, or recovery status if missing data and support truth cannot reach its passing outcome.',
  'V5-19:335': 'Recheck accepted proof for no_data and exact diagnostic causes after a corrective change instead of reusing a result invalidated by that change.',
  'V5-19:336': 'Use the ordinary installed path for missing data and support truth where source-level tests would miss packaging or adapter behavior.',
  'V5-19:337': 'Reevaluate unavailable metrics remain explicit and next action stays actionable if material inputs change before final integration.',
  'V5-19:338': 'Treat an effect claimed for missing data and support truth as open until the actual authoritative result can be observed.',
  'V5-19:339': 'Confirm the relevant user-facing result or supported diagnostic of no_data and exact diagnostic causes is usable in the normal workflow.',
  'V5-19:340': 'Exercise no_data and exact diagnostic causes through a supported runtime boundary with the intended fixture and policy.',
  'V5-19:341': '[Verify Redaction and access] Prove useful diagnostics without exposing scoped secrets or user content at the actual support level claimed by this workstream.',
  'V5-19:343': 'Verify normal logs, rotated logs, and support digest redact the values.',
  'V5-19:344': 'Exercise an unauthorized cross-task lookup.',
};

// SHAS table — byte-copied from the b45 rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b45/lane7-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === SHAS[item] for exactly these 20 items — a drifted sentence
// or a drifted table throws before any test is registered.
export const SHAS = {
  'V5-11:330': '12f21d3cec11115c',
  'V5-11:331': '8e9822f019a73858',
  'V5-11:332': '78c6f3c76db4868c',
  'V5-11:333': 'db788b15276d7d03',
  'V5-11:334': 'b2a8ca5a930f23d7',
  'V5-11:335': 'f0e14191d311de8c',
  'V5-11:336': '0be1cc4cfddf35f8',
  'V5-11:337': 'a2eea7e50ba0bb99',
  'V5-11:338': '65ca94ec1e1727f8',
  'V5-11:339': '26ba119efda0e88a',
  'V5-19:334': '9c78cd95ac9126c8',
  'V5-19:335': 'ab1d80f305fc4a66',
  'V5-19:336': '36f215eab4fa9a92',
  'V5-19:337': 'f6550255077a3c90',
  'V5-19:338': '17f7f5c6e4fff45a',
  'V5-19:339': 'fddef260f993af07',
  'V5-19:340': '3d718a9aa79371c6',
  'V5-19:341': 'c7bdcbda217734a4',
  'V5-19:343': '7274aba8c5432d7a',
  'V5-19:344': '303451577106cef3',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(SHAS);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b45 lane7 helper must register exactly 20 SENTENCES and 20 SHAS entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!SHAS[item]) throw new Error(`b45 lane7 helper: SHAS is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== SHAS[item]) {
    throw new Error(`b45 lane7 helper: master sentence for ${item} hashes to ${actual}, lane7-rows.json textSha16 is ${SHAS[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b45 lane7 helper: SENTENCES is missing the master sentence for ${item}`);
}

const parseItem = (itemId) => {
  const m = /^(V5-\d+):(\d+)$/.exec(String(itemId));
  must(m, `item id parses as <workstream>:<number> (got ${JSON.stringify(itemId)})`);
  return [m[1], m[2]];
};

const ledgerCache = new Map();
export const ledgerRow = (itemId) => {
  const [ws, id] = parseItem(itemId);
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  must(req, `ledger row ${itemId} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

export const sentenceOf = (itemId) => {
  const s = SENTENCES[itemId];
  must(s, `master sentence registered for ${itemId}`);
  return s;
};

// Byte-guard: the sentence a test drives MUST byte-equal the registered master sentence, and that
// sentence MUST hash to the lane7-rows.json textSha16 for the item. Throws on any mismatch —
// called by every driving test before it touches a real surface.
export const assertSentence = (itemId, sentence) => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `assertSentence[${itemId}]: the driving test must pass the row's master sentence byte-exact (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  const actual = sha16(registered);
  must(actual === SHAS[itemId], `assertSentence[${itemId}]: master sentence hashes to lane7-rows.json textSha16 ${SHAS[itemId]} (got ${actual})`);
  return registered;
};

// Driving title (mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument IS the
// row's master sentence and must byte-equal the SENTENCES entry (byte-exactness guard) — a drifted
// sentence throws before any test is registered.
export const rowTitle = (itemId, sentence, drive = '') => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `rowTitle sentence for ${itemId} must byte-equal the SENTENCES entry (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  return `[${itemId}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};
export const title = rowTitle;

// Identity + title contract: the sentence hashes to the ledger's own textSha and the rows artifact's
// textSha16, the row is in a drivable status, the test title byte-contains the item id and the
// sentence verbatim.
export const expectRowIdentity = (itemId, titleArg, label) => {
  const row = ledgerRow(itemId);
  const sentence = sentenceOf(itemId);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${itemId} hashes to the ledger textSha ${row.textSha}`);
  must(sha16(sentence) === SHAS[itemId], `${label}: master sentence for ${itemId} hashes to the lane7-rows.json textSha16 ${SHAS[itemId]}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(titleArg).includes(`[${itemId}]`), `${label}: test title carries the item id [${itemId}]`);
  must(String(titleArg).includes(sentence), `${label}: test title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the live drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-11:330': 'live observation on real installed consumer / registry not available',
  'V5-11:331': 'live observation on real installed consumer / registry not available',
  'V5-11:332': 'live observation on real installed consumer / registry not available',
  'V5-11:333': 'live observation on real installed consumer / registry not available',
  'V5-11:334': 'live observation on real installed consumer / registry not available',
  'V5-11:335': 'live observation on real installed consumer / registry not available',
  'V5-11:336': 'live observation on real installed consumer / registry not available',
  'V5-11:337': 'live observation on real installed consumer / registry not available',
  'V5-11:338': 'live observation on real installed consumer / registry not available',
  'V5-11:339': 'live observation on real installed consumer / registry not available',
  'V5-19:334': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:335': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:336': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:337': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:338': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:339': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:340': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:341': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:343': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:344': 'needs a live installed-consumer or real stalled-run observation',
};

export const expectGapTie = (itemId, label) => {
  const row = ledgerRow(itemId);
  const fragment = GAP_TIE[itemId];
  must(fragment, `gap tie registered for ${itemId}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${itemId} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

// ---------------------------------------------------------------------------
// Per-row evidence artifacts: one JSON file per row under docs/release/evidence/, named
// v5-batch45-lane7-<V5-XX>-<NNN>.json (':' -> '-'). Stamped with the OBSERVED published version
// (resolved live from the registry, never hardcoded).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
let observedPublished = null;
export const noteObservedPublished = (v) => { if (v && !observedPublished) observedPublished = v; };
export const observedPublishedVersion = () => observedPublished;
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch45-lane7-${ws}-${id}.json`));
};
export const writeEvidence = (itemId, payload) => {
  const file = evidenceFileFor(itemId);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const doc = {
    lane: LANE,
    item: itemId,
    itemId,
    sentence: SENTENCES[itemId],
    textSha16: SHAS[itemId],
    publishedVersion: observedPublished,
    poolStamp: POOL_STAMP,
    recordedAt: new Date().toISOString(),
    ...payload,
  };
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
};
export const readEvidence = (itemId) => JSON.parse(fs.readFileSync(evidenceFileFor(itemId), 'utf8'));

// ---------------------------------------------------------------------------
// Shared plumbing: temp tracking, real-home snapshots, registry reads.
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b45-lane7-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};
export const teardownLane7Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

// The suite runs under node --test with the real host HOME; read-only registry children run with the
// real host home explicitly (UKIT_TEST_REAL_HOME escape hatch kept for hermetic runs).
export const realHome = () => process.env.UKIT_TEST_REAL_HOME || os.homedir();
export const realHomeEnv = () => ({ ...process.env, HOME: realHome() });
export const homeSnapshot = () => {
  try { return fs.readdirSync(realHome()).sort(); } catch { return null; }
};

const npmViewSync = (args, { timeoutMs = 90_000, env } = {}) => spawnSync('npm', args, {
  cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: env ?? realHomeEnv(),
});
export { npmViewSync as spawnNpmView };

let registryPromise = null;
export const registryFacts = () => {
  if (!registryPromise) registryPromise = readRegistryFacts().catch((e) => { registryPromise = null; throw e; });
  return registryPromise;
};
const readRegistryFacts = async () => {
  const url = npmViewSync(['config', 'get', 'registry'], { timeoutMs: 60_000 });
  if (url.status !== 0 || !url.stdout) throw new Error(`npm config get registry failed (${url.status}): ${String(url.stderr).slice(-300)}`);
  const registryUrl = String(url.stdout).trim();
  const r = npmViewSync(['view', PKG, 'version', 'dist-tags.latest', '--json']);
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const version = typeof parsed === 'object' && parsed !== null ? (parsed.version ?? parsed['dist-tags.latest']) : parsed;
  must(typeof version === 'string' && /^\d+\.\d+\.\d+/.test(version), `the registry serves a real version (got ${JSON.stringify(version)})`);
  must(semverAtLeast(version, POOL_STAMP), `the live latest ${version} is at or ahead of the pool stamp ${POOL_STAMP}`);
  noteObservedPublished(version);
  return { version, parsed, registryUrl, readAt: new Date().toISOString(), source: 'npm registry (read-only, real host home)' };
};

let versionsPromise = null;
export const registryVersions = () => {
  if (!versionsPromise) versionsPromise = readRegistryVersions().catch((e) => { versionsPromise = null; throw e; });
  return versionsPromise;
};
const readRegistryVersions = async () => {
  const r = npmViewSync(['view', PKG, 'versions', 'dist-tags', '--json'], { timeoutMs: 90_000 });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view versions failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const versions = Array.isArray(parsed.versions) ? parsed.versions.map(String) : null;
  must(versions && versions.includes(POOL_STAMP), `the registry lists the pool-time published candidate ${POOL_STAMP} in its history`);
  const latest = parsed['dist-tags']?.latest ?? versions[versions.length - 1];
  must(typeof latest === 'string', 'the registry names a latest dist-tag');
  noteObservedPublished(latest);
  return { versions, latest, distTags: parsed['dist-tags'] ?? {}, source: 'npm registry (read-only, real host home)' };
};

// The registry's own packaging manifest for one pinned version (real dist metadata).
export const distMeta = async (version) => {
  const r = npmViewSync(['view', `${PKG}@${version}`, 'dist.fileCount', 'dist.unpackedSize', '--json'], { timeoutMs: 90_000 });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view dist metadata for ${version} failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const fileCount = parsed['dist.fileCount'];
  const unpackedSize = parsed['dist.unpackedSize'];
  must(Number.isFinite(fileCount) && fileCount > 0, `the registry publishes a real dist.fileCount for ${version} (got ${JSON.stringify(fileCount)})`);
  return { version, fileCount, unpackedSize, source: 'npm registry (read-only, real host home)' };
};

// ---------------------------------------------------------------------------
// Isolated installed-consumer plumbing: `npm i -g` lands in a temp prefix, every `ukit` invocation
// runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the nested npm work of
// `ukit update` inherits the same isolation. The hermetic HOME is seeded with
// template_user/playbooks so the installed journeys see the shipped playbook set.
// ---------------------------------------------------------------------------
export const npmSync = (args, { timeoutMs = 300_000, env } = {}) => spawnSync('npm', args, {
  cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, env: env ?? realHomeEnv(),
});

export const isolatedEnv = ({ home, prefix, registry = null } = {}) => ({
  ...process.env,
  HOME: home,
  PREFIX: prefix,
  npm_config_prefix: prefix,
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
  npm_config_audit: 'false',
  // Keeps `ukit install` from spawning a host agent CLI inside the isolated consumer.
  UKIT_CODEX_PLUGIN: 'off',
  ...(registry ? { npm_config_registry: registry } : {}),
});

// Seed the shipped template_user/playbooks set into the isolated HOME (hermetic per-file HOME for
// installed journeys) — byte copy, never a link into the real host home.
export const seedPlaybooks = (home) => {
  const src = path.join(ROOT, 'template_user', 'playbooks');
  const dst = path.join(home, '.ukit', 'playbooks');
  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { recursive: true });
  }
  return dst;
};

// Relative-path + byte-size snapshot of a directory tree (Skills preservation checkpoints and the
// package-contents inventory).
export const treeSnapshot = (rootDir) => {
  const out = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      const relName = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, relName);
      else {
        let size = null;
        try { size = fs.statSync(p).size; } catch { /* unreadable entries recorded with null size */ }
        out.push([relName, size]);
      }
    }
  };
  walk(rootDir, '');
  return out;
};

// Package contents inventory: same shape as treeSnapshot but scoped to the installed package root.
export const contentsInventory = (pkgRoot) => treeSnapshot(pkgRoot);

export const runUkit = (binPath, args, { home, prefix, cwd, timeoutMs = 300_000, registry = null } = {}) => spawnSync(binPath, args, {
  cwd: cwd ?? ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  env: isolatedEnv({ home, prefix, registry }),
});

export const pkgRootIn = (prefix) => path.join(prefix, 'lib', 'node_modules', ...PKG.split('/'));
export const binIn = (prefix) => path.join(prefix, 'bin', 'ukit');

// A dedicated child that imports a module from the INSTALLED copy and prints one JSON line.
export const installedModuleChild = (moduleUrl, expression, env) => {
  const driver = [
    "const { pathToFileURL } = require('node:url');",
    `(async () => {`,
    `  const mod = await import(pathToFileURL(${JSON.stringify(moduleUrl)}).href);`,
    `  console.log('B45CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B45CHILD:').pop().trim());
};

// The support-bundle gate (sanitizeForSupport) reject-stamps any record whose redaction_version is
// not the INSTALLED copy's shipped REDACTION_VERSION. Fixtures are stamped with the installed copy's
// OWN constant, resolved from the installed published module (never hardcoded — bump-tolerant).
let supportRedactionMemo = null;
export const supportRedactionVersion = (inst) => {
  if (!supportRedactionMemo) {
    const v = installedModuleChild(
      path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
      '(mod) => mod.REDACTION_VERSION',
      inst.isoEnv,
    );
    if (typeof v !== 'string' || v.length === 0) throw new Error(`the installed copy ships no usable REDACTION_VERSION (got ${JSON.stringify(v)})`);
    supportRedactionMemo = v;
  }
  return supportRedactionMemo;
};

// The support bundle manifests the projector wrote into the isolated HOME's Documents dir.
export const supportBundleManifests = (home) => {
  const found = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'manifest.json') {
        try { found.push({ path: p, dir: path.dirname(p), json: JSON.parse(fs.readFileSync(p, 'utf8')) }); } catch { /* unreadable manifest reported by the caller */ }
      }
    }
  };
  walk(path.join(home, 'Documents', 'UKit Support'));
  return found.sort((a, b) => String(a.json.generated_at ?? '').localeCompare(String(b.json.generated_at ?? '')));
};

// The records.jsonl a support bundle carries (sanitized telemetry records).
export const bundleRecordsContent = (bundleDir) => {
  const p = path.join(bundleDir, 'records.jsonl');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
};

// ---------------------------------------------------------------------------
// exactInstallDrive: exact `npm i -g @ngockhoale/ukit@<resolved latest>` from the REAL registry into
// a clean temp consumer. The install query pins the resolved candidate, so version equality
// against it is honest; every LATEST-channel binding elsewhere stays bump-tolerant.
// ---------------------------------------------------------------------------
let exactInstallPromise = null;
export const exactInstallDrive = () => {
  if (!exactInstallPromise) exactInstallPromise = runExactInstall().catch((e) => { exactInstallPromise = null; throw e; });
  return exactInstallPromise;
};
async function runExactInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b45-prefix-exact');
  const home = tracker.tmp('b45-home-exact');
  const project = tracker.tmp('b45-project-exact');
  const registry = await registryFacts();
  const resolved = registry.version;
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${resolved}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${resolved} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  // Exact binding: the install query pinned the resolved candidate, so equality is honest here.
  must(installedPkg.name === PKG && installedPkg.version === resolved, `the exact install really is ${PKG}@${resolved} (got ${installedPkg.name}@${installedPkg.version})`);
  const binPath = binIn(prefix);
  must(fs.existsSync(binPath), 'the installed package exposes the ukit bin link');
  return { tracker, prefix, home, project, binPath, pkgRoot, installedPkg, registry, isoEnv, installedVersion: installedPkg.version };
}

// ---------------------------------------------------------------------------
// Shared seeding for the update-route consumers: a real observability store (records validated by
// the INSTALLED copy's shipped validator before they are written), mission task state, stored
// settings, user memory (added through the installed CLI), Skills, and hook-latency rows.
// ---------------------------------------------------------------------------
export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';

export const seedUpdateConsumer = ({ project, pkgRoot, isoEnv, ids }) => {
  const { missionId, goalId, sessionId, traceOk, traceBad, jobId, settingsMarker, memoryAnchor } = ids;
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  // Stored settings: a config file the earlier installed copy generated in the consumer project.
  const settingsRel = '.ukit/storage/config.json';
  const settingsBytes = `${JSON.stringify({ lane7SettingsMarker: settingsMarker, toggles: { compact: true } }, null, 2)}\n`;
  fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
  fs.writeFileSync(path.join(project, settingsRel), settingsBytes);
  const seedNow = Date.now();
  const mkSeed = (traceId, semantic, spanId, seq, failed = false) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-upd-${traceId}-${seq}`, trace_id: traceId, span_id: spanId,
    session_id: sessionId, boot_id: `boot-${sessionId}`, writer_id: `writer-${sessionId}`,
    sequence: seq, wall_time_utc: new Date(seedNow - (10 - seq) * 1000).toISOString(),
    monotonic_ns: seq * 1_000_000, importance: 'normal',
    privacy_class: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal',
    payload: failed ? { duration_ms: 5 } : {}, redaction_version: 1,
  });
  const seedRecords = [
    mkSeed(traceOk, 'execution.started', 'span-u0', 0),
    mkSeed(traceOk, 'execution.completed', 'span-u0', 1),
    mkSeed(traceBad, 'execution.started', 'span-v0', 0),
    mkSeed(traceBad, 'execution.failed', 'span-v0', 1, true),
  ];
  // Validate with the installed copy's shipped validator — a malformed fixture fails loudly.
  const seedValidation = installedModuleChild(
    path.join(pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B45_RECORDS: JSON.stringify(seedRecords) },
  );
  const seedInvalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(seedInvalid.length === 0, `every seeded pre-update record passes the shipped validator (invalid: ${JSON.stringify(seedInvalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${seedRecords.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const seedFold = {
    v: 1, seq: 1, anchorId: `anchor-${sessionId}`,
    sessions: {
      [sessionId.replaceAll('-', '')]: {
        goal: { goalId, promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: [[jobId, { goalId, taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: seedNow - 60_000, heavy: 'test', status: 'running', ts: seedNow - 60_000 }]],
        work: null, workTotal: 1,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission', missionId, 'goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(seedFold, null, 2)}\n`);
  // Hook-latency rows: timeline traces group ONLY from these rows (goal/mission stamped), so the
  // task state folds onto the traces after the supported update exactly like a real session.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const updRow = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId, missionId,
    ts: seedNow - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    updRow(traceOk, 'span-u0', 0, 'ok', 3),
    updRow(traceOk, 'span-u0', 1, 'ok', 4),
    updRow(traceBad, 'span-v0', 0, 'ok', 2),
    updRow(traceBad, 'span-v0', 1, 'error', 6),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, `${sessionId}.jsonl`);
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);
  return { seedRecords, seedNow, settingsRel, settingsBytes, latencyRows, latencyFile, foldFile, obsFile: path.join(project, OBS_SEGMENTS), memoryAnchor };
};

// A full state checkpoint of the consumer, read through the INSTALLED CLI + filesystem: settings
// bytes, user memory bytes, Skills inventory, task-state pending receipts, store record count, and
// the digest's trace count (one effective diagnostic outcome per trace). Used as the baseline for
// the migration-compatibility rows and re-evaluated after every route/material change.
export const stateCheckpoint = ({ binPath, home, prefix, project, jobId, settingsRel, memoryStore, skillsRoot, label }) => {
  const st = runUkit(binPath, ['telemetry', 'status', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (st.status !== 0) throw new Error(`telemetry status failed (${st.status}): ${String(st.stderr).slice(-300)}`);
  const tl = runUkit(binPath, ['telemetry', 'timeline', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (tl.status !== 0) throw new Error(`telemetry timeline failed (${tl.status}): ${String(tl.stderr).slice(-300)}`);
  const dg = runUkit(binPath, ['telemetry', 'digest', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (dg.status !== 0) throw new Error(`telemetry digest failed (${dg.status}): ${String(dg.stderr).slice(-300)}`);
  const statusJson = JSON.parse(String(st.stdout).trim());
  const timelineJson = JSON.parse(String(tl.stdout).trim());
  const digestJson = JSON.parse(String(dg.stdout).trim());
  const taskStatePending = (timelineJson.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id)).sort();
  if (jobId) must(taskStatePending.includes(jobId), `the fold's running job is a real pending receipt through the installed timeline (${label}, got ${JSON.stringify(taskStatePending)})`);
  return {
    settingsBytes: fs.readFileSync(path.join(project, settingsRel), 'utf8'),
    memoryBytes: fs.readFileSync(memoryStore, 'utf8'),
    skillsFiles: treeSnapshot(skillsRoot),
    taskStatePending,
    recordsCount: statusJson.segments.records,
    tracesTotal: digestJson.traces_total,
    receiptIds: taskStatePending,
    traceIds: (digestJson.traces ?? []).map((t) => t.trace_id ?? t.id).sort(),
  };
};

// A shared update-route runner: install a real published predecessor, seed the consumer (settings,
// user memory through the installed CLI, Skills, task state, observability store), capture the FULL
// baseline state checkpoint, run the supported `ukit update --no-install` route over the REAL npm
// registry, verify the affected dependents with the LANDED CLI BEFORE the route result is accepted,
// capture the post-route checkpoint, then run the resume path. Measures the route's wall time.
// `seedIds` distinguishes the consumers so their stores never share ids.
const runMeasuredUpdateRoute = async ({ tracker, seedIds, label }) => {
  const prefix = tracker.tmp(`b45-prefix-${label}`);
  const home = tracker.tmp(`b45-home-${label}`);
  const project = tracker.tmp(`b45-project-${label}`);
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const latestIdx = sorted.lastIndexOf(latest);
  must(latestIdx >= 1, `the registry history holds a published predecessor below the latest channel entry (latest ${latest})`);
  const predecessor = sorted[latestIdx - 1];
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);
  const before = runUkit(binPath, ['--version'], { home, prefix, cwd: project, timeoutMs: 60_000 });
  if (before.status !== 0) throw new Error(`installed predecessor ukit --version failed (${before.status}): ${String(before.stderr).slice(-300)}`);
  must(String(before.stdout).includes(predecessor), `the installed predecessor really is ${predecessor} (got ${String(before.stdout).trim()})`);

  // User memory seeded through the installed CLI BEFORE the route (a preserved state class).
  const memoryAdd = runUkit(binPath, ['memory', '--user', 'add', seedIds.memoryAnchor], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (memoryAdd.status !== 0) throw new Error(`memory --user add failed (${memoryAdd.status}): ${String(memoryAdd.stderr).slice(-300)}`);
  must(String(memoryAdd.stdout).includes('[UKit] Added user record'), `user memory is really added through the installed CLI (stdout: ${String(memoryAdd.stdout).slice(-200)})`);
  const memoryStore = path.join(home, '.ukit/storage/memory/v2/records.json');
  must(fs.existsSync(memoryStore), 'the user memory store exists in the isolated HOME');

  const seeded = seedUpdateConsumer({ project, pkgRoot: pkgRootIn(prefix), isoEnv, ids: seedIds });
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });
  const skillsRoot = path.join(home, '.ukit', 'playbooks');
  must(fs.existsSync(skillsRoot) && treeSnapshot(skillsRoot).length > 0, 'the shipped Skills (playbooks) are seeded in the isolated HOME');

  // The FULL baseline checkpoint: captured BEFORE the route, byte-compared after (the migration
  // compatibility claim is bound to this measured match, never asserted in the abstract).
  const baseline = stateCheckpoint({ binPath, home, prefix, project, jobId: seedIds.jobId, settingsRel: seeded.settingsRel, memoryStore, skillsRoot, label });

  // The REAL host home is only read: top-level snapshot before and after the whole update route.
  const beforeHome = homeSnapshot();
  const t0 = Date.now();
  const update = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  const updateMs = Date.now() - t0;
  const afterHome = homeSnapshot();
  must(JSON.stringify(beforeHome) === JSON.stringify(afterHome), 'the real host home is untouched by the isolated update route (top-level snapshot identical)');
  if (update.status !== 0) throw new Error(`ukit update --no-install failed (${update.status}): ${String(update.stderr).slice(-400)}`);
  const out = String(update.stdout);
  const matches = [...out.matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(matches.length === 1, `the real update route reports exactly one predecessor-to-candidate transition (output: ${out.slice(-300)})`);
  must(matches[0][1] === predecessor, `the route starts exactly at the installed predecessor (got ${matches[0][1]})`);
  const newVersion = matches[0][2];
  must(newVersion !== predecessor && semverAtLeast(newVersion, predecessor), `the route lands ahead of the predecessor (got ${newVersion})`);
  must(semverAtLeast(newVersion, POOL_STAMP), `the landed candidate is at the pool support level ${POOL_STAMP} or later (got ${newVersion})`);
  const installedNow = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(installedNow.version === newVersion, 'the isolated prefix now really holds the landed candidate');

  // Affected-dependents verification with the LANDED candidate's CLI, captured AFTER the route and
  // BEFORE the route result is accepted.
  const readBack = (sub, args = [], { timeoutMs: t = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, ...args], { home, prefix, cwd: project, timeoutMs: t });
    must(r.status === 0, `landed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRead = (sub, args = [], opts = {}) => JSON.parse(String(readBack(sub, ['--json', ...args], opts).stdout).trim());
  const statusAfter = jsonRead('status');
  const digestAfter = jsonRead('digest');
  const timelineAfter = jsonRead('timeline');
  const afterCheckpoint = stateCheckpoint({ binPath, home, prefix, project, jobId: null, settingsRel: seeded.settingsRel, memoryStore, skillsRoot, label: `${label}-after` });
  must(statusAfter.segments.records === seeded.seedRecords.length, `the seeded records survive the update (status reads ${statusAfter.segments.records}, seeded ${seeded.seedRecords.length})`);
  must(digestAfter.traces_total === 2, `the digest over the surviving store still summarizes both traces (got ${digestAfter.traces_total})`);
  const pendingAfter = (timelineAfter.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  must(pendingAfter.includes(seedIds.jobId), `the task state's running job is still folded after the update (folded: ${JSON.stringify(pendingAfter)})`);
  const settingsAfter = fs.readFileSync(path.join(project, seeded.settingsRel), 'utf8');
  must(settingsAfter === seeded.settingsBytes, 'the stored settings file survives the supported update byte-identical');
  const memoryAfter = fs.readFileSync(memoryStore, 'utf8');
  must(memoryAfter.includes(seedIds.memoryAnchor), 'the user memory record survives the supported update');
  const skillsAfter = treeSnapshot(skillsRoot);
  must(skillsAfter.length > 0, 'the Skills (playbooks) inventory survives the supported update');
  // Baseline match: the task-state migration preserved every state class the baseline captured.
  const baselineMatch = JSON.stringify(baseline) === JSON.stringify(afterCheckpoint);
  must(baselineMatch, 'the post-update state checkpoint byte-matches the pre-update baseline');

  // The RESUME path on the SAME consumer: already the latest, no second transition claimed.
  const resume = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 240_000 });
  must(resume.status === 0, `the post-update resume path completes (${String(resume.stderr).slice(-300)})`);
  must(String(resume.stdout).includes('(already the latest)'), 'the resume path reports the landed candidate as already the latest');
  must(!String(resume.stdout).includes('Updated:'), 'no second transition is claimed on the resume path');

  return {
    label, tracker, prefix, home, project, binPath, isoEnv, landedPkgRoot: pkgRootIn(prefix),
    predecessor, newVersion, updateMs, output: out, resumeOutput: String(resume.stdout),
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    seeded, baseline, afterCheckpoint, baselineMatch, statusAfter, digestAfter, timelineAfter, pendingAfter,
    settingsAfterBytes: settingsAfter, memoryAfter, memoryStore, skillsAfter, skillsRoot,
    homeUntouched: true,
    readBack, jsonRead,
    drive: { isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true, seededBeforeUpdate: true, baselineCapturedBeforeRoute: true, dependentsVerifiedBeforeAccept: true, fullResumePath: true },
  };
};

// ---------------------------------------------------------------------------
// updateRouteDrive: the real published predecessor installed into an isolated prefix, preserved
// state seeded BEFORE the supported route, the full baseline checkpoint byte-compared after, the
// affected dependents verified with the landed CLI BEFORE the route is accepted, then the resume path.
// ---------------------------------------------------------------------------
let updateConsumerPromise = null;
export const updateRouteDrive = () => {
  if (!updateConsumerPromise) updateConsumerPromise = runUpdateConsumer().catch((e) => { updateConsumerPromise = null; throw e; });
  return updateConsumerPromise;
};
async function runUpdateConsumer() {
  const tracker = tmpTracker();
  const route = await runMeasuredUpdateRoute({
    tracker, label: 'upd',
    seedIds: { missionId: 'M-b45-upd', goalId: 'G-b45-upd', sessionId: 'sess-b45-upd', traceOk: 'tr-b45-upd-ok', traceBad: 'tr-b45-upd-bad', jobId: 'jB45UpdRunning', settingsMarker: 'b45-lane7-earlier-settings', memoryAnchor: 'b45 lane7 user memory anchor preserved across update' },
  });
  return { kind: 'update-consumer-record', ...route };
}

// ---------------------------------------------------------------------------
// reevaluateDrive (V5-11:335 / V5-11:337): route -> REAL npm downgrade (the material input change)
// -> route again, with user settings, Skills, user memory, task state, and the observability store
// checkpointed byte-exact across all three checkpoints.
// ---------------------------------------------------------------------------
let reevaluatePromise = null;
export const reevaluateDrive = () => {
  if (!reevaluatePromise) reevaluatePromise = runReevaluate().catch((e) => { reevaluatePromise = null; throw e; });
  return reevaluatePromise;
};
async function runReevaluate() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b45-prefix-reeval');
  const home = tracker.tmp('b45-home-reeval');
  const project = tracker.tmp('b45-project-reeval');
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const predecessor = sorted[sorted.lastIndexOf(latest) - 1];
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);

  // Seed the preserved state classes: stored settings, user memory (through the installed CLI),
  // Skills (shipped playbooks), task state (running job), and the observability store.
  const settingsRel = '.ukit/storage/config.json';
  const settingsBytes = `${JSON.stringify({ lane7ReevaluateMarker: 'b45-reeval-settings', toggles: { compact: true } }, null, 2)}\n`;
  fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
  fs.writeFileSync(path.join(project, settingsRel), settingsBytes);
  const memoryAnchor = 'b45 reevaluation user memory anchor preserved across update';
  const memoryAdd = runUkit(binPath, ['memory', '--user', 'add', memoryAnchor], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (memoryAdd.status !== 0) throw new Error(`memory --user add failed (${memoryAdd.status}): ${String(memoryAdd.stderr).slice(-300)}`);
  must(String(memoryAdd.stdout).includes('[UKit] Added user record'), `user memory is really added through the installed CLI (stdout: ${String(memoryAdd.stdout).slice(-200)})`);
  const memoryStore = path.join(home, '.ukit/storage/memory/v2/records.json');
  must(fs.existsSync(memoryStore), 'the user memory store exists in the isolated HOME');
  const skillsRoot = path.join(home, '.ukit', 'playbooks');
  must(fs.existsSync(skillsRoot) && treeSnapshot(skillsRoot).length > 0, 'the shipped Skills (playbooks) are seeded in the isolated HOME');

  // Task state + observability store (validator-gated fixture records).
  const missionId = 'M-b45-reev';
  const sessionId = 'sess-b45-reev';
  const jobId = 'jB45ReevRunning';
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  const seedNow = Date.now();
  const fold = {
    v: 1, seq: 1, anchorId: 'anchor-b45-reev',
    sessions: {
      sessb45reev: {
        goal: { goalId: 'G-b45-reev', promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: [[jobId, { goalId: 'G-b45-reev', taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: seedNow - 60_000, heavy: 'release-verify', status: 'running', ts: seedNow - 60_000 }]],
        work: null, workTotal: 1,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission', missionId, 'goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);
  // Hook-latency rows: timeline traces group ONLY from these rows (goal/mission stamped), so the
  // running fold job folds onto the seeded trace and the task-state checkpoint genuinely depends
  // on the fold file — exactly the seedUpdateConsumer pattern.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const reevRow = (seq, elapsedMs) => JSON.stringify({
    traceId: 'tr-b45-reev', spanId: 'span-r0', goalId: 'G-b45-reev', missionId,
    ts: seedNow - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-span-r0-${seq}`, hook: 'hook-chain-runner', elapsedMs, outcome: 'ok',
  });
  const latencyRows = [reevRow(0, 3), reevRow(1, 4)];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, `${sessionId}.jsonl`);
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);
  const records = [
    { record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: 'rec-reev-0', trace_id: 'tr-b45-reev', span_id: 'span-r0', session_id: sessionId, boot_id: 'boot-b45-reev', writer_id: 'writer-b45-reev', sequence: 0, wall_time_utc: new Date(seedNow).toISOString(), monotonic_ns: 0, importance: 'normal', privacy_class: 'internal', payload: {}, redaction_version: 1 },
    { record_type: 'fact', semantic_name: 'execution.completed', schema_version: 1, record_id: 'rec-reev-1', trace_id: 'tr-b45-reev', span_id: 'span-r0', session_id: sessionId, boot_id: 'boot-b45-reev', writer_id: 'writer-b45-reev', sequence: 1, wall_time_utc: new Date(seedNow + 1000).toISOString(), monotonic_ns: 1_000_000, importance: 'normal', privacy_class: 'internal', payload: { duration_ms: 12 }, redaction_version: 1 },
  ];
  const seedValidation = installedModuleChild(
    path.join(pkgRootIn(prefix), 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B45_RECORDS: JSON.stringify(records) },
  );
  const invalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every reevaluation fixture record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  const checkpoint = () => stateCheckpoint({ binPath, home, prefix, project, jobId, settingsRel, memoryStore, skillsRoot, label: 'reeval' });
  const cp0 = checkpoint();

  // Route 1 over the real registry.
  const beforeHome = homeSnapshot();
  const t1 = Date.now();
  const route1 = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  const route1Ms = Date.now() - t1;
  const afterHome = homeSnapshot();
  must(JSON.stringify(beforeHome) === JSON.stringify(afterHome), 'the real host home is untouched by the first isolated update route');
  if (route1.status !== 0) throw new Error(`ukit update --no-install failed (${route1.status}): ${String(route1.stderr).slice(-400)}`);
  const m1 = [...String(route1.stdout).matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(m1.length === 1 && m1[0][1] === predecessor, `route 1 starts at the installed predecessor (got ${JSON.stringify(m1.map((x) => [x[1], x[2]]))})`);
  const landed1 = m1[0][2];
  must(semverAtLeast(landed1, POOL_STAMP), `route 1 lands at the pool support level or later (got ${landed1})`);
  const cp1 = checkpoint();
  must(JSON.stringify(cp0) === JSON.stringify(cp1), 'user settings, Skills, memory, task state, and store records are byte-identical across route 1');

  // The MATERIAL INPUT CHANGE: a real npm downgrade of the installed managed asset through the
  // real registry — the package the consumer runs regresses, so the planned operation must be
  // reevaluated, not assumed.
  const downgrade = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (downgrade.status !== 0) throw new Error(`npm downgrade to ${predecessor} failed (${downgrade.status}): ${String(downgrade.stderr).slice(-400)}`);
  const downgradedPkg = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(downgradedPkg.version === predecessor, `the material input really changed (installed ${landed1} -> ${downgradedPkg.version})`);
  must(downgradedPkg.version !== landed1, 'the downgraded version differs from the previously landed candidate');

  // Route 2: the supported route reevaluates and re-lands after the material change.
  const t2 = Date.now();
  const route2 = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  const route2Ms = Date.now() - t2;
  if (route2.status !== 0) throw new Error(`second ukit update --no-install failed (${route2.status}): ${String(route2.stderr).slice(-400)}`);
  const m2 = [...String(route2.stdout).matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(m2.length === 1 && m2[0][1] === predecessor, `route 2 reevaluates from the downgraded material input (got ${JSON.stringify(m2.map((x) => [x[1], x[2]]))})`);
  const landed2 = m2[0][2];
  must(landed2 !== predecessor && semverAtLeast(landed2, landed1), `route 2 re-lands at or ahead of the first landed candidate (got ${landed2})`);
  const cp2 = checkpoint();
  must(JSON.stringify(cp0) === JSON.stringify(cp2), 'user settings, Skills, memory, task state, and store records are byte-identical across the material-input change and route 2');
  const finalPkg = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(finalPkg.version === landed2, 'the isolated prefix finally holds the re-landed candidate');

  return {
    kind: 'reevaluate-record', tracker, prefix, home, project, binPath, isoEnv,
    registry: { latest, source: registry.source },
    predecessor, landed1, landed2,
    routes: [
      { n: 1, from: predecessor, to: landed1, updateMs: route1Ms, exitCode: route1.status },
      { n: 2, from: predecessor, to: landed2, updateMs: route2Ms, exitCode: route2.status },
    ],
    materialInputChange: { mechanism: 'npm i -g real registry downgrade', from: landed1, to: predecessor, changed: true },
    checkpoints: [cp0, cp1, cp2],
    preserved: {
      settings: true, skills: true, memory: true, records: true, acrossCheckpoints: 3,
      // Derived from the real per-checkpoint timeline read-backs, never hardcoded: with the fold
      // file deleted the pending receipt would vanish and checkpoint equality would break.
      taskState: [cp0, cp1, cp2].every((c) => c.taskStatePending.includes(jobId)),
      taskStatePendingPerCheckpoint: [cp0, cp1, cp2].map((c) => c.taskStatePending),
      tracesPerCheckpoint: [cp0, cp1, cp2].map((c) => c.tracesTotal),
    },
    hostHomeUntouched: true,
    seeded: { records: records.length, memoryAnchor, memoryStore, skillsRoot, foldFile, latencyFile, latencyRows: latencyRows.length, settingsRel },
  };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-11 + V5-19): a real observability store + task state, read by the
// INSTALLED CLI. Seeded records are validated by the INSTALLED copy's own schema validator before
// they are written. The fold carries a fresh running job (folds as pending) AND a 7h-stalled running
// job (folds as stale with its real age) — the observable state progression + wait surface. The
// support path exports a real bundle into the isolated HOME; human-mode CLI output is captured too.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-telemetry');
  // The shipped support gate stamps out any other redaction_version — seed with the installed copy's
  // own shipped constant so the support-level rows exercise the real projected path.
  const redactionVersion = supportRedactionVersion(inst);
  const buildRecord = (overrides) => ({
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: 1,
    record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
    trace_id: 'tr-b45-clean',
    span_id: null,
    session_id: 'sess-b45-obs',
    boot_id: 'boot-b45',
    writer_id: 'writer-b45',
    sequence: 0,
    wall_time_utc: new Date().toISOString(),
    monotonic_ns: 0,
    importance: 'normal',
    privacy_class: 'internal',
    payload: {},
    redaction_version: redactionVersion,
    ...overrides,
  });
  const now = Date.now();
  const mk = (traceId, semantic, spanId, seq, extra = {}) => buildRecord({
    trace_id: traceId,
    span_id: spanId,
    sequence: seq,
    semantic_name: semantic,
    privacy_class: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal',
    wall_time_utc: new Date(now - (10 - seq) * 1000).toISOString(),
    monotonic_ns: seq * 1_000_000,
    ...extra,
  });
  // Trace A (clean): started -> tool ok -> completed. Trace B (anomalous): started -> tool failed.
  const traceA = [
    mk('tr-b45-clean', 'execution.started', 'span-a0', 0),
    mk('tr-b45-clean', 'tool.started', 'span-a1', 1, { privacy_class: 'sensitive', payload: {} }),
    mk('tr-b45-clean', 'tool.completed', 'span-a1', 2, { privacy_class: 'sensitive', payload: { duration_ms: 42 } }),
    mk('tr-b45-clean', 'execution.completed', 'span-a0', 3, { payload: { outcome: 'ok', duration_ms: 50 } }),
  ];
  const traceB = [
    mk('tr-b45-fail', 'execution.started', 'span-b0', 0),
    mk('tr-b45-fail', 'tool.failed', 'span-b1', 1, { privacy_class: 'sensitive', payload: { duration_ms: 7 } }),
    mk('tr-b45-fail', 'execution.failed', 'span-b0', 2, { payload: { duration_ms: 9 } }),
  ];
  const records = [...traceA, ...traceB];

  // Validate with the INSTALLED copy's validator — a malformed fixture fails the drive loudly.
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);

  // Task state the timeline folds: mission active + goal-fold with one FRESH running job (pending)
  // and one 7h-BACKDATED running job (stale, with its real age — the honest wait surface).
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-b45-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-b45-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-b45-obs',
    sessions: {
      sessb45obs: {
        goal: { goalId: 'G-b45-obs', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: [],
        jobs: [
          ['jB45Running', { goalId: 'G-b45-obs', taskId: 'jB45Running', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }],
          ['jB45Stalled', { goalId: 'G-b45-obs', taskId: 'jB45Stalled', toolUseId: '', kind: 'bash', command: 'yarn test:full', startedAt: now - 7 * 3600 * 1000, heavy: 'test', status: 'running', ts: now - 7 * 3600 * 1000 }],
        ],
        work: null, workTotal: 2,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission/M-b45-obs/goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);

  // The observability store: one open active segment holding both traces.
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Hook-latency rows (read COLD by buildTimeline): one session file, rows for both traces, stamped
  // with the goal/mission ids so the fold snapshot joins.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-b45-obs', missionId: 'M-b45-obs',
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    row('tr-b45-clean', 'span-a0', 0, 'ok', 3),
    row('tr-b45-clean', 'span-a1', 1, 'ok', 41),
    row('tr-b45-fail', 'span-b0', 0, 'ok', 2),
    row('tr-b45-fail', 'span-b1', 1, 'error', 8),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b45-obs.jsonl');
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  const run = (sub, args, { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === 0, `installed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());
  // Human-mode output (no --json): the user-facing diagnostic surface in the normal workflow.
  const humanRun = (sub, args = [], opts = {}) => String(run(sub, args, opts).stdout);

  // The support path writes into the isolated HOME's Documents dir (the projector's real target) —
  // seeded here exactly like a macOS user profile has it, never the real host home.
  fs.mkdirSync(path.join(inst.home, 'Documents'), { recursive: true });
  // Support path first: the export writes a real bundle into the isolated HOME, so the baseline
  // status run has a real measured support lag instead of an honest "never generated" null.
  const exportRun = run('export-support', []);
  const status0 = jsonRun('status');
  const digest0 = jsonRun('digest');
  const timeline0 = jsonRun('timeline');
  must(status0.segments.records === records.length, `status counts the seeded records (got ${status0.segments.records}, seeded ${records.length})`);
  must(digest0.traces_total === 2, `digest summarizes exactly the two seeded traces (got ${digest0.traces_total})`);
  must(timeline0.tracesTotal === 2, `timeline groups exactly the two seeded traces (got ${timeline0.tracesTotal})`);
  const entries0 = (timeline0.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]);
  const fresh0 = entries0.find((p) => p.id === 'jB45Running');
  const stale0 = entries0.find((p) => p.id === 'jB45Stalled');
  must(fresh0 && fresh0.status === 'pending', `the fresh running job folds as pending (got ${JSON.stringify(fresh0)})`);
  must(stale0 && stale0.status === 'stale' && stale0.ageMin >= 360 && stale0.ageMin <= 480, `the 7h-stalled running job folds as stale with its real age (got ${JSON.stringify(stale0)})`);
  must(Number.isFinite(status0.support_lag_ms) && status0.support_lag_ms >= 0, `the baseline status carries a real support lag after the export (got ${status0.support_lag_ms})`);
  const manifests = supportBundleManifests(inst.home);
  must(manifests.length >= 1, `the support export wrote at least one real bundle manifest into the isolated HOME (got ${manifests.length})`);

  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion,
    seeded: { records: records.length, traces: ['tr-b45-clean', 'tr-b45-fail'], latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records, foldFile },
    fold: { foldFile, goalId: 'G-b45-obs', missionId: 'M-b45-obs', sessionKey: 'sessb45obs', freshJobId: 'jB45Running', staleJobId: 'jB45Stalled' },
    status0, digest0, timeline0, exportRun, fresh0, stale0, manifests,
    human: { digest: humanRun('digest'), status: humanRun('status'), timeline: humanRun('timeline') },
    jsonRun, humanRun, run,
    now,
  };
}

// A fresh consumer project with NO observability store and NO support bundle: the clear
// unobservable-part status surface the missing-data/support-truth rows require. The store's
// authentic path is checked BEFORE the first CLI probe; whether the probe created it is recorded
// honestly. Extended for b45: usage readiness verdict, human-mode no_data renderings, and an
// empty-store export-support bundle (support truth over missing data).
let emptyConsumerPromise = null;
export const emptyConsumerDrive = () => {
  if (!emptyConsumerPromise) emptyConsumerPromise = runEmptyConsumer().catch((e) => { emptyConsumerPromise = null; throw e; });
  return emptyConsumerPromise;
};
async function runEmptyConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-empty');
  const storeAbs = path.join(project, OBS_SEGMENTS);
  const storeAbsBeforeProbe = !fs.existsSync(storeAbs);
  must(storeAbsBeforeProbe, 'the empty consumer really has no authentic observability store before the first probe');
  const run = (sub, args = [], { timeoutMs = 120_000, expectStatus = 0 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === expectStatus, `installed \`ukit telemetry ${sub}\` exits ${expectStatus} (got ${r.status}; stdout: ${String(r.stdout).slice(-200)} | stderr: ${String(r.stderr).slice(-200)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());
  const humanRun = (sub, args = [], opts = {}) => String(run(sub, args, opts).stdout);
  const statusE = jsonRun('status');
  const digestE = jsonRun('digest');
  const timelineE = jsonRun('timeline');
  const usageE = jsonRun('usage');
  const humanTimeline = humanRun('timeline');
  const humanStatus = humanRun('status');
  must(String(humanTimeline).includes('timeline: no hook latency rows found'), `the empty consumer renders the exact honest missing-data timeline line (got: ${String(humanTimeline).slice(0, 120)})`);
  const usageObj = (usageE && typeof usageE === 'object' && usageE.verdict !== undefined) ? usageE : (usageE?.report ?? usageE?.readiness ?? {});
  const usageVerdict = usageObj.verdict ?? usageE?.verdict;
  const usageReason = usageObj.verdict_reason ?? usageE?.verdict_reason;
  must(usageVerdict === 'no_data', `the usage readiness verdict over a missing store is exactly no_data (got ${JSON.stringify(usageVerdict)})`);
  must(typeof usageReason === 'string' && usageReason.length > 0, `the exact diagnostic cause is carried (verdict_reason: ${JSON.stringify(usageReason)})`);
  // Support truth over MISSING data: the explicit user act exports a real, honest, empty bundle.
  fs.mkdirSync(path.join(inst.home, 'Documents'), { recursive: true });
  const exportRun = run('export-support', []);
  const manifestsE = supportBundleManifests(inst.home);
  must(manifestsE.length >= 1, `the empty-store support export wrote a real bundle (got ${manifestsE.length})`);
  const bundleE = manifestsE[manifestsE.length - 1];
  const redactionVersion = supportRedactionVersion(inst);
  must(bundleE.json.redaction_version === redactionVersion, `the empty bundle stamps the installed copy's actual redaction_version (got ${JSON.stringify(bundleE.json.redaction_version)})`);
  const recordsContentE = bundleRecordsContent(bundleE.dir);
  const recordLinesE = String(recordsContentE ?? '').split('\n').filter((l) => l.trim().length > 0);
  must(recordLinesE.length === 0, `the empty-store support digest fabricates ZERO records (lines: ${recordLinesE.length})`);
  return {
    kind: 'empty-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath, run, jsonRun, humanRun,
    authenticStorePath: OBS_SEGMENTS,
    storeAbsBeforeProbe, storeExistsAfterProbe: fs.existsSync(storeAbs),
    statusE, digestE, timelineE, usageE, usageVerdict, usageReason, humanTimeline, humanStatus,
    exportRun, manifestsE, bundleE, bundleRedactionVersion: bundleE.json.redaction_version, recordsContentE, recordLinesE: recordLinesE.length,
  };
}

// ---------------------------------------------------------------------------
// mutationRecoveryDrive (V5-11:334 + V5-19:334): authorized scoped fixture store over the installed
// copy — validator-gated records, digest read, failure injection (corrupt line -> read_gaps),
// recovery, plus user memory state through the installed CLI.
// ---------------------------------------------------------------------------
let mutationPromise = null;
export const mutationRecoveryDrive = () => {
  if (!mutationPromise) mutationPromise = runMutationRecovery().catch((e) => { mutationPromise = null; throw e; });
  return mutationPromise;
};
async function runMutationRecovery() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-mutation');
  const mk = (seq) => ({
    record_type: 'fact', semantic_name: seq === 0 ? 'execution.started' : 'execution.completed', schema_version: 1,
    record_id: `rec-mut-${seq}`, trace_id: 'tr-b45-mut', span_id: `span-m${seq}`,
    session_id: 'sess-b45-mut', boot_id: 'boot-b45-mut', writer_id: 'writer-b45-mut',
    sequence: seq, wall_time_utc: new Date(Date.now() + seq * 1000).toISOString(), monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: 'internal',
    payload: seq === 0 ? {} : { duration_ms: 9 }, redaction_version: 1,
  });
  const records = [mk(0), mk(1)];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every mutation-fixture record passes the installed validator (invalid: ${JSON.stringify(invalid)})`);
  const obsFile = path.join(project, OBS_SEGMENTS);
  const validBytes = `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(obsFile, validBytes);

  const run = (sub, args, { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === 0, `installed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());

  const digest0 = jsonRun('digest');
  const status0 = jsonRun('status');
  must(digest0.coverage.records_read === 2, `the scoped fixture store digests exactly its 2 records (got ${digest0.coverage.records_read})`);
  must(status0.segments.read_gaps === 0, 'the healthy store reports zero read gaps');

  // FAILURE INJECTION: a corrupt line inside the same scoped segment file.
  // Newline-terminated: the active-segment reader treats an unterminated tail as a hard-kill
  // artifact (partial_tail_bytes, not a read gap) — a real corrupt line is a complete line that
  // fails to parse.
  fs.writeFileSync(obsFile, `${validBytes}{"corrupt-b45-truncated\n`);
  const statusCorrupt = jsonRun('status');
  must(statusCorrupt.segments.read_gaps >= 1, `the corrupt line surfaces as a typed read gap (got ${statusCorrupt.segments.read_gaps})`);

  // RECOVERY: restore the valid bytes -> read gaps back to zero, digest whole again.
  fs.writeFileSync(obsFile, validBytes);
  const statusHealed = jsonRun('status');
  const digestHealed = jsonRun('digest');
  must(statusHealed.segments.read_gaps === 0, 'the recovered store reports zero read gaps');
  must(digestHealed.coverage.records_read === 2, 'the recovered digest reads exactly the 2 records again');

  // User state along the same boundary: real record added through the installed CLI.
  const memoryAnchor = 'b45 mutation fixture user state anchor';
  const memoryAdd = runUkit(inst.binPath, ['memory', '--user', 'add', memoryAnchor], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 });
  if (memoryAdd.status !== 0) throw new Error(`memory --user add failed (${memoryAdd.status}): ${String(memoryAdd.stderr).slice(-300)}`);
  must(String(memoryAdd.stdout).includes('[UKit] Added user record'), 'the user-state mutation really lands through the installed CLI');
  const memoryStore = path.join(inst.home, '.ukit/storage/memory/v2/records.json');
  must(fs.readFileSync(memoryStore, 'utf8').includes(memoryAnchor), 'the added user state is readable back from the user store');

  return {
    kind: 'mutation-recovery-record', project, inst, records: records.length,
    obsFile, digest0, status0, statusCorrupt, statusHealed, digestHealed, memoryAnchor, memoryStore,
    injection: { corruptLine: '{"corrupt-b45-truncated', readGapsAfter: statusCorrupt.segments.read_gaps },
    recovery: { readGapsAfter: statusHealed.segments.read_gaps, recordsRead: digestHealed.coverage.records_read },
    memory: { addedVia: 'ukit memory --user add', store: memoryStore },
  };
}

// A deliberately malformed fixture submitted to the INSTALLED copy's shipped validator — the
// negative control proving the runtime boundary's policy has teeth (used by the boundary rows).
export const validatorNegativeControl = async (inst, label) => {
  const bad = { record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: 'rec-b45-neg', trace_id: null, span_id: 'span-neg', session_id: 'sess-b45-neg', boot_id: 'boot-neg', writer_id: 'writer-neg', sequence: 0, wall_time_utc: 'not-a-timestamp', monotonic_ns: 0, importance: 'normal', privacy_class: 'internal', payload: {}, redaction_version: 1 };
  const verdict = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B45_RECORDS))',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(bad) },
  );
  const errors = verdict?.errors ?? ['no verdict'];
  must(errors.length > 0, `${label}: the installed validator REJECTS the malformed fixture (got ${JSON.stringify(verdict)})`);
  return { rejected: true, errorCount: errors.length, firstError: String(errors[0]).slice(0, 200) };
};

// ---------------------------------------------------------------------------
// nativeSegmentDrive (V5-11:331/337): the installed copy's OWN segment writer + rotator over a
// fresh temp root. The native implementation is the zstd compression path of the shipped retention
// module — observed on the REAL sealed segment (name, meta sidecar compression, decompressed
// content), never invented. The probe is cheap (no npm work), so it is memoized per pkgRoot.
// ---------------------------------------------------------------------------
const nativeMemo = new Map();
export const nativeSegmentDrive = ({ pkgRoot, isoEnv, tracker, label }) => {
  const key = `${label}:${pkgRoot}`;
  if (!nativeMemo.has(key)) {
    const promise = runNativeSegment({ pkgRoot, isoEnv, tracker, label }).catch((e) => { nativeMemo.delete(key); throw e; });
    nativeMemo.set(key, promise);
  }
  return nativeMemo.get(key);
};
const NATIVE_WRITE_EXPRESSION = `(mod) => (async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const zlib = require('node:zlib');
  const root = process.env.B45_SEG_ROOT;
  const recs = JSON.parse(process.env.B45_RECORDS);
  const policy = { maxSegmentBytes: Number(process.env.B45_MAX_BYTES) };
  const appends = [];
  for (const rec of recs) appends.push(await mod.appendRecord(root, rec, policy));
  const activeBefore = fs.readFileSync(path.join(root, 'active.jsonl'), 'utf8');
  // rotateIfNeeded seals only when the active segment really reaches its threshold (size or age);
  // the append policy keeps both fixture records in one segment, so the explicit seal gets its own
  // lower threshold the filled segment genuinely meets.
  const rot = await mod.rotateIfNeeded(root, { maxSegmentBytes: Number(process.env.B45_ROT_MAX_BYTES || process.env.B45_MAX_BYTES) });
  const list = fs.readdirSync(root).sort();
  const sealed = list.filter((n) => /^seg-.+\\.jsonl(\\.zst)?$/.test(n));
  const metas = list.filter((n) => n.endsWith('.meta.json')).map((n) => JSON.parse(fs.readFileSync(path.join(root, n), 'utf8')));
  const zstdAvailable = typeof zlib.zstdCompressSync === 'function';
  let sealedText = '';
  let sealedFile = null;
  if (sealed.length === 1) {
    sealedFile = path.join(root, sealed[0]);
    const buf = fs.readFileSync(sealedFile);
    sealedText = sealed[0].endsWith('.zst') ? zlib.zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8');
  }
  return { zstdAvailable, appends, rot, list, sealed, sealedFile, metas, activeBefore, activeBeforeBytes: activeBefore.length, sealedText, sealedTextBytes: sealedText.length };
})()`;
async function runNativeSegment({ pkgRoot, isoEnv, tracker, label }) {
  const segRoot = tracker.tmp(`b45-seg-${label}`);
  const now = Date.now();
  const mkNative = (seq, semantic, failed = false) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-native-${label}-${seq}`, trace_id: `tr-b45-native-${label}`, span_id: `span-n${seq}`,
    session_id: `sess-b45-native-${label}`, boot_id: `boot-b45-native-${label}`, writer_id: `writer-b45-native-${label}`,
    sequence: seq, wall_time_utc: new Date(now + seq * 1000).toISOString(), monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: 'internal',
    payload: failed ? { duration_ms: 11 } : {}, redaction_version: 1,
  });
  const records = [mkNative(0, 'execution.started'), mkNative(1, 'execution.completed', true)];
  const child = installedModuleChild(
    path.join(pkgRoot, 'src/core/observability/segments/retention.js'),
    NATIVE_WRITE_EXPRESSION,
    { ...isoEnv, B45_RECORDS: JSON.stringify(records), B45_SEG_ROOT: segRoot, B45_MAX_BYTES: '4096', B45_ROT_MAX_BYTES: '256' },
  );
  must(child.appends.length === 2 && child.appends.every((a) => a.ok === true && a.written === true), `the installed write path really persisted both records (got ${JSON.stringify(child.appends)})`);
  must(child.rot && child.rot.ok === true && child.rot.rotated === true && typeof child.rot.name === 'string', `the installed rotator really sealed the active segment (got ${JSON.stringify(child.rot)})`);
  must(child.sealed.length === 1 && child.sealedFile, `exactly one sealed segment exists on disk (got ${JSON.stringify(child.sealed)})`);
  must(child.metas.length === 1, `exactly one sealed-segment meta sidecar exists (got ${child.metas.length})`);
  const compression = child.metas[0].compression;
  const zstdConsistent = (child.zstdAvailable && compression === 'zst') || (!child.zstdAvailable && compression === 'none');
  must(zstdConsistent, `the sealed segment's compression matches the runtime's real zstd capability (available ${child.zstdAvailable}, compression ${JSON.stringify(compression)})`);
  must(child.sealedText.includes(`rec-native-${label}-0`) && child.sealedText.includes(`rec-native-${label}-1`), 'the rotated log really carries both records (decompressed content read back)');
  must(child.activeBeforeBytes > 0 && child.activeBefore.includes(`rec-native-${label}-0`), 'the normal (pre-rotation) log really carried the records');
  return {
    kind: 'native-segment-record', label, pkgRoot, segRoot,
    zstdAvailable: child.zstdAvailable, compression, zstdConsistent,
    sealedName: child.sealed[0], sealedFile: child.sealedFile, meta: child.metas[0],
    rot: child.rot, appends: child.appends.length,
    activeBeforeBytes: child.activeBeforeBytes, sealedTextBytes: child.sealedTextBytes,
    segmentList: child.list,
    nativeImplementationObserved: true,
  };
}

// Minimal validator-gated store seed for the baseline/doctor/no-data consumers: 2 traces (one with
// a real measured step, one whose only rows are chain rows -> the honest no_data rendering), written
// only after the INSTALLED copy's own validator passes every record.
export const seedMinimalStore = async ({ project, pkgRoot, isoEnv, tag }) => {
  const traces = [`tr-b45-${tag}-a`, `tr-b45-${tag}-b`];
  const sessionId = `sess-b45-${tag}`;
  const missionId = `M-b45-${tag}`;
  const goalId = `G-b45-${tag}`;
  const now = Date.now();
  const mk = (traceId, semantic, spanId, seq, failed = false) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-min-${tag}-${traceId.slice(-1)}-${seq}`, trace_id: traceId, span_id: spanId,
    session_id: sessionId, boot_id: `boot-b45-${tag}`, writer_id: `writer-b45-${tag}`,
    sequence: seq, wall_time_utc: new Date(now - (10 - seq) * 1000).toISOString(), monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: 'internal',
    payload: failed ? { duration_ms: 5 } : {}, redaction_version: 1,
  });
  const records = [
    mk(traces[0], 'execution.started', 'span-a0', 0),
    mk(traces[0], 'execution.completed', 'span-a0', 1),
    mk(traces[1], 'execution.started', 'span-b0', 0),
    mk(traces[1], 'execution.failed', 'span-b0', 1, true),
  ];
  const validation = installedModuleChild(
    path.join(pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B45_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every minimal-seed record passes the installed validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs, hook) => JSON.stringify({
    traceId, spanId, goalId, missionId,
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook, elapsedMs, outcome,
  });
  // Trace A: one chain row + one plain step row -> real measured p50. Trace B: chain rows only ->
  // no measured step -> the honest no_data rendering (never a fabricated 0).
  const latencyRows = [
    row(traces[0], 'span-a0', 0, 'ok', 3, 'hook-chain-runner'),
    row(traces[0], 'span-a1', 1, 'ok', 41, `ukit-${tag}-step`),
    row(traces[1], 'span-b0', 0, 'ok', 3, 'hook-chain-runner'),
    row(traces[1], 'span-b1', 1, 'ok', 4, 'hook-chain-runner'),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, `${sessionId}.jsonl`);
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);
  return { traces, sessionId, missionId, goalId, records, latencyRows, latencyFile, obsFile: path.join(project, OBS_SEGMENTS) };
};

// ---------------------------------------------------------------------------
// contentsBaselineDrive (V5-11:333): TWO independent installs of the SAME pinned published version
// into two clean temp prefixes — package contents inventories byte-equal, installed file count
// against the registry's own dist.fileCount, the installed adapters present, and the installed
// adapters' structural CLI behavior matched over identical seeded stores.
// ---------------------------------------------------------------------------
let contentsBaselinePromise = null;
export const contentsBaselineDrive = () => {
  if (!contentsBaselinePromise) contentsBaselinePromise = runContentsBaseline().catch((e) => { contentsBaselinePromise = null; throw e; });
  return contentsBaselinePromise;
};
async function runContentsBaseline() {
  const tracker = tmpTracker();
  const registry = await registryFacts();
  const resolved = registry.version;
  const installs = [];
  for (const tag of ['a', 'b']) {
    const prefix = tracker.tmp(`b45-prefix-contents-${tag}`);
    const home = tracker.tmp(`b45-home-contents-${tag}`);
    const project = tracker.tmp(`b45-project-contents-${tag}`);
    seedPlaybooks(home);
    const isoEnv = isolatedEnv({ home, prefix });
    const install = npmSync(['i', '-g', `${PKG}@${resolved}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
    if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${resolved} (${tag}) failed (${install.status}): ${String(install.stderr).slice(-400)}`);
    const pkgRoot = pkgRootIn(prefix);
    const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
    // Exact binding: the install query pinned the resolved candidate.
    must(installedPkg.name === PKG && installedPkg.version === resolved, `install ${tag} really is ${PKG}@${resolved} (got ${installedPkg.name}@${installedPkg.version})`);
    installs.push({ tag, prefix, home, project, isoEnv, binPath: binIn(prefix), pkgRoot, installedVersion: installedPkg.version });
  }
  const invA = contentsInventory(installs[0].pkgRoot);
  const invB = contentsInventory(installs[1].pkgRoot);
  must(invA.length > 0, 'the installed package contents are non-empty');
  // The registry's dist.fileCount counts the TARBALL contents only — npm additionally unpacks the
  // package's real runtime dependencies into <pkgRoot>/node_modules (observed: yaml, 233 files).
  // The shipped-contents comparison therefore excludes that subtree, which is counted separately.
  const shippedA = invA.filter(([rel]) => !rel.startsWith('node_modules/'));
  const shippedB = invB.filter(([rel]) => !rel.startsWith('node_modules/'));
  const depFilesA = invA.filter(([rel]) => rel.startsWith('node_modules/'));
  const depFilesB = invB.filter(([rel]) => rel.startsWith('node_modules/'));
  const inventoryMatch = JSON.stringify(shippedA) === JSON.stringify(shippedB);
  must(inventoryMatch, 'two independent installs of the pinned published version produce byte-identical package contents inventories');
  must(depFilesA.length > 0 && JSON.stringify(depFilesA) === JSON.stringify(depFilesB), `the real install also unpacks the declared runtime dependencies identically (${depFilesA.length} dep files)`);
  const adaptersRel = ['routeAdapter.js', 'contextAdapter.js', 'decisionAdapter.js', 'hookTelemetryAdapter.js', 'common.js', 'ingest.js'];
  const adaptersPresent = adaptersRel.filter((f) => fs.existsSync(path.join(installs[0].pkgRoot, 'src/core/observability/adapters', f)));
  must(adaptersPresent.length === adaptersRel.length, `the installed adapters ship inside the package contents (got ${adaptersPresent.length}/${adaptersRel.length})`);
  const meta = await distMeta(resolved);
  const installedCount = shippedA.length;
  must(installedCount === meta.fileCount, `installed package contents match the registry manifest file count (installed ${installedCount} vs published ${meta.fileCount})`);
  const depTop = [...new Set(depFilesA.map(([rel]) => rel.split('/')[1]))].sort();
  must(depTop.includes('yaml'), `the declared runtime dependency is really present in the installed tree (${JSON.stringify(depTop)})`);
  // Behavior baseline: identical seeded stores, structural CLI outputs matched between consumers.
  const behaviors = [];
  for (const inst of installs) {
    const seed = await seedMinimalStore({ project: inst.project, pkgRoot: inst.pkgRoot, isoEnv: inst.isoEnv, tag: `cb${inst.tag}` });
    const run = (sub) => {
      const r = runUkit(inst.binPath, ['telemetry', sub, '--json'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 120_000 });
      must(r.status === 0, `baseline consumer ${inst.tag} \`telemetry ${sub}\` exits 0 (stderr: ${String(r.stderr).slice(-300)})`);
      return JSON.parse(String(r.stdout).trim());
    };
    const status = run('status');
    const digest = run('digest');
    const timeline = run('timeline');
    behaviors.push({
      records: status.segments.records,
      readGaps: status.segments.read_gaps,
      tracesTotal: digest.traces_total,
      timelineTraces: timeline.tracesTotal,
      traceIds: (digest.traces ?? []).map((t) => t.trace_id ?? t.id).sort(),
      receipts: (timeline.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id)).sort(),
    });
  }
  const behaviorMatch = JSON.stringify(behaviors[0]) === JSON.stringify(behaviors[1]);
  must(behaviorMatch, `the installed adapters behave identically over identical seeded stores (A ${JSON.stringify(behaviors[0])} vs B ${JSON.stringify(behaviors[1])})`);
  must(behaviors[0].records === 4 && behaviors[0].tracesTotal === 2, `the baseline behavior is real (records ${behaviors[0].records}, traces ${behaviors[0].tracesTotal})`);
  return {
    kind: 'contents-baseline-record', tracker, resolved, registry, installs,
    inventoryMatch, installedCount, depFileCount: depFilesA.length, depTop, distMeta: meta, adaptersPresent,
    behaviors, behaviorMatch,
    drive: { twoIndependentInstalls: true, registryManifestChecked: true, adaptersExercised: true },
  };
}

// ---------------------------------------------------------------------------
// doctorDrive (V5-11:339 + V5-19:337): real `ukit install` into a fresh temp project THROUGH the
// installed bin, then `ukit doctor` before and after a material input change (a real validator-
// gated store appears). Unavailable (cold-read) metrics stay explicitly unknown in both runs, the
// permission-report diagnostic stays actionable, and --json exposes the structured report.
// ---------------------------------------------------------------------------
let doctorPromise = null;
export const doctorDrive = () => {
  if (!doctorPromise) doctorPromise = runDoctorDrive().catch((e) => { doctorPromise = null; throw e; });
  return doctorPromise;
};
async function runDoctorDrive() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-doctor');
  const run = (args, { timeoutMs = 240_000 } = {}) => runUkit(inst.binPath, args, { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
  const install = run(['install']);
  if (install.status !== 0) throw new Error(`ukit install failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  must(String(install.stdout).includes('[UKit]'), 'ukit install really ran through the installed bin ([UKit] output)');
  const beforeHome = homeSnapshot();
  const doctor1 = run(['doctor']);
  const doctor1Out = `${String(doctor1.stdout)}${String(doctor1.stderr)}`;
  must(doctor1.status === 0, `doctor exits 0 on the freshly installed consumer (got ${doctor1.status}; tail: ${doctor1Out.slice(-400)})`);
  must(doctor1Out.includes('[UKit] Permission report:'), 'doctor answers with its permission report section');
  must(doctor1Out.includes('=unknown'), 'cold-read live counters render explicitly as unknown (never a fabricated 0)');
  // MATERIAL INPUT CHANGE: a real validator-gated observability store appears in the project.
  const seed = await seedMinimalStore({ project, pkgRoot: inst.pkgRoot, isoEnv: inst.isoEnv, tag: 'doctor' });
  const doctor2 = run(['doctor']);
  const doctor2Out = `${String(doctor2.stdout)}${String(doctor2.stderr)}`;
  must(doctor2.status === 0, `doctor exits 0 after the material input change (got ${doctor2.status}; tail: ${doctor2Out.slice(-400)})`);
  must(doctor2Out.includes('=unknown'), 'unavailable metrics REMAIN explicit after the material change');
  must(doctor2Out.includes('[UKit] Permission report:'), 'the next-action diagnostic stays actionable after the material change');
  const afterHome = homeSnapshot();
  must(JSON.stringify(beforeHome) === JSON.stringify(afterHome), 'the real host home is untouched by the isolated install + doctor runs');
  const dj = run(['doctor', '--json']);
  must(dj.status === 0, `doctor --json exits 0 (got ${dj.status}; stderr: ${String(dj.stderr).slice(-300)})`);
  const doctorJson = JSON.parse(String(dj.stdout).trim());
  must(doctorJson.permissions && typeof doctorJson.permissions === 'object' && doctorJson.permissions.hosts, 'doctor --json exposes the structured permission report (actionable next-step data)');
  // Flags are computed from the FULL doctor output (the report header and the explicit unknown
  // counters sit near the top of a long output — a tail slice would cut them off).
  const unknownLines = (out) => out.split('\n').filter((l) => l.includes('=unknown'));
  const report = {
    status: doctor1.status,
    hasPermissionReport: doctor1Out.includes('[UKit] Permission report:'),
    hasExplicitUnknown: doctor1Out.includes('=unknown'),
    unknownSample: unknownLines(doctor1Out).slice(0, 2),
    outputChars: doctor1Out.length,
    outputTail: doctor1Out.slice(-1200),
  };
  const report2 = {
    status: doctor2.status,
    hasPermissionReport: doctor2Out.includes('[UKit] Permission report:'),
    hasExplicitUnknown: doctor2Out.includes('=unknown'),
    unknownSample: unknownLines(doctor2Out).slice(0, 2),
    outputChars: doctor2Out.length,
    outputTail: doctor2Out.slice(-1200),
  };
  return {
    kind: 'doctor-record', project, inst,
    installOutputTail: String(install.stdout).slice(-600),
    doctor1: report,
    doctor2: report2,
    doctorJsonPermissions: doctorJson.permissions,
    seed,
    drive: { installedPath: true, materialChangeReevaluated: true, unknownsExplicit: true, structuredJson: true },
  };
}

// ---------------------------------------------------------------------------
// noDataRecheckDrive (V5-19:335/339): the accepted proof while data is missing (exact no_data
// renderings + exact verdict causes) is rechecked after a REAL corrective change (validator-gated
// data enters the store) — the fresh read carries real measured steps and the stale missing-data
// line is NOT reused.
// ---------------------------------------------------------------------------
let noDataPromise = null;
export const noDataRecheckDrive = () => {
  if (!noDataPromise) noDataPromise = runNoDataRecheck().catch((e) => { noDataPromise = null; throw e; });
  return noDataPromise;
};
async function runNoDataRecheck() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-nodata');
  const run = (sub, args = [], { timeoutMs = 120_000, expectStatus = 0 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === expectStatus, `installed \`ukit telemetry ${sub}\` exits ${expectStatus} (got ${r.status}; stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());
  const humanRun = (sub, args = [], opts = {}) => String(run(sub, args, opts).stdout);
  const storeAbs = path.join(project, OBS_SEGMENTS);
  must(!fs.existsSync(storeAbs), 'the recheck consumer really has no store before the corrective change');
  // BEFORE: the accepted proof while data is missing.
  const before = {
    status: jsonRun('status'),
    digest: jsonRun('digest'),
    timeline: jsonRun('timeline'),
    usage: jsonRun('usage'),
    humanTimeline: humanRun('timeline'),
    humanUsage: humanRun('usage'),
  };
  must(before.humanTimeline.includes('timeline: no hook latency rows found'), `the missing-data state renders the exact honest timeline line (got: ${before.humanTimeline.slice(0, 120)})`);
  const usageObjBefore = (before.usage && typeof before.usage === 'object' && before.usage.verdict !== undefined) ? before.usage : (before.usage?.report ?? {});
  const usageVerdictBefore = usageObjBefore.verdict ?? before.usage?.verdict;
  const usageReasonBefore = usageObjBefore.verdict_reason ?? before.usage?.verdict_reason;
  must(usageVerdictBefore === 'no_data', `the usage readiness verdict is exactly no_data (got ${JSON.stringify(usageVerdictBefore)})`);
  must(typeof usageReasonBefore === 'string' && usageReasonBefore.length > 0, `the exact diagnostic cause is carried (verdict_reason: ${JSON.stringify(usageReasonBefore)})`);
  // THE CORRECTIVE CHANGE: real validator-gated data enters the store.
  const seed = await seedMinimalStore({ project, pkgRoot: inst.pkgRoot, isoEnv: inst.isoEnv, tag: 'nodata' });
  // RECHECK: fresh proof taken again, never reused.
  const after = {
    status: jsonRun('status'),
    digest: jsonRun('digest'),
    timeline: jsonRun('timeline'),
    usage: jsonRun('usage'),
    humanTimeline: humanRun('timeline'),
    humanUsage: humanRun('usage'),
  };
  must(after.timeline.tracesTotal === 2, `the rechecked timeline re-reads the changed store (2 traces, got ${after.timeline.tracesTotal})`);
  must(after.humanTimeline.includes('step p50='), 'the rechecked proof carries real measured steps');
  must(after.humanTimeline.includes('no_data'), 'the exact no_data rendering stays honest for the trace with no measured step');
  must(!after.humanTimeline.includes('no hook latency rows found'), 'the stale missing-data line is NOT reused after the corrective change');
  must(after.status.segments.records === seed.records.length, `the rechecked status reads the changed store (${after.status.segments.records} records)`);
  const usageObjAfter = (after.usage && typeof after.usage === 'object' && after.usage.verdict !== undefined) ? after.usage : (after.usage?.report ?? {});
  const usageVerdictAfter = usageObjAfter.verdict ?? after.usage?.verdict;
  const usageReasonAfter = usageObjAfter.verdict_reason ?? after.usage?.verdict_reason;
  must(usageVerdictAfter === 'no_data', `the usage verdict is re-read FRESH from the changed store (execution records are not usage records; got ${JSON.stringify(usageVerdictAfter)})`);
  must(typeof usageReasonAfter === 'string' && usageReasonAfter.length > 0, 'the rechecked usage cause is explicit');
  return {
    kind: 'no-data-recheck-record', project, inst, before, after,
    usage: { before: { verdict: usageVerdictBefore, reason: usageReasonBefore }, after: { verdict: usageVerdictAfter, reason: usageReasonAfter } },
    seed,
    correctiveChange: { mechanism: 'validator-gated records + hook-latency rows written to the real store', records: seed.records.length, latencyRows: seed.latencyRows.length },
    recheckFresh: true,
  };
}

// ---------------------------------------------------------------------------
// redactionDrive (V5-19:341/343): a synthetic scoped secret driven through the installed copy's
// REAL redaction chain — observed gate (repair) -> normal log (active segment) -> rotated log
// (sealed segment, decompressed) -> support bundle — with EVERY real byte scanned; plus the
// fail-closed negative control (the raw-secret record bypassing the observed gate is REJECTED by
// the support gate). The secret value itself is withheld from the evidence artifacts.
// ---------------------------------------------------------------------------
const B45_SECRET_HEAD = 'sk-';
const B45_SECRET_TAIL = `b45laneprobe${'0'.repeat(18)}`;
export const B45_SECRET = `${B45_SECRET_HEAD}${B45_SECRET_TAIL}`;
let redactionPromise = null;
export const redactionDrive = () => {
  if (!redactionPromise) redactionPromise = runRedaction().catch((e) => { redactionPromise = null; throw e; });
  return redactionPromise;
};
async function runRedaction() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b45-project-redaction');
  const segRoot = path.join(project, '.ukit/storage/observability/segments');
  fs.mkdirSync(segRoot, { recursive: true });
  const redactionVersion = supportRedactionVersion(inst);
  const nowIso = new Date().toISOString();
  const base = (seq, semantic, privacy) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-b45-red-${seq}`, trace_id: 'tr-b45-red', span_id: `span-red-${seq}`,
    session_id: 'sess-b45-red', boot_id: 'boot-b45-red', writer_id: 'writer-b45-red',
    sequence: seq, wall_time_utc: nowIso, monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: privacy, payload: {}, redaction_version: redactionVersion,
  });
  const rawSecret = { ...base(0, 'tool.started', 'sensitive'), payload: { operation: `deploy --token ${B45_SECRET}` } };
  // The clean diagnostic uses an execution.* semantic: the registry's privacy floor requires
  // >= sensitive for tool.* semantics, so a tool.completed record carrying 'internal' is
  // legitimately rejected by the writer's validator (asserted below as a real negative control).
  const rawClean = { ...base(1, 'execution.completed', 'internal'), payload: { duration_ms: 42, operation: 'b45 lane7 clean diagnostic step' } };
  const rawBelowFloor = { ...base(2, 'tool.completed', 'internal'), payload: { duration_ms: 42, operation: 'b45 lane7 floor probe' } };
  // OBSERVED GATE (installed copy): repairs before any persistent write.
  const observed = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/sanitizeObserved.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.sanitizeObserved(r)); }',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify([rawSecret, rawClean]) },
  );
  must(Array.isArray(observed) && observed.length === 2 && observed.every((o) => o.ok === true), `the installed observed gate accepts both records (got ${JSON.stringify(observed.map((o) => ({ ok: o.ok, reason: o.reason })))})`);
  const sanitized = observed.map((o) => o.record);
  must(!JSON.stringify(sanitized).includes(B45_SECRET), 'the observed gate already removed the raw secret value before any write');
  must(typeof sanitized[0]?.payload?.operation === 'string' && sanitized[0].payload.operation.includes('[REDACTED:'), 'the observed gate stamps its redaction marker into the surviving string');
  // WRITE PATH + ROTATION through the installed copy's own segment store.
  const writeChild = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/segments/retention.js'),
    NATIVE_WRITE_EXPRESSION,
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(sanitized), B45_SEG_ROOT: segRoot, B45_MAX_BYTES: '4096', B45_ROT_MAX_BYTES: '256' },
  );
  must(writeChild.appends.length === 2 && writeChild.appends.every((a) => a.ok === true && a.written === true), 'both sanitized records really persisted through the installed write path');
  must(writeChild.rot && writeChild.rot.ok === true && writeChild.rot.rotated === true && typeof writeChild.rot.name === 'string', 'the rotated log really sealed the active segment');
  // PRIVACY FLOOR negative control (real registry rule): the writer's validator rejects a record
  // whose semantic requires a stricter privacy class than the record carries.
  const floorReject = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B45_RECORDS))',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(rawBelowFloor) },
  );
  must(floorReject && floorReject.ok === false && (floorReject.errors ?? []).some((e) => String(e).includes('below the registry floor')), `the installed validator enforces the semantic privacy floor (got ${JSON.stringify(floorReject)})`);
  must(writeChild.activeBefore.includes('rec-b45-red-0') && writeChild.activeBefore.includes('rec-b45-red-1'), 'the normal log (pre-rotation active segment) carries the written records');
  must(!writeChild.activeBefore.includes(B45_SECRET), 'the NORMAL log never carries the raw secret value');
  must(writeChild.sealedText.includes('rec-b45-red-0') && !writeChild.sealedText.includes(B45_SECRET), 'the ROTATED log carries the records and never the raw secret value');
  // SUPPORT BOUNDARY negative control: the raw-secret record bypassing the observed gate.
  const rawStamped = { ...rawSecret, redaction_version: redactionVersion };
  const supportReject = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/sanitizeForSupport.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.sanitizeForSupport(r)); }',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify([rawStamped]) },
  );
  must(Array.isArray(supportReject) && supportReject[0] && supportReject[0].ok === false, `the support gate REJECTS the raw-secret record that bypassed the observed gate (got ${JSON.stringify(supportReject[0])})`);
  // SUPPORT DIGEST: real export through the installed CLI (explicit user act).
  fs.mkdirSync(path.join(inst.home, 'Documents'), { recursive: true });
  const exportRun = runUkit(inst.binPath, ['telemetry', 'export-support'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 180_000 });
  must(exportRun.status === 0, `export-support exits 0 (stderr: ${String(exportRun.stderr).slice(-300)})`);
  const manifests = supportBundleManifests(inst.home);
  must(manifests.length >= 1, 'the support export wrote a real bundle');
  const bundle = manifests[manifests.length - 1];
  const manifest = bundle.json;
  must(manifest.redaction_version === redactionVersion, `the bundle manifest stamps the installed copy's actual redaction_version (got ${JSON.stringify(manifest.redaction_version)})`);
  const bundleFiles = [];
  const walkBundle = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkBundle(p);
      else bundleFiles.push(p);
    }
  };
  walkBundle(bundle.dir);
  must(bundleFiles.length >= 3, `the bundle carries its file set (got ${bundleFiles.length} files)`);
  const leakFiles = [];
  for (const f of bundleFiles) {
    let content = '';
    try { content = fs.readFileSync(f, 'utf8'); } catch { content = ''; }
    if (content.includes(B45_SECRET)) leakFiles.push(path.relative(bundle.dir, f));
  }
  must(leakFiles.length === 0, `NO bundle file exposes the scoped secret (leaks: ${JSON.stringify(leakFiles)})`);
  const recordsContent = bundleRecordsContent(bundle.dir) ?? '';
  must(recordsContent.includes('[REDACTED:') && recordsContent.includes('deploy --token'), 'the support digest keeps the useful diagnostic (operation) with the value redacted');
  must(recordsContent.includes('b45 lane7 clean diagnostic step'), 'the clean diagnostic record survives into the support digest');
  return {
    kind: 'redaction-record', project, inst, segRoot,
    secretShape: { patternClass: 'synthetic scoped probe', length: B45_SECRET.length, valueWithheld: true },
    observedGate: { accepted: true, rawSecretRemovedBeforeWrite: true, redactionMarkerStamped: true },
    writePath: { appends: writeChild.appends.length, activeBeforeBytes: writeChild.activeBeforeBytes, normalLogClean: true },
    rotation: { rotated: writeChild.rot.rotated, sealedName: writeChild.sealed[0], sealedCompression: writeChild.metas[0]?.compression ?? null, rotatedLogClean: true },
    supportBoundary: { bypassRejected: true, bypassReason: supportReject[0]?.reason ?? null, manifestRedactionVersion: manifest.redaction_version },
    bundle: { files: bundleFiles.length, leakFiles, recordsContentBytes: recordsContent.length, usefulDiagnosticKept: true },
    floorControl: { rejected: floorReject.ok === false, error: String((floorReject.errors ?? [])[0] ?? '').slice(0, 160) },
    drive: { realBytesScanned: true, negativeControlRun: true },
  };
}

// ---------------------------------------------------------------------------
// crossTaskDrive (V5-19:344): the installed copy's OWN bounded run-artifact resolver — the ONLY
// path that turns a ref back into bytes — driven over a real temp runRoot with a real fixture
// file: typed denials for unauthorized / cross_run / redacted / path_escape / missing callers and
// refs, and the authorized owner success returning the real bytes with the matching sha256.
// ---------------------------------------------------------------------------
let crossTaskPromise = null;
export const crossTaskDrive = () => {
  if (!crossTaskPromise) crossTaskPromise = runCrossTask().catch((e) => { crossTaskPromise = null; throw e; });
  return crossTaskPromise;
};
async function runCrossTask() {
  const inst = await exactInstallDrive();
  const runRoot = inst.tracker.tmp('b45-run-root');
  const artifactsDir = path.join(runRoot, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const bytesText = 'b45 lane7 cross-run probe payload\n';
  const artifactPath = path.join(artifactsDir, 'probe-b45.txt');
  fs.writeFileSync(artifactPath, bytesText);
  const sha = createHash('sha256').update(bytesText, 'utf8').digest('hex');
  const probes = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/agentRuntime/eventStore.js'),
    `(mod) => (async () => {` +
    `  const root = process.env.B45_RUN_ROOT;` +
    `  const sha = process.env.B45_SHA;` +
    `  const bytesText = process.env.B45_BYTES;` +
    `  const ref = { path: 'artifacts/probe-b45.txt', sha256: sha };` +
    `  const out = [];` +
    `  const probe = async (name, r, caller) => {` +
    `    const v = await mod.resolveRunArtifact(r, { runRoot: root, caller });` +
    `    out.push({ name, verdict: v.status ? { status: v.status, reason: v.reason } : { ok: true, sha256: v.sha256, bytes: new TextDecoder().decode(v.bytes) } });` +
    `  };` +
    `  await probe('no-caller-identity', ref, {});` +
    `  await probe('cross-run-ref', { ...ref, runId: 'run-b45-B' }, { runId: 'run-b45-A', role: 'owner' });` +
    `  await probe('sensitive-for-non-owner', { ...ref, sensitivity: 'sensitive' }, { runId: 'run-b45-A', role: 'support' });` +
    `  await probe('path-escape', { path: '../escape-b45.txt', sha256: sha }, { runId: 'run-b45-A', role: 'owner' });` +
    `  await probe('missing-artifact', { path: 'artifacts/absent-b45.txt', sha256: sha }, { runId: 'run-b45-A', role: 'owner' });` +
    `  await probe('authorized-owner', ref, { runId: 'run-b45-A', role: 'owner' });` +
    `  await probe('sensitive-for-owner', { ...ref, sensitivity: 'sensitive' }, { runId: 'run-b45-A', role: 'owner' });` +
    `  return out;` +
    `})()`,
    { ...inst.isoEnv, B45_RUN_ROOT: runRoot, B45_SHA: sha, B45_BYTES: bytesText },
  );
  const get = (name) => {
    const p = (probes ?? []).find((x) => x.name === name);
    must(p, `probe ${name} returned from the installed resolver`);
    return p.verdict;
  };
  must(get('no-caller-identity').reason === 'unauthorized', 'a caller with no run identity resolves typed unauthorized');
  must(get('cross-run-ref').reason === 'cross_run', 'a ref tagged for another run resolves typed cross_run — the unauthorized cross-task lookup is denied, never read');
  must(get('sensitive-for-non-owner').reason === 'redacted', 'a sensitive ref for a non-owner lane resolves typed redacted (named but never leaked)');
  must(get('path-escape').reason === 'path_escape', 'a path escape resolves typed path_escape before any byte is read');
  must(get('missing-artifact').reason === 'missing', 'a missing artifact resolves typed missing');
  const ok = get('authorized-owner');
  must(ok.ok === true && ok.bytes === bytesText && ok.sha256 === sha, 'the authorized owner lookup returns the REAL bytes with the matching sha256');
  must(get('sensitive-for-owner').ok === true, 'the owner may resolve its own sensitive artifact');
  return {
    kind: 'cross-task-record', inst, runRoot, artifactPath, probes,
    typedDenials: { unauthorized: true, cross_run: true, redacted: true, path_escape: true, missing: true },
    authorized: { ok: true, sha256: sha, bytesMatch: true },
    drive: { realResolver: true, realFixtureBytes: true },
  };
}
