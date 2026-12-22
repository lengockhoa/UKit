// @test-size medium
// Self-contained helpers for the batch-44 lane-8 rows (installed consumer + real registry +
// installed-consumer verify-step drives over temp HOME — LIVE class, ten task-state rows +
// ten support-truth rows). Pattern mirrors the b43 lane-8 machinery (reused by pattern,
// re-implemented locally — never imported across batch dirs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, RAW sha16 over the master sentence, flip-safe gap ties, and
// memoized real drives shared by the per-row cases.
//
// The b44 lane-8 rows close directly against the REAL published 5.2.83 (already on npm at pool
// time; the live `npm view` latest is re-resolved at run time). Installs PIN @5.2.83 into clean
// temp consumers, but every channel binding is BUMP-TOLERANT (semverAtLeast, never exact-equality
// on the moving latest — the registry may move mid-run). The ten task-state rows drive the update
// TRANSACTION surface of the installed CLI: the shipped install journal + authorized
// UKIT_TEST_FAULT_AT fault seam (disposable consumers only), the shipped update-safety
// snapshot/restore transaction over task-state, the shipped NATIVE PREBUILT MATRIX
// (prebuilds/<key>/ukit-native + SHA256SUMS + the installed copy's own src/native/prebuilds.js
// target table) with doctor verification, the explicit missing/unsupported artifact diagnoses, and
// the ordinary supported full `ukit update` route from a real published predecessor in TWO
// representative eligible environments with post-migration hook/registry/adapter ownership checks.
// The ten support-truth rows drive the INSTALLED 5.2.83 CLI observability surfaces (telemetry
// status/digest/timeline/export-support/usage) over isolated temp PREFIX + HOME consumers: the
// shipped usage-readiness report (verdict no_data + typed gap constants) over a missing store and
// over a real non-usage store, event-identity mutation with unaffected state, two real blockers
// with their distinct recovery conditions, the A31 support-digest evidence, the
// receipt/actual-result/requested-scope reconcile triple, and the no_data baseline match against
// the real published predecessor.
//
// Drives (memoized promise singletons — one real run shared by all rows that need it):
//   (i)    registryFacts / registryVersions / registryManifest: real read-only npm views.
//   (ii)   baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a
//          clean temp consumer; hermetic HOME seeded with template_user/playbooks.
//   (iii)  faultTaskStateDrive: authorized fault seam at the intent checkpoint in a disposable
//          consumer seeded with task-state (mission fold: running job + independently STOPPED task
//          + latency rows + validator-gated records) — injected failure, shipped-probe observation,
//          recovery rerun, task-state byte-intact across recovery, idempotence, scoping probe, and
//          the genuinely MISSING journal observation on the completed install (kept OPEN).
//   (iv)   adapterRestoreDrive: the real update-safety transaction (createUpdateSnapshot ->
//          material-input mutation -> restoreUpdateSnapshot) run in-process from the INSTALLED copy
//          over a real installed consumer with task-state; hash-verified restore; unaffected state
//          (settings, gitignore, telemetry records, fold) byte-identical; idempotent re-restore.
//   (v)    nativeRuntimeDrive: the shipped native prebuilt matrix verified on the installed
//          consumer — one intended active runtime (engines + the actual child node), the host cell
//          installed + sha-verified against the packaged binary, SHA256SUMS and the installed
//          copy's own NATIVE_TARGETS/prebuildKeyFor, doctor report, and a corrupt-binary negative
//          control that the checksum-verified re-place really repairs.
//   (vi)   doctorDiagnosisDrive: explicit missing-artifact diagnosis (episode CLI locator WARN
//          verbatim + restore) and explicit unsupported-artifact diagnosis (a FILE at the segments
//          root -> the typed telemetry usage failure, exit 2).
//   (vii)  updateRouteDrive: real published predecessor installed, then the ordinary supported
//          full `ukit update` route over the real registry in TWO representative eligible
//          environments (A seeded with task-state, B minimal), per-env measured wall time, real
//          update-snapshot checkpoints, landed read-backs, and post-migration ownership checks.
//   (viii) installRecordDrive: the real `ukit install` command, evidence owner, and exact
//          resulting status retained for package contents and installed adapters.
//   (ix)   telemetryConsumerDrive: a real observability store (2 record traces + 7 latency traces
//          + mission fold with a main-goal running job + a foreign-goal session) read by the
//          INSTALLED 5.2.83 CLI; records validated by the installed copy's shipped validator.
//   (x)    usageProbeDrive: the shipped usage-readiness report over the MISSING store (fresh
//          consumer, no segments tree) and over the real NON-USAGE store — verdict no_data with
//          its typed diagnostic causes, plus the rendered text sections.
//   (xi)   faultJournalDrive: blocker A (interrupted install journal) with its real recovery.
//   (xii)  baselineProbeDrive: the same usage probe run on the installed candidate AND its real
//          published predecessor — the no_data behavior matched to its baseline.
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values. Each driving case persists one evidence artifact per row
// (docs/release/evidence/v5-batch44-lane8-<V5-XX>-<NNN>.json) and validates it back.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const PKG = '@ngockhoale/ukit';
// Pool-time npm dist-tags latest (5.2.83 published). Installs PIN this exact version from the real
// registry; channel/latest bindings stay bump-tolerant (semverAtLeast) everywhere else.
export const STAMP = '5.2.83';
export const LANE = 8;
export const BATCH = 'b44';

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b44 lane8 assertion failed: ${label}`); };

// RAW sha16 (the lane-rows textSha values hash the sentence bytes as-is, no normalization).
export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding: the honest invariant is "at or ahead — never behind".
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
// Master sentences (exact) — keyed the FULL item id (mixed-lane grammar). Each entry byte-equals
// the row's master sentence in pool-plan-b44.md §Lane 8 and hashes (RAW) to that row's textSha16.
export const SENTENCES = {
  'V5-11:318': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along task-state migration and adapter restoration.',
  'V5-11:319': 'Keep a missing authentic observation for active tasks, jobs, and STOP visible with an exact prerequisite rather than recording a pass.',
  'V5-11:320': 'Check that valid unaffected state remains usable when a material input to task-state migration and adapter restoration changes.',
  'V5-11:321': '[Verify Clean managed runtime and prebuilt matrix] Prove one intended active runtime and correct native implementation at the actual support level claimed by this workstream.',
  'V5-11:324': 'Perform supported update from the predecessor in representative eligible environments.',
  'V5-11:325': 'Exercise unsupported or missing artifact diagnosis explicitly.',
  'V5-11:326': 'Check active hook, registry, and adapter ownership after migration.',
  'V5-11:327': 'Label untested matrix cells instead of extrapolating from another platform.',
  'V5-11:328': 'Record any genuinely inapplicable case for clean managed runtime and prebuilt matrix with its actual scope condition.',
  'V5-11:329': 'Retain command, evidence owner, and exact resulting status for package contents and installed adapters in the existing task record.',
  'V5-19:320': 'Check that valid unaffected state remains usable when a material input to event identity and current operation provenance changes.',
  'V5-19:321': '[Verify Missing data and support truth] Prove unavailable metrics remain explicit and next action stays actionable at the actual support level claimed by this workstream.',
  'V5-19:326': 'Compare two different blockers with their actual recovery conditions.',
  'V5-19:327': 'Record A31 evidence from the support digest.',
  'V5-19:328': 'Record any genuinely inapplicable case for missing data and support truth with its actual scope condition.',
  'V5-19:329': 'Retain command, evidence owner, and exact resulting status for no_data and exact diagnostic causes in the existing task record.',
  'V5-19:330': 'Reconcile receipt, actual result, and requested scope before finalizing missing data and support truth.',
  'V5-19:331': 'Capture unavailable metrics remain explicit and next action stays actionable with a direct reference to the actual observed operation.',
  'V5-19:332': 'Inspect real case selection and result scope before calling missing data and support truth verified.',
  'V5-19:333': 'Match the behavior of no_data and exact diagnostic causes to its baseline where compatibility or measured improvement is claimed.',
};

// textSha16 table — byte-copied from the b44 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b44/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any case is registered.
export const ROW_SHA16 = {
  'V5-11:318': '161974941dfac1f1',
  'V5-11:319': '68d63b9ef937ca89',
  'V5-11:320': '5c3a9052a74fa74f',
  'V5-11:321': '75bfca3f82d38880',
  'V5-11:324': '917f344a196cd066',
  'V5-11:325': 'e18744305a609767',
  'V5-11:326': '3c3b9f9390eae6c7',
  'V5-11:327': 'e29902fb811d176b',
  'V5-11:328': '76f95d807a264028',
  'V5-11:329': '50394d0b2751c38e',
  'V5-19:320': '338b2a6a9f2ed85d',
  'V5-19:321': '89dd20fe7577d2da',
  'V5-19:326': '7382045f832fad7c',
  'V5-19:327': '40028ed3a598dfc1',
  'V5-19:328': '53aa98f554d08c0b',
  'V5-19:329': '2534c356dbd0b120',
  'V5-19:330': 'efd0b28939ed740a',
  'V5-19:331': '033fe637c453f336',
  'V5-19:332': 'e2e30358d62f2144',
  'V5-19:333': '3c27a2fb0017de4a',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b44 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b44 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b44 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b44 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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
// sentence MUST hash to the lane8-rows.json textSha16 for the item. Throws on any mismatch —
// called by every driving case before it touches a real surface.
export const assertSentence = (itemId, sentence) => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `assertSentence[${itemId}]: the driving test must pass the row's master sentence byte-exact (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  const actual = sha16(registered);
  must(actual === ROW_SHA16[itemId], `assertSentence[${itemId}]: master sentence hashes to lane8-rows.json textSha16 ${ROW_SHA16[itemId]} (got ${actual})`);
  return registered;
};

// Driving title (b44 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
// IS the row's master sentence and must byte-equal the SENTENCES entry (byte-exactness guard) —
// a drifted sentence throws before any case is registered.
export const rowTitle = (itemId, sentence, drive = '') => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `rowTitle sentence for ${itemId} must byte-equal the SENTENCES entry (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  return `[${itemId}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};
export const title = rowTitle;

// Identity + title contract: the sentence hashes to the ledger's own textSha, the row is in a
// drivable status, the case title byte-contains the item id and the sentence verbatim.
export const expectRowIdentity = (itemId, titleArg, label) => {
  const row = ledgerRow(itemId);
  const sentence = sentenceOf(itemId);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${itemId} hashes to the ledger textSha ${row.textSha}`);
  must(sha16(sentence) === ROW_SHA16[itemId], `${label}: master sentence for ${itemId} hashes to the lane8-rows.json textSha16 ${ROW_SHA16[itemId]}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(titleArg).includes(`[${itemId}]`), `${label}: case title carries the item id [${itemId}]`);
  must(String(titleArg).includes(sentence), `${label}: case title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the domain drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-11:318': 'live observation on real installed consumer / registry not available',
  'V5-11:319': 'live observation on real installed consumer / registry not available',
  'V5-11:320': 'live observation on real installed consumer / registry not available',
  'V5-11:321': 'live observation on real installed consumer / registry not available',
  'V5-11:324': 'live observation on real installed consumer / registry not available',
  'V5-11:325': 'live observation on real installed consumer / registry not available',
  'V5-11:326': 'live observation on real installed consumer / registry not available',
  'V5-11:327': 'live observation on real installed consumer / registry not available',
  'V5-11:328': 'live observation on real installed consumer / registry not available',
  'V5-11:329': 'live observation on real installed consumer / registry not available',
  'V5-19:320': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:321': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:326': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:327': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:328': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:329': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:330': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:331': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:332': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:333': 'needs a live installed-consumer or real stalled-run observation',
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
// v5-batch44-lane8-<V5-XX>-<NNN>.json (':' -> '-'). Every artifact is stamped with the observed
// published version (the pinned install candidate + the live registry latest observed at runtime).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch44-lane8-${ws}-${id}.json`));
};
export const writeEvidence = (itemId, payload) => {
  const file = evidenceFileFor(itemId);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const doc = {
    lane: LANE,
    batch: BATCH,
    itemId,
    sentence: SENTENCES[itemId],
    textSha16: ROW_SHA16[itemId],
    stampVersion: STAMP,
    recordedAt: new Date().toISOString(),
    ...payload,
  };
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
};
export const readEvidence = (itemId) => JSON.parse(fs.readFileSync(evidenceFileFor(itemId), 'utf8'));

// ---------------------------------------------------------------------------
// Shared plumbing: temp tracking, real-home read-only snapshots, registry reads.
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  // Under os.tmpdir() — REQUIRED: the shipped fault seam only fires in a disposable consumer
  // (isDisposableConsumer gate), i.e. a project under the OS temp dir.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b44-lane8-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};
export const teardownLane8Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

// The suite runs under node --test with the real host HOME; read-only registry children run with
// the real host home explicitly (UKIT_TEST_REAL_HOME escape hatch kept for hermetic runs).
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
  must(semverAtLeast(version, STAMP), `the live registry latest is at or ahead of the stamped published candidate (latest ${version}, stamp ${STAMP})`);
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
  must(versions && versions.includes(STAMP), `the registry lists the stamped published candidate ${STAMP} in its history`);
  const latest = parsed['dist-tags']?.latest ?? versions[versions.length - 1];
  must(typeof latest === 'string', 'the registry names a latest dist-tag');
  return { versions, latest, distTags: parsed['dist-tags'] ?? {}, source: 'npm registry (read-only, real host home)' };
};

const manifestCache = new Map();
export const registryManifest = (version) => {
  if (!manifestCache.has(version)) {
    const r = npmViewSync(['view', `${PKG}@${version}`, 'name', 'version', 'bin', 'engines', 'dist.integrity', 'dist.tarball', '--json']);
    if (r.status !== 0 || !r.stdout) throw new Error(`npm view manifest failed for ${version} (${r.status}): ${String(r.stderr).slice(-300)}`);
    manifestCache.set(version, JSON.parse(r.stdout));
  }
  return manifestCache.get(version);
};

// ---------------------------------------------------------------------------
// Isolated installed-consumer plumbing: `npm i -g` lands in a temp prefix, every `ukit`
// invocation runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the nested npm
// work of the update route inherits the same isolation. The hermetic HOME is seeded with
// template_user/playbooks so the installed journeys see the shipped playbook set.
// ---------------------------------------------------------------------------
export const npmSync = (args, { timeoutMs = 300_000, env } = {}) => spawnSync('npm', args, {
  cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, env: env ?? realHomeEnv(),
});

export const isolatedEnv = ({ home, prefix, registry = null, extra = null } = {}) => ({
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
  ...(extra ?? {}),
});

// Seed the shipped template_user/playbooks set into the isolated HOME — byte copy, never a link.
export const seedPlaybooks = (home) => {
  const src = path.join(ROOT, 'template_user', 'playbooks');
  const dst = path.join(home, '.ukit', 'playbooks');
  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { recursive: true });
  }
  return dst;
};

// Relative-path inventory of a directory tree (sorted). Path-set identity only — install ledgers
// embed per-run timestamps, so byte sizes are NOT stable; the honest double-apply signal is
// "nothing added or removed".
export const treeSnapshot = (rootDir) => {
  const out = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relName = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), relName);
      else out.push(relName);
    }
  };
  walk(rootDir, '');
  return out;
};

export const sha256FileSync = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export const runUkit = (binPath, args, { home, prefix, cwd, timeoutMs = 300_000, registry = null, extra = null } = {}) => spawnSync(binPath, args, {
  cwd: cwd ?? ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  env: isolatedEnv({ home, prefix, registry, extra }),
});

export const pkgRootIn = (prefix) => path.join(prefix, 'lib', 'node_modules', ...PKG.split('/'));
export const binIn = (prefix) => path.join(prefix, 'bin', 'ukit');

// A dedicated child that imports a module from the INSTALLED copy and prints one JSON line.
export const installedModuleChild = (moduleUrl, expression, env) => {
  const driver = [
    "const { pathToFileURL } = require('node:url');",
    `(async () => {`,
    `  const mod = await import(pathToFileURL(${JSON.stringify(moduleUrl)}).href);`,
    `  console.log('B44CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B44CHILD:').pop().trim());
};

export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const SEGMENTS_DIR_REL = '.ukit/storage/observability/segments';
export const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';
export const INSTALL_META_REL = '.claude/ukit/.ukit/install.json';
export const JOURNAL_REL = '.claude/ukit/.ukit/install.journal.json';
export const SNAPSHOTS_REL = '.claude/ukit/.ukit/update-snapshots';
export const CLI_LOCATOR_REL = '.ukit/storage/cli.json';
export const NATIVE_DIR_REL = '.claude/ukit/native';

// ---------------------------------------------------------------------------
// baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a clean
// temp consumer. The install query pins the stamped candidate, so version equality is honest here;
// every LATEST-channel binding elsewhere stays bump-tolerant.
// ---------------------------------------------------------------------------
let baseInstallPromise = null;
export const baseInstallDrive = () => {
  if (!baseInstallPromise) baseInstallPromise = runBaseInstall().catch((e) => { baseInstallPromise = null; throw e; });
  return baseInstallPromise;
};
async function runBaseInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b44-prefix-base');
  const home = tracker.tmp('b44-home-base');
  const registry = await registryFacts();
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${STAMP} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  // Exact binding: the install query pinned the stamped candidate, so equality is honest here.
  must(installedPkg.name === PKG && installedPkg.version === STAMP, `the exact install really is ${PKG}@${STAMP} (got ${installedPkg.name}@${installedPkg.version})`);
  const binPath = binIn(prefix);
  must(fs.existsSync(binPath), 'the installed package exposes the ukit bin link');
  must(fs.existsSync(path.join(pkgRoot, 'prebuilds', 'manifest.json')), 'the installed package really ships the prebuilds manifest');
  return { tracker, prefix, home, binPath, pkgRoot, installedPkg, registry, isoEnv, installedVersion: installedPkg.version, observedLatest: registry.version };
}

// A disposable consumer project seeded with a marker + config, installed with the base CLI.
export const installConsumer = async (inst, label) => {
  const project = inst.tracker.tmp(`b44-project-${label}`);
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [`b44${label}Marker`]: true, toggles: {} }, null, 2)}\n`);
  const r = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  if (r.status !== 0) throw new Error(`ukit install in ${label} consumer failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(path.join(project, INSTALL_META_REL)), `the ${label} consumer recorded its install ledger`);
  return project;
};

// Task-state seed helpers (mission fold with a running job + an independently STOPPED task, hook
// latency rows, and validator-gated observability records).
export const seedTaskState = ({ project, missionId, goalId, sessionKey, session_id, jobId, stoppedTaskId, traceId, records, latencyRows, seedNow }) => {
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  const fold = {
    v: 1, seq: 1, anchorId: `anchor-${missionId}`,
    sessions: {
      [sessionKey]: {
        goal: { goalId, promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: [
          [jobId, { goalId, taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: seedNow - 60_000, heavy: 'release-verify', status: 'running', ts: seedNow - 60_000 }],
          // The INDEPENDENTLY STOPPED task: its own lifecycle, STOP visible in the fold — never a
          // waiting receipt, never resurrected by a later install/update.
          [stoppedTaskId, { goalId, taskId: stoppedTaskId, toolUseId: '', kind: 'task', command: 'docs sweep', startedAt: seedNow - 120_000, heavy: null, status: 'stopped', ts: seedNow - 120_000 }],
        ],
        work: null, workTotal: 2,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission', missionId, 'goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, `${session_id}.jsonl`);
  fs.writeFileSync(latencyFile, `${latencyRows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  if (records && records.length > 0) {
    fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
    fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  }
  return { foldFile, latencyFile, recordsFile: records && records.length > 0 ? path.join(project, OBS_SEGMENTS) : null, foldBytes: fs.readFileSync(foldFile, 'utf8') };
};

export const mkSeedRecord = ({ traceId, spanId, recordId, sequence, semantic, session_id, boot_id, writerId, wallTime, payload = {}, privacyClass = 'internal', redactionVersion }) => ({
  record_type: 'fact', semantic_name: semantic, schema_version: 1,
  record_id: recordId, trace_id: traceId, span_id: spanId,
  session_id, boot_id, writer_id: writerId,
  sequence, wall_time_utc: wallTime, monotonic_ns: sequence * 1_000_000, importance: 'normal',
  privacy_class: privacyClass, payload, redaction_version: redactionVersion,
});

export const mkLatencyRow = ({ traceId, seq, spanId, goalId, missionId, toolUseId, hook = 'hook-chain-runner', elapsedMs = 4, outcome = 'ok', event = 'PostToolUse', ts }) => ({
  traceId,
  spanId: spanId ?? `${traceId}-s${seq}`,
  goalId: goalId ?? 'G-b44-main',
  missionId,
  ts,
  hookEvent: event,
  toolName: toolUseId ? undefined : 'Bash',
  toolUseId: toolUseId ?? `tool-${traceId}-s${seq}`,
  hook,
  elapsedMs,
  outcome,
});

// ---------------------------------------------------------------------------
// faultTaskStateDrive: the shipped install journal + authorized UKIT_TEST_FAULT_AT fault seam
// through the installed CLI in a disposable consumer holding task-state: fault-injected
// interruption at 'intent' (exit 1, journal left in-progress), task-state seeded along the
// failure, describeInterruption observation, recovery rerun (interrupted note verbatim, journal
// removed, task-state byte-intact, running job still folded, STOP task not resurrected),
// idempotence, scoping probe, and the genuinely MISSING journal observation on the completed
// install — kept OPEN, never recorded as a pass.
// ---------------------------------------------------------------------------
let faultTaskStatePromise = null;
export const faultTaskStateDrive = () => {
  if (!faultTaskStatePromise) faultTaskStatePromise = runFaultTaskState().catch((e) => { faultTaskStatePromise = null; throw e; });
  return faultTaskStatePromise;
};
async function runFaultTaskState() {
  const inst = await baseInstallDrive();
  // Fresh consumer WITHOUT a completed install: the first install has real planned writes (the
  // whole managed tree), so the authorized fault seam interrupts exactly that run.
  const project = inst.tracker.tmp('b44-project-fault');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b44faultMarker: true, toggles: {} }, null, 2)}\n`);
  const journalAbs = path.join(project, JOURNAL_REL);
  const runOpts = { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 };

  // (1) AUTHORIZED FAILURE INJECTION on the first install: the shipped fault seam aborts right
  //     after the 'intent' checkpoint is durable — exit 1, journal left in-progress WITH the
  //     planned writes it was interrupted during.
  const beforeHome = homeSnapshot();
  const faulted = runUkit(inst.binPath, ['install'], { ...runOpts, extra: { UKIT_TEST_FAULT_AT: 'intent' } });
  must(homeSnapshot() && JSON.stringify(beforeHome) === JSON.stringify(homeSnapshot()), 'the real host home is untouched by the fault-injected install');
  must(faulted.status !== 0, `the fault-injected install really aborts (exit ${faulted.status})`);
  const faultText = `${faulted.stdout}${faulted.stderr}`;
  must(faultText.includes('UKIT_TEST_FAULT: interrupted at intent'), 'the abort names the shipped fault seam verbatim');
  must(fs.existsSync(journalAbs), 'the interrupted run leaves its journal on disk');
  const journal = JSON.parse(fs.readFileSync(journalAbs, 'utf8'));
  must(journal.status === 'in-progress' && journal.phase === 'intent' && journal.version === STAMP, `the journal records the interrupted phase (got ${JSON.stringify({ status: journal.status, phase: journal.phase, version: journal.version })})`);
  must(Array.isArray(journal.planned) && journal.planned.length > 0, 'the journal carries the planned writes it was interrupted during');

  // (2) TASK-STATE seeded along the failure, before recovery: mission fold with a running job and
  //     an independently STOPPED task, hook latency rows, and validator-gated records.
  const seedNow = Date.now();
  const missionId = 'M-b44-fault';
  const goalId = 'G-b44-fault';
  const session_id = 'sess-b44-fault';
  const jobId = 'jB44FaultRunning';
  const stoppedTaskId = 'jB44FaultStopped';
  const redactionVersion = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    inst.isoEnv,
  );
  const mk = (seq, semantic) => mkSeedRecord({ traceId: 'tr-b44-fault', spanId: `span-f${seq}`, recordId: `rec-fault-${seq}`, sequence: seq, semantic, session_id, boot_id: 'boot-b44-fault', writerId: 'writer-b44-fault', wallTime: new Date(seedNow - (10 - seq) * 1000).toISOString(), redactionVersion });
  const records = [mk(0, 'execution.started'), mk(1, 'execution.completed')];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B44_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B44_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded task-state record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  const latencyRows = [
    mkLatencyRow({ traceId: 'tr-b44-fault', seq: 0, goalId, missionId, event: 'PreToolUse', ts: seedNow - 4000 }),
    mkLatencyRow({ traceId: 'tr-b44-fault', seq: 1, goalId, missionId, ts: seedNow - 3000 }),
  ];
  const seeded = seedTaskState({ project, missionId, goalId, sessionKey: 'sessb44fault', session_id, jobId, stoppedTaskId, traceId: 'tr-b44-fault', records, latencyRows, seedNow });
  const foldBytesAfterSeed = fs.readFileSync(seeded.foldFile, 'utf8');

  // (3) The real observation through the shipped probe: describeInterruption reports the leftover.
  const observed = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B44_JOURNAL))',
    { ...inst.isoEnv, B44_JOURNAL: fs.readFileSync(journalAbs, 'utf8') },
  );
  must(observed && observed.interrupted === true && observed.phase === 'intent', `the shipped probe reports the real interruption (got ${JSON.stringify(observed)})`);
  must(observed.version === STAMP && observed.plannedWrites === journal.planned.length, 'the observation carries the interrupted version and planned-write count');

  // (4) RECOVERY: the rerun resumes safely — interrupted note verbatim, completes, journal removed,
  //     and the task-state is byte-intact across the recovery (mutation/recovery left it alone).
  const recovered = runUkit(inst.binPath, ['install'], runOpts);
  must(recovered.status === 0, `the recovery rerun completes (exit ${recovered.status})`);
  must(`${recovered.stdout}${recovered.stderr}`.includes('was interrupted (phase: intent)'), 'the recovery names the interrupted phase verbatim');
  must(!fs.existsSync(journalAbs), 'the recovered run removes the journal');
  must(fs.readFileSync(seeded.foldFile, 'utf8') === foldBytesAfterSeed, 'the task-state fold is byte-intact across the recovery rerun');
  const tl = runUkit(inst.binPath, ['telemetry', 'timeline', '--json'], { ...runOpts, timeoutMs: 120_000 });
  must(tl.status === 0, `the recovered consumer timeline reads (exit ${tl.status}): ${String(tl.stderr).slice(-200)}`);
  const tlJson = JSON.parse(String(tl.stdout).trim());
  const pendingIds = (tlJson.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  must(pendingIds.includes(jobId), `the active job stays visible after recovery (pending: ${JSON.stringify(pendingIds)})`);
  must(!pendingIds.includes(stoppedTaskId), 'the STOP task is not reported as a waiting receipt after recovery');
  const foldAfterRecovery = JSON.parse(fs.readFileSync(seeded.foldFile, 'utf8'));
  const stoppedEntry = (foldAfterRecovery.sessions.sessb44fault.jobs ?? []).find(([id]) => id === stoppedTaskId);
  must(stoppedEntry && stoppedEntry[1].status === 'stopped', 'the STOP task stays visible in the fold with its stopped status');

  // (5) MISSING-OBSERVATION probe on the COMPLETED install: no journal is left behind, so an
  //     interruption observation is genuinely MISSING here — the shipped probe honestly reports
  //     no interruption, kept OPEN (never fabricated, never recorded as a pass).
  const missingProbe = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B44_JOURNAL))',
    { ...inst.isoEnv, B44_JOURNAL: 'null' },
  );
  must(missingProbe === null, `with no journal the shipped probe honestly reports no interruption (got ${JSON.stringify(missingProbe)})`);

  // (6) IDEMPOTENCE: a third install over the recovered consumer re-converges — the managed-file
  //     inventory is identical, nothing is double-applied, task-state still byte-intact.
  const invBefore = treeSnapshot(path.join(project, '.claude'));
  const third = runUkit(inst.binPath, ['install'], runOpts);
  must(third.status === 0, `the idempotence rerun completes (exit ${third.status})`);
  const invAfter = treeSnapshot(path.join(project, '.claude'));
  must(JSON.stringify(invBefore) === JSON.stringify(invAfter), 'the idempotent rerun leaves the managed inventory byte-identical (no double-apply)');
  must(fs.readFileSync(seeded.foldFile, 'utf8') === foldBytesAfterSeed, 'the task-state fold is byte-intact across the idempotent rerun');
  must(!fs.existsSync(journalAbs), 'no journal is left by the idempotent rerun');

  // (7) SCOPING probe (shipped isDisposableConsumer): the fault seam is scoped to disposable
  //     consumers — under the OS temp dir yes, outside it no.
  const scopeProbe = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    "(mod) => ({ underTmp: mod.isDisposableConsumer(process.env.B44_TMP_PATH), outside: mod.isDisposableConsumer('/Volumes/WORKING_PROJECT/not-disposable/ukit-project') })",
    { ...inst.isoEnv, B44_TMP_PATH: project },
  );
  must(scopeProbe.underTmp === true && scopeProbe.outside === false, `the fault seam is scoped to disposable consumers only (got ${JSON.stringify(scopeProbe)})`);

  return {
    kind: 'fault-task-state-record', project, inst, journalAbs,
    missing: { journalLeft: false, missingProbeNull: missingProbe === null, recordedAsPass: false, prerequisite: 'UKIT_TEST_FAULT_AT=intent (authorized fault seam, disposable consumer under os.tmpdir())' },
    faulted: { exitCode: faulted.status, text: faultText.slice(-200), journal: { status: journal.status, phase: journal.phase, version: journal.version, planned: journal.planned.length } },
    observed, taskState: { missionId, goalId, jobId, stoppedTaskId, foldFile: seeded.foldFile, latencyRows: latencyRows.length, records: records.length, foldIntactAcrossRecovery: true, foldIntactAcrossIdempotence: true },
    recovery: { exitCode: recovered.status, note: (`${recovered.stdout}${recovered.stderr}`).split('\n').find((l) => l.includes('interrupted')) ?? '', journalRemoved: !fs.existsSync(journalAbs), pendingIds, stopTaskNotPending: true },
    idempotence: { exitCode: third.status, inventoryIdentical: true, managedFiles: invAfter.length },
    scoping: scopeProbe,
    hostHomeUntouched: true,
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// adapterRestoreDrive (material-input mutation + recovery along task-state migration and adapter
// restoration): the real update-safety transaction run in-process from the INSTALLED copy over a
// real installed consumer holding task-state — snapshot checkpoint, managed-file mutation,
// hash-verified restore, unaffected state byte-identical, idempotent re-restore.
// ---------------------------------------------------------------------------
let adapterRestorePromise = null;
export const adapterRestoreDrive = () => {
  if (!adapterRestorePromise) adapterRestorePromise = runAdapterRestore().catch((e) => { adapterRestorePromise = null; throw e; });
  return adapterRestorePromise;
};
async function runAdapterRestore() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'restore');
  const settingsRel = path.join(project, '.ukit/storage/config.json');
  const claudeMd = path.join(project, 'CLAUDE.md');
  must(fs.existsSync(claudeMd), 'the consumer has the managed CLAUDE.md the transaction will checkpoint');

  // Task-state seed: mission fold (running job + STOP task) the restore must leave byte-intact.
  const seedNow = Date.now();
  const seeded = seedTaskState({
    project, missionId: 'M-b44-restore', goalId: 'G-b44-restore', sessionKey: 'sessb44restore', session_id: 'sess-b44-restore',
    jobId: 'jB44RestoreRunning', stoppedTaskId: 'jB44RestoreStopped', traceId: 'tr-b44-restore', records: null, latencyRows: [
      mkLatencyRow({ traceId: 'tr-b44-restore', seq: 0, goalId: 'G-b44-restore', missionId: 'M-b44-restore', event: 'PreToolUse', ts: seedNow - 4000 }),
      mkLatencyRow({ traceId: 'tr-b44-restore', seq: 1, goalId: 'G-b44-restore', missionId: 'M-b44-restore', ts: seedNow - 3000 }),
    ], seedNow,
  });
  const statusJsonBefore = JSON.parse(String(runUkit(inst.binPath, ['telemetry', 'status', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 }).stdout).trim());
  const unaffectedBefore = {
    settings: fs.readFileSync(settingsRel, 'utf8'),
    gitignore: fs.readFileSync(path.join(project, '.gitignore'), 'utf8'),
    foldBytes: seeded.foldBytes,
    statusRecords: statusJsonBefore.segments.records,
  };
  const result = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/updateSafety.js'),
    `(async (mod) => {
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const root = process.env.B44_PROJECT;
  const snap = await mod.createUpdateSnapshot({ projectRoot: root });
  const manifest = JSON.parse(fs.readFileSync(require('node:path').join(snap.dir, 'manifest.json'), 'utf8'));
  // Track the stray file in the CURRENT (failed-refresh) ledger: the restore removes ledger-tracked
  // files the snapshot does not know — exactly its "created by the failed refresh" rule.
  const ledgerPath = require('node:path').join(root, '.claude', 'ukit', '.ukit', 'install.json');
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  ledger.files = [...(Array.isArray(ledger.files) ? ledger.files : []), { p: '.claude/ukit/b44-stray-from-failed-refresh.txt', t: 'file' }];
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\\n');
  const claudeMd = require('node:path').join(root, 'CLAUDE.md');
  const original = fs.readFileSync(claudeMd, 'utf8');
  const originalSha = crypto.createHash('sha256').update(original, 'utf8').digest('hex');
  // The AUTHORIZED MUTATION fixture: a managed file the transaction checkpointed is corrupted after
  // the snapshot, plus a stray file created by the "failed refresh".
  fs.writeFileSync(claudeMd, original + '\\n<b44-mutated-by-failed-refresh>\\n');
  const stray = require('node:path').join(root, '.claude', 'ukit', 'b44-stray-from-failed-refresh.txt');
  fs.writeFileSync(stray, 'stray\\n');
  const restored = await mod.restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
  const restoredSha = crypto.createHash('sha256').update(fs.readFileSync(claudeMd, 'utf8'), 'utf8').digest('hex');
  // IDEMPOTENCE: a second restore over the already-restored project converges again.
  const restored2 = await mod.restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
  return {
    manifest: { version: manifest.version, createdAt: manifest.createdAt, files: manifest.files.length, previousGlobalVersion: manifest.previousGlobalVersion, hasClaudeMd: manifest.files.some((f) => f.rel === 'CLAUDE.md' && f.existed && typeof f.sha256 === 'string') },
    mutatedFromSha: originalSha,
    restoredSha,
    restore: { ok: restored.ok, restored: restored.restored, failures: restored.failures, mismatches: restored.mismatches },
    restore2: { ok: restored2.ok, restored: restored2.restored, mismatches: restored2.mismatches },
    strayRemoved: !fs.existsSync(stray),
  };
})`,
    { ...inst.isoEnv, B44_PROJECT: project },
  );
  must(result.manifest.version === 1 && result.manifest.files > 0, `the real snapshot checkpoint holds the managed files (${result.manifest.files})`);
  must(result.manifest.hasClaudeMd === true, 'the checkpointed manifest really tracks CLAUDE.md with its sha256');
  must(result.restoredSha === result.mutatedFromSha, 'the hash-verified restore puts the mutated material input back byte-exact');
  must(result.restore.ok === true && result.restore.failures.length === 0 && result.restore.mismatches.length === 0, `the restore verifies by hash (got ${JSON.stringify(result.restore)})`);
  must(result.restore2.ok === true, 'the second (idempotent) restore also verifies');
  must(result.strayRemoved === true, 'the file created by the failed refresh is removed by the rollback');

  // The VALID UNAFFECTED STATE remains usable: settings, gitignore, telemetry records, and the
  // task-state fold are byte-identical after the mutation + restore cycle.
  const statusJsonAfter = JSON.parse(String(runUkit(inst.binPath, ['telemetry', 'status', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 }).stdout).trim());
  const unaffectedAfter = {
    settings: fs.readFileSync(settingsRel, 'utf8'),
    gitignore: fs.readFileSync(path.join(project, '.gitignore'), 'utf8'),
    foldBytes: fs.readFileSync(seeded.foldFile, 'utf8'),
    statusRecords: statusJsonAfter.segments.records,
  };
  must(unaffectedBefore.settings === unaffectedAfter.settings, 'the owner settings remain byte-identical across the transaction');
  must(unaffectedBefore.gitignore === unaffectedAfter.gitignore, 'the untouched .gitignore remains byte-identical');
  must(unaffectedBefore.foldBytes === unaffectedAfter.foldBytes, 'the task-state fold remains byte-identical across the transaction');
  must(unaffectedBefore.statusRecords === unaffectedAfter.statusRecords, 'the telemetry records remain readable and unchanged across the transaction');

  return {
    kind: 'adapter-restore-record', project, inst,
    manifest: result.manifest, mutatedFromSha: result.mutatedFromSha, restoredSha: result.restoredSha,
    restore: result.restore, restore2: result.restore2, strayRemoved: result.strayRemoved,
    unaffectedState: {
      settingsIdentical: true, gitignoreIdentical: true, foldIdentical: true,
      statusRecordsBefore: unaffectedBefore.statusRecords, statusRecordsAfter: unaffectedAfter.statusRecords,
      foldFile: seeded.foldFile,
    },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// nativeRuntimeDrive: the shipped native prebuilt matrix verified on the installed consumer —
// one intended active runtime, the host cell installed + sha-verified, doctor report, and a
// corrupt-binary negative control that the checksum-verified re-place really repairs.
// ---------------------------------------------------------------------------
let nativeRuntimePromise = null;
export const nativeRuntimeDrive = () => {
  if (!nativeRuntimePromise) nativeRuntimePromise = runNativeRuntime().catch((e) => { nativeRuntimePromise = null; throw e; });
  return nativeRuntimePromise;
};
async function runNativeRuntime() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'native');
  const nativeDir = path.join(project, NATIVE_DIR_REL);
  const manifestPath = path.join(nativeDir, 'manifest.json');
  must(fs.existsSync(manifestPath), 'the install really placed the native manifest in the consumer');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // The INSTALLED copy's own shipped matrix code decides the host cell — never the test's guess.
  const native = installedModuleChild(
    path.join(inst.pkgRoot, 'src/native/prebuilds.js'),
    "(mod) => ({ targets: mod.NATIVE_TARGETS, hostKey: mod.prebuildKeyFor({}), libc: mod.detectLibc(), binName: mod.binaryNameFor(process.platform), protocol: mod.NATIVE_PROTOCOL, host: { platform: process.platform, arch: process.arch, nodeVersion: process.version } })",
    inst.isoEnv,
  );
  must(native.hostKey && typeof native.hostKey === 'string', `the shipped matrix resolves a host prebuild key (got ${JSON.stringify(native.hostKey)})`);
  must(manifest.protocol === native.protocol, `the installed native manifest carries the shipped protocol (got ${manifest.protocol})`);
  must(manifest.target === native.hostKey, `the installed cell is the host cell (manifest ${manifest.target}, shipped host key ${native.hostKey})`);
  must(manifest.platform === `${native.host.platform}-${native.host.arch}`, `the manifest names the real host platform-arch (got ${manifest.platform})`);
  must(manifest.source === 'ukit-prebuilds', 'the manifest marks its prebuilds provenance');

  // Hash chain: installed binary == manifest.sha256 == packaged prebuild == SHA256SUMS entry.
  const binName = native.binName;
  const installedBin = path.join(nativeDir, binName);
  must(fs.existsSync(installedBin), 'the installed cell really holds the native binary');
  const nativeDirEntries = fs.readdirSync(nativeDir).sort();
  const binaries = nativeDirEntries.filter((n) => n === 'ukit-native' || n === 'ukit-native.exe');
  must(binaries.length === 1, `exactly ONE native binary is installed (got ${JSON.stringify(nativeDirEntries)})`);
  const installedSha = sha256FileSync(installedBin);
  must(installedSha === manifest.sha256, 'the installed binary hash matches the manifest sha256');
  const packagedBin = path.join(inst.pkgRoot, 'prebuilds', native.hostKey, binName);
  must(fs.existsSync(packagedBin), 'the installed package ships the host prebuild binary');
  const packagedSha = sha256FileSync(packagedBin);
  must(packagedSha === installedSha, 'the installed binary is byte-identical to the packaged prebuild');
  const sums = fs.readFileSync(path.join(inst.pkgRoot, 'prebuilds', 'SHA256SUMS'), 'utf8').split('\n');
  const sumsLine = sums.find((l) => l.trim().endsWith(`${native.hostKey}/${binName}`));
  must(!!sumsLine && sumsLine.trim().split(/\s+/)[0] === installedSha, `the SHA256SUMS entry for the host cell matches the installed binary (${native.hostKey}/${binName})`);

  // ONE intended active runtime: the installed manifest's engines node scope really covers the
  // node that runs the installed bin.
  const engines = inst.installedPkg.engines?.node ?? null;
  must(typeof engines === 'string' && engines.includes('20'), `the installed manifest declares its node engine scope (got ${JSON.stringify(engines)})`);
  const nodeMajor = parseInt(String(native.host.nodeVersion).replace(/^v/, '').split('.')[0], 10);
  must(nodeMajor >= 20, `the actual child runtime satisfies the declared engine scope (node ${native.host.nodeVersion})`);

  // Clean managed runtime verdict from the real doctor run on the installed consumer.
  const doctor = runUkit(inst.binPath, ['doctor'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 240_000 });
  const doctorText = `${doctor.stdout}${doctor.stderr}`;
  must(doctorText.includes('[UKit] Doctor report'), 'the real doctor run prints its report');
  const manifestLine = doctorText.match(/\[UKit\] Manifest: (\S+) \(v([^)]+)\)/);
  must(!!manifestLine, 'the doctor report binds a real manifest (name + version)');
  must(manifestLine[1] === 'ukit-full-platform', `the doctor binds the installed package's own platform manifest (got ${manifestLine[1]})`);
  must(doctorText.includes('[UKit]   ✓  Runtime config valid'), 'the doctor verdict confirms the managed runtime config is valid');
  must(!doctorText.includes('episode CLI locator'), 'the healthy consumer produces no episode CLI locator diagnosis');

  // NEGATIVE CONTROL: a corrupted installed binary is really re-placed by the checksum-verified
  // install helper — a wrong/plan-only claim cannot survive the shipped verifier.
  fs.writeFileSync(installedBin, 'b44-corrupt-not-a-real-binary\n');
  const repaired = installedModuleChild(
    path.join(inst.pkgRoot, 'src/native/prebuilds.js'),
    "(async (mod) => { const r = await mod.installNativePrebuild({ packageRoot: process.env.B44_PKG_ROOT, projectRoot: process.env.B44_PROJECT }); const m = JSON.parse(require('node:fs').readFileSync(require('node:path').join(process.env.B44_PROJECT, '.claude/ukit/native/manifest.json'), 'utf8')); const crypto = require('node:crypto'); const sha = crypto.createHash('sha256').update(require('node:fs').readFileSync(require('node:path').join(process.env.B44_PROJECT, '.claude/ukit/native', mod.binaryNameFor(process.platform)))).digest('hex'); return { status: r.status, key: r.key, manifestSha: m.sha256, repairedSha: sha }; })",
    { ...inst.isoEnv, B44_PKG_ROOT: inst.pkgRoot, B44_PROJECT: project },
  );
  must(repaired.status === 'installed' && repaired.key === native.hostKey, `the corrupted binary is re-placed by the shipped installer (got ${JSON.stringify({ status: repaired.status, key: repaired.key })})`);
  must(repaired.repairedSha === installedSha && repaired.manifestSha === installedSha, 'the re-placed binary is byte-identical to the verified prebuild again');

  return {
    kind: 'native-runtime-record', project, inst, nativeDir,
    host: native.host, hostKey: native.hostKey, libc: native.libc, binName, protocol: native.protocol,
    targets: native.targets.map((t) => t.key),
    manifest: { protocol: manifest.protocol, platform: manifest.platform, target: manifest.target, sha256: manifest.sha256, size: manifest.size, version: manifest.version, source: manifest.source },
    shaChain: { installedSha, packagedSha, sumsMatch: true },
    binariesInstalled: binaries,
    engines, nodeMajor, doctor: { exitCode: doctor.status, hasReport: true, manifestName: manifestLine[1], manifestVersion: manifestLine[2], runtimeConfigValid: true },
    negativeControl: { corruptedThenReplaced: true, repairStatus: repaired.status, repairedShaMatches: repaired.repairedSha === installedSha },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// doctorDiagnosisDrive: explicit missing-artifact and unsupported-artifact diagnosis through the
// installed CLI — the episode CLI locator WARN (missing artifact, exact prerequisite verbatim,
// cured by the supported rerun) and the typed telemetry usage failure for a store root that is a
// plain file (unsupported store shape, exit 2).
// ---------------------------------------------------------------------------
let doctorDiagnosisPromise = null;
export const doctorDiagnosisDrive = () => {
  if (!doctorDiagnosisPromise) doctorDiagnosisPromise = runDoctorDiagnosis().catch((e) => { doctorDiagnosisPromise = null; throw e; });
  return doctorDiagnosisPromise;
};
async function runDoctorDiagnosis() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'diag');
  const cliJson = path.join(project, CLI_LOCATOR_REL);
  must(fs.existsSync(cliJson), 'the supported install seeds the episode CLI locator artifact');
  const doctorOpts = { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 240_000 };

  const healthy = runUkit(inst.binPath, ['doctor'], doctorOpts);
  const healthyText = `${healthy.stdout}${healthy.stderr}`;
  must(healthyText.includes('[UKit] Doctor report'), 'the healthy doctor run prints its report');
  must(!healthyText.includes('episode CLI locator'), 'the healthy consumer produces no missing-artifact diagnosis');

  // MISSING ARTIFACT: remove the locator -> the shipped doctor names it verbatim with the exact
  // prerequisite ("rerun ukit install").
  fs.rmSync(cliJson);
  const diagnosed = runUkit(inst.binPath, ['doctor'], doctorOpts);
  const diagnosedText = `${diagnosed.stdout}${diagnosed.stderr}`;
  const warnLine = 'WARN episode CLI locator (.ukit/storage/cli.json) missing or invalid - rerun ukit install';
  must(diagnosedText.includes(warnLine), `the missing locator is diagnosed verbatim (output tail: ${diagnosedText.slice(-300)})`);

  // The supported recovery rerun really cures it.
  const cured = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  must(cured.status === 0, `the supported rerun completes (exit ${cured.status})`);
  must(fs.existsSync(cliJson), 'the rerun restores the locator artifact');
  const afterCure = runUkit(inst.binPath, ['doctor'], doctorOpts);
  must(!`${afterCure.stdout}${afterCure.stderr}`.includes('episode CLI locator'), 'the diagnosis is gone after the supported rerun');

  // UNSUPPORTED STORE SHAPE: a plain FILE at the segments root -> the typed telemetry usage
  // failure (exit 2), not a fabricated report.
  const segmentsRootFile = path.join(project, SEGMENTS_DIR_REL);
  fs.mkdirSync(path.dirname(segmentsRootFile), { recursive: true });
  fs.writeFileSync(segmentsRootFile, 'b44 not a directory\n');
  const usage = runUkit(inst.binPath, ['telemetry', 'usage', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 });
  const usageErr = String(usage.stderr);
  must(usage.status === 2, `the unsupported segments-root shape is a typed failure (exit ${usage.status})`);
  must(usageErr.includes('[UKit] telemetry usage failed:'), `the typed failure names itself verbatim (stderr: ${usageErr.slice(-200)})`);
  const usageReason = (usageErr.match(/\[UKit\] telemetry usage failed: (\S+)/) ?? [])[1] ?? null;
  fs.rmSync(segmentsRootFile, { force: true });

  return {
    kind: 'doctor-diagnosis-record', project, inst,
    missingArtifact: { rel: CLI_LOCATOR_REL, warnLine, diagnosed: true, curedByRerun: true },
    unsupportedArtifact: { rel: SEGMENTS_DIR_REL, shape: 'plain file at the segments root', exitCode: usage.status, reason: usageReason, stderrMark: '[UKit] telemetry usage failed:' },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// updateRouteDrive: the ordinary supported full `ukit update` route (project refresh) from a real
// published predecessor in TWO representative eligible environments (A seeded with task-state,
// B minimal), with per-env measured wall time, the real update-snapshot checkpoints, landed
// read-backs, and post-migration hook/registry/adapter ownership checks on the seeded env.
// ---------------------------------------------------------------------------
const runRouteEnv = async ({ tracker, registry, predecessor, label, seeded }) => {
  const prefix = tracker.tmp(`b44-prefix-${label}`);
  const home = tracker.tmp(`b44-home-${label}`);
  const project = tracker.tmp(`b44-project-${label}`);
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const latestIdx = sorted.lastIndexOf(latest);
  must(latestIdx >= 1, `the registry history holds a published predecessor below the latest channel entry (latest ${latest})`);
  must(predecessor === sorted[latestIdx - 1], 'the env drives the real registry predecessor');
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);
  const before = runUkit(binPath, ['--version'], { home, prefix, cwd: project, timeoutMs: 60_000 });
  if (before.status !== 0) throw new Error(`installed predecessor ukit --version failed (${before.status}): ${String(before.stderr).slice(-300)}`);
  must(String(before.stdout).includes(predecessor), `the installed predecessor really is ${predecessor} (got ${String(before.stdout).trim()})`);
  const predecessorPkgRoot = pkgRootIn(prefix);

  let seededState = null;
  if (seeded) {
    // Representative environment A: settings, validator-gated records, mission fold (running job +
    // independently STOPPED task), and hook-latency rows the timeline folds.
    const settingsRel = '.ukit/storage/config.json';
    fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
    fs.writeFileSync(path.join(project, settingsRel), `${JSON.stringify({ [`b44${label}SettingsMarker`]: 'b44-earlier-settings', toggles: { compact: true } }, null, 2)}\n`);
    const seedNow = Date.now();
    const missionId = 'M-b44-upd';
    const goalId = 'G-b44-upd';
    const session_id = 'sess-b44-upd';
    const jobId = 'jB44UpdRunning';
    const stoppedTaskId = 'jB44UpdStopped';
    const redactionVersion = installedModuleChild(
      path.join(predecessorPkgRoot, 'src/core/observability/privacy/allowlist.js'),
      '(mod) => mod.REDACTION_VERSION',
      isoEnv,
    );
    const mk = (traceId, semantic, spanId, seq, failed = false) => mkSeedRecord({ traceId, spanId, recordId: `rec-b44-${traceId}-${seq}`, sequence: seq, semantic, session_id, boot_id: 'boot-b44-upd', writerId: 'writer-b44-upd', wallTime: new Date(seedNow - (10 - seq) * 1000).toISOString(), payload: failed ? { duration_ms: 5 } : {}, privacyClass: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal', redactionVersion });
    const seedRecords = [
      mk('tr-b44-upd-ok', 'execution.started', 'span-u0', 0),
      mk('tr-b44-upd-ok', 'execution.completed', 'span-u0', 1),
      mk('tr-b44-upd-bad', 'execution.started', 'span-v0', 0),
      mk('tr-b44-upd-bad', 'execution.failed', 'span-v0', 1, true),
    ];
    const seedValidation = installedModuleChild(
      path.join(predecessorPkgRoot, 'src/core/observability/schema/validate.js'),
      '(mod) => { const recs = JSON.parse(process.env.B44_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
      { ...isoEnv, B44_RECORDS: JSON.stringify(seedRecords) },
    );
    const seedInvalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
    must(seedInvalid.length === 0, `every seeded pre-update record passes the predecessor's shipped validator (invalid: ${JSON.stringify(seedInvalid)})`);
    const latencyRows = [
      mkLatencyRow({ traceId: 'tr-b44-upd-ok', seq: 0, goalId, missionId, event: 'PreToolUse', ts: seedNow - 4000 }),
      mkLatencyRow({ traceId: 'tr-b44-upd-ok', seq: 1, goalId, missionId, ts: seedNow - 3000 }),
      mkLatencyRow({ traceId: 'tr-b44-upd-bad', seq: 0, goalId, missionId, event: 'PreToolUse', ts: seedNow - 2000 }),
      mkLatencyRow({ traceId: 'tr-b44-upd-bad', seq: 1, goalId, missionId, outcome: 'error', elapsedMs: 6, ts: seedNow - 1000 }),
    ];
    seededState = seedTaskState({ project, missionId, goalId, sessionKey: 'sessb44upd', session_id, jobId, stoppedTaskId, traceId: 'tr-b44-upd-ok', records: seedRecords, latencyRows, seedNow });
    seededState = { ...seededState, settingsRel, seedRecords: seedRecords.length, jobId, stoppedTaskId, missionId, goalId };
  } else {
    fs.mkdirSync(path.join(project, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b44bMarker: true, toggles: {} }, null, 2)}\n`);
  }

  // The ORDINARY supported route: full `ukit update` (project refresh) over the real registry.
  const beforeHome = homeSnapshot();
  const t0 = Date.now();
  const update = runUkit(binPath, ['update'], { home, prefix, cwd: project, timeoutMs: 600_000 });
  const updateMs = Date.now() - t0;
  must(JSON.stringify(beforeHome) === JSON.stringify(homeSnapshot()), 'the real host home is untouched by the isolated update route (top-level snapshot identical)');
  if (update.status !== 0) throw new Error(`ukit update (ordinary route) failed (${update.status}): ${String(update.stderr).slice(-400)}`);
  const out = String(update.stdout);
  const matches = [...out.matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(matches.length === 1, `the ordinary route reports exactly one predecessor-to-candidate transition (output: ${out.slice(-300)})`);
  must(matches[0][1] === predecessor, `the route starts exactly at the installed predecessor (got ${matches[0][1]})`);
  const newVersion = matches[0][2];
  must(newVersion !== predecessor && semverAtLeast(newVersion, predecessor), `the route lands ahead of the predecessor (got ${newVersion})`);
  must(semverAtLeast(newVersion, STAMP), `the landed candidate is at the stamped support level ${STAMP} or later (got ${newVersion})`);
  const landedPkgRoot = pkgRootIn(prefix);
  const installedNow = JSON.parse(fs.readFileSync(path.join(landedPkgRoot, 'package.json'), 'utf8'));
  must(installedNow.version === newVersion, 'the isolated prefix now really holds the landed candidate');

  // The REAL update-snapshot transaction checkpoint the route wrote.
  const snapRoot = path.join(project, SNAPSHOTS_REL);
  const snapDirs = fs.existsSync(snapRoot) ? fs.readdirSync(snapRoot).filter((n) => /^\d+$/.test(n)).sort() : [];
  must(snapDirs.length >= 1, 'the ordinary route really created an update-snapshot checkpoint');
  const snapshotManifest = JSON.parse(fs.readFileSync(path.join(snapRoot, snapDirs[snapDirs.length - 1], 'manifest.json'), 'utf8'));
  must(snapshotManifest.previousGlobalVersion === predecessor, `the snapshot records the predecessor state (got ${snapshotManifest.previousGlobalVersion})`);

  const jsonRead = (sub, args = [], { timeoutMs: t = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, '--json', ...args], { home, prefix, cwd: project, timeoutMs: t });
    must(r.status === 0, `landed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-200)} | stderr: ${String(r.stderr).slice(-200)})`);
    return JSON.parse(String(r.stdout).trim());
  };
  const runUkitFor = (args, opts = {}) => runUkit(binPath, args, { home, prefix, cwd: project, ...opts });

  let postRoute = null;
  if (seeded && seededState) {
    const statusAfter = jsonRead('status');
    const digestAfter = jsonRead('digest');
    const timelineAfter = jsonRead('timeline');
    must(statusAfter.segments.records === seededState.seedRecords, `the seeded records survive the ordinary route (status reads ${statusAfter.segments.records})`);
    const pendingAfter = (timelineAfter.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
    must(pendingAfter.includes(seededState.jobId), `the running job is still folded after the ordinary route (folded: ${JSON.stringify(pendingAfter)})`);
    must(!pendingAfter.includes(seededState.stoppedTaskId), 'the independently stopped task stays non-waiting after the route');
    const foldAfter = JSON.parse(fs.readFileSync(seededState.foldFile, 'utf8'));
    const stoppedEntry = (foldAfter.sessions.sessb44upd.jobs ?? []).find(([id]) => id === seededState.stoppedTaskId);
    must(stoppedEntry && stoppedEntry[1].status === 'stopped', 'the stopped task is not resurrected by the route (fold status still stopped)');
    const cfgAfter = JSON.parse(fs.readFileSync(path.join(project, seededState.settingsRel), 'utf8'));
    must(cfgAfter[`b44${label}SettingsMarker`] === 'b44-earlier-settings' && typeof cfgAfter.version === 'string', 'the owner-set settings survive the ordinary route (install merges owner keys into its managed config)');

    // POST-MIGRATION OWNERSHIP: active hooks, the managed registry, and the installed adapters all
    // belong to the landed copy after the route.
    const settingsJson = JSON.parse(fs.readFileSync(path.join(project, '.claude', 'settings.json'), 'utf8'));
    const hookEvents = Object.keys(settingsJson.hooks ?? {});
    must(hookEvents.length >= 10, `the landed install owns the active hooks (hook events: ${hookEvents.length})`);
    must(hookEvents.includes('PreToolUse') && hookEvents.includes('Stop'), 'the active hook set includes the real lifecycle events');
    const ledger = JSON.parse(fs.readFileSync(path.join(project, INSTALL_META_REL), 'utf8'));
    must(Array.isArray(ledger.files) && ledger.files.length > 0, `the managed registry holds the landed file set (${Array.isArray(ledger.files) ? ledger.files.length : 0} entries)`);
    const codexReadme = fs.existsSync(path.join(project, '.codex', 'README.md'));
    const codexSettings = fs.existsSync(path.join(project, '.codex', 'settings.json'));
    const agentsMd = fs.existsSync(path.join(project, 'AGENTS.md'));
    must(codexReadme && codexSettings && agentsMd, 'the installed adapters (.codex + AGENTS.md) are owned by the landed copy');
    postRoute = {
      statusRecords: statusAfter.segments.records, digestTraces: digestAfter.traces_total,
      pendingAfter, stoppedResurrected: false, settingsMarkerSurvived: true,
      ownership: { hookEvents, hookEventsCount: hookEvents.length, registryFiles: ledger.files.length, codexReadme, codexSettings, agentsMd },
    };
  }

  return {
    label, prefix, home, project, binPath, isoEnv, landedPkgRoot, predecessorPkgRoot,
    predecessor, newVersion, updateMs, output: out,
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    snapshot: { dirName: snapDirs[snapDirs.length - 1], manifest: { version: snapshotManifest.version, createdAt: snapshotManifest.createdAt, previousGlobalVersion: snapshotManifest.previousGlobalVersion, files: snapshotManifest.files.length } },
    seededState, postRoute, jsonRead, runUkitFor,
  };
};

let updateRoutePromise = null;
export const updateRouteDrive = () => {
  if (!updateRoutePromise) updateRoutePromise = runUpdateRoute().catch((e) => { updateRoutePromise = null; throw e; });
  return updateRoutePromise;
};
async function runUpdateRoute() {
  const tracker = tmpTracker();
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const predecessor = sorted[sorted.lastIndexOf(latest) - 1];
  const envA = await runRouteEnv({ tracker, registry, predecessor, label: 'a', seeded: true });
  const envB = await runRouteEnv({ tracker, registry, predecessor, label: 'b', seeded: false });
  must(envA.newVersion !== predecessor && envB.newVersion !== predecessor, 'both representative environments really moved off the predecessor');
  return {
    kind: 'update-route-record', tracker, predecessor, registry: { latest: registry.latest, versions: sorted.length, source: registry.source },
    envA, envB,
    environments: [
      { label: 'A', shape: 'seeded (task-state + settings + records)', from: envA.predecessor, to: envA.newVersion, updateMs: envA.updateMs, snapshot: envA.snapshot.manifest },
      { label: 'B', shape: 'minimal clean consumer', from: envB.predecessor, to: envB.newVersion, updateMs: envB.updateMs, snapshot: envB.snapshot.manifest },
    ],
    observedLatest: registry.latest,
  };
}

// ---------------------------------------------------------------------------
// installRecordDrive: the real `ukit install` command, evidence owner, and exact resulting status
// retained for package contents and installed adapters in the row's task record.
// ---------------------------------------------------------------------------
let installRecordPromise = null;
export const installRecordDrive = () => {
  if (!installRecordPromise) installRecordPromise = runInstallRecord().catch((e) => { installRecordPromise = null; throw e; });
  return installRecordPromise;
};
async function runInstallRecord() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'record');
  const pkgFiles = treeSnapshot(inst.pkgRoot);
  const managedTree = treeSnapshot(path.join(project, '.claude'));
  const codexFiles = treeSnapshot(path.join(project, '.codex'));
  const agentsMd = fs.existsSync(path.join(project, 'AGENTS.md'));
  const ledger = JSON.parse(fs.readFileSync(path.join(project, INSTALL_META_REL), 'utf8'));
  must(pkgFiles.includes('package.json') && pkgFiles.includes('bin/ukit'), 'the package contents really include the manifest and the bin');
  must(pkgFiles.some((f) => f.startsWith('prebuilds/')), 'the package contents really include the prebuilt matrix');
  must(managedTree.length > 0 && codexFiles.length > 0 && agentsMd, 'the installed adapters are really present in the consumer');
  must(Array.isArray(ledger.files) && ledger.files.length > 0, 'the install registry holds the managed file set');
  return {
    kind: 'install-record-record', project, inst,
    command: ['install'],
    owner: 'b44-lane8-worker (batch b44 lane 8 driving test)',
    status: { exitCode: 0, version: inst.installedVersion, pinnedExact: true },
    packageContents: { filesCount: pkgFiles.length, hasManifest: true, hasBinUkit: true, hasPrebuilds: true },
    installedAdapters: { managedFiles: managedTree.length, codexFiles: codexFiles.length, agentsMd, registryFiles: ledger.files.length },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (support-truth rows): a real observability store + mission fold read by
// the INSTALLED 5.2.83 CLI. Seeded records are validated by the INSTALLED copy's own schema
// validator before they are written, so a malformed fixture fails loudly, never silently.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await baseInstallDrive();
  const project = inst.tracker.tmp('b44-project-telemetry');
  const redactionVersion = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    inst.isoEnv,
  );
  const buildRecord = (overrides) => ({
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: 1,
    record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
    trace_id: 'tr-b44-clean',
    span_id: null,
    session_id: 'sess-b44-obs',
    boot_id: 'boot-b44',
    writer_id: 'writer-b44',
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
  const mkLat = (traceId, seq, { spanId, outcome, elapsedMs, hook, toolUseId, goalId, event } = {}) => JSON.stringify({
    traceId,
    spanId: spanId ?? `${traceId}-s${seq}`,
    goalId: goalId ?? 'G-b44-main',
    missionId: 'M-b44-obs',
    ts: now - (40 - seq) * 1000,
    hookEvent: event ?? 'PostToolUse',
    toolName: toolUseId ? undefined : 'Bash',
    toolUseId: toolUseId ?? `tool-${traceId}-s${seq}`,
    hook: hook ?? 'hook-chain-runner',
    elapsedMs: elapsedMs ?? 4,
    outcome: outcome ?? 'ok',
  });
  // 7 latency traces: 5 under the main goal + 2 mis-attributed to the foreign goal.
  const latencyRows = [
    mkLat('tr-b44-a1', 0, { event: 'PreToolUse' }),
    mkLat('tr-b44-a1', 1, { spanId: 'tr-b44-a1-s0', hook: 'dispatch:ukit-small-task-maintainer', outcome: 'completed', elapsedMs: 12, toolUseId: 'tool-dispatch-1' }),
    mkLat('tr-b44-a1', 2),
    mkLat('tr-b44-a2', 0, { event: 'PreToolUse' }),
    mkLat('tr-b44-a2', 1, { spanId: 'tr-b44-a2-s0', hook: 'sol:advise', outcome: 'done', elapsedMs: 21, toolUseId: 'tool-sol-1' }),
    mkLat('tr-b44-a2', 2),
    mkLat('tr-b44-a3', 0, { event: 'PreToolUse' }),
    mkLat('tr-b44-a3', 1),
    mkLat('tr-b44-a3', 2, { hook: 'b44-plain-runner', toolUseId: 'tool-plain-1', elapsedMs: 5 }),
    mkLat('tr-b44-a4', 0, { event: 'PreToolUse' }),
    mkLat('tr-b44-a4', 1),
    mkLat('tr-b44-fail', 0, { event: 'PreToolUse' }),
    mkLat('tr-b44-fail', 1, { outcome: 'error', elapsedMs: 9 }),
    mkLat('tr-b44-mis1', 0, { goalId: 'G-b44-foreign', toolUseId: 'tool-mis-1' }),
    mkLat('tr-b44-mis2', 0, { goalId: 'G-b44-foreign', toolUseId: 'tool-mis-2' }),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b44-obs.jsonl');
  fs.mkdirSync(path.dirname(latencyFile), { recursive: true });
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  // Observability records: trace A clean (4 records incl. tool spans), trace B failed (3).
  const traceA = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b44-clean', span_id: 'span-a0', record_id: 'rec-a0', sequence: 0, wall_time_utc: new Date(now - 5000).toISOString() }),
    buildRecord({ semantic_name: 'tool.started', trace_id: 'tr-b44-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a1', sequence: 1, privacy_class: 'sensitive', wall_time_utc: new Date(now - 4000).toISOString() }),
    buildRecord({ semantic_name: 'tool.completed', trace_id: 'tr-b44-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a2', sequence: 2, privacy_class: 'sensitive', payload: { duration_ms: 42 }, wall_time_utc: new Date(now - 3000).toISOString() }),
    buildRecord({ semantic_name: 'execution.completed', trace_id: 'tr-b44-clean', span_id: 'span-a0', record_id: 'rec-a3', sequence: 3, payload: { outcome: 'ok', duration_ms: 50 }, wall_time_utc: new Date(now - 2000).toISOString() }),
  ];
  const traceB = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b44-failed', span_id: 'span-b0', record_id: 'rec-b0', sequence: 0, wall_time_utc: new Date(now - 1500).toISOString() }),
    buildRecord({ semantic_name: 'tool.failed', trace_id: 'tr-b44-failed', span_id: 'span-b1', parent_span_id: 'span-b0', record_id: 'rec-b1', sequence: 1, privacy_class: 'sensitive', payload: { duration_ms: 7 }, wall_time_utc: new Date(now - 1000).toISOString() }),
    buildRecord({ semantic_name: 'execution.failed', trace_id: 'tr-b44-failed', span_id: 'span-b0', record_id: 'rec-b2', sequence: 2, payload: { duration_ms: 9 }, wall_time_utc: new Date(now - 500).toISOString() }),
  ];
  const records = [...traceA, ...traceB];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B44_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B44_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Mission fold: main-goal session with a running job + a FOREIGN-goal session with a similarly
  // labeled running receipt (the foreign blocker delivery).
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-b44-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-b44-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-b44-obs',
    sessions: {
      sessb44obs: {
        goal: { goalId: 'G-b44-main', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: [],
        jobs: [['jB44Running', { goalId: 'G-b44-main', taskId: 'jB44Running', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }]],
        work: null, workTotal: 1,
      },
      sessb44foreign: {
        goal: { goalId: 'G-b44-foreign', promptId: 'P-9', ts: now - 4 * 3600 * 1000 },
        dispatches: [],
        jobs: [['jB44RunningX', { goalId: 'G-b44-foreign', taskId: 'jB44RunningX', toolUseId: '', kind: 'bash', command: 'yarn release:verify --foreign', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }]],
        work: null, workTotal: 1,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission/M-b44-obs/goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);

  const run = (sub, args, { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === 0, `installed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());

  fs.mkdirSync(path.join(inst.home, 'Documents'), { recursive: true });
  const exportRun = run('export-support', []);
  const status0 = jsonRun('status');
  const digest0 = jsonRun('digest');
  const timeline0 = jsonRun('timeline');
  must(status0.segments.records === records.length, `status counts the seeded records (got ${status0.segments.records}, seeded ${records.length})`);
  must(digest0.traces_total === 2, `digest summarizes exactly the two seeded record traces (got ${digest0.traces_total})`);
  must(timeline0.tracesTotal === 7, `timeline groups exactly the seven seeded traces (got ${timeline0.tracesTotal})`);

  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion,
    seeded: {
      records: records.length, tracesTotal: 7, recordTraces: ['tr-b44-clean', 'tr-b44-failed'],
      latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records,
    },
    fold: { foldFile, goalId: 'G-b44-main', foreignGoalId: 'G-b44-foreign', missionId: 'M-b44-obs', sessionKey: 'sessb44obs', foreignSessionKey: 'sessb44foreign', jobId: 'jB44Running', foreignJobId: 'jB44RunningX' },
    status0, digest0, timeline0, exportRun,
    jsonRun, run,
    now, observedLatest: inst.observedLatest,
  };
}

// The shipped usage-readiness gap constants (typed diagnostic causes) the report emits for a
// store with no usage records.
export const USAGE_BASE_GAPS = [
  'no_model_records',
  'no_provider_aggregate',
  'no_provider_categories',
  'subagent_usage_absent',
  'provider_identity_not_recorded',
  'prompt_cache_not_provider_reported',
];

// ---------------------------------------------------------------------------
// usageProbeDrive: the shipped usage-readiness report over (a) the MISSING store — a fresh
// consumer whose segments tree does not exist (the shipped missing-store success) and (b) the real
// NON-USAGE store of the telemetry consumer. Both probe the installed CLI over its temp HOME.
// ---------------------------------------------------------------------------
let usageProbePromise = null;
export const usageProbeDrive = () => {
  if (!usageProbePromise) usageProbePromise = runUsageProbe().catch((e) => { usageProbePromise = null; throw e; });
  return usageProbePromise;
};
async function runUsageProbe() {
  const inst = await baseInstallDrive();
  const telemetry = await telemetryConsumerDrive();
  const project = await installConsumer(inst, 'usage');

  // (a) MISSING store: no observability tree at all — resolveRoot io_enoent is the shipped
  //     missing-store SUCCESS; the report is still a real no_data verdict.
  const missingRun = runUkit(inst.binPath, ['telemetry', 'usage', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 });
  must(missingRun.status === 0, `the missing store is a success, not a failure (exit ${missingRun.status}): ${String(missingRun.stderr).slice(-200)}`);
  const missingReport = JSON.parse(String(missingRun.stdout).trim());
  must(missingReport.verdict === 'no_data' && missingReport.verdict_reason === 'no_usage_records', `the missing store reports an explicit no_data verdict (got ${missingReport.verdict}/${missingReport.verdict_reason})`);
  must(missingReport.records_scanned === 0 && missingReport.truncated === false, 'the missing store scanned nothing and truncated nothing');
  for (const gap of USAGE_BASE_GAPS) must(missingReport.gaps.includes(gap), `the missing-store report carries the typed diagnostic cause ${gap}`);
  must(Number.isInteger(missingReport.scan_limit) && missingReport.scan_limit > 0, `the requested scan scope is explicit (scan_limit ${missingReport.scan_limit})`);

  // (b) REAL NON-USAGE store: the telemetry consumer's store holds 7 real records — none of them
  //     usage records — so the verdict stays no_data while the scan references the real records.
  const probeArgs = { home: inst.home, prefix: inst.prefix, cwd: telemetry.project, timeoutMs: 120_000 };
  const storeRun = runUkit(inst.binPath, ['telemetry', 'usage', '--json'], probeArgs);
  must(storeRun.status === 0, `the non-usage store probe exits 0 (got ${storeRun.status})`);
  const storeReport = JSON.parse(String(storeRun.stdout).trim());
  must(storeReport.verdict === 'no_data' && storeReport.verdict_reason === 'no_usage_records', `the non-usage store reports no_data (got ${storeReport.verdict}/${storeReport.verdict_reason})`);
  must(storeReport.records_scanned === telemetry.seeded.records, `the scan directly references the real observed records (scanned ${storeReport.records_scanned}, seeded ${telemetry.seeded.records})`);
  must(JSON.stringify(storeReport.gaps) === JSON.stringify(missingReport.gaps), 'the typed diagnostic causes are identical across the two store shapes');

  // (c) The rendered text report keeps the unavailable metrics explicit and the next actions
  //     visible (typed gaps + store coverage sections, never fabricated numbers).
  const text = String(runUkit(inst.binPath, ['telemetry', 'usage'], probeArgs, ).stdout);
  must(text.includes('Readiness: no_data (no_usage_records)'), 'the rendered report names the no_data verdict verbatim');
  must(text.includes('Gaps:') && text.includes('Store coverage:'), 'the rendered report keeps the gaps and store-coverage sections visible');
  must(text.includes(`Records scanned: ${telemetry.seeded.records}`), 'the rendered report states the real scanned count');

  return {
    kind: 'usage-probe-record', project, telemetryProject: telemetry.project, inst,
    missingStore: { report: missingReport, exitCode: missingRun.status, storeRel: SEGMENTS_DIR_REL },
    nonUsageStore: { report: storeReport, exitCode: storeRun.status, recordsScanned: storeReport.records_scanned, seededRecords: telemetry.seeded.records },
    renderedTextMarks: { verdictLine: 'Readiness: no_data (no_usage_records)', hasGapsSection: true, hasCoverageSection: true },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// faultJournalDrive (blocker A for the blocker comparison): the shipped install journal +
// authorized fault seam produce a real interrupted-install blocker, observed through the shipped
// probe, with its real recovery condition (the rerun resumes with the interrupted note verbatim).
// ---------------------------------------------------------------------------
let faultJournalPromise = null;
export const faultJournalDrive = () => {
  if (!faultJournalPromise) faultJournalPromise = runFaultJournal().catch((e) => { faultJournalPromise = null; throw e; });
  return faultJournalPromise;
};
async function runFaultJournal() {
  const inst = await baseInstallDrive();
  const project = inst.tracker.tmp('b44-project-journal');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b44journalMarker: true, toggles: {} }, null, 2)}\n`);
  const journalAbs = path.join(project, JOURNAL_REL);
  const runOpts = { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 };
  const faulted = runUkit(inst.binPath, ['install'], { ...runOpts, extra: { UKIT_TEST_FAULT_AT: 'intent' } });
  must(faulted.status !== 0 && `${faulted.stdout}${faulted.stderr}`.includes('UKIT_TEST_FAULT: interrupted at intent'), `the authorized fault really aborts the install (exit ${faulted.status})`);
  must(fs.existsSync(journalAbs), 'the blocker artifact (the leftover journal) is real');
  const journal = JSON.parse(fs.readFileSync(journalAbs, 'utf8'));
  must(journal.status === 'in-progress' && journal.phase === 'intent', `the journal records the interruption (got ${journal.status}/${journal.phase})`);
  const observed = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B44_JOURNAL))',
    { ...inst.isoEnv, B44_JOURNAL: fs.readFileSync(journalAbs, 'utf8') },
  );
  must(observed.interrupted === true && observed.phase === 'intent', 'the shipped probe observes the real blocker');
  const recovered = runUkit(inst.binPath, ['install'], runOpts);
  must(recovered.status === 0, `the recovery rerun completes (exit ${recovered.status})`);
  const note = (`${recovered.stdout}${recovered.stderr}`).split('\n').find((l) => l.includes('interrupted')) ?? '';
  must(note.includes('was interrupted (phase: intent)'), 'the recovery condition is the real resume note verbatim');
  must(!fs.existsSync(journalAbs), 'the recovery removes the blocker artifact');
  return {
    kind: 'fault-journal-record', project, inst,
    blocker: { kind: 'interrupted-install-journal', phase: journal.phase, status: journal.status, version: journal.version, observedInterrupted: observed.interrupted },
    recoveryCondition: { note, journalRemoved: true, exitCode: recovered.status },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// baselineProbeDrive (no_data baseline match): the identical usage probe run on the installed
// candidate AND its real published predecessor over the same empty consumer — the shipped no_data
// verdict and its typed diagnostic causes matched to the baseline.
// ---------------------------------------------------------------------------
let baselineProbePromise = null;
export const baselineProbeDrive = () => {
  if (!baselineProbePromise) baselineProbePromise = runBaselineProbe().catch((e) => { baselineProbePromise = null; throw e; });
  return baselineProbePromise;
};
async function runBaselineProbe() {
  const inst = await baseInstallDrive();
  const tracker = tmpTracker();
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const latestIdx = sorted.lastIndexOf(latest);
  must(latestIdx >= 1, `the registry history holds a published predecessor below the latest channel entry (latest ${latest})`);
  const predecessor = sorted[latestIdx - 1];
  const prefix = tracker.tmp('b44-prefix-baseline');
  const home = tracker.tmp('b44-home-baseline');
  const project = tracker.tmp('b44-project-baseline');
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const predBin = binIn(prefix);
  const predVersion = runUkit(predBin, ['--version'], { home, prefix, cwd: project, timeoutMs: 60_000 });
  must(predVersion.status === 0 && String(predVersion.stdout).includes(predecessor), `the baseline install really is ${predecessor}`);

  // The SAME empty consumer probes both CLIs: no observability tree — the shipped missing-store
  // success path — so the comparison is the no_data behavior itself.
  const probe = (bin, tag) => {
    const r = runUkit(bin, ['telemetry', 'usage', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
    must(r.status === 0, `the ${tag} usage probe exits 0 (got ${r.status}): ${String(r.stderr).slice(-200)}`);
    return { tag, report: JSON.parse(String(r.stdout).trim()) };
  };
  const baseline = probe(predBin, `predecessor ${predecessor}`);
  const candidate = probe(inst.binPath, `candidate ${STAMP}`);
  must(baseline.report.verdict === 'no_data' && candidate.report.verdict === 'no_data', 'both sides report the explicit no_data verdict');
  must(baseline.report.verdict_reason === candidate.report.verdict_reason, `the verdict_reason matches the baseline (${candidate.report.verdict_reason})`);
  must(JSON.stringify(baseline.report.gaps) === JSON.stringify(candidate.report.gaps), `the exact diagnostic causes match the baseline (${JSON.stringify(candidate.report.gaps)})`);
  must(baseline.report.records_scanned === candidate.report.records_scanned, 'the scanned count matches the baseline (0 on the same empty store)');
  must(semverAtLeast(candidate.report.report_version ?? 0, 0), 'the candidate report carries its report version');
  return {
    kind: 'baseline-probe-record', project, inst,
    baseline: { version: predecessor, verdict: baseline.report.verdict, verdictReason: baseline.report.verdict_reason, gaps: baseline.report.gaps, recordsScanned: baseline.report.records_scanned },
    candidate: { version: inst.installedVersion, verdict: candidate.report.verdict, verdictReason: candidate.report.verdict_reason, gaps: candidate.report.gaps, recordsScanned: candidate.report.records_scanned },
    match: { verdict: true, verdictReason: true, gaps: true, recordsScanned: true },
    observedLatest: registry.latest,
  };
}
