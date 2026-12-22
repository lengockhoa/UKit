// @test-size medium
// Self-contained helpers for the batch-45 lane-8 rows (installed-consumer verify-step evidence —
// LIVE class, ten exact-release-candidate/package rows + ten redaction-and-access rows). Pattern
// mirrors the b44 lane-8 machinery (reused by pattern, re-implemented locally — never imported
// across batch dirs): ledger row lookup over docs/release/v5-trace/V5-xx.json, RAW sha16 over the
// master sentence, flip-safe gap ties, and memoized real drives shared by the per-row cases.
//
// The b45 lane-8 rows close directly against the REAL published 5.2.83 (already on npm at pool
// time; the live `npm view` latest is re-resolved at run time). Installs PIN @5.2.83 into clean
// temp consumers, but every channel binding is BUMP-TOLERANT (semverAtLeast, never exact-equality
// on the moving latest — the registry may move mid-run). The ten package rows drive the REAL
// release-candidate provenance surface of the installed consumer: the registry manifest's
// dist.integrity verified against the bytes `npm pack` actually serves from the same registry, a
// tampered-integrity negative control, the tarball-vs-installed-copy content comparison, the
// source-provenance sha comparison, the installed bin's real caller resolution, the installed
// CLI's doctor report over the materialized adapters, and the shipped mission verify chain
// (native-exit verifier with a real failing exit, review, and a package-provenance receipt citing
// the verified artifact's own integrity). The ten redaction rows drive the INSTALLED 5.2.83 CLI
// privacy surfaces over isolated temp PREFIX + HOME consumers: a real observability store seeded
// with clean, failed, and poisoned traces read by the installed CLI, the sanitized `UKit Support`
// projection (export-support) with its double gate, typed rejection coverage, bundle-local
// pseudonyms and manifest checksums, the support-view retention prune (eviction order + foreign
// file survival), the installed redaction/sanitizer gates over real strings and records, and the
// import side of the same bundle (checksum-verified acceptance, tampered-copy typed refusal).
//
// Drives (memoized promise singletons — one real run shared by all rows that need it):
//   (i)    registryFacts / registryVersions / registryManifest: real read-only npm views.
//   (ii)   baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into
//          a clean temp consumer; hermetic HOME seeded with template_user/playbooks; real caller
//          resolution of the installed bin (realpath inside the installed package root).
//   (iii)  packProvenanceDrive: real `npm pack @ngockhoale/ukit@5.2.83` from the same registry —
//          sha512 integrity recomputed over the served bytes and matched against the registry
//          manifest's dist.integrity, tampered-integrity negative control, tarball extracted and
//          compared to the installed copy (inventory + byte identity) and to the source tree.
//   (iv)   telemetryConsumerDrive: a real observability store (one clean trace, one failed trace,
//          one poisoned trace carrying secret-shaped and denied-payload records) validated by the
//          installed copy's own schema validator, read by the INSTALLED CLI: status/digest counts,
//          the sanitized support projection with typed rejection coverage, and the bundle-wide
//          secret/path/raw-id scan.
//   (v)    redactionGateDrive: the installed redaction + support sanitizer gates driven over real
//          strings and records (typed tags kept, non-secret cause retained, static rejection
//          reasons that never echo content, genuinely inapplicable non-string values).
//   (vi)   supportRetentionDrive: the shipped support-view prune over a copy of the real bundle —
//          byte-cap eviction order (digests, records, SUMMARY, README, manifest last), age pass,
//          foreign-file and symlink survival, and the missing-dir no-op.
//   (vii)  doctorAdaptersDrive: real `ukit install` in a fresh consumer with an intended fixture,
//          then the installed CLI's doctor report over the materialized adapters.
//   (viii) missionVerifyDrive: the shipped mission verify chain in a real consumer — capture,
//          failing native exit (refused, no evidence, journaled), passing run, review, and a
//          package-provenance receipt citing the verified artifact's own integrity, with the
//          retained records read back from the mission events.
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values. Each driving case persists one evidence artifact per row
// (docs/release/evidence/v5-batch45-lane8-<V5-XX>-<NNN>.json) and validates it back.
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
export const BATCH = 'b45';

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b45 lane8 assertion failed: ${label}`); };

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
// the row's master sentence in pool-plan-b45.md §Lane 8 and hashes (RAW) to that row's textSha16.
export const SENTENCES = {
  'V5-11:340': 'Exercise package contents and installed adapters through a supported runtime boundary with the intended fixture and policy.',
  'V5-11:341': '[Verify Exact release candidate] Prove one verified artifact selected for publication at the actual support level claimed by this workstream.',
  'V5-11:345': 'Compare relevant source provenance and actual package contents.',
  'V5-11:348': 'Verify actual caller resolution and artifact version before treating one verified artifact selected for publication as installed-consumer evidence.',
  'V5-11:349': 'Link one verified artifact selected for publication to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-11:350': 'Check the behavior of applicable native-exit verifier, review, and package provenance for a material input or capability variation covered by its contract.',
  'V5-11:351': 'Record any genuinely inapplicable case for exact release candidate with its actual scope condition.',
  'V5-11:352': 'Retain command, evidence owner, and exact resulting status for applicable native-exit verifier, review, and package provenance in the existing task record.',
  'V5-11:353': 'Reconcile receipt, actual result, and requested scope before finalizing exact release candidate.',
  'V5-11:354': 'Capture one verified artifact selected for publication with a direct reference to the actual observed operation.',
  'V5-19:345': 'Verify actual cause and evidence remain discoverable after redaction.',
  'V5-19:347': 'Record A32 privacy behavior and actual retention scope.',
  'V5-19:348': 'Verify actual caller resolution and artifact version before treating useful diagnostics without exposing scoped secrets or user content as installed-consumer evidence.',
  'V5-19:349': 'Link useful diagnostics without exposing scoped secrets or user content to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-19:350': 'Check the behavior of supported local or authorized support output for a material input or capability variation covered by its contract.',
  'V5-19:351': 'Record any genuinely inapplicable case for redaction and access with its actual scope condition.',
  'V5-19:352': 'Retain command, evidence owner, and exact resulting status for supported local or authorized support output in the existing task record.',
  'V5-19:353': 'Reconcile receipt, actual result, and requested scope before finalizing redaction and access.',
  'V5-19:354': 'Capture useful diagnostics without exposing scoped secrets or user content with a direct reference to the actual observed operation.',
  'V5-19:355': 'Inspect real case selection and result scope before calling redaction and access verified.',
};

// textSha16 table — byte-copied from the b45 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b45/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any case is registered.
export const ROW_SHA16 = {
  'V5-11:340': '6f8289f1a2f3933d',
  'V5-11:341': '667cb5a3e9abef85',
  'V5-11:345': '67b0b804fc0ff9b5',
  'V5-11:348': '5e28e42ac1ab9a0e',
  'V5-11:349': 'fb25cd5ec77242be',
  'V5-11:350': 'f0134f8d0fb071a1',
  'V5-11:351': 'eff0a297bdd453d2',
  'V5-11:352': '9515d965473ba164',
  'V5-11:353': 'd8aee4295d4ce035',
  'V5-11:354': '16892269178ad42e',
  'V5-19:345': 'e51f4b5dbd638851',
  'V5-19:347': 'f1a2f4ca5c07af33',
  'V5-19:348': 'eeab11f8b88058a2',
  'V5-19:349': '4c06bec9011dc1e8',
  'V5-19:350': 'f249fe801d3b76fa',
  'V5-19:351': '32db3386a37e383f',
  'V5-19:352': '48c67161f363b29e',
  'V5-19:353': '92dcee357a8b1886',
  'V5-19:354': '63d844f50139a499',
  'V5-19:355': 'e42d01343afd20d8',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b45 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b45 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b45 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b45 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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

// Driving title (b45 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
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
  'V5-11:340': 'live observation on real installed consumer / registry not available',
  'V5-11:341': 'live observation on real installed consumer / registry not available',
  'V5-11:345': 'live observation on real installed consumer / registry not available',
  'V5-11:348': 'live observation on real installed consumer / registry not available',
  'V5-11:349': 'live observation on real installed consumer / registry not available',
  'V5-11:350': 'live observation on real installed consumer / registry not available',
  'V5-11:351': 'live observation on real installed consumer / registry not available',
  'V5-11:352': 'live observation on real installed consumer / registry not available',
  'V5-11:353': 'live observation on real installed consumer / registry not available',
  'V5-11:354': 'live observation on real installed consumer / registry not available',
  'V5-19:345': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:347': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:348': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:349': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:350': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:351': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:352': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:353': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:354': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:355': 'needs a live installed-consumer or real stalled-run observation',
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
// v5-batch45-lane8-<V5-XX>-<NNN>.json (':' -> '-'). Every artifact is stamped with the observed
// published version (the pinned install candidate + the live registry latest observed at runtime).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch45-lane8-${ws}-${id}.json`));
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
  // Under os.tmpdir() — REQUIRED: nested agent CLIs stay out of the isolated consumers and the
  // fault seams / disposable-consumer gates only fire under the OS temp dir.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b45-lane8-'));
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
export { npmViewSync };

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
// work of the install route inherits the same isolation. The hermetic HOME is seeded with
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
// embed per-run timestamps, so byte sizes are NOT stable; the honest identity signal is
// "same relative path set".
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
export const sha512Base64FileSync = (file) => createHash('sha512').update(fs.readFileSync(file)).digest('base64');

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
    `  console.log('B45CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B45CHILD:').pop().trim());
};

export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';
export const INSTALL_META_REL = '.claude/ukit/.ukit/install.json';
export const SUPPORT_DIR_NAME = 'UKit Support';

// Secret-shaped fixture values the REAL gates must catch. These are synthetic (never real
// credentials) but byte-match the shipped vendor-token / PII rules exactly.
export const SECRET_GHP = 'ghp_AbCdEf123456ZzYyXxWw001122334455';
export const SECRET_SK = 'sk-proj-AbCdEf123456ZzYyXxWw001122334455';
export const PII_EMAIL = 'owner@example-site.org';

// Poisoned payload variations seeded into the store (schema-valid envelopes — the SUPPORT gate,
// not the schema validator, is what must reject them).
export const poisonedPayloads = () => ([
  { outcome: `token=${SECRET_GHP}` },            // vendor token in a free-form value -> forbidden_content
  { error_detail: 'raw failure detail' },        // denied payload field -> payload_field_not_allowed
  { outcome: `contact ${PII_EMAIL} to replay` }, // PII in a free-form value -> forbidden_content
]);

// ---------------------------------------------------------------------------
// baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a clean
// temp consumer, with the real caller resolution of the installed bin. The install query pins the
// stamped candidate, so version equality is honest here; every LATEST-channel binding elsewhere
// stays bump-tolerant.
// ---------------------------------------------------------------------------
let baseInstallPromise = null;
export const baseInstallDrive = () => {
  if (!baseInstallPromise) baseInstallPromise = runBaseInstall().catch((e) => { baseInstallPromise = null; throw e; });
  return baseInstallPromise;
};
async function runBaseInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b45-prefix-base');
  const home = tracker.tmp('b45-home-base');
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
  // Real caller resolution: the shim the consumer actually executes resolves INTO the installed
  // package root — never into the development worktree or any other artifact.
  const binReal = fs.realpathSync(binPath);
  const pkgReal = fs.realpathSync(pkgRoot);
  must(binReal.startsWith(`${pkgReal}${path.sep}`), `the installed bin resolves inside the installed package root (bin ${binReal} vs pkg ${pkgReal})`);
  const runnerReal = fs.realpathSync(process.execPath);
  must(!binReal.startsWith(path.dirname(runnerReal)), 'the resolved caller is not a dev-worktree artifact');
  return { tracker, prefix, home, binPath, binRealPath: binReal, pkgRoot, installedPkg, registry, isoEnv, installedVersion: installedPkg.version, observedLatest: registry.version };
}

// A disposable consumer project seeded with a marker + config, installed with the base CLI.
export const installConsumer = async (inst, label) => {
  const project = inst.tracker.tmp(`b45-project-${label}`);
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [`b45${label}Marker`]: true, toggles: {} }, null, 2)}\n`);
  const r = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  if (r.status !== 0) throw new Error(`ukit install in ${label} consumer failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(path.join(project, INSTALL_META_REL)), `the ${label} consumer recorded its install ledger`);
  return project;
};

// ---------------------------------------------------------------------------
// packProvenanceDrive: real `npm pack @ngockhoale/ukit@5.2.83` from the SAME registry the install
// used — the served tarball's sha512 integrity must equal the registry manifest's dist.integrity
// (the verified-artifact proof), a tampered claim must NOT match (the verification really
// discriminates), and the extracted tarball must byte-match the installed copy (package contents)
// with the source tree's provenance recorded honestly (equal or diverged — never invented).
// ---------------------------------------------------------------------------
let packProvenancePromise = null;
export const packProvenanceDrive = () => {
  if (!packProvenancePromise) packProvenancePromise = runPackProvenance().catch((e) => { packProvenancePromise = null; throw e; });
  return packProvenancePromise;
};
async function runPackProvenance() {
  const inst = await baseInstallDrive();
  const manifest = registryManifest(STAMP);
  must(manifest.name === PKG && manifest.version === STAMP, `the registry manifest names ${PKG}@${STAMP}`);
  must(typeof manifest['dist.integrity'] === 'string' && manifest['dist.integrity'].startsWith('sha512-'), `the registry publishes a sha512 integrity for ${STAMP}`);
  must(typeof manifest['dist.tarball'] === 'string' && manifest['dist.tarball'].includes('/ukit/-/'), `the registry names the real tarball URL (${manifest['dist.tarball']})`);
  const packDir = inst.tracker.tmp('b45-pack');
  const pack = npmSync(['pack', `${PKG}@${STAMP}`, '--pack-destination', packDir], { timeoutMs: 300_000 });
  if (pack.status !== 0) throw new Error(`npm pack ${PKG}@${STAMP} failed (${pack.status}): ${String(pack.stderr).slice(-400)}`);
  const tgzName = String(pack.stdout).trim().split('\n').pop().trim();
  const tgzPath = path.join(packDir, tgzName);
  must(fs.existsSync(tgzPath) && tgzName === `ngockhoale-ukit-${STAMP}.tgz`, `the registry serves the exact pinned candidate as ${tgzName}`);
  const integrityB64 = sha512Base64FileSync(tgzPath);
  const servedIntegrity = `sha512-${integrityB64}`;
  // THE verified-artifact proof: bytes actually served == bytes the registry describes.
  must(servedIntegrity === manifest['dist.integrity'], `the served tarball's sha512 integrity matches the registry dist.integrity (${servedIntegrity.slice(0, 24)}…)`);
  // Negative control: a claim about a DIFFERENT artifact's bytes must not pass the same check.
  const tamperedIntegrity = `sha512-${sha512Base64FileSync(path.join(inst.pkgRoot, 'package.json'))}`;
  must(tamperedIntegrity !== servedIntegrity, 'the integrity check really discriminates (a different artifact never matches)');

  // Extract and compare the package contents with the installed copy.
  const extractDir = inst.tracker.tmp('b45-pack-x');
  fs.mkdirSync(extractDir, { recursive: true });
  const untar = spawnSync('tar', ['-xzf', tgzPath, '-C', extractDir], { encoding: 'utf8', timeout: 120_000 });
  must(untar.status === 0, `the pinned tarball extracts (${String(untar.stderr).slice(-200)})`);
  const tarPkgDir = path.join(extractDir, 'package');
  must(fs.existsSync(path.join(tarPkgDir, 'package.json')), 'the extracted package carries its own manifest');
  const tarPkg = JSON.parse(fs.readFileSync(path.join(tarPkgDir, 'package.json'), 'utf8'));
  must(tarPkg.name === PKG && tarPkg.version === STAMP, `the tarball manifest names ${PKG}@${STAMP}`);
  must(Buffer.compare(fs.readFileSync(path.join(tarPkgDir, 'package.json')), fs.readFileSync(path.join(inst.pkgRoot, 'package.json'))) === 0, 'the installed package.json is byte-identical to the tarball one');
  const tarFiles = treeSnapshot(tarPkgDir);
  const instFiles = treeSnapshot(inst.pkgRoot);
  // npm install strips package-manager metadata (.gitignore) from the installed copy and
  // materializes the package's dependency tree (nested node_modules) at install time, so the
  // honest identity is: every published content file lands in the installed copy, and the only
  // install-time additions are the dependency files npm itself lays down.
  const tarSet = new Set(tarFiles);
  const instSet = new Set(instFiles);
  const publishedContents = tarFiles.filter((f) => f !== '.gitignore' && !f.endsWith('/.gitignore'));
  const missingInInstalled = publishedContents.filter((f) => !instSet.has(f));
  const extraInInstalled = instFiles.filter((f) => !tarSet.has(f));
  must(missingInInstalled.length === 0, `every published content file lands in the installed copy (missing: ${missingInInstalled.slice(0, 8).join(', ')})`);
  must(extraInInstalled.every((f) => f.startsWith('node_modules/') || f.endsWith('.npmignore') || f.endsWith('.gitignore')), `install-time additions are the npm dependency tree and npm packaging metadata only (unexpected extras: ${extraInInstalled.filter((f) => !f.startsWith('node_modules/') && !f.endsWith('.npmignore') && !f.endsWith('.gitignore')).slice(0, 8).join(', ')})`);
  const installedSuperset = missingInInstalled.length === 0 && extraInInstalled.every((f) => f.startsWith('node_modules/') || f.endsWith('.npmignore') || f.endsWith('.gitignore'));
  must(installedSuperset === true, 'the installed copy is the published package contents plus npm-laid dependency files');
  // The shipped verify-step surfaces really are in the artifact (relevant package contents).
  for (const rel of ['src/core/observability/privacy/redaction.js', 'src/core/observability/privacy/sanitizeForSupport.js', 'src/cli/commands/telemetry.js', 'src/cli/commands/mission.js']) {
    must(tarFiles.includes(rel), `the published package ships ${rel}`);
  }
  must(Array.isArray(tarPkg.bin) || (tarPkg.bin && typeof tarPkg.bin === 'object'), 'the package manifest declares its bin entry');
  const binRel = Object.values(tarPkg.bin ?? {})[0];
  must(typeof binRel === 'string' && tarFiles.includes(binRel), `the declared bin entry ${binRel} really ships`);

  // Source provenance comparison: relevant source files vs the artifact contents, recorded honestly.
  const provenance = ['package.json', 'src/core/observability/privacy/redaction.js', 'src/cli/commands/telemetry.js'].map((rel) => ({
    rel,
    sourceSha256: sha256FileSync(path.join(ROOT, rel)),
    tarballSha256: sha256FileSync(path.join(tarPkgDir, rel)),
    installedSha256: sha256FileSync(path.join(inst.pkgRoot, rel)),
    installedMatchesTarball: sha256FileSync(path.join(tarPkgDir, rel)) === sha256FileSync(path.join(inst.pkgRoot, rel)),
    sourceMatchesArtifact: sha256FileSync(path.join(ROOT, rel)) === sha256FileSync(path.join(tarPkgDir, rel)),
  }));
  for (const p of provenance) must(p.installedMatchesTarball, `${p.rel}: the installed copy matches the published artifact byte-for-byte`);
  must(provenance.every((p) => p.sourceSha256 && p.tarballSha256 && p.installedSha256), 'every provenance comparison was actually computed');
  return {
    kind: 'pack-provenance-record', inst, manifest, packDir, tgzPath, tgzName,
    servedIntegrity, registryIntegrity: manifest['dist.integrity'], tamperedIntegrity,
    tarballUrl: manifest['dist.tarball'], tarFiles: tarFiles.length, installedFiles: instFiles.length,
    installedSuperset, extraInInstalledCount: extraInInstalled.length, missingInInstalledCount: missingInInstalled.length,
    tarPkgVersion: tarPkg.version, binEntry: binRel, provenance,
    engines: manifest.engines ?? tarPkg.engines ?? null,
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive: a real observability store — one clean trace, one failed trace, one
// poisoned trace (secret-shaped and denied-payload records, schema-valid envelopes) — validated by
// the INSTALLED copy's own schema validator, read by the INSTALLED CLI: status/digest counts, the
// sanitized support projection (typed rejection coverage, bundle-local pseudonyms, manifest
// checksums), and the bundle-wide secret/path/raw-id scan.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await baseInstallDrive();
  const project = inst.tracker.tmp('b45-project-telemetry');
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
  // Trace A clean (4 records incl. tool spans), trace B failed (3), trace P poisoned (3).
  const traceClean = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b45-clean', span_id: 'span-a0', record_id: 'rec-a0', sequence: 0, wall_time_utc: new Date(now - 5000).toISOString() }),
    buildRecord({ semantic_name: 'tool.started', trace_id: 'tr-b45-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a1', sequence: 1, privacy_class: 'sensitive', wall_time_utc: new Date(now - 4000).toISOString() }),
    buildRecord({ semantic_name: 'tool.completed', trace_id: 'tr-b45-clean', span_id: 'span-a1', parent_span_id: 'span-a0', record_id: 'rec-a2', sequence: 2, privacy_class: 'sensitive', payload: { duration_ms: 42, outcome: 'ok' }, wall_time_utc: new Date(now - 3000).toISOString() }),
    buildRecord({ semantic_name: 'execution.completed', trace_id: 'tr-b45-clean', span_id: 'span-a0', record_id: 'rec-a3', sequence: 3, payload: { outcome: 'ok', duration_ms: 50 }, wall_time_utc: new Date(now - 2000).toISOString() }),
  ];
  const traceFailed = [
    buildRecord({ semantic_name: 'execution.started', trace_id: 'tr-b45-failed', span_id: 'span-b0', record_id: 'rec-b0', sequence: 0, wall_time_utc: new Date(now - 1500).toISOString() }),
    buildRecord({ semantic_name: 'tool.failed', trace_id: 'tr-b45-failed', span_id: 'span-b1', parent_span_id: 'span-b0', record_id: 'rec-b1', sequence: 1, privacy_class: 'sensitive', payload: { duration_ms: 7, error_code: 'TOOL_TIMEOUT' }, wall_time_utc: new Date(now - 1000).toISOString() }),
    buildRecord({ semantic_name: 'execution.failed', trace_id: 'tr-b45-failed', span_id: 'span-b0', record_id: 'rec-b2', sequence: 2, payload: { duration_ms: 9, outcome: 'failed' }, wall_time_utc: new Date(now - 500).toISOString() }),
  ];
  const poisonPayloads = poisonedPayloads();
  const tracePoisoned = poisonPayloads.map((payload, i) => buildRecord({
    semantic_name: i === 1 ? 'tool.failed' : 'tool.completed',
    trace_id: 'tr-b45-poisoned',
    span_id: `span-p${i}`,
    parent_span_id: 'span-p0',
    record_id: `rec-p${i}`,
    sequence: i,
    privacy_class: 'sensitive',
    payload,
    wall_time_utc: new Date(now - 400 + i).toISOString(),
  }));
  const records = [...traceClean, ...traceFailed, ...tracePoisoned];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B45_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B45_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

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
  must(status0.segments.records === records.length, `status counts every seeded record (got ${status0.segments.records}, seeded ${records.length})`);
  must(digest0.traces_total === 3, `digest summarizes exactly the three seeded record traces (got ${digest0.traces_total})`);

  // The sanitized support projection. The CLI itself names the pseudonymous per-project dir on its
  // status line (`dir=UKit Support/proj-<12hex>`) — the identity key is the project's recorded
  // identity, never the pathname, so the receipt line is the honest locator.
  const exportLine = String(exportRun.stdout).trim();
  const dirMatch = /dir=(.+)$/.exec(exportLine);
  must(dirMatch, `export-support names its pseudonymous output dir (${exportLine})`);
  const projName = path.basename(dirMatch[1]);
  const supportDir = path.join(inst.home, 'Documents', dirMatch[1]);
  must(projName.startsWith('proj-') && projName.length === 17, `the bundle lives in a pseudonymous per-project dir (${projName})`);
  must(fs.existsSync(path.join(supportDir, 'manifest.json')), `the support projection materialized at ${dirMatch[1]}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(supportDir, 'manifest.json'), 'utf8'));
  const bundleFiles = treeSnapshot(supportDir);
  for (const name of ['README.md', 'SUMMARY.md', 'manifest.json', 'records.jsonl']) {
    must(bundleFiles.includes(name), `the bundle carries ${name}`);
  }
  const summaryText = fs.readFileSync(path.join(supportDir, 'SUMMARY.md'), 'utf8');
  const recordsLines = fs.readFileSync(path.join(supportDir, 'records.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const coverage = manifest.coverage ?? {};
  const cleanCount = traceClean.length + traceFailed.length;
  must(coverage.records_in === records.length, `the projection saw every seeded record (records_in ${coverage.records_in})`);
  must(coverage.records_projected === cleanCount, `only the clean records are projected (${coverage.records_projected})`);
  must(coverage.rejected_records === tracePoisoned.length, `every poisoned record is rejected with its typed coverage (${coverage.rejected_records})`);
  must(coverage.digests_written === 2, `only the two clean traces get digests (got ${coverage.digests_written})`);
  must(summaryText.includes(`rejected_records: ${tracePoisoned.length}`), 'the SUMMARY declares the rejection coverage');
  must(recordsLines.length === cleanCount, `records.jsonl carries exactly the kept records (${recordsLines.length})`);
  for (const rec of recordsLines) {
    must(typeof rec.record_id === 'string' && rec.record_id.startsWith('ref-'), 'every projected identifier is a bundle-local pseudonym');
    must(rec.redaction_version === redactionVersion, 'every projected record is stamped with the current redaction version');
  }
  // The digest set: failures promoted, poisoned trace absent.
  const digestFiles = bundleFiles.filter((n) => /^digest-[0-9a-f]{16}\.md$/.test(n));
  must(digestFiles.length === 2, `exactly two per-trace digests are written (got ${digestFiles.length})`);
  const digestFirst = summaryText.split('## traces')[1] ?? '';
  must(digestFirst.trim().length > 0 && /failed=true/.test(digestFirst.split('- ')[1] ?? ''), 'the failed trace digest is promoted first in the SUMMARY');
  // Bundle-wide leak scan: no secret, no PII, no raw ids, no user path ever reaches the support view.
  const leakProbe = { secrets: [SECRET_GHP, SECRET_SK], pii: [PII_EMAIL], rawIds: ['tr-b45-', 'sess-b45-obs', 'writer-b45', 'boot-b45'], userPath: inst.prefix };
  for (const name of bundleFiles) {
    const text = fs.readFileSync(path.join(supportDir, name), 'utf8');
    for (const s of leakProbe.secrets) must(!text.includes(s), `${name} never carries the seeded secret`);
    for (const s of leakProbe.pii) must(!text.includes(s), `${name} never carries the seeded PII`);
    for (const s of leakProbe.rawIds) must(!text.includes(s), `${name} never carries the raw id ${s}`);
    must(!text.includes(leakProbe.userPath), `${name} never carries the user's absolute path`);
  }
  // Checksum integrity of the bundle itself.
  for (const [name, entry] of Object.entries(manifest.files ?? {})) {
    const actual = `sha256:${sha256FileSync(path.join(supportDir, name))}`;
    must(entry.sha256 === actual, `the manifest checksum for ${name} verifies`);
  }
  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion, supportDir, projName, manifest, coverage, bundleFiles,
    digestFiles, summaryText, recordsLines, exportRun, exportLine, status0, digest0, jsonRun, run,
    seeded: { records: records.length, clean: cleanCount, poisoned: tracePoisoned.length, traces: 3, recordsFile: path.join(project, OBS_SEGMENTS) },
    leakProbe, now, observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// redactionGateDrive: the installed redaction + support sanitizer gates driven over real strings
// and records — typed tags kept, the non-secret cause retained, static rejection reasons that
// never echo matched content, and the genuinely inapplicable non-string scope.
// ---------------------------------------------------------------------------
let redactionGatePromise = null;
export const redactionGateDrive = () => {
  if (!redactionGatePromise) redactionGatePromise = runRedactionGate().catch((e) => { redactionGatePromise = null; throw e; });
  return redactionGatePromise;
};
async function runRedactionGate() {
  const inst = await baseInstallDrive();
  const redactionVersion = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    inst.isoEnv,
  );
  const res = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/redaction.js'),
    `(async (mod) => {
      const { pathToFileURL } = require('node:url');
      const sup = await import(pathToFileURL(process.env.B45_SUP_MODULE).href);
      const secretGhp = process.env.B45_SECRET_GHP;
      const secretSk = process.env.B45_SECRET_SK;
      const pii = process.env.B45_PII_EMAIL;
      const out = {};
      // 1) Mixed diagnostic string: secret+PII+path redacted, the non-secret cause retained.
      const mixed = 'check failed exit_code=3 reason_code=timeout token=' + secretGhp + ' contact ' + pii + ' log /Users/someone/secret/project/app.log';
      out.mixedRedacted = mod.redactString(mixed, { maxChars: 4096 });
      out.causeRetained = out.mixedRedacted.includes('exit_code=3') && out.mixedRedacted.includes('reason_code=timeout');
      out.noSecret = !out.mixedRedacted.includes(secretGhp);
      out.noPii = !out.mixedRedacted.includes(pii);
      out.noPath = !out.mixedRedacted.includes('/Users/someone/secret/project');
      out.tagged = out.mixedRedacted.includes('[REDACTED:');
      // 2) Typed behaviors of the shipped rules.
      out.multiline = mod.redactString('line1\\nline2', { maxChars: 4096 });
      out.cleanUnchanged = mod.redactString('plain diagnostic text', { maxChars: 4096 }) === 'plain diagnostic text';
      out.truncates = mod.redactString('x'.repeat(300), { maxChars: 100 }).endsWith('…[TRUNCATED]');
      out.skRedacted = !mod.redactString('bearer ' + secretSk, { maxChars: 4096 }).includes(secretSk);
      out.forbidden = { secret: mod.containsForbiddenContent('tok ' + secretGhp), email: mod.containsForbiddenContent('mail ' + pii), clean: mod.containsForbiddenContent('clean text'), multiline: mod.containsForbiddenContent('a\\nb') };
      // 3) The support sanitizer: static typed verdicts, never echoing content.
      const rec = { record_type: 'fact', semantic_name: 'tool.completed', schema_version: 1, record_id: 'rec-g1', trace_id: 'tr-g1', span_id: 's1', session_id: 'sess-g', boot_id: 'b-g', writer_id: 'w-g', sequence: 0, wall_time_utc: new Date().toISOString(), monotonic_ns: 0, importance: 'normal', privacy_class: 'internal', payload: { duration_ms: 5, outcome: 'ok', exit_code: 3, reason_code: 'timeout' }, redaction_version: process.env.B45_REDACTION_VERSION };
      out.cleanOk = sup.sanitizeForSupport(rec).ok === true;
      const poisoned = { ...rec, record_id: 'rec-g2', payload: { outcome: 'token=' + secretGhp } };
      const gatePoison = sup.sanitizeForSupport(poisoned);
      out.poisonReason = gatePoison.ok === false ? gatePoison.reason : null;
      out.poisonNeverEchoes = gatePoison.ok === false && !JSON.stringify(gatePoison).includes(secretGhp);
      out.noVersion = sup.sanitizeForSupport({ ...rec, record_id: 'rec-g3', redaction_version: undefined }).reason;
      out.unknownEnvelope = sup.sanitizeForSupport({ ...rec, record_id: 'rec-g4', unexpected_field: 1 }).reason;
      out.deniedField = sup.sanitizeForSupport({ ...rec, record_id: 'rec-g5', payload: { error_detail: 'x' } }).reason;
      out.notObject = sup.sanitizeForSupport('nope').reason;
      // 4) Genuinely inapplicable: non-string payload VALUES under allowlisted keys are not redactable content.
      const nonStringPayload = { duration_ms: 12, outcome: 42, exit_code: 3, reason_code: 'TOOL_TIMEOUT' };
      const nonStringGate = sup.sanitizeForSupport({ ...rec, record_id: 'rec-g6', payload: nonStringPayload });
      out.nonStringsPass = nonStringGate.ok === true;
      out.nonStringsPreserved = nonStringGate.ok === true && JSON.stringify(nonStringGate.record?.payload) === JSON.stringify(nonStringPayload);
      out.unknownPayloadKey = sup.sanitizeForSupport({ ...rec, record_id: 'rec-g7', payload: { duration_ms: 12, ok: true, empty: null } }).reason;
      return out;
    })`,
    {
      ...inst.isoEnv,
      B45_SUP_MODULE: path.join(inst.pkgRoot, 'src/core/observability/privacy/sanitizeForSupport.js'),
      B45_REDACTION_VERSION: redactionVersion,
      B45_SECRET_GHP: SECRET_GHP,
      B45_SECRET_SK: SECRET_SK,
      B45_PII_EMAIL: PII_EMAIL,
    },
  );
  must(res.cleanOk === true, 'the shipped support gate accepts a clean stamped record');
  must(res.causeRetained === true && res.noSecret === true && res.noPii === true && res.noPath === true && res.tagged === true, 'the redaction keeps the non-secret cause and typed tags while removing secret/PII/path');
  must(res.poisonNeverEchoes === true, 'the typed rejection never echoes the matched content');
  must(res.nonStringsPass === true && res.nonStringsPreserved === true, 'non-string payload values under allowlisted keys pass the gate with values preserved verbatim');
  must(res.unknownPayloadKey === 'payload_field_not_allowed', 'an unknown payload key gets the typed payload_field_not_allowed verdict');
  return { kind: 'redaction-gate-record', inst, redactionVersion, res, observedLatest: inst.observedLatest };
}

// ---------------------------------------------------------------------------
// supportRetentionDrive: the shipped support-view prune over a COPY of the real bundle — byte-cap
// eviction order (digests, records.jsonl, SUMMARY.md, README.md, manifest last), age pass, foreign
// file + symlink survival, and the missing-dir no-op (the genuinely inapplicable prune case).
// ---------------------------------------------------------------------------
let supportRetentionPromise = null;
export const supportRetentionDrive = () => {
  if (!supportRetentionPromise) supportRetentionPromise = runSupportRetention().catch((e) => { supportRetentionPromise = null; throw e; });
  return supportRetentionPromise;
};
async function runSupportRetention() {
  const t = await telemetryConsumerDrive();
  const inst = t.inst;
  const scratch = inst.tracker.tmp('b45-support-prune');
  fs.cpSync(t.supportDir, scratch, { recursive: true });
  // A user-owned foreign file and a symlink parked at an owned-convention name must survive.
  fs.writeFileSync(path.join(scratch, 'foreign-notes.md'), 'user-owned notes\n');
  const linkName = 'digest-9abcdef012345678.md';
  fs.symlinkSync(path.join(scratch, 'README.md'), path.join(scratch, linkName));
  const before = treeSnapshot(scratch);
  const ev = { ...inst.isoEnv, B45_DIR: scratch };
  const capRes = await installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/support/retention.js'),
    '(async (mod) => mod.pruneSupportView(process.env.B45_DIR, { maxBytes: 1, maxAgeMs: 30 * 24 * 60 * 60 * 1000 }))',
    ev,
  );
  must(capRes.ok === true, `the byte-cap prune runs (got ${JSON.stringify(capRes)})`);
  must(!capRes.removed.includes('foreign-notes.md'), 'the foreign user-owned file is never pruned');
  must(!capRes.removed.includes(linkName), 'a symlink at an owned name is never touched');
  const rank = (n) => (/^digest-/.test(n) ? 0 : n === 'records.jsonl' ? 1 : n === 'SUMMARY.md' ? 2 : n === 'README.md' ? 3 : 4);
  const removedOwned = capRes.removed.filter((n) => rank(n) <= 4 && n !== 'foreign-notes.md' && n !== linkName);
  // The manifest never checksum-lists ITSELF (its own hash would be self-referential), so by the
  // ownership rule it is not prunable content and survives every prune pass.
  must(removedOwned.length === before.length - 3, `the tiny byte cap evicts every owned file except the self-unlisted manifest (removed ${removedOwned.length} of ${before.length - 3} owned)`);
  const ranks = removedOwned.map(rank);
  must(ranks.every((r, i) => i === 0 || r >= ranks[i - 1]), `eviction follows the shipped priority (digests -> records -> SUMMARY -> README): ${JSON.stringify(removedOwned)}`);
  must(!capRes.removed.includes('manifest.json'), 'the manifest is never pruned — it never lists itself, so it is not owned content');
  must(removedOwned[removedOwned.length - 1] === 'README.md', 'the highest-rank owned file (README) is evicted last');
  const after = treeSnapshot(scratch);
  must(after.length === 3 && after.includes('foreign-notes.md') && after.includes(linkName) && after.includes('manifest.json'), 'only the foreign file, the symlink and the self-unlisted manifest survive the prune');

  // Age pass on a second copy: a now in the future ages every owned file past the cap.
  const scratch2 = inst.tracker.tmp('b45-support-age');
  fs.cpSync(t.supportDir, scratch2, { recursive: true });
  fs.writeFileSync(path.join(scratch2, 'foreign-notes.md'), 'user-owned notes\n');
  const ageRes = await installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/support/retention.js'),
    '(async (mod) => mod.pruneSupportView(process.env.B45_DIR, { maxBytes: 8 * 1024 * 1024, maxAgeMs: 1000, now: Date.now() + 60_000 }))',
    { ...inst.isoEnv, B45_DIR: scratch2 },
  );
  must(ageRes.ok === true, 'the age prune runs');
  must(ageRes.removed.length === before.length - 3 && !ageRes.removed.includes('foreign-notes.md') && !ageRes.removed.includes('manifest.json'), `the age pass evicts owned files only (removed ${ageRes.removed.length})`);
  must(treeSnapshot(scratch2).length === 2, 'the foreign file and the self-unlisted manifest survive the age pass');
  // The genuinely inapplicable prune: a missing directory is a clean no-op.
  const missing = await installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/support/retention.js'),
    '(async (mod) => mod.pruneSupportView(process.env.B45_MISSING_DIR, {}))',
    { ...inst.isoEnv, B45_MISSING_DIR: path.join(inst.tracker.tmp('b45-support-missing'), 'absent-child') },
  );
  must(missing.ok === true && missing.removed.length === 0 && missing.bytes === 0, 'a missing support dir is a clean no-op (nothing owned, nothing to prune)');
  return {
    kind: 'support-retention-record', inst, supportDir: t.supportDir, scratch,
    capPrune: capRes, agePrune: ageRes, missingPrune: missing,
    evictionOrder: removedOwned, beforeFiles: before.length, supportCaps: t.manifest.caps ?? null,
    manifestSelfUnlisted: !Object.keys(t.manifest.files ?? {}).includes('manifest.json'),
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// doctorAdaptersDrive: real `ukit install` in a fresh consumer with an intended fixture (seeded
// config + shipped playbooks policy), then the installed CLI's doctor report over the
// materialized adapters — the supported runtime boundary the package rows exercise.
// ---------------------------------------------------------------------------
let doctorAdaptersPromise = null;
export const doctorAdaptersDrive = () => {
  if (!doctorAdaptersPromise) doctorAdaptersPromise = runDoctorAdapters().catch((e) => { doctorAdaptersPromise = null; throw e; });
  return doctorAdaptersPromise;
};
async function runDoctorAdapters() {
  const inst = await baseInstallDrive();
  const beforeHome = homeSnapshot();
  const project = await installConsumer(inst, 'doctor');
  must(homeSnapshot() && JSON.stringify(beforeHome) === JSON.stringify(homeSnapshot()), 'the real host home is untouched by the consumer install');
  const ledger = JSON.parse(fs.readFileSync(path.join(project, INSTALL_META_REL), 'utf8'));
  must(ledger.version === STAMP, `the install ledger records the installed candidate version (got ${ledger.version})`);
  must(Array.isArray(ledger.written) ? ledger.written.length > 0 : ledger.files?.length > 0 || Object.keys(ledger).length > 0, 'the ledger records the planned writes it performed');
  // The adapters really materialized (the runtime boundary the report speaks about).
  for (const rel of ['.claude/ukit/runtime/mission/hooks.mjs', '.claude/ukit/index/refresh-index.mjs', '.ukit/storage/config.json']) {
    must(fs.existsSync(path.join(project, rel)), `the install materialized ${rel}`);
  }
  const fixtureConfig = JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/config.json'), 'utf8'));
  must(fixtureConfig.b45doctorMarker === true, 'the intended fixture survives the install untouched');
  // Supported runtime boundary: the installed CLI's own doctor over the materialized adapters.
  const doctor = runUkit(inst.binPath, ['doctor'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  must(doctor.status === 0, `installed \`ukit doctor\` exits 0 (stdout: ${String(doctor.stdout).slice(-400)} | stderr: ${String(doctor.stderr).slice(-300)})`);
  const text = `${doctor.stdout}${doctor.stderr}`;
  must(text.includes('Permission report:'), 'the doctor report carries the adapter permission report');
  must(text.includes('declared:'), 'the report names the declared -> effective permission posture');
  must(/claude/.test(text), 'the report speaks about the materialized claude adapter surface');
  // A failed CHECK line is "[UKit]   ✗  <label>" — but the Stack line (`backendApi=✗`) reports the
  // project's optional pack flags, and advisory checks carry a (warning)/(info) severity marker.
  // Only unmarked check lines are real failures.
  const failedCheckLines = String(doctor.stdout).split('\n').filter((l) => /^\[UKit\]   ✗  /.test(l));
  const realFails = failedCheckLines.filter((l) => !/\((warning|info)\)\s*$/.test(l));
  must(realFails.length === 0, `no unmarked doctor check fails over the installed consumer (failed: ${realFails.join(' | ') || 'none'}; advisory: ${failedCheckLines.length})`);
  return {
    kind: 'doctor-adapters-record', inst, project, ledgerVersion: ledger.version,
    installExit: 0, doctorExit: doctor.status,
    doctorPermissionLines: String(doctor.stdout).split('\n').filter((l) => l.includes('[UKit]')),
    failedCheckLines, realFails,
    adapterFiles: ['.claude/ukit/runtime/mission/hooks.mjs', '.claude/ukit/index/refresh-index.mjs', '.ukit/storage/config.json'],
    fixtureIntact: fixtureConfig.b45doctorMarker === true,
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// missionVerifyDrive: the shipped mission verify chain in a real consumer — capture (local
// heuristic extraction, no network), the native-exit verifier with a REAL failing exit (refused,
// no evidence, the failed run journaled), a passing run (runBound), a review record, and a
// package-provenance receipt citing the verified artifact's own integrity; the retained records
// are read back from the mission events.
// ---------------------------------------------------------------------------
let missionVerifyPromise = null;
export const missionVerifyDrive = () => {
  if (!missionVerifyPromise) missionVerifyPromise = runMissionVerify().catch((e) => { missionVerifyPromise = null; throw e; });
  return missionVerifyPromise;
};
const readMissionEvents = (project, missionId) => {
  const dir = path.join(project, '.ukit', 'storage', 'mission', missionId);
  const out = [];
  for (const f of (fs.existsSync(dir) ? fs.readdirSync(dir) : [])) {
    if (!/^events(-\d+)?\.jsonl$/.test(f)) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { /* torn line */ }
    }
  }
  return out;
};
async function runMissionVerify() {
  const inst = await baseInstallDrive();
  const pack = await packProvenanceDrive();
  const project = inst.tracker.tmp('b45-project-mission');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b45missionMarker: true, toggles: {} }, null, 2)}\n`);
  const opts = { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 };
  const install = runUkit(inst.binPath, ['install'], opts);
  must(install.status === 0, 'the mission consumer installs cleanly');
  const PROMPT = 'Fix the flaky login retry bug in the auth module. Add regression tests for the token refresh path.';
  const capture = runUkit(inst.binPath, ['mission', 'capture', PROMPT], opts);
  must(capture.status === 0 && String(capture.stdout).includes('prompt captured'), `the capture records the prompt (${String(capture.stdout).slice(-200)})`);
  const missionId = JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId;
  must(/^M-/.test(String(missionId)), `the consumer names its active mission (${missionId})`);
  const status = runUkit(inst.binPath, ['mission', 'status'], opts);
  must(status.status === 0, '`ukit mission status` exits 0');
  const statusText = String(status.stdout);
  const acMatch = /(\d+) AC\(s\)/.exec(statusText);
  must(acMatch && Number(acMatch[1]) >= 2, `the captured prompt yields at least two ACs (got ${statusText.split('\n')[0]})`);
  const unverifiedReqs = /\(unverified: ([^)]*)\)/.exec(statusText)?.[1]?.split(/,\s*/) ?? [];
  must(unverifiedReqs.length >= 1 && unverifiedReqs.every((r) => /^R-\d+$/.test(r)), `the completion line names the unverified requirements (${unverifiedReqs.join(', ')})`);
  const acIds = readMissionEvents(project, missionId).filter((e) => e.kind === 'ac.add').map((e) => e.data?.ac?.id).filter((id) => /^AC-\d+$/.test(String(id)));
  must(acIds.length >= 2 && acIds.length === Number(acMatch[1]), `capture created the AC chain and status counts it (${acIds.join(', ')})`);
  const [ac1, ac2] = acIds;

  // (1) Applicable native-exit verifier, material variation A: a FAILING command.
  const bad = runUkit(inst.binPath, ['mission', 'verify', ac1, 'test', 'node -e "process.exit(3)"', '--run'], opts);
  must(bad.status === 1, `the failing run is refused with exit 1 (got ${bad.status})`);
  const badText = String(bad.stdout);
  must(badText.includes('exited 3'), 'the refusal names the observed exit code');
  must(badText.includes('no evidence recorded'), 'no evidence is recorded for the failing run');
  const eventsAfterBad = readMissionEvents(project, missionId);
  const badRuns = eventsAfterBad.filter((e) => e.kind === 'verify.run' && e.data?.observed?.exitCode === 3);
  must(badRuns.length === 1 && badRuns[0].data.status === 'failed', `the failed run is journaled with its observed exit code and status (${badRuns.length} journaled)`);
  must(String(badRuns[0].data.command).includes('process.exit(3)'), 'the journaled run keeps the exact command');

  // (2) Material variation B: a PASSING run gets recorded with its exit-code binding.
  const good = runUkit(inst.binPath, ['mission', 'verify', ac1, 'test', 'node -e 0', '--run', '--files', 'src/app.js'], opts);
  must(good.status === 0 && String(good.stdout).includes(`verified ${ac1} by test`), `the passing run records evidence (${String(good.stdout).slice(-200)})`);

  // (3) Review evidence through the same verifier entry point.
  const review = runUkit(inst.binPath, ['mission', 'verify', ac1, 'review', 'review: verify-chain behavior ok'], opts);
  must(review.status === 0 && String(review.stdout).includes(`verified ${ac1} by review`), `the review records evidence (${String(review.stdout).slice(-200)})`);

  // (4) Package provenance: the receipt cites the REAL verified artifact's own integrity.
  const receiptRef = `npm pack ${pack.tgzName} sha512-${pack.servedIntegrity.replace('sha512-', '')}`;
  const receipt = runUkit(inst.binPath, ['mission', 'verify', ac2, 'receipt', receiptRef], opts);
  must(receipt.status === 0 && String(receipt.stdout).includes(`verified ${ac2} by receipt`), `the package receipt records evidence (${String(receipt.stdout).slice(-300)})`);

  // Read back the retained task record: every record keeps command, evidence owner, exact status.
  const events = readMissionEvents(project, missionId);
  const acUpdates = events.filter((e) => e.kind === 'ac.update' && e.data?.evidence);
  const byKind = (kind) => acUpdates.map((e) => e.data.evidence).filter((r) => r.kind === kind);
  const testRecs = byKind('test');
  const reviewRecs = byKind('review');
  const receiptRecs = byKind('receipt');
  must(testRecs.length === 1, `exactly one test record is retained (got ${testRecs.length})`);
  must(reviewRecs.length === 1, `exactly one review record is retained (got ${reviewRecs.length})`);
  must(receiptRecs.length === 1, `exactly one receipt record is retained (got ${receiptRecs.length})`);
  const testRec = testRecs[0];
  must(testRec.ref === 'node -e 0' && testRec.runBound?.exitCode === 0 && testRec.runBound?.via === 'run', `the test record binds the real exit (${JSON.stringify(testRec.runBound ?? null)})`);
  must(testRec.status === 'passed' && testRec.command === 'node -e 0', 'the test record keeps its command and exact resulting status');
  must(typeof testRec.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(testRec.evidenceOwner), `the record keeps its evidence owner as a session digest (${String(testRec.evidenceOwner)})`);
  must(testRec.files?.includes('src/app.js') === true, 'the record binds the declared file');
  must(reviewRecs[0].ref === 'review: verify-chain behavior ok' && reviewRecs[0].runBound === undefined, 'the review record is retained without a run binding');
  must(receiptRecs[0].ref === receiptRef, 'the receipt record keeps the exact package-provenance ref');
  const failedStillLogged = events.some((e) => e.kind === 'verify.run' && e.data?.observed?.exitCode === 3);
  must(failedStillLogged, 'the failed run stays journaled after the passing one');
  const unboundWarning = String(receipt.stdout).includes('carries no run provenance');
  return {
    kind: 'mission-verify-record', inst, project, missionId, ac1, ac2, prompt: PROMPT,
    acCount: Number(acMatch[1]), statusLine: statusText.split('\n')[0],
    exits: { bad: bad.status, good: good.status, review: review.status, receipt: receipt.status },
    outputs: { bad: badText, good: String(good.stdout), review: String(review.stdout), receipt: String(receipt.stdout) },
    records: { test: testRec, review: reviewRecs[0], receipt: receiptRecs[0] },
    journaledRuns: events.filter((e) => e.kind === 'verify.run').map((e) => ({ status: e.data?.status, exitCode: e.data?.observed?.exitCode, command: e.data?.command })),
    receiptProvenance: { ref: receiptRef, integrity: pack.servedIntegrity, unboundWarning },
    observedLatest: inst.observedLatest,
  };
}
