// @test-size medium
// Self-contained helpers for the batch-41 lane 8 rows (installed consumer + real registry evidence
// + telemetry verify steps — LIVE class, b40 lane-8 continuation). Pattern mirrors the b40 lane-8
// machinery (reused by pattern, re-implemented locally — never imported across batch dirs):
// ledger row lookup over docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized
// master sentence, flip-safe gap ties, and memoized real drives shared by the per-row cases.
//
// The b41 lane-8 rows close directly against the REAL published 5.2.83 (already on npm at pool
// time — no publishGate, ZERO POST-PUBLISH rows in this pool: every row closes against the
// ALREADY-PUBLISHED candidate). Installs PIN @5.2.83 into clean temp consumers, but every channel
// binding is BUMP-TOLERANT: the live latest version is resolved at runtime from the consumer's
// package.json / npm view (semverAtLeast, never exact-equality on latest) — the registry may move
// mid-run, exactly like b40's live lane stayed green under 5.2.82 AND 5.2.83. The 10 V5-11 rows
// drive the real registry / authoritative provenance reconcile / exact-install / staged-ledger
// surfaces (scripts/release/publish-guard-core.mjs + staged-release-core.mjs) plus the real
// `ukit update` route (measured, prediction-guarded, representative-workload-compared). The 10
// V5-19 rows drive the INSTALLED 5.2.83 CLI (telemetry status/digest/timeline/export-support) over
// isolated temp PREFIX + HOME consumers, records validated by the installed copy's own shipped
// schema validator before they are written.
//
// Drives:
//   (i)    registryFacts / registryVersions / registryManifest: real read-only npm views over the
//          real host home.
//   (ii)   guardProvenanceDrive: the REAL publish-guard reconcile (checkRemoteProvenance over git
//          ls-remote + gh release view) run live and replayed against the real published 5.2.83,
//          its refusal teeth (usage exit 2, missing-evidence exit 1, unpublished candidate
//          git-tag/github-release refusals), and the real CLI handoff — read-only throughout.
//   (iii)  exactInstallDrive: exact `npm i -g @5.2.83` from the REAL registry into a clean temp
//          consumer; hermetic HOME seeded with template_user/playbooks.
//   (iv)   stagedAckDrive: the shipped staged-release ledger discipline driven offline over an
//          injected npm registry stub — intent before mutation, receipt after, never republishes.
//   (v)    updateConsumerDrive: the real published predecessor installed, earlier data + stored
//          settings seeded BEFORE the supported `ukit update --no-install` route over the real npm
//          registry, then the affected dependents verified (read-back) BEFORE the route is accepted
//          (resume path). Measures the route's wall time (updateMs).
//   (vi)   predictionUpdateDrive: a fresh consumer with a planted prediction/fake log claiming a
//          fake transition — the real route follows the registry authority, never the planted text.
//   (vii)  representativeUpdateDrive: an equivalent representative consumer (same predecessor
//          shape, same seeded state shape) with its own measured update route — the comparison
//          workload for the upgrade-graph time/resource rows.
//   (viii) telemetryConsumerDrive (V5-19 rows): a real observability store (segments + hook-latency
//          rows + mission goal-fold) read by the INSTALLED 5.2.83 CLI (status/digest/timeline/
//          export-support), records validated by the installed copy's own shipped schema validator
//          before they are written.
//   (ix)   minimalStoreDigestDrive: the installed copy digesting a fresh validator-gated store —
//          installed-package fixture evidence without the full telemetry drive.
//   (x)    emptyConsumerDrive: a fresh consumer with no store — the honest unobservable-part
//          status surface (missing observations visible with their exact prerequisite).
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const PKG = '@ngockhoale/ukit';
// Pool-time npm dist-tags latest (published 2026-12-20). Installs PIN this exact version from the
// real registry; channel/latest bindings stay bump-tolerant (semverAtLeast) everywhere else.
export const STAMP = '5.2.83';

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b41 lane8 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding (b35 gate-fix pattern, b37-b40 lane-6/8 reuse): between runs the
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
// the row's master sentence in pool-plan-b41.md §Lane 8 and hashes to that row's textSha16.
export const SENTENCES = {
  'V5-11:218': 'Resolve exactly where required validation for registry and real consumer evidence should happen before a downstream effect.',
  'V5-11:219': 'Reuse findings from unchanged evidence when they already establish the real behavior of exact npm installation and normal update.',
  'V5-11:220': 'Retain explicit requirement and scope references while changing exact npm installation and normal update.',
  'V5-11:249': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along actual installed packages, manifests, and updater.',
  'V5-11:251': 'Check that valid unaffected state remains usable when a material input to actual installed packages, manifests, and updater changes.',
  'V5-11:255': 'Confirm affected dependents are verified before accepting explicit tested predecessor-to-candidate route through normal ukit update on the integrated result.',
  'V5-11:257': 'Compare the intended and observed operation counts or side effects for supported upgrade graph where duplication is a meaningful risk.',
  'V5-11:258': 'Verify that logs, plans, or unsupported predictions are not used in place of explicit tested predecessor-to-candidate route through normal ukit update.',
  'V5-11:260': 'Compare any reported time or resource effect for supported upgrade graph against an equivalent representative workload.',
  'V5-11:265': 'Verify valid authorization identity and scope survive without expanding authority.',
  'V5-19:268': 'Reevaluate one task can be traced across events and actual receipts if material inputs change before final integration.',
  'V5-19:269': 'Treat an effect claimed for correlation and compact event schema as open until the actual authoritative result can be observed.',
  'V5-19:270': 'Confirm the relevant user-facing result or supported diagnostic of project, task, operation, and candidate identifiers is usable in the normal workflow.',
  'V5-19:271': 'Exercise project, task, operation, and candidate identifiers through a supported runtime boundary with the intended fixture and policy.',
  'V5-19:272': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along project, task, operation, and candidate identifiers.',
  'V5-19:273': 'Keep a missing authentic observation for correlation and compact event schema visible with an exact prerequisite rather than recording a pass.',
  'V5-19:274': 'Check that valid unaffected state remains usable when a material input to project, task, operation, and candidate identifiers changes.',
  'V5-19:275': 'When applicable, confirm correlation and compact event schema behaves correctly after the supported update or resume path.',
  'V5-19:276': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect one task can be traced across events and actual receipts.',
  'V5-19:277': 'Verify project, task, operation, and candidate identifiers uses the actual accepted master revision and compatible source or artifact scope where relevant.',
};

// textSha16 table — byte-copied from the b41 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b41/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any it() is registered.
export const ROW_SHA16 = {
  'V5-11:218': 'ff2f590fed566f24',
  'V5-11:219': '37fbf2d36befd7cb',
  'V5-11:220': 'd873d2f91f9c126a',
  'V5-11:249': '14b70fe7d5f289d9',
  'V5-11:251': 'f16288e5c4830e7b',
  'V5-11:255': '10417a3596abf8b2',
  'V5-11:257': 'cc7308db51a5b867',
  'V5-11:258': '36f7c0cb4522c701',
  'V5-11:260': '19f0b2415b85805b',
  'V5-11:265': 'b8885b10e9134ccb',
  'V5-19:268': '05177462b2c40f9a',
  'V5-19:269': '76d38369be6b9d41',
  'V5-19:270': 'dabf073f99a048c8',
  'V5-19:271': 'eb1f66e260b411dd',
  'V5-19:272': 'cefcad1e4c30a7f5',
  'V5-19:273': 'd055f2a086c74b9a',
  'V5-19:274': '8988e6337b770a5a',
  'V5-19:275': '44467be49343fac3',
  'V5-19:276': 'd6e26f8198d05cf3',
  'V5-19:277': 'c4632cd6727ef539',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b41 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b41 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b41 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b41 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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
// called by every driving it() before it touches a real surface.
export const assertSentence = (itemId, sentence) => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `assertSentence[${itemId}]: the driving test must pass the row's master sentence byte-exact (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  const actual = sha16(registered);
  must(actual === ROW_SHA16[itemId], `assertSentence[${itemId}]: master sentence hashes to lane8-rows.json textSha16 ${ROW_SHA16[itemId]} (got ${actual})`);
  return registered;
};

// Driving title (b41 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
// IS the row's master sentence and must byte-equal the SENTENCES entry (byte-exactness guard) —
// a drifted sentence throws before any it() is registered.
export const rowTitle = (itemId, sentence, drive = '') => {
  const registered = sentenceOf(itemId);
  must(String(sentence) === registered, `rowTitle sentence for ${itemId} must byte-equal the SENTENCES entry (got: ${JSON.stringify(String(sentence).slice(0, 140))})`);
  return `[${itemId}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};

// Identity + title contract (b36-b40 pattern): the sentence hashes to the ledger's own textSha,
// the row is in a drivable status, the it() title byte-contains the item id and the sentence
// verbatim.
export const expectRowIdentity = (itemId, title, label) => {
  const row = ledgerRow(itemId);
  const sentence = sentenceOf(itemId);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${itemId} hashes to the ledger textSha ${row.textSha}`);
  must(sha16(sentence) === ROW_SHA16[itemId], `${label}: master sentence for ${itemId} hashes to the lane8-rows.json textSha16 ${ROW_SHA16[itemId]}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(title).includes(`[${itemId}]`), `${label}: it() title carries the item id [${itemId}]`);
  must(String(title).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap ties (b34-b40 pattern): the exact fragment of the row's OWN recorded ledger gap
// text that names the proof shape the domain drive records. Asserted ONLY while the row is still
// partial — once the auditor-gated apply script flips the row, the tie is carried by the committed
// closure record.
export const GAP_TIE = {
  'V5-11:218': 'real registry/consumer evidence not proven',
  'V5-11:219': 'real registry/consumer evidence not proven',
  'V5-11:220': 'real registry/consumer evidence not proven',
  'V5-11:249': 'live observation on real installed consumer / registry not available',
  'V5-11:251': 'live observation on real installed consumer / registry not available',
  'V5-11:255': 'live observation on real installed consumer / registry not available',
  'V5-11:257': 'live observation on real installed consumer / registry not available',
  'V5-11:258': 'live observation on real installed consumer / registry not available',
  'V5-11:260': 'live observation on real installed consumer / registry not available',
  'V5-11:265': 'live observation on real installed consumer / registry not available',
  'V5-19:268': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:269': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:270': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:271': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:272': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:273': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:274': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:275': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:276': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:277': 'needs a live installed-consumer or real stalled-run observation',
};

export const expectGapTie = (itemId, label) => {
  const row = ledgerRow(itemId);
  const fragment = GAP_TIE[itemId];
  must(fragment, `gap tie registered for ${itemId}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${itemId} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

// ---------------------------------------------------------------------------
// Shared plumbing: temp tracking, real-home read-only snapshots, registry reads.
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-lane8-'));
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

// Remote-provenance runners that mirror the shipped runRemoteCommand exactly (execFileSync, utf8,
// bounded timeout, fail-closed error carrying the child's stderr) but restore the REAL host home
// for the child only. git/gh here stay strictly read-only (ls-remote + release view).
const realHomeRunner = (file) => (args) => {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
      env: realHomeEnv(),
    }).trim();
  } catch (error) {
    const stderr = error.stderr == null ? '' : String(error.stderr).trim();
    const status = Number.isInteger(error.status) ? `exit ${error.status}` : (error.code ?? 'failed');
    const message = error.message ?? '';
    const detail = [message, stderr && !message.includes(stderr) ? stderr : ''].filter(Boolean).join('\n');
    throw new Error(`${file} ${args.join(' ')} (${status})${detail ? `\n${detail}` : ''}`);
  }
};
export const remoteProvenanceRunners = () => ({ runGit: realHomeRunner('git'), runGh: realHomeRunner('gh') });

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
// Isolated installed-consumer plumbing (b37-b40 shape): `npm i -g` lands in a temp prefix, every
// `ukit` invocation runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the
// nested npm work of `ukit update` inherits the same isolation. The hermetic HOME is seeded with
// template_user/playbooks so the installed journeys see the shipped playbook set like a real
// installed user profile.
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
    `  console.log('B41CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B41CHILD:').pop().trim());
};

// The support-bundle gate (sanitizeForSupport) reject-stamps any record whose redaction_version is
// not the INSTALLED copy's shipped REDACTION_VERSION. The support-level rows therefore stamp every
// fixture with the installed copy's OWN constant, resolved from the installed published module
// (never hardcoded — bump-tolerant).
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

// Parse a real export-support bundle into its receipt facts (shipped support/1 surface): digest
// receipts are PSEUDONYMIZED per projection (`digest-<hex16>.md`, content `trace_id: ref-<hex16>`
// — raw ids never reach written bytes), the SUMMARY declares which digest is the failed one, and
// records.jsonl carries the same projection's pseudonymous trace refs so digest receipts are
// exactly cross-linkable to their source records receipt.
export const bundleReceipts = (bundleDir) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
  const summary = fs.readFileSync(path.join(bundleDir, 'SUMMARY.md'), 'utf8');
  const digestNames = Object.keys(manifest.files ?? {}).filter((n) => /^digest-.+\.md$/.test(n)).sort();
  const summaryDigestNames = [...summary.matchAll(/^- (digest-.+\.md) /gm)].map((m) => m[1]).sort();
  const failedDigestNames = [...summary.matchAll(/^- (digest-.+\.md) failed=true /gm)].map((m) => m[1]).sort();
  const recordsPath = path.join(bundleDir, 'records.jsonl');
  const recordTraceRefs = fs.existsSync(recordsPath)
    ? fs.readFileSync(recordsPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).trace_id)
    : null;
  return { manifest, summary, digestNames, summaryDigestNames, failedDigestNames, recordTraceRefs };
};

// ---------------------------------------------------------------------------
// exactInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a clean
// temp consumer. The install query pins the stamped candidate, so version equality is honest here;
// every LATEST-channel binding elsewhere stays bump-tolerant.
// ---------------------------------------------------------------------------
let exactInstallPromise = null;
export const exactInstallDrive = () => {
  if (!exactInstallPromise) exactInstallPromise = runExactInstall().catch((e) => { exactInstallPromise = null; throw e; });
  return exactInstallPromise;
};
async function runExactInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b41-prefix-exact');
  const home = tracker.tmp('b41-home-exact');
  const project = tracker.tmp('b41-project-exact');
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
  return { tracker, prefix, home, project, binPath, pkgRoot, installedPkg, registry, isoEnv, installedVersion: installedPkg.version };
}

// ---------------------------------------------------------------------------
// guardProvenanceDrive (V5-11 rows): the shipped publish-guard provenance check run LIVE (git
// ls-remote + gh release view against the real origin) and replayed, plus the shipped refusal
// teeth (usage exit 2; missing-evidence exit 1; unpublished candidate refusals) through the real
// CLI entry. Read-only against the real remote throughout.
// ---------------------------------------------------------------------------
export const GUARD_URL = new URL('../../../scripts/release/publish-guard-core.mjs', import.meta.url);
export const DEAD_REGISTRY = 'http://127.0.0.1:1';

let guardPromise = null;
export const guardProvenanceDrive = () => {
  if (!guardPromise) guardPromise = runGuardDrive().catch((e) => { guardPromise = null; throw e; });
  return guardPromise;
};
async function runGuardDrive() {
  const registry = await registryFacts();
  const guard = await import(GUARD_URL);

  // Operation replay: the same authoritative reconcile run twice over the same real remote state
  // (runners restore the real host home for the read-only git/gh children).
  const first = guard.checkRemoteProvenance(STAMP, remoteProvenanceRunners());
  const second = guard.checkRemoteProvenance(STAMP, remoteProvenanceRunners());
  must(first.ok === true, `the live provenance check passes for the published ${STAMP} (got ${JSON.stringify(first)})`);
  must(first.tag === `refs/tags/v${STAMP}`, `the live reconcile binds the real tag ref (got ${JSON.stringify(first.tag)})`);
  must(JSON.stringify(first) === JSON.stringify(second), 'the authoritative reconcile replay is byte-identical for unchanged evidence');

  // Refusal teeth through the real CLI entry: usage refusal exits 2; a missing-evidence run
  // refuses with exit 1 instead of fabricating a pass.
  const usage = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(usage.status === 2, `the guard usage refusal exits 2 (got ${usage.status})`);
  const scratch = tmpTracker().tmp('b41-guard-scratch');
  const refusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--verify-result', path.join(scratch, 'missing-verify.json'), '--review-receipt', path.join(scratch, 'missing-receipt.json')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(refusal.status === 1, `the missing-evidence refusal exits 1 (got ${refusal.status})`);
  must(String(refusal.stderr + refusal.stdout).includes('REFUSED'), 'the missing-evidence refusal names REFUSED verbatim');

  // In-process decision matrix over the SAME shipped logic: an unpublished candidate refuses at the
  // git-tag prerequisite (real remote read); a resolving tag with an unresolvable release refuses
  // at the github-release prerequisite (injected runner); injected missing evidence refuses
  // fail-closed. All fail before any downstream result exists.
  const unpublished = guard.checkRemoteProvenance('0.0.3', remoteProvenanceRunners());
  must(unpublished.ok === false && unpublished.prerequisite === 'git-tag', `an unpublished candidate refuses at the git-tag prerequisite (got ${JSON.stringify(unpublished)})`);
  must(String(unpublished.reason).includes('remote tag missing'), 'the unpublished refusal names the missing remote tag');
  const ghMissing = guard.checkRemoteProvenance(STAMP, {
    runGit: () => `${'b'.repeat(40)}\trefs/tags/v${STAMP}`,
    runGh: () => { throw new Error('gh: release unresolvable (injected)'); },
  });
  must(ghMissing.ok === false && ghMissing.prerequisite === 'github-release', `a resolving tag with no release refuses at the github-release prerequisite (got ${JSON.stringify(ghMissing)})`);
  const thrown = guard.checkRemoteProvenance(STAMP, {
    runGit: () => { throw new Error('injected: missing remote evidence'); },
    runGh: () => { throw new Error('injected: missing release evidence'); },
  });
  must(thrown.ok === false && thrown.prerequisite === 'git-tag', `injected missing evidence refuses fail-closed (got ${JSON.stringify(thrown)})`);
  must(String(thrown.reason).includes('remote git tag check failed'), 'the injected-failure refusal surfaces the underlying error verbatim');

  // CLI handoff of the same logic: the standalone read-only provenance check passes the published
  // candidate and refuses the unpublished one.
  const cliPass = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', STAMP], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  must(cliPass.status === 0, `the CLI --check-remote pass exits 0 for the published candidate (got ${cliPass.status})`);
  must(String(cliPass.stdout).includes(`PASS: remote provenance for v${STAMP}`), 'the CLI pass names the provenance PASS verbatim');
  const cliRefusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', '0.0.3'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  must(cliRefusal.status === 1, `the CLI --check-remote refusal exits 1 for the unpublished candidate (got ${cliRefusal.status})`);
  must(String(cliRefusal.stderr).includes('REFUSED'), 'the CLI refusal names REFUSED verbatim');

  return {
    kind: 'guard-provenance-record', provenance: first, replay: second, registry,
    usageStatus: usage.status, refusalStatus: refusal.status,
    refusalText: String(refusal.stderr) + String(refusal.stdout),
    unpublished, ghMissing, thrown,
    cli: { passStatus: cliPass.status, passText: String(cliPass.stdout), refusalStatus: cliRefusal.status, refusalText: String(cliRefusal.stderr) },
  };
}

// ---------------------------------------------------------------------------
// stagedAckDrive (V5-11 rows): the shipped staged-release ledger discipline driven offline over an
// injected npm registry stub — intent before mutation, receipt after, never republishes. Never
// touches the real registry (the npm function is the injected stub; no network).
// ---------------------------------------------------------------------------
let stagedPromise = null;
export const stagedAckDrive = () => {
  if (!stagedPromise) stagedPromise = runStagedAck().catch((e) => { stagedPromise = null; throw e; });
  return stagedPromise;
};
async function runStagedAck() {
  const staged = await import(new URL('../../../scripts/release/staged-release-core.mjs', import.meta.url));
  const tracker = tmpTracker();
  const scratch = tracker.tmp('b41-staged');
  const ledgerPath = path.join(scratch, 'staged-ledger.json');

  // In-memory npm registry stub factory: the npm function is injectable precisely so tests can
  // exercise the full staged decision matrix without any network or real publish. Each scenario
  // gets its own registry state so a publish in one never leaks into another.
  const makeStub = () => {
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
    return { fake, stubNpm };
  };
  const verify = (channel) => ({ ok: true, channel, isolated: true });

  // (1) The empty ledger reports 'not-started' — no state is ever reported without its receipt.
  const emptySummary = staged.describeRelease({ schema: 'ukit-staged-release/1', pkg: PKG, version: STAMP, steps: {} });

  // (2) The full staged run through the real shipped logic: publish-next -> verify-next ->
  //     promote-latest -> verify-latest, every mutation intent-then-receipt.
  const full = makeStub();
  const run = staged.runStagedRelease({ pkg: PKG, version: STAMP, npm: full.stubNpm, ledgerPath, verify, integrity: 'sha512-fakeintegrity' });
  must(run.ok === true, `the staged release run completes over the injected registry (${JSON.stringify(run.summary ?? {})})`);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const summary = staged.describeRelease(ledger);

  // (3) Refusal teeth: a version already on the registry WITHOUT a ledger intent refuses to
  //     publish over it — the staged acknowledgment never republishes.
  const conflictLedger = path.join(scratch, 'conflict-ledger.json');
  const conflict = staged.runStagedRelease({ pkg: PKG, version: STAMP, npm: full.stubNpm, ledgerPath: conflictLedger, verify });

  // (4) Adoption, never republish: a ledger that already INTENDED publish-next, over a registry
  //     that already holds the version, adopts the existing publication — zero publish calls, and
  //     the in-flight work stays attributed to its ORIGINAL controller's intent.
  const adoptStub = makeStub();
  adoptStub.stubNpm(['publish', '--tag', 'next']); // the version is already on this registry
  const adoptCallsBefore = adoptStub.fake.publishCalls;
  const adoptIntentAt = new Date().toISOString();
  const adoptLedgerPath = path.join(scratch, 'adopt-ledger.json');
  fs.writeFileSync(adoptLedgerPath, `${JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: STAMP, steps: { 'publish-next': { intent: adoptIntentAt } } }, null, 2)}\n`);
  const adopted = staged.runStagedRelease({ pkg: PKG, version: STAMP, npm: adoptStub.stubNpm, ledgerPath: adoptLedgerPath, verify });
  const adoptLedger = JSON.parse(fs.readFileSync(adoptLedgerPath, 'utf8'));
  const adoptSummary = staged.describeRelease(adoptLedger);
  must(adopted.ok === true && adoptSummary.adopted === true, `an unreceipted intent over an existing publication is adopted, not republished (${JSON.stringify(adoptSummary)})`);
  must(adoptStub.fake.publishCalls === adoptCallsBefore, `adoption performs zero publish calls (got ${adoptStub.fake.publishCalls - adoptCallsBefore} new)`);

  return {
    kind: 'staged-ack-record', stages: staged.STAGES, ledgerPath, emptySummary,
    run: { ok: run.ok, summary: run.summary },
    ledger, summary,
    conflict: { ok: conflict.ok, stage: conflict.stage, reason: conflict.reason, summary: conflict.summary },
    adoption: { ok: adopted.ok, summary: adoptSummary, publishCallsDelta: adoptStub.fake.publishCalls - adoptCallsBefore, originalIntentAt: adoptIntentAt, adoptLedger },
    stubCalls: { publish: full.fake.publishCalls, distTag: full.fake.distTagCalls },
  };
}

// ---------------------------------------------------------------------------
// Shared seeding for the update-route consumers: a real observability store (records validated by
// the INSTALLED copy's shipped validator before they are written), mission task state, stored
// settings, and hook-latency rows — identical shape for every consumer it seeds, so the two update
// routes (main + representative) run over equivalent workloads by construction.
// ---------------------------------------------------------------------------
export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';

export const seedUpdateConsumer = ({ project, pkgRoot, isoEnv, ids }) => {
  const { missionId, goalId, sessionId, traceOk, traceBad, jobId, settingsMarker } = ids;
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  // Stored settings: a config file the earlier installed copy generated in the consumer project.
  const settingsRel = '.ukit/storage/config.json';
  const settingsBytes = `${JSON.stringify({ lane8SettingsMarker: settingsMarker, toggles: { compact: true } }, null, 2)}\n`;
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
    '(mod) => { const recs = JSON.parse(process.env.B41_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B41_RECORDS: JSON.stringify(seedRecords) },
  );
  const seedInvalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(seedInvalid.length === 0, `every seeded pre-update record passes the shipped validator (invalid: ${JSON.stringify(seedInvalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${seedRecords.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const foldEntries = (map) => Object.entries(map);
  const seedFold = {
    v: 1, seq: 1, anchorId: `anchor-${sessionId}`,
    sessions: {
      [sessionId.replaceAll('-', '')]: {
        goal: { goalId, promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: foldEntries({
          [jobId]: { goalId, taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: seedNow - 60_000, heavy: 'test', status: 'running', ts: seedNow - 60_000 },
        }),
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
  return { seedRecords, seedNow, settingsRel, settingsBytes, latencyRows, latencyFile, foldFile, obsFile: path.join(project, OBS_SEGMENTS) };
};

// A shared update-route runner: install a real published predecessor, seed the consumer, run the
// supported `ukit update --no-install` route over the REAL npm registry, measure its wall time,
// and return the recorded route facts. `seedIds` distinguishes the consumers so their stores never
// share ids.
const runMeasuredUpdateRoute = async ({ tracker, seedIds, label }) => {
  const prefix = tracker.tmp(`b41-prefix-${label}`);
  const home = tracker.tmp(`b41-home-${label}`);
  const project = tracker.tmp(`b41-project-${label}`);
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

  const seeded = seedUpdateConsumer({ project, pkgRoot: pkgRootIn(prefix), isoEnv, ids: seedIds });
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });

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
  must(semverAtLeast(newVersion, STAMP), `the landed candidate is at the stamped support level ${STAMP} or later (got ${newVersion})`);
  const installedNow = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(installedNow.version === newVersion, 'the isolated prefix now really holds the landed candidate');

  // The RESUME path on the SAME consumer: already the latest, no second transition claimed.
  const resume = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 240_000 });
  must(resume.status === 0, `the post-update resume path completes (${String(resume.stderr).slice(-300)})`);
  must(String(resume.stdout).includes('(already the latest)'), 'the resume path reports the landed candidate as already the latest');
  must(!String(resume.stdout).includes('Updated:'), 'no second transition is claimed on the resume path');

  // Affected-dependents verification with the LANDED candidate's CLI, captured AFTER the route.
  const readBack = (sub, args = [], { timeoutMs: t = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, ...args], { home, prefix, cwd: project, timeoutMs: t });
    must(r.status === 0, `landed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRead = (sub, args = [], opts = {}) => JSON.parse(String(readBack(sub, ['--json', ...args], opts).stdout).trim());
  const statusAfter = jsonRead('status');
  const digestAfter = jsonRead('digest');
  const timelineAfter = jsonRead('timeline');
  must(statusAfter.segments.records === seeded.seedRecords.length, `the seeded records survive the update (status reads ${statusAfter.segments.records}, seeded ${seeded.seedRecords.length})`);
  must(digestAfter.traces_total === 2, `the digest over the surviving store still summarizes both traces (got ${digestAfter.traces_total})`);
  const pendingAfter = (timelineAfter.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  must(pendingAfter.includes(seedIds.jobId), `the task state's running job is still folded after the update (pending: ${JSON.stringify(pendingAfter)})`);
  const settingsAfter = fs.readFileSync(path.join(project, seeded.settingsRel), 'utf8');
  must(settingsAfter === seeded.settingsBytes, 'the stored settings file survives the supported update byte-identical');

  return {
    label, tracker, prefix, home, project, binPath, isoEnv, landedPkgRoot: pkgRootIn(prefix),
    predecessor, newVersion, updateMs, output: out, resumeOutput: String(resume.stdout),
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    seeded, statusAfter, digestAfter, timelineAfter, pendingAfter,
    settingsAfterBytes: settingsAfter,
    homeUntouched: true,
    readBack, jsonRead,
    drive: { isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true, seededBeforeUpdate: true, dependentsVerifiedBeforeAccept: true, fullResumePath: true },
  };
};

// ---------------------------------------------------------------------------
// updateConsumerDrive (V5-11 rows): the real published predecessor installed into an isolated
// prefix, earlier data + stored settings seeded BEFORE the supported route, the affected
// dependents verified with the landed CLI BEFORE the route is accepted, then the resume path.
// ---------------------------------------------------------------------------
let updateConsumerPromise = null;
export const updateConsumerDrive = () => {
  if (!updateConsumerPromise) updateConsumerPromise = runUpdateConsumer().catch((e) => { updateConsumerPromise = null; throw e; });
  return updateConsumerPromise;
};
async function runUpdateConsumer() {
  const tracker = tmpTracker();
  const route = await runMeasuredUpdateRoute({
    tracker, label: 'upd',
    seedIds: { missionId: 'M-b41-upd', goalId: 'G-b41-upd', sessionId: 'sess-b41-upd', traceOk: 'tr-b41-upd-ok', traceBad: 'tr-b41-upd-bad', jobId: 'jUpdB41Running', settingsMarker: 'b41-earlier-settings' },
  });
  return { kind: 'update-consumer-record', ...route };
}

// ---------------------------------------------------------------------------
// predictionUpdateDrive (V5-11:258): a fresh consumer with PLANTED logs/prediction claiming a fake
// transition — the real supported route must follow the registry authority, never the planted
// text, and the planted artifacts must be untouched by the route.
// ---------------------------------------------------------------------------
let predictionPromise = null;
export const predictionUpdateDrive = () => {
  if (!predictionPromise) predictionPromise = runPredictionUpdate().catch((e) => { predictionPromise = null; throw e; });
  return predictionPromise;
};
async function runPredictionUpdate() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b41-prefix-pred');
  const home = tracker.tmp('b41-home-pred');
  const project = tracker.tmp('b41-project-pred');
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const predecessor = sorted[sorted.lastIndexOf(latest) - 1];
  must(!sorted.includes('9.9.9'), 'the planted fake version 9.9.9 is not a real published version in the registry history');
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);
  // The PLANTED unsupported prediction: a plan + a fake route log claiming a transition the real
  // registry never published. If the route used logs/plans instead of observations, it would
  // report 9.9.9.
  const planRel = path.join('.ukit', 'storage', 'mission', 'plan-b41-fake-transition.md');
  const planBytes = '# b41 planted plan\n\nPREDICTION: ukit update transitions to 9.9.9.\n';
  const logRel = path.join('.ukit', 'storage', 'cache', 'fake-update-log.txt');
  const logBytes = 'Updated: 0.0.1 -> 9.9.9\n';
  fs.mkdirSync(path.join(project, path.dirname(planRel)), { recursive: true });
  fs.mkdirSync(path.join(project, path.dirname(logRel)), { recursive: true });
  fs.writeFileSync(path.join(project, planRel), planBytes);
  fs.writeFileSync(path.join(project, logRel), logBytes);
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });

  const beforeHome = homeSnapshot();
  const update = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  const afterHome = homeSnapshot();
  must(JSON.stringify(beforeHome) === JSON.stringify(afterHome), 'the real host home is untouched by the prediction-guarded route');
  must(update.status === 0, `the real route completes beside the planted prediction (${String(update.stderr).slice(-300)})`);
  const out = String(update.stdout);
  const matches = [...out.matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(matches.length === 1, `the route reports exactly one transition and it comes from the real registry, not the planted log (output: ${out.slice(-300)})`);
  must(matches[0][1] === predecessor && matches[0][2] !== predecessor, `the observed transition really starts at the installed predecessor ${predecessor}`);
  const landed = matches[0][2];
  must(!out.includes('9.9.9'), 'the route output never adopts the planted fake version 9.9.9');
  must(registry.versions.includes(landed), `the landed candidate ${landed} is a real published version in the registry history`);
  must(!out.includes(logBytes.trim()), 'the route output is not the planted fake log text');
  must(fs.readFileSync(path.join(project, planRel), 'utf8') === planBytes, 'the planted plan file is byte-identical after the route (never consumed, never rewritten)');
  must(fs.readFileSync(path.join(project, logRel), 'utf8') === logBytes, 'the planted fake log file is byte-identical after the route');
  const installedNow = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(installedNow.version === landed, 'the prefix really holds the observed (registry-authoritative) candidate');
  return {
    kind: 'prediction-update-record', tracker, predecessor, landed, plantedFake: '9.9.9',
    output: out, planRel, logRel, planBytes, logBytes,
    registry: { latest, source: registry.source }, installedVersion: installedNow.version,
  };
}

// ---------------------------------------------------------------------------
// representativeUpdateDrive (V5-11:260): an EQUIVALENT REPRESENTATIVE workload for the supported
// upgrade graph — a second fresh consumer with the same predecessor shape and the same seeded
// state shape, its own measured real update route over the real registry.
// ---------------------------------------------------------------------------
let representativePromise = null;
export const representativeUpdateDrive = () => {
  if (!representativePromise) representativePromise = runRepresentativeUpdate().catch((e) => { representativePromise = null; throw e; });
  return representativePromise;
};
async function runRepresentativeUpdate() {
  const tracker = tmpTracker();
  const route = await runMeasuredUpdateRoute({
    tracker, label: 'rep',
    seedIds: { missionId: 'M-b41-rep', goalId: 'G-b41-rep', sessionId: 'sess-b41-rep', traceOk: 'tr-b41-rep-ok', traceBad: 'tr-b41-rep-bad', jobId: 'jRepB41Running', settingsMarker: 'b41-rep-settings' },
  });
  return { kind: 'representative-update-record', ...route };
}

// ---------------------------------------------------------------------------
// minimalStoreDigestDrive (V5-11:249): the installed copy digesting a fresh validator-gated store —
// authorized scoped fixture evidence along the actual installed package, without the full
// telemetry drive.
// ---------------------------------------------------------------------------
let minimalStorePromise = null;
export const minimalStoreDigestDrive = () => {
  if (!minimalStorePromise) minimalStorePromise = runMinimalStore().catch((e) => { minimalStorePromise = null; throw e; });
  return minimalStorePromise;
};
async function runMinimalStore() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b41-project-minstore');
  const mk = (traceId, semantic, seq) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-min-${seq}`, trace_id: traceId, span_id: `span-m${seq}`,
    session_id: 'sess-b41-min', boot_id: 'boot-b41-min', writer_id: 'writer-b41-min',
    sequence: seq, wall_time_utc: new Date().toISOString(), monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal',
    payload: {}, redaction_version: 1,
  });
  const records = [mk('tr-b41-min', 'execution.started', 0), mk('tr-b41-min', 'execution.completed', 1)];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B41_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B41_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every minimal-store record passes the installed validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const r = runUkit(inst.binPath, ['telemetry', 'digest', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 });
  must(r.status === 0, `installed \`ukit telemetry digest\` exits 0 (stderr: ${String(r.stderr).slice(-300)})`);
  const digest = JSON.parse(String(r.stdout).trim());
  must(digest.coverage.records_read === records.length, `the installed copy digests exactly the scoped fixture store (got ${digest.coverage.records_read})`);
  return { kind: 'minimal-store-record', project, inst, records, digest, obsFile: path.join(project, OBS_SEGMENTS) };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-19): a real observability store + task state, read by the INSTALLED
// 5.2.83 CLI. Seeded records are validated by the INSTALLED copy's own schema validator before
// they are written, so a malformed fixture fails loudly, never silently.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b41-project-telemetry');
  // The shipped support gate stamps out any other redaction_version — seed with the installed
  // copy's own shipped constant so the support-level rows exercise the real projected path.
  const redactionVersion = supportRedactionVersion(inst);
  const buildRecord = (overrides) => ({
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: 1,
    record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
    trace_id: 'tr-b41-clean',
    span_id: null,
    session_id: 'sess-b41-obs',
    boot_id: 'boot-b41',
    writer_id: 'writer-b41',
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
    mk('tr-b41-clean', 'execution.started', 'span-a0', 0),
    mk('tr-b41-clean', 'tool.started', 'span-a1', 1, { privacy_class: 'sensitive', payload: {} }),
    mk('tr-b41-clean', 'tool.completed', 'span-a1', 2, { privacy_class: 'sensitive', payload: { duration_ms: 42 } }),
    mk('tr-b41-clean', 'execution.completed', 'span-a0', 3, { payload: { outcome: 'ok', duration_ms: 50 } }),
  ];
  const traceB = [
    mk('tr-b41-fail', 'execution.started', 'span-b0', 0),
    mk('tr-b41-fail', 'tool.failed', 'span-b1', 1, { privacy_class: 'sensitive', payload: { duration_ms: 7 } }),
    mk('tr-b41-fail', 'execution.failed', 'span-b0', 2, { payload: { duration_ms: 9 } }),
  ];
  const records = [...traceA, ...traceB];

  // Validate with the INSTALLED copy's validator — a malformed fixture fails the drive loudly.
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B41_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B41_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);

  // Task state the timeline folds: mission active + goal-fold with one running job (the pending
  // discovery the user-facing rows assert) and a completed dispatch.
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-b41-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-b41-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-b41-obs',
    sessions: {
      sessb41obs: {
        goal: { goalId: 'G-b41-obs', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: [{
          goalId: 'G-b41-obs', toolUseId: 'dDone', description: 'finished dispatch', subagentType: 'Explore',
          startedAt: now - 7 * 3600 * 1000, status: 'completed', ts: now - 7 * 3600 * 1000, endedAt: now - 6 * 3600 * 1000,
        }],
        jobs: [['jB41Running', { goalId: 'G-b41-obs', taskId: 'jB41Running', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }]],
        work: null, workTotal: 1,
      },
    },
  };
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/M-b41-obs/goal-fold.json'), `${JSON.stringify(fold, null, 2)}\n`);

  // The observability store: one open active segment holding both traces.
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Hook-latency rows (read COLD by buildTimeline): one session file, rows for both traces,
  // stamped with the goal/mission ids so the fold snapshot joins.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-b41-obs', missionId: 'M-b41-obs',
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    row('tr-b41-clean', 'span-a0', 0, 'ok', 3),
    row('tr-b41-clean', 'span-a1', 1, 'ok', 41),
    row('tr-b41-fail', 'span-b0', 0, 'ok', 2),
    row('tr-b41-fail', 'span-b1', 1, 'error', 8),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b41-obs.jsonl');
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  const run = (sub, args, { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === 0, `installed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());

  // The support path writes into the isolated HOME's Documents dir (the projector's real target)
  // — seeded here exactly like a macOS user profile has it, never the real host home.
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
  must(Number.isFinite(status0.support_lag_ms) && status0.support_lag_ms >= 0, `the baseline status carries a real support lag after the export (got ${status0.support_lag_ms})`);

  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion,
    seeded: { records: records.length, traces: ['tr-b41-clean', 'tr-b41-fail'], latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records },
    fold: { foldFile: path.join(project, '.ukit/storage/mission/M-b41-obs/goal-fold.json'), goalId: 'G-b41-obs', missionId: 'M-b41-obs', sessionKey: 'sessb41obs', jobId: 'jB41Running' },
    status0, digest0, timeline0, exportRun,
    jsonRun, run,
    now,
  };
}

// A fresh consumer project with NO observability store and NO support bundle: the clear
// unobservable-part status surface rows V5-19:269/273 require.
let emptyConsumerPromise = null;
export const emptyConsumerDrive = () => {
  if (!emptyConsumerPromise) emptyConsumerPromise = runEmptyConsumer().catch((e) => { emptyConsumerPromise = null; throw e; });
  return emptyConsumerPromise;
};
async function runEmptyConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b41-project-empty');
  must(!fs.existsSync(path.join(project, '.ukit')), 'the empty consumer really has no .ukit store yet');
  const run = (sub, args, { timeoutMs = 120_000, expectStatus = 0 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === expectStatus, `installed \`ukit telemetry ${sub}\` exits ${expectStatus} (got ${r.status}; stdout: ${String(r.stdout).slice(-200)} | stderr: ${String(r.stderr).slice(-200)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());
  return { kind: 'empty-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath, run, jsonRun };
}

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
        try { found.push({ path: p, json: JSON.parse(fs.readFileSync(p, 'utf8')) }); } catch { /* unreadable manifest is reported by the caller's absence */ }
      }
    }
  };
  walk(path.join(home, 'Documents', 'UKit Support'));
  return found;
};

// A validator-gated fixture record builder shared by the V5-19 rows (installed copy's own schema
// validator gates every record before it is written).
export const makeFixtureRecord = (drive, overrides) => {
  const base = {
    record_type: 'fact', semantic_name: 'execution.started', schema_version: 1,
    record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
    trace_id: 'tr-b41-clean', span_id: null, session_id: 'sess-b41-obs',
    boot_id: 'boot-b41', writer_id: 'writer-b41', sequence: 0,
    wall_time_utc: new Date().toISOString(), monotonic_ns: 0, importance: 'normal',
    privacy_class: 'internal', payload: {}, redaction_version: 1,
  };
  return { ...base, ...overrides };
};

export const validatedFixture = async (drive, rec, label) => {
  // Stamp with the drive's installed-copy redaction version: the support gate reject-stamps any
  // other value, and every fixture appended to the store must survive the real support path.
  const stamped = typeof drive.supportRedactionVersion === 'string'
    ? { ...rec, redaction_version: drive.supportRedactionVersion }
    : rec;
  const validation = installedModuleChild(
    path.join(drive.inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B41_RECORDS))',
    { ...drive.isoEnv, B41_RECORDS: JSON.stringify(stamped) },
  );
  must((validation?.errors ?? ['no verdict']).length === 0, `${label}: the fixture passes the installed copy's shipped validator (${JSON.stringify(validation?.errors)})`);
  return stamped;
};

