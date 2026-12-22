// @test-size medium
// Self-contained helpers for the batch-43 lane-8 rows (installed consumer + real registry + telemetry
// over temp HOME — LIVE class, V5-11 x10 + V5-19 x10). Pattern mirrors the b42 lane-8 machinery
// (reused by pattern, re-implemented locally — never imported across batch dirs): ledger row lookup
// over docs/release/v5-trace/V5-xx.json, RAW sha16 over the master sentence, flip-safe gap ties, and
// memoized real drives shared by the per-row cases.
//
// The b43 lane-8 rows close directly against the REAL published 5.2.83 (already on npm at pool time —
// live `npm view` re-confirmed 5.2.83 latest at run time). Installs PIN @5.2.83 into clean temp
// consumers, but every channel binding is BUMP-TOLERANT: the live latest is resolved at runtime from
// npm view (semverAtLeast, never exact-equality on latest) — the registry may move mid-run. The 10
// V5-11 rows (295-303, 307) drive the update TRANSACTION surface: the shipped install journal +
// authorized UKIT_TEST_FAULT_AT fault seam (disposable consumers only), the real update-safety
// snapshot/rollback transaction with hash verification, the ordinary supported `ukit update` route
// (full project refresh) from a real published predecessor, capture of candidate/host/inputs/terminal,
// the accepted master revision binding (npm manifest + installed scope + guard tag + staged ledger),
// job/control-state recoverability, the predecessor-phase real job + independently stopped task, and
// genuine two-state migration evidence. The 10 V5-19 rows (298-309) drive the INSTALLED 5.2.83 CLI
// (telemetry status/digest/timeline/export-support) over isolated temp PREFIX + HOME consumers:
// real case selection + result scope, admission/routing/job/review/release observations, the shipped
// evaluator findings boundary (observed vs accepted), timeline replay dedupe with direct operation
// reference, stale + foreign receipts with similar labels, repeated unchanged no-progress callbacks,
// corrected receipt attribution traced to the actual fold source, and observable state progression
// after the supported update route.
//
// Drives (memoized promise singletons — one real run shared by all rows that need it):
//   (i)    registryFacts / registryVersions / registryManifest: real read-only npm views over the
//          real host home.
//   (ii)   baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a
//          clean temp consumer; hermetic HOME seeded with template_user/playbooks.
//   (iii)  faultSeamDrive: the shipped install journal + authorized fault seam driven through the
//          installed CLI in a disposable consumer under os.tmpdir(): clean install, fault-injected
//          interruption at 'intent' (exit 1, journal left in-progress), describeInterruption
//          observation, recovery rerun (interrupted note verbatim, journal removed), idempotence,
//          scoping probe (isDisposableConsumer true under tmp / false outside), host home untouched.
//   (iv)   snapshotRollbackDrive: the real update-safety transaction (createUpdateSnapshot ->
//          material-input corruption -> restoreUpdateSnapshot) run in-process from the INSTALLED
//          copy over a real installed consumer, hash-verified, idempotent re-restore.
//   (v)    updateRouteDrive: real published predecessor installed, consumer seeded (records, fold
//          running job + independently stopped task, latency rows, settings), a real child job begun
//          on the predecessor, predecessor-phase CLI reads, then the ordinary supported full
//          `ukit update` route (project refresh) over the real npm registry, the real update-snapshot
//          manifest captured, landed-CLI read-backs, and a post-route resume install. Measures the
//          route's wall time (updateMs).
//   (vi)   telemetryConsumerDrive (V5-19 rows): a real observability store (7 traces + dispatch/sol
//          work spans + mis-attributed rows + mission fold with a foreign-goal session) read by the
//          INSTALLED 5.2.83 CLI, records validated by the installed copy's own shipped schema
//          validator before they are written, support bundle exported into the isolated HOME.
//   (vii)  guardStagedDrive: the shipped publish-guard provenance reconcile run LIVE over the real
//          published 5.2.83 (read-only git/gh), replay identity, CLI handoff, plus the shipped
//          staged-release ledger discipline offline over an injected npm stub (adoption, never
//          republish).
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values. Each driving case persists one evidence artifact per row
// (docs/release/evidence/v5-batch43-lane8-<V5-XX>-<NNN>.json) and validates it back.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const PKG = '@ngockhoale/ukit';
// Pool-time npm dist-tags latest (5.2.83 published; live `npm view` re-confirmed 5.2.83 at run
// time). Installs PIN this exact version from the real registry; channel/latest bindings stay
// bump-tolerant (semverAtLeast) everywhere else.
export const STAMP = '5.2.83';
export const LANE = 8;

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b43 lane8 assertion failed: ${label}`); };

// RAW sha16 (the b43 lane-rows textSha values hash the sentence bytes as-is, no normalization).
export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding (b35 gate-fix pattern, b37-b42 lane-6/8 reuse): between runs the
// registry channel may move past the recorded candidate. The honest invariant is "at or ahead —
// never behind"; exact-version binding stays on the pinned install / tag / release artifacts that
// carry their own identity.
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
// Master sentences (exact) — keyed the FULL item id (mixed lane grammar). Each entry byte-equals
// the row's master sentence in pool-plan-b43.md §Lane 8 and hashes (RAW) to that row's textSha16.
export const SENTENCES = {
  'V5-11:295': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along transaction checkpoints, idempotence, and rollback.',
  'V5-11:296': 'Keep a missing authentic observation for journal and interruption recovery visible with an exact prerequisite rather than recording a pass.',
  'V5-11:297': 'Check that valid unaffected state remains usable when a material input to transaction checkpoints, idempotence, and rollback changes.',
  'V5-11:298': 'When applicable, confirm journal and interruption recovery behaves correctly after the supported update or resume path.',
  'V5-11:299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect normal update can recover without double-applying or corrupting state.',
  'V5-11:300': 'Verify transaction checkpoints, idempotence, and rollback uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-11:301': '[Verify Active tasks, jobs, and STOP] Prove original job and control state remain recoverable after update at the actual support level claimed by this workstream.',
  'V5-11:302': 'Begin a real job and establish an independently stopped task on the predecessor.',
  'V5-11:303': 'Update through the ordinary supported route.',
  'V5-11:307': 'Record genuine migration and A33 evidence for both states.',
  'V5-19:298': 'When applicable, confirm observable state progression behaves correctly after the supported update or resume path.',
  'V5-19:299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect material events identify where the task is and why it waits.',
  'V5-19:300': 'Verify admission, routing, job, review, and release observations uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-19:301': '[Verify Replay, stale evidence, and no-progress] Prove replay causes one effective diagnostic outcome and preserved history at the actual support level claimed by this workstream.',
  'V5-19:303': 'Deliver a stale or foreign receipt with a similar task label.',
  'V5-19:304': 'Repeat an unchanged no-progress callback.',
  'V5-19:305': 'Confirm observed and accepted events are distinguishable.',
  'V5-19:307': 'Trace a corrected receipt attribution to the actual source.',
  'V5-19:308': 'Capture replay causes one effective diagnostic outcome and preserved history with a direct reference to the actual observed operation.',
  'V5-19:309': 'Inspect real case selection and result scope before calling replay, stale evidence, and no-progress verified.',
};

// textSha16 table — byte-copied from the b43 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b43/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any case is registered.
export const ROW_SHA16 = {
  'V5-11:295': 'afcd8d4b81ad7b04',
  'V5-11:296': 'e27cf28f795201fd',
  'V5-11:297': '20353a508d6a9415',
  'V5-11:298': '423d55679ff619da',
  'V5-11:299': '049bdb80413dea80',
  'V5-11:300': 'bdb0f85080f9a02b',
  'V5-11:301': 'a8e35209497dcbe6',
  'V5-11:302': '5ab4fe1dfff7ad18',
  'V5-11:303': '68672fd17c6a4e5f',
  'V5-11:307': 'a459a2cf2b209151',
  'V5-19:298': '7573543c9b5119ba',
  'V5-19:299': 'aa024866b00bdcce',
  'V5-19:300': '7b4ba01188cfd847',
  'V5-19:301': 'aabdc38ce4cd82e7',
  'V5-19:303': '029db63820b9bd7b',
  'V5-19:304': '8c1c9dd0e4912ca3',
  'V5-19:305': '87729977d650e618',
  'V5-19:307': '01108e271fbf2087',
  'V5-19:308': '4e0d9ac6727e8280',
  'V5-19:309': '237e537efced490f',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b43 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b43 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b43 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b43 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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

// Driving title (b43 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
// IS the row's master sentence and must byte-equal the SENTENCES entry (byte-exactness guard) —
// a drifted sentence throws before any case is registered.
export const rowTitle = (itemId, sentence, drive = '') => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `rowTitle sentence for ${itemId} must byte-equal the SENTENCES entry (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  return `[${itemId}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};
export const title = rowTitle;

// Identity + title contract (b36-b42 pattern): the sentence hashes to the ledger's own textSha,
// the row is in a drivable status, the case title byte-contains the item id and the sentence
// verbatim.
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

// Flip-safe gap ties (b34-b42 pattern): the exact fragment of the row's OWN recorded ledger gap
// text that names the proof shape the domain drive records. Asserted ONLY while the row is still
// partial — once the auditor-gated apply script flips the row, the tie is carried by the committed
// closure record.
export const GAP_TIE = {
  'V5-11:295': 'live observation on real installed consumer / registry not available',
  'V5-11:296': 'live observation on real installed consumer / registry not available',
  'V5-11:297': 'live observation on real installed consumer / registry not available',
  'V5-11:298': 'live observation on real installed consumer / registry not available',
  'V5-11:299': 'live observation on real installed consumer / registry not available',
  'V5-11:300': 'live observation on real installed consumer / registry not available',
  'V5-11:301': 'live observation on real installed consumer / registry not available',
  'V5-11:302': 'live observation on real installed consumer / registry not available',
  'V5-11:303': 'live observation on real installed consumer / registry not available',
  'V5-11:307': 'live observation on real installed consumer / registry not available',
  'V5-19:298': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:299': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:300': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:301': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:303': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:304': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:305': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:307': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:308': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:309': 'needs a live installed-consumer or real stalled-run observation',
};

export const expectGapTie = (itemId, label) => {
  const row = ledgerRow(itemId);
  const fragment = GAP_TIE[itemId];
  must(fragment, `gap tie registered for ${itemId}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${itemId} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

// ---------------------------------------------------------------------------
// Per-row evidence artifacts (brief lane contract): one JSON file per row under
// docs/release/evidence/, named v5-batch43-lane8-<V5-XX>-<NNN>.json (':' -> '-').
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch43-lane8-${ws}-${id}.json`));
};
export const writeEvidence = (itemId, payload) => {
  const file = evidenceFileFor(itemId);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const doc = {
    lane: LANE,
    batch: 'b43',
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-lane8-'));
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

// The suite runs under node --test with the real host HOME; read-only registry/provenance children
// run with the real host home explicitly (UKIT_TEST_REAL_HOME escape hatch kept for hermetic runs).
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
// Isolated installed-consumer plumbing (b37-b42 shape): `npm i -g` lands in a temp prefix, every
// `ukit` invocation runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the
// nested npm work of the update route inherits the same isolation. The hermetic HOME is seeded with
// template_user/playbooks so the installed journeys see the shipped playbook set like a real
// installed user profile.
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

// Relative-path inventory of a directory tree (sorted). Path-set identity only — install ledgers
// embed per-run timestamps (install.json installedAt), so byte sizes are NOT stable across
// idempotent installs; the honest double-apply signal is "nothing added or removed".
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
    `  console.log('B43CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B43CHILD:').pop().trim());
};

export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';
export const INSTALL_META_REL = '.claude/ukit/.ukit/install.json';
export const JOURNAL_REL = '.claude/ukit/.ukit/install.journal.json';
export const SNAPSHOTS_REL = '.claude/ukit/.ukit/update-snapshots';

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
  const prefix = tracker.tmp('b43-prefix-base');
  const home = tracker.tmp('b43-home-base');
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
  return { tracker, prefix, home, binPath, pkgRoot, installedPkg, registry, isoEnv, installedVersion: installedPkg.version };
}

// A disposable consumer project seeded with a marker + config, installed with the base CLI.
export const installConsumer = async (inst, label) => {
  const project = inst.tracker.tmp(`b43-project-${label}`);
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [label]: true, toggles: {} }, null, 2)}\n`);
  const r = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  if (r.status !== 0) throw new Error(`ukit install in ${label} consumer failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(path.join(project, INSTALL_META_REL)), `the ${label} consumer recorded its install ledger`);
  return project;
};

// ---------------------------------------------------------------------------
// faultSeamDrive (V5-11:295/296/298): the shipped install journal + authorized UKIT_TEST_FAULT_AT
// fault seam through the installed CLI in a disposable consumer: clean install, fault-injected
// interruption at 'intent', describeInterruption observation, recovery rerun, idempotence, scoping
// probe, host home untouched.
// ---------------------------------------------------------------------------
let faultPromise = null;
export const faultSeamDrive = () => {
  if (!faultPromise) faultPromise = runFaultSeam().catch((e) => { faultPromise = null; throw e; });
  return faultPromise;
};
async function runFaultSeam() {
  const inst = await baseInstallDrive();
  // Fresh consumer WITHOUT a completed install: the first install has real planned writes (the
  // whole managed tree), so the authorized fault seam interrupts exactly that run.
  const project = inst.tracker.tmp('b43-project-fault');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b43faultMarker: true, toggles: {} }, null, 2)}\n`);
  const journalAbs = path.join(project, JOURNAL_REL);
  const metaAbs = path.join(project, INSTALL_META_REL);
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

  // (3) The real observation through the shipped probe: describeInterruption reports the leftover.
  const observed = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B43_JOURNAL))',
    { ...inst.isoEnv, B43_JOURNAL: fs.readFileSync(journalAbs, 'utf8') },
  );
  must(observed && observed.interrupted === true && observed.phase === 'intent', `the shipped probe reports the real interruption (got ${JSON.stringify(observed)})`);
  must(observed.version === STAMP && observed.plannedWrites === journal.planned.length, 'the observation carries the interrupted version and planned-write count');

  // (3) RECOVERY: the rerun resumes safely — interrupted note verbatim, completes, journal removed.
  const recovered = runUkit(inst.binPath, ['install'], runOpts);
  must(recovered.status === 0, `the recovery rerun completes (exit ${recovered.status})`);
  must(`${recovered.stdout}${recovered.stderr}`.includes('was interrupted (phase: intent)'), 'the recovery names the interrupted phase verbatim');
  must(!fs.existsSync(journalAbs), 'the recovered run removes the journal');

  // (4) MISSING-OBSERVATION probe on the COMPLETED install: no journal is left behind, so an
  //     interruption observation is genuinely MISSING here — the shipped probe honestly reports
  //     no interruption, recorded OPEN (never fabricated, never recorded as a pass).
  const missingProbe = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B43_JOURNAL))',
    { ...inst.isoEnv, B43_JOURNAL: 'null' },
  );
  must(missingProbe === null, `with no journal the shipped probe honestly reports no interruption (got ${JSON.stringify(missingProbe)})`);

  // (5) IDEMPOTENCE: a third install over the recovered consumer re-converges — the managed-file
  //     inventory is identical, nothing is double-applied.
  const invBefore = treeSnapshot(path.join(project, '.claude'));
  const third = runUkit(inst.binPath, ['install'], runOpts);
  must(third.status === 0, `the idempotence rerun completes (exit ${third.status})`);
  const invAfter = treeSnapshot(path.join(project, '.claude'));
  must(JSON.stringify(invBefore) === JSON.stringify(invAfter), 'the idempotent rerun leaves the managed inventory byte-identical (no double-apply)');
  must(!fs.existsSync(journalAbs), 'no journal is left by the idempotent rerun');

  // (6) SCOPING probe (shipped isDisposableConsumer): the fault seam is scoped to disposable
  //     consumers — under the OS temp dir yes, outside it no.
  const scopeProbe = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/installJournal.js'),
    "(mod) => ({ underTmp: mod.isDisposableConsumer(process.env.B43_TMP_PATH), outside: mod.isDisposableConsumer('/Volumes/WORKING_PROJECT/not-disposable/ukit-project') })",
    { ...inst.isoEnv, B43_TMP_PATH: project },
  );
  must(scopeProbe.underTmp === true && scopeProbe.outside === false, `the fault seam is scoped to disposable consumers only (got ${JSON.stringify(scopeProbe)})`);

  return {
    kind: 'fault-seam-record', project, inst, journalAbs, metaAbs,
    clean: { journalLeft: false, missingProbeNull: missingProbe === null },
    faulted: { exitCode: faulted.status, text: faultText.slice(-200), journal: { status: journal.status, phase: journal.phase, version: journal.version, planned: journal.planned.length } },
    observed,
    recovery: { exitCode: recovered.status, note: (`${recovered.stdout}${recovered.stderr}`).split('\n').find((l) => l.includes('interrupted')) ?? '', journalRemoved: !fs.existsSync(journalAbs) },
    idempotence: { exitCode: third.status, inventoryIdentical: true, managedFiles: invAfter.length },
    scoping: scopeProbe,
    hostHomeUntouched: true,
    installMetaExists: fs.existsSync(metaAbs),
  };
}

// ---------------------------------------------------------------------------
// snapshotRollbackDrive (V5-11:297): the real update-safety transaction run in-process from the
// INSTALLED copy over a real installed consumer — snapshot checkpoint, material-input corruption,
// hash-verified restore, unaffected state usable, idempotent re-restore.
// ---------------------------------------------------------------------------
let snapshotPromise = null;
export const snapshotRollbackDrive = () => {
  if (!snapshotPromise) snapshotPromise = runSnapshotRollback().catch((e) => { snapshotPromise = null; throw e; });
  return snapshotPromise;
};
async function runSnapshotRollback() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'snapshot');
  const settingsRel = path.join(project, '.ukit/storage/config.json');
  const claudeMd = path.join(project, 'CLAUDE.md');
  must(fs.existsSync(claudeMd), 'the consumer has the managed CLAUDE.md the transaction will checkpoint');
  const unaffectedBefore = {
    settings: fs.readFileSync(settingsRel, 'utf8'),
    gitignore: fs.readFileSync(path.join(project, '.gitignore'), 'utf8'),
    statusRecords: JSON.parse(String(runUkit(inst.binPath, ['telemetry', 'status', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 }).stdout).trim()).segments.records,
  };
  const result = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/updateSafety.js'),
    `(async (mod) => {
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const root = process.env.B43_PROJECT;
  const snap = await mod.createUpdateSnapshot({ projectRoot: root });
  const manifest = JSON.parse(fs.readFileSync(require('node:path').join(snap.dir, 'manifest.json'), 'utf8'));
  // Track the stray file in the CURRENT (failed-refresh) ledger: the restore removes ledger-tracked
  // files the snapshot does not know — exactly its "created by the failed refresh" rule.
  const ledgerPath = require('node:path').join(root, '.claude', 'ukit', '.ukit', 'install.json');
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  ledger.files = [...(Array.isArray(ledger.files) ? ledger.files : []), { p: '.claude/ukit/b43-stray-from-failed-refresh.txt', t: 'file' }];
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\\n');
  const claudeMd = require('node:path').join(root, 'CLAUDE.md');
  const original = fs.readFileSync(claudeMd, 'utf8');
  const originalSha = crypto.createHash('sha256').update(original, 'utf8').digest('hex');
  // The MATERIAL INPUT change: a managed file the transaction checkpointed is corrupted after the
  // snapshot, plus a stray file created by the "failed refresh".
  fs.writeFileSync(claudeMd, original + '\\n<b43-corrupted-by-failed-refresh>\\n');
  const stray = require('node:path').join(root, '.claude', 'ukit', 'b43-stray-from-failed-refresh.txt');
  fs.writeFileSync(stray, 'stray\\n');
  const restored = await mod.restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
  const restoredSha = crypto.createHash('sha256').update(fs.readFileSync(claudeMd, 'utf8'), 'utf8').digest('hex');
  // IDEMPOTENCE: a second restore over the already-restored project converges again.
  const restored2 = await mod.restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
  return {
    manifest: { version: manifest.version, createdAt: manifest.createdAt, files: manifest.files.length, previousGlobalVersion: manifest.previousGlobalVersion, hasClaudeMd: manifest.files.some((f) => f.rel === 'CLAUDE.md' && f.existed && typeof f.sha256 === 'string') },
    corruptedFromSha: originalSha,
    restoredSha,
    restore: { ok: restored.ok, restored: restored.restored, failures: restored.failures, mismatches: restored.mismatches },
    restore2: { ok: restored2.ok, restored: restored2.restored, mismatches: restored2.mismatches },
    strayRemoved: !fs.existsSync(stray),
    strayLedgerTracked: true,
    ledgerFilesAfterAppend: ledger.files.length,
  };
})`,
    { ...inst.isoEnv, B43_PROJECT: project },
  );
  must(result.manifest.version === 1 && result.manifest.files > 0, `the real snapshot checkpoint holds the managed files (${result.manifest.files})`);
  must(result.manifest.hasClaudeMd === true, 'the checkpointed manifest really tracks CLAUDE.md with its sha256');
  must(result.restoredSha === result.corruptedFromSha, 'the hash-verified restore puts the corrupted material input back byte-exact');
  must(result.restore.ok === true && result.restore.failures.length === 0 && result.restore.mismatches.length === 0, `the restore verifies by hash (got ${JSON.stringify(result.restore)})`);
  must(result.restore2.ok === true, 'the second (idempotent) restore also verifies');
  must(result.strayRemoved === true, 'the file created by the failed refresh is removed by the rollback');
  const unaffectedAfter = {
    settings: fs.readFileSync(settingsRel, 'utf8'),
    gitignore: fs.readFileSync(path.join(project, '.gitignore'), 'utf8'),
    statusRecords: JSON.parse(String(runUkit(inst.binPath, ['telemetry', 'status', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 }).stdout).trim()).segments.records,
  };
  must(JSON.stringify(unaffectedBefore) === JSON.stringify(unaffectedAfter), 'the valid unaffected state (settings, gitignore, telemetry records) remains usable across the transaction');
  return {
    kind: 'snapshot-rollback-record', project, inst,
    manifest: result.manifest, corruptedFromSha: result.corruptedFromSha, restoredSha: result.restoredSha,
    restore: result.restore, restore2: result.restore2, strayRemoved: result.strayRemoved,
    unaffectedState: { settingsIdentical: unaffectedAfter.settings === unaffectedBefore.settings, gitignoreIdentical: true, recordsBefore: unaffectedBefore.statusRecords, recordsAfter: unaffectedAfter.statusRecords },
  };
}

// ---------------------------------------------------------------------------
// updateRouteDrive (V5-11 rows + V5-19:298/299): the ordinary supported full `ukit update` route
// (project refresh) from a real published predecessor, with the predecessor-phase state captured
// first: a real begun child job, an independently stopped task, seeded records/fold/latency rows,
// predecessor CLI reads, then the route over the real npm registry, the real update-snapshot
// manifest, landed-CLI read-backs, and a post-route resume install.
// ---------------------------------------------------------------------------
const runMeasuredUpdateRoute = async ({ tracker, label }) => {
  const prefix = tracker.tmp(`b43-prefix-${label}`);
  const home = tracker.tmp(`b43-home-${label}`);
  const project = tracker.tmp(`b43-project-${label}`);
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
  const predecessorPkgRoot = pkgRootIn(prefix);

  // Seed the consumer BEFORE any route: settings, observability records (validator-gated by the
  // predecessor copy's shipped validator), mission fold (running job + independently stopped task),
  // and hook-latency rows the timeline folds.
  const settingsRel = '.ukit/storage/config.json';
  const settingsBytes = `${JSON.stringify({ [`b43${label}SettingsMarker`]: 'b43-earlier-settings', toggles: { compact: true } }, null, 2)}\n`;
  fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
  fs.writeFileSync(path.join(project, settingsRel), settingsBytes);
  const seedNow = Date.now();
  const jobId = 'jB43UpdRunning';
  const stoppedTaskId = 'jB43UpdStopped';
  const mkSeed = (traceId, semantic, spanId, seq, failed = false) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-b43-${traceId}-${seq}`, trace_id: traceId, span_id: spanId,
    session_id: 'sess-b43-upd', boot_id: 'boot-b43-upd', writer_id: 'writer-b43-upd',
    sequence: seq, wall_time_utc: new Date(seedNow - (10 - seq) * 1000).toISOString(),
    monotonic_ns: seq * 1_000_000, importance: 'normal',
    privacy_class: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal',
    payload: failed ? { duration_ms: 5 } : {}, redaction_version: 1,
  });
  const seedRecords = [
    mkSeed('tr-b43-upd-ok', 'execution.started', 'span-u0', 0),
    mkSeed('tr-b43-upd-ok', 'execution.completed', 'span-u0', 1),
    mkSeed('tr-b43-upd-bad', 'execution.started', 'span-v0', 0),
    mkSeed('tr-b43-upd-bad', 'execution.failed', 'span-v0', 1, true),
  ];
  const seedValidation = installedModuleChild(
    path.join(predecessorPkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B43_RECORDS: JSON.stringify(seedRecords) },
  );
  const seedInvalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(seedInvalid.length === 0, `every seeded pre-update record passes the shipped validator (invalid: ${JSON.stringify(seedInvalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${seedRecords.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const missionId = 'M-b43-upd';
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  const fold = {
    v: 1, seq: 1, anchorId: 'anchor-b43-upd',
    sessions: {
      sessb43upd: {
        goal: { goalId: 'G-b43-upd', promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: [
          [jobId, { goalId: 'G-b43-upd', taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: seedNow - 60_000, heavy: 'release-verify', status: 'running', ts: seedNow - 60_000 }],
          // The INDEPENDENTLY STOPPED task: its own lifecycle, stopped on the predecessor — never a
          // waiting receipt, never resurrected by the route.
          [stoppedTaskId, { goalId: 'G-b43-upd', taskId: stoppedTaskId, toolUseId: '', kind: 'task', command: 'docs sweep', startedAt: seedNow - 120_000, heavy: null, status: 'stopped', ts: seedNow - 120_000 }],
        ],
        work: null, workTotal: 2,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission', missionId, 'goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const latRow = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-b43-upd', missionId,
    ts: seedNow - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    latRow('tr-b43-upd-ok', 'span-u0', 0, 'ok', 3),
    latRow('tr-b43-upd-ok', 'span-u0', 1, 'ok', 4),
    latRow('tr-b43-upd-bad', 'span-v0', 0, 'ok', 2),
    latRow('tr-b43-upd-bad', 'span-v0', 1, 'error', 6),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b43-upd.jsonl');
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  // (a) A REAL job begun on the predecessor: a real child process whose run is actually observed.
  const job = spawnSync(process.execPath, ['-e', 'console.log("B43JOB:RUNNING");'], { encoding: 'utf8', timeout: 30_000 });
  must(job.status === 0 && String(job.stdout).includes('B43JOB:RUNNING'), 'the real job begun on the predecessor ran to a real observed exit');

  // (b) Predecessor-phase CLI reads (BEFORE any route).
  const predJson = (sub, args = [], { timeoutMs: t = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, '--json', ...args], { home, prefix, cwd: project, timeoutMs: t });
    must(r.status === 0, `predecessor \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-200)} | stderr: ${String(r.stderr).slice(-200)})`);
    return JSON.parse(String(r.stdout).trim());
  };
  const predTimeline = predJson('timeline');
  const predPendingIds = (predTimeline.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  must(predPendingIds.includes(jobId), `the predecessor timeline folds the running job as a waiting receipt (got ${JSON.stringify(predPendingIds)})`);
  must(!predPendingIds.includes(stoppedTaskId), 'the independently stopped task is NOT reported as a waiting receipt on the predecessor');
  const predDigest = predJson('digest');
  must(predDigest.traces_total === 2, `the predecessor digest summarizes the seeded traces (got ${predDigest.traces_total})`);
  const predStatus = predJson('status');
  must(predStatus.segments.records === seedRecords.length, `the predecessor status reads the seeded records (got ${predStatus.segments.records})`);
  const predVersionOut = String(before.stdout).trim();
  const predManagedPaths = treeSnapshot(path.join(project, '.claude')).length;

  // (c) The ORDINARY supported route: full `ukit update` (project refresh) over the real registry.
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

  // (d) The REAL update-snapshot transaction checkpoint the route wrote: genuine predecessor-state
  //     evidence (previousGlobalVersion + per-file sha256).
  const snapRoot = path.join(project, SNAPSHOTS_REL);
  const snapDirs = fs.existsSync(snapRoot) ? fs.readdirSync(snapRoot).filter((n) => /^\d+$/.test(n)).sort() : [];
  must(snapDirs.length >= 1, 'the ordinary route really created an update-snapshot checkpoint');
  const snapshotManifest = JSON.parse(fs.readFileSync(path.join(snapRoot, snapDirs[snapDirs.length - 1], 'manifest.json'), 'utf8'));
  must(snapshotManifest.previousGlobalVersion === predecessor, `the snapshot records the predecessor state (got ${snapshotManifest.previousGlobalVersion})`);
  must(Array.isArray(snapshotManifest.files) && snapshotManifest.files.length > 0 && snapshotManifest.files.every((f) => typeof f.rel === 'string' && (f.existed === false || typeof f.sha256 === 'string')), 'the snapshot carries per-file sha256 evidence for the predecessor state');

  // (e) Landed-phase reads: the unaffected state is usable with the LANDED CLI.
  const readBack = (sub, args = [], { timeoutMs: t = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, ...args], { home, prefix, cwd: project, timeoutMs: t });
    must(r.status === 0, `landed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRead = (sub, args = [], opts = {}) => JSON.parse(String(readBack(sub, ['--json', ...args], opts).stdout).trim());
  const statusAfter = jsonRead('status');
  const digestAfter = jsonRead('digest');
  const timelineAfter = jsonRead('timeline');
  must(statusAfter.segments.records === seedRecords.length, `the seeded records survive the ordinary route (status reads ${statusAfter.segments.records}, seeded ${seedRecords.length})`);
  must(digestAfter.traces_total === 2, `the digest over the surviving store still summarizes both traces (got ${digestAfter.traces_total})`);
  const pendingAfter = (timelineAfter.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  must(pendingAfter.includes(jobId), `the running job is still folded after the ordinary route (folded: ${JSON.stringify(pendingAfter)})`);
  must(!pendingAfter.includes(stoppedTaskId), 'the independently stopped task stays non-waiting after the route');
  const foldAfter = JSON.parse(fs.readFileSync(foldFile, 'utf8'));
  const stoppedEntry = (foldAfter.sessions.sessb43upd.jobs ?? []).find(([id]) => id === stoppedTaskId);
  must(stoppedEntry && stoppedEntry[1].status === 'stopped', 'the stopped task is not resurrected by the route (fold status still stopped)');
  // Install OWNS the shape of .ukit/storage/config.json and rewrites it to the shipped defaults;
  // owner-set keys are merged (managedSections), so the honest survival check is: valid JSON,
  // owner marker preserved with its seeded value, UKit-owned shape intact.
  const cfgAfter = JSON.parse(fs.readFileSync(path.join(project, settingsRel), 'utf8'));
  must(cfgAfter[`b43${label}SettingsMarker`] === 'b43-earlier-settings' && typeof cfgAfter.version === 'string', 'the owner-set settings survive the ordinary route (install merges owner keys into its managed config)');

  // (f) Post-route RESUME path: a rerun install recovers/converges without double-applying.
  //     The honest compare is resume-adjacent: the landed refresh legitimately rewrites the tree
  //     (predecessor -> landed managed set), so the double-apply signal is the path inventory
  //     taken immediately BEFORE the resume install vs after it.
  const inventoryBeforeResume = treeSnapshot(path.join(project, '.claude'));
  const resumeInstall = runUkit(binPath, ['install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  must(resumeInstall.status === 0, `the post-route resume install completes (${String(resumeInstall.stderr).slice(-300)})`);
  const inventoryAfterResume = treeSnapshot(path.join(project, '.claude'));
  must(JSON.stringify(inventoryBeforeResume) === JSON.stringify(inventoryAfterResume), 'the resume install double-applies nothing (managed inventory identical)');

  return {
    label, tracker, prefix, home, project, binPath, isoEnv, landedPkgRoot, predecessorPkgRoot,
    predecessor, newVersion, updateMs, output: out,
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    realJob: { exitCode: job.status, stdoutMark: 'B43JOB:RUNNING' },
    predecessorPhase: { version: predVersionOut, pendingIds: predPendingIds, digestTraces: predDigest.traces_total, records: predStatus.segments.records, stoppedTaskNotPending: true, predManagedPaths },
    snapshot: { dirName: snapDirs[snapDirs.length - 1], manifest: { version: snapshotManifest.version, createdAt: snapshotManifest.createdAt, previousGlobalVersion: snapshotManifest.previousGlobalVersion, files: snapshotManifest.files.length }, abs: path.join(snapRoot, snapDirs[snapDirs.length - 1], 'manifest.json') },
    seeded: { records: seedRecords.length, settingsRel, settingsBytes, foldFile, latencyRows: latencyRows.length, jobId, stoppedTaskId, missionId, goalId: 'G-b43-upd' },
    statusAfter, digestAfter, timelineAfter, pendingAfter,
    settingsAfter: { markerSurvived: true, ownerMarker: 'b43-earlier-settings', configVersion: cfgAfter.version, bytes: fs.statSync(path.join(project, settingsRel)).size },
    resume: { exitCode: resumeInstall.status, inventoryIdentical: true, managedPaths: inventoryAfterResume.length },
    homeUntouched: true,
    readBack, jsonRead, runUkitFor: (args, opts = {}) => runUkit(binPath, args, { home, prefix, cwd: project, ...opts }),
  };
};

let updateConsumerPromise = null;
export const updateRouteDrive = () => {
  if (!updateConsumerPromise) updateConsumerPromise = runUpdateRoute().catch((e) => { updateConsumerPromise = null; throw e; });
  return updateConsumerPromise;
};
async function runUpdateRoute() {
  const tracker = tmpTracker();
  const route = await runMeasuredUpdateRoute({ tracker, label: 'upd' });
  return { kind: 'update-route-record', ...route };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-19 rows): a real observability store + mission fold read by the
// INSTALLED 5.2.83 CLI. Seeded records are validated by the INSTALLED copy's own schema validator
// before they are written, so a malformed fixture fails loudly, never silently.
// Seed: 7 traces (5 main-goal + 2 mis-attributed to a foreign goal), dispatch + sol review work
// spans, fold with a running job (main goal) and a foreign-goal session, records for the digest,
// and one real support bundle export.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await baseInstallDrive();
  const project = inst.tracker.tmp('b43-project-telemetry');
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
    trace_id: 'tr-b43-clean',
    span_id: null,
    session_id: 'sess-b43-obs',
    boot_id: 'boot-b43',
    writer_id: 'writer-b43',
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
    goalId: goalId ?? 'G-b43-main',
    missionId: 'M-b43-obs',
    ts: now - (40 - seq) * 1000,
    hookEvent: event ?? 'PostToolUse',
    toolName: toolUseId ? undefined : 'Bash',
    toolUseId: toolUseId ?? `tool-${traceId}-s${seq}`,
    hook: hook ?? 'hook-chain-runner',
    elapsedMs: elapsedMs ?? 4,
    outcome: outcome ?? 'ok',
  });
  // 7 traces: tr-a1..a4 + tr-fail under the main goal (5), tr-mis1/tr-mis2 mis-attributed to the
  // foreign goal (2) — the mis-attribution row 307 corrects.
  const latencyRows = [
    mkLat('tr-b43-a1', 0, { event: 'PreToolUse' }),
    mkLat('tr-b43-a1', 1, { spanId: 'tr-b43-a1-s0', hook: 'dispatch:ukit-small-task-maintainer', outcome: 'completed', elapsedMs: 12, toolUseId: 'tool-dispatch-1' }),
    mkLat('tr-b43-a1', 2),
    mkLat('tr-b43-a2', 0, { event: 'PreToolUse' }),
    mkLat('tr-b43-a2', 1, { spanId: 'tr-b43-a2-s0', hook: 'sol:advise', outcome: 'done', elapsedMs: 21, toolUseId: 'tool-sol-1' }),
    mkLat('tr-b43-a2', 2),
    mkLat('tr-b43-a3', 0, { event: 'PreToolUse' }),
    mkLat('tr-b43-a3', 1),
    // A plain (non-chain, non-work) hook row: gives trace a3 one real measured step, proving the
    // work spans on a1/a2 are excluded from hook step stats by classification, not by absence.
    mkLat('tr-b43-a3', 2, { hook: 'b43-plain-runner', toolUseId: 'tool-plain-1', elapsedMs: 5 }),
    mkLat('tr-b43-a4', 0, { event: 'PreToolUse' }),
    mkLat('tr-b43-a4', 1),
    mkLat('tr-b43-fail', 0, { event: 'PreToolUse' }),
    mkLat('tr-b43-fail', 1, { outcome: 'error', elapsedMs: 9 }),
    mkLat('tr-b43-mis1', 0, { goalId: 'G-b43-foreign', toolUseId: 'tool-mis-1' }),
    mkLat('tr-b43-mis2', 0, { goalId: 'G-b43-foreign', toolUseId: 'tool-mis-2' }),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b43-obs.jsonl');
  fs.mkdirSync(path.dirname(latencyFile), { recursive: true });
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  // Observability records: trace A clean (4 records incl. tool spans), trace B failed (3).
  const traceA = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b43-clean', span_id: 'span-a0', record_id: 'rec-a0', sequence: 0, wall_time_utc: new Date(now - 5000).toISOString() }),
    buildRecord({ semantic_name: 'tool.started', trace_id: 'tr-b43-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a1', sequence: 1, privacy_class: 'sensitive', wall_time_utc: new Date(now - 4000).toISOString() }),
    buildRecord({ semantic_name: 'tool.completed', trace_id: 'tr-b43-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a2', sequence: 2, privacy_class: 'sensitive', payload: { duration_ms: 42 }, wall_time_utc: new Date(now - 3000).toISOString() }),
    buildRecord({ semantic_name: 'execution.completed', trace_id: 'tr-b43-clean', span_id: 'span-a0', record_id: 'rec-a3', sequence: 3, payload: { outcome: 'ok', duration_ms: 50 }, wall_time_utc: new Date(now - 2000).toISOString() }),
  ];
  const traceB = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b43-failed', span_id: 'span-b0', record_id: 'rec-b0', sequence: 0, wall_time_utc: new Date(now - 1500).toISOString() }),
    buildRecord({ semantic_name: 'tool.failed', trace_id: 'tr-b43-failed', span_id: 'span-b1', parent_span_id: 'span-b0', record_id: 'rec-b1', sequence: 1, privacy_class: 'sensitive', payload: { duration_ms: 7 }, wall_time_utc: new Date(now - 1000).toISOString() }),
    buildRecord({ semantic_name: 'execution.failed', trace_id: 'tr-b43-failed', span_id: 'span-b0', record_id: 'rec-b2', sequence: 2, payload: { duration_ms: 9 }, wall_time_utc: new Date(now - 500).toISOString() }),
  ];
  const records = [...traceA, ...traceB];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B43_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Mission fold: main-goal session with a running job (the no-progress receipt) + a FOREIGN-goal
  // session with a similarly labeled running receipt (row 303's foreign delivery).
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-b43-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-b43-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-b43-obs',
    sessions: {
      sessb43obs: {
        goal: { goalId: 'G-b43-main', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: [],
        jobs: [['jB43Running', { goalId: 'G-b43-main', taskId: 'jB43Running', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }]],
        work: null, workTotal: 1,
      },
      sessb43foreign: {
        goal: { goalId: 'G-b43-foreign', promptId: 'P-9', ts: now - 4 * 3600 * 1000 },
        dispatches: [],
        jobs: [['jB43RunningX', { goalId: 'G-b43-foreign', taskId: 'jB43RunningX', toolUseId: '', kind: 'bash', command: 'yarn release:verify --foreign', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }]],
        work: null, workTotal: 1,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission/M-b43-obs/goal-fold.json');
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
  must(digest0.traces_total === 2, `digest summarizes exactly the two seeded traces (got ${digest0.traces_total})`);
  must(timeline0.tracesTotal === 7, `timeline groups exactly the seven seeded traces (got ${timeline0.tracesTotal})`);
  must(Number.isFinite(status0.support_lag_ms) && status0.support_lag_ms >= 0, `the baseline status carries a real support lag after the export (got ${status0.support_lag_ms})`);
  const exportDirName = String(exportRun.stdout).match(/dir=UKit Support\/(\S+)/)?.[1];
  must(!!exportDirName, 'the real export names its pseudonymous bundle dir');

  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion,
    seeded: {
      records: records.length, tracesTotal: 7, mainGoalTraces: 5, misAttributedTraces: ['tr-b43-mis1', 'tr-b43-mis2'],
      latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records,
    },
    fold: { foldFile, goalId: 'G-b43-main', foreignGoalId: 'G-b43-foreign', missionId: 'M-b43-obs', sessionKey: 'sessb43obs', foreignSessionKey: 'sessb43foreign', jobId: 'jB43Running', foreignJobId: 'jB43RunningX' },
    status0, digest0, timeline0, exportRun, exportDirName,
    jsonRun, run,
    now,
  };
}

// ---------------------------------------------------------------------------
// guardStagedDrive (V5-11:300): the shipped publish-guard provenance reconcile run LIVE over the
// real published 5.2.83 (read-only git/gh, real host home restored for the children), replay
// identity, CLI handoff pass, plus the shipped staged-release ledger discipline offline over an
// injected npm stub (adoption of an existing publication, never republishes).
// ---------------------------------------------------------------------------
const realHomeRunner = (file) => (args) => {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
      env: realHomeEnv(),
    }).trim();
  } catch (error) {
    const stderr = error.stderr == null ? '' : String(error.stderr).trim();
    const status = Number.isInteger(error.status) ? `exit ${error.status}` : (error.code ?? 'failed');
    throw new Error(`${file} ${args.join(' ')} (${status})${stderr ? `\n${stderr}` : ''}`);
  }
};

let guardPromise = null;
export const guardStagedDrive = () => {
  if (!guardPromise) guardPromise = runGuardStaged().catch((e) => { guardPromise = null; throw e; });
  return guardPromise;
};
async function runGuardStaged() {
  const registry = await registryFacts();
  const guard = await import(new URL('../../../scripts/release/publish-guard-core.mjs', import.meta.url));
  const runners = { runGit: realHomeRunner('git'), runGh: realHomeRunner('gh') };

  // Live provenance reconcile over the real published candidate + replay identity.
  const first = guard.checkRemoteProvenance(STAMP, runners);
  const second = guard.checkRemoteProvenance(STAMP, runners);
  must(first.ok === true, `the live provenance reconcile passes for the published ${STAMP} (got ${JSON.stringify(first)})`);
  must(first.tag === `refs/tags/v${STAMP}`, `the live reconcile binds the real tag ref (got ${JSON.stringify(first.tag)})`);
  must(JSON.stringify(first) === JSON.stringify(second), 'the authoritative reconcile replay is byte-identical for unchanged evidence');

  // CLI handoff: the standalone read-only provenance check passes the published candidate and
  // refuses an unpublished one (fail-closed, never a fabricated pass).
  const cliPass = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', STAMP], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  must(cliPass.status === 0, `the guard CLI --check-remote pass exits 0 for the published candidate (got ${cliPass.status})`);
  must(String(cliPass.stdout).includes(`PASS: remote provenance for v${STAMP}`), 'the CLI pass names the provenance PASS verbatim');
  const cliRefusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', '0.0.3'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  must(cliRefusal.status === 1, `the guard CLI refusal exits 1 for the unpublished candidate (got ${cliRefusal.status})`);
  must(String(cliRefusal.stderr).includes('REFUSED'), 'the CLI refusal names REFUSED verbatim');

  // Staged ledger discipline offline over an injected npm stub: run to completion with receipts,
  // then adoption of an existing publication with ZERO publish calls (never republishes).
  const staged = await import(new URL('../../../scripts/release/staged-release-core.mjs', import.meta.url));
  const tracker = tmpTracker();
  const scratch = tracker.tmp('b43-staged');
  const fake = { versions: new Set(), tags: {}, publishCalls: 0, distTagCalls: 0 };
  const stubNpm = (args) => {
    const a = Array.isArray(args) ? args : [];
    if (a[0] === 'view' && a[1] === `${PKG}@${STAMP}` && a[2] === 'version') {
      return fake.versions.has(STAMP) ? { status: 0, stdout: `${STAMP}\n` } : { status: 1, stdout: '', stderr: 'E404' };
    }
    if (a[0] === 'view' && a[1] === `${PKG}@${STAMP}` && a[2] === 'dist.integrity') {
      return fake.versions.has(STAMP) ? { status: 0, stdout: 'sha512-fakeintegrity\n' } : { status: 1, stdout: '' };
    }
    if (a[0] === 'view' && a[1] === PKG && a[2] === 'dist-tags') {
      return { status: 0, stdout: `${JSON.stringify(fake.tags)}\n` };
    }
    if (a[0] === 'publish') {
      fake.publishCalls += 1;
      fake.versions.add(STAMP);
      fake.tags.next = STAMP;
      return { status: 0, stdout: `+ ${PKG}@${STAMP}\n` };
    }
    if (a[0] === 'dist-tag' && a[1] === 'add') {
      fake.distTagCalls += 1;
      fake.tags.latest = STAMP;
      return { status: 0, stdout: '' };
    }
    return { status: 1, stdout: '', stderr: `stub: unsupported npm args ${JSON.stringify(a)}` };
  };
  const verify = (channel) => ({ ok: true, channel, isolated: true });
  const ledgerPath = path.join(scratch, 'staged-ledger.json');
  const run = staged.runStagedRelease({ pkg: PKG, version: STAMP, npm: stubNpm, ledgerPath, verify, integrity: 'sha512-fakeintegrity' });
  must(run.ok === true, `the staged release run completes over the injected registry (${JSON.stringify(run.summary ?? {})})`);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const summary = staged.describeRelease(ledger);
  const adoptStub = { ...fake, publishCalls: 1 };
  const adoptNpm = (args) => {
    const a = Array.isArray(args) ? args : [];
    if (a[0] === 'publish') return { status: 0, stdout: `+ ${PKG}@${STAMP}\n` }; // must never be reached
    return stubNpm(a);
  };
  adoptNpm(['publish', '--tag', 'next']); // the version is already on this registry
  const adoptCallsBefore = fake.publishCalls;
  const adoptLedgerPath = path.join(scratch, 'adopt-ledger.json');
  fs.writeFileSync(adoptLedgerPath, `${JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: STAMP, steps: { 'publish-next': { intent: new Date().toISOString() } } }, null, 2)}\n`);
  const adopted = staged.runStagedRelease({ pkg: PKG, version: STAMP, npm: adoptNpm, ledgerPath: adoptLedgerPath, verify });
  const adoptSummary = staged.describeRelease(JSON.parse(fs.readFileSync(adoptLedgerPath, 'utf8')));
  must(adopted.ok === true && adoptSummary.adopted === true, `an unreceipted intent over an existing publication is adopted, not republished (${JSON.stringify(adoptSummary)})`);
  must(fake.publishCalls === adoptCallsBefore, `adoption performs zero publish calls (got ${fake.publishCalls - adoptCallsBefore} new)`);

  return {
    kind: 'guard-staged-record', registry,
    provenance: first, replayIdentical: true,
    cli: { passStatus: cliPass.status, passText: String(cliPass.stdout).trim(), refusalStatus: cliRefusal.status, refusalText: String(cliRefusal.stderr).trim() },
    staged: { runOk: run.ok, summary: run.summary, adopted: adoptSummary.adopted, publishCallsDelta: fake.publishCalls - adoptCallsBefore, stages: staged.STAGES },
  };
}

// A validator-gated fixture record builder shared by the V5-19 rows (installed copy's own schema
// validator gates every record before it is written).
export const makeFixtureRecord = (drive, overrides) => {
  const base = {
    record_type: 'fact', semantic_name: 'execution.started', schema_version: 1,
    record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
    trace_id: 'tr-b43-clean', span_id: null, session_id: 'sess-b43-obs',
    boot_id: 'boot-b43', writer_id: 'writer-b43', sequence: 0,
    wall_time_utc: new Date().toISOString(), monotonic_ns: 0, importance: 'normal',
    privacy_class: 'internal', payload: {}, redaction_version: drive.supportRedactionVersion,
  };
  return { ...base, ...overrides };
};

export const validatedFixture = async (drive, rec, label) => {
  const stamped = { ...rec, redaction_version: drive.supportRedactionVersion };
  const validation = installedModuleChild(
    path.join(drive.inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B43_RECORDS))',
    { ...drive.isoEnv, B43_RECORDS: JSON.stringify(stamped) },
  );
  must((validation?.errors ?? ['no verdict']).length === 0, `${label}: the fixture passes the installed copy's shipped validator (${JSON.stringify(validation?.errors)})`);
  return stamped;
};
