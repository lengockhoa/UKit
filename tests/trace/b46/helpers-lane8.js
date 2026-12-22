// helpers-lane8.js — batch 46, lane 8 (class=live, MIXED grammar: SENTENCES keyed the FULL item
// id '<V5-XX:NNN>', driving titles it(rowTitle('<V5-XX:NNN>', …))). Pool rows: the ten V5-11
// 370-379 rows (release guard / version-specific permission / owner publication authority) and
// the ten V5-19 370-379 rows (bounded storage and delayed sinks / existing logger, rotation, and
// asynchronous behavior).
//
// Every driving case runs REAL entry points — no tautologies:
//   (i)    registryFacts/registryVersions/registryManifest: read-only `npm view @ngockhoale/ukit`
//          reads against the real registry (5.2.83 published; bindings bump-tolerant, installs pin
//          the observed published version).
//   (ii)   baseInstallDrive: a real `npm i -g @ngockhoale/ukit@<pinned>` into a clean temp prefix
//          with a hermetic HOME, plus the real caller resolution of the installed bin.
//   (iii)  registryAuthorityDrive: the publication-authority boundary — negative controls (an
//          unpublished version is refused by `npm view` AND by a real install), and a real
//          `npm pack` whose served bytes hash to the registry's own dist.integrity.
//   (iv)   doctorPermissionDrive: the INSTALLED CLI's doctor permission surface (`--json`) over a
//          real consumer, with material input variations (valid mode, corrupt config, restored
//          baseline) and the version-specific update route (`ukit update --no-install`).
//   (v)    boundedStoreDrive: the INSTALLED copy's append-only segment store (retention.js /
//          recovery.js / readSegments.js) driven over scenario roots — validation gate, byte-cap
//          and age rotation, compression capability variation (stub zlib), an unavailable sink
//          (ioTimeoutMs 0 → io_timeout), the disabled hard-cap flip, truncated-tail recovery, the
//          missing-root no-ops, and a deterministic replay-parity baseline.
//   (vi)   missionVerifyDrive: the shipped mission verify chain in a real consumer — capture, a
//          REAL failing verify run (refused, journaled), a passing run, review, and a
//          package-provenance receipt citing the published artifact's registry integrity.
//
// Every number comes from the real run. Each driving case persists one evidence artifact per row
// (docs/release/evidence/v5-batch46-lane8-<V5-XX>-<NNN>.json) stamped with the observed published
// version and reads it back byte-identical.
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
export const BATCH = 'b46';

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b46 lane8 assertion failed: ${label}`); };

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
// the row's master sentence in pool-plan-b46.md §Lane 8 and hashes (RAW) to that row's textSha16.
export const SENTENCES = {
  'V5-11:370': 'Verify that the chosen implementation of actual owner publication authority respects concrete project, owner, and operation limits.',
  'V5-11:371': 'Verify actual caller resolution and artifact version before treating correct exact candidate published only under valid authority as installed-consumer evidence.',
  'V5-11:372': 'Link correct exact candidate published only under valid authority to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-11:373': 'Check the behavior of release guard and version-specific permission for a material input or capability variation covered by its contract.',
  'V5-11:374': 'Record any genuinely inapplicable case for actual owner publication authority with its actual scope condition.',
  'V5-11:375': 'Retain command, evidence owner, and exact resulting status for release guard and version-specific permission in the existing task record.',
  'V5-11:376': 'Reconcile receipt, actual result, and requested scope before finalizing actual owner publication authority.',
  'V5-11:377': 'Capture correct exact candidate published only under valid authority with a direct reference to the actual observed operation.',
  'V5-11:378': 'Inspect real case selection and result scope before calling actual owner publication authority verified.',
  'V5-11:379': 'Match the behavior of release guard and version-specific permission to its baseline where compatibility or measured improvement is claimed.',
  'V5-19:370': 'Verify that the chosen implementation of bounded storage and delayed sinks respects concrete project, owner, and operation limits.',
  'V5-19:371': 'Verify actual caller resolution and artifact version before treating logging remains bounded and work stays correct during sink failures as installed-consumer evidence.',
  'V5-19:372': 'Link logging remains bounded and work stays correct during sink failures to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-19:373': 'Check the behavior of existing logger, rotation, and asynchronous behavior for a material input or capability variation covered by its contract.',
  'V5-19:374': 'Record any genuinely inapplicable case for bounded storage and delayed sinks with its actual scope condition.',
  'V5-19:375': 'Retain command, evidence owner, and exact resulting status for existing logger, rotation, and asynchronous behavior in the existing task record.',
  'V5-19:376': 'Reconcile receipt, actual result, and requested scope before finalizing bounded storage and delayed sinks.',
  'V5-19:377': 'Capture logging remains bounded and work stays correct during sink failures with a direct reference to the actual observed operation.',
  'V5-19:378': 'Inspect real case selection and result scope before calling bounded storage and delayed sinks verified.',
  'V5-19:379': 'Match the behavior of existing logger, rotation, and asynchronous behavior to its baseline where compatibility or measured improvement is claimed.',
};

// textSha16 table — byte-copied from the b46 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any case is registered.
export const ROW_SHA16 = {
  'V5-11:370': 'e004fe90e7a848ae',
  'V5-11:371': '57cdae084c9aaef9',
  'V5-11:372': 'e409fe2e3b28a7d8',
  'V5-11:373': 'a5c2c0898a445e46',
  'V5-11:374': '7cf1dcbc70949d64',
  'V5-11:375': 'e5e71e74f0d83fbb',
  'V5-11:376': '5f0fdd15cd542bab',
  'V5-11:377': '5c7793aec70f172d',
  'V5-11:378': '4d1ae0fcb87699b4',
  'V5-11:379': '128d1214bfe49503',
  'V5-19:370': '622be64f21639d5c',
  'V5-19:371': '28a10f0f8e393aaa',
  'V5-19:372': 'b56912793adec358',
  'V5-19:373': '4d3a73415a282740',
  'V5-19:374': '795fa4be1199a272',
  'V5-19:375': '39d1c136e27c6881',
  'V5-19:376': 'db6bee9e111416df',
  'V5-19:377': 'eb2af4243206dcd7',
  'V5-19:378': '332fddbc4ec3d8c2',
  'V5-19:379': '2d55783819122743',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b46 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b46 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b46 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b46 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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

// Driving title (b46 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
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
  'V5-11:370': 'live observation on real installed consumer / registry not available',
  'V5-11:371': 'live observation on real installed consumer / registry not available',
  'V5-11:372': 'live observation on real installed consumer / registry not available',
  'V5-11:373': 'live observation on real installed consumer / registry not available',
  'V5-11:374': 'live observation on real installed consumer / registry not available',
  'V5-11:375': 'live observation on real installed consumer / registry not available',
  'V5-11:376': 'live observation on real installed consumer / registry not available',
  'V5-11:377': 'live observation on real installed consumer / registry not available',
  'V5-11:378': 'live observation on real installed consumer / registry not available',
  'V5-11:379': 'live observation on real installed consumer / registry not available',
  'V5-19:370': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:371': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:372': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:373': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:374': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:375': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:376': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:377': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:378': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:379': 'needs a live installed-consumer or real stalled-run observation',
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
// v5-batch46-lane8-<V5-XX>-<NNN>.json (':' -> '-'). Every artifact is stamped with the observed
// published version (the pinned install candidate + the live registry latest observed at runtime).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch46-lane8-${ws}-${id}.json`));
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b46-lane8-'));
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
  must(semverAtLeast(latest, STAMP), `the latest dist-tag is at or ahead of the stamp (latest ${latest}, stamp ${STAMP})`);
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
    `  console.log('B46CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B46CHILD:').pop().trim());
};

export const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
export const INSTALL_META_REL = '.claude/ukit/.ukit/install.json';

// ---------------------------------------------------------------------------
// baseInstallDrive: exact `npm i -g @ngockhoale/ukit@5.2.83` from the REAL registry into a clean
// temp consumer, with the real caller resolution of the installed bin and the artifact-version
// binding (installed manifest version == pinned query version == registry manifest version). The
// install query pins the stamped candidate, so version equality is honest here; every
// LATEST-channel binding elsewhere stays bump-tolerant.
// ---------------------------------------------------------------------------
let baseInstallPromise = null;
export const baseInstallDrive = () => {
  if (!baseInstallPromise) baseInstallPromise = runBaseInstall().catch((e) => { baseInstallPromise = null; throw e; });
  return baseInstallPromise;
};
async function runBaseInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b46-prefix-base');
  const home = tracker.tmp('b46-home-base');
  const registry = await registryFacts();
  const manifest = registryManifest(STAMP);
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${STAMP} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  // Exact binding: the install query pinned the stamped candidate, so equality is honest here.
  must(installedPkg.name === PKG && installedPkg.version === STAMP, `the exact install really is ${PKG}@${STAMP} (got ${installedPkg.name}@${installedPkg.version})`);
  must(manifest.name === PKG && manifest.version === STAMP, `the registry manifest names ${PKG}@${STAMP} (got ${manifest.name}@${manifest.version})`);
  const binPath = binIn(prefix);
  must(fs.existsSync(binPath), 'the installed package exposes the ukit bin link');
  // Real caller resolution: the shim the consumer actually executes resolves INTO the installed
  // package root — never into the development worktree or any other artifact.
  const binReal = fs.realpathSync(binPath);
  const pkgReal = fs.realpathSync(pkgRoot);
  must(binReal.startsWith(`${pkgReal}${path.sep}`), `the installed bin resolves inside the installed package root (bin ${binReal} vs pkg ${pkgReal})`);
  const runnerReal = fs.realpathSync(process.execPath);
  must(!binReal.startsWith(path.dirname(runnerReal)), 'the resolved caller is not a dev-worktree artifact');
  return {
    tracker, prefix, home, binPath, binRealPath: binReal, pkgRoot, pkgRealPath: pkgReal,
    installedPkg, registry, manifest, isoEnv, installedVersion: installedPkg.version,
    observedLatest: registry.version,
  };
}

// A disposable consumer project seeded with a marker + config, installed with the base CLI.
export const installConsumer = async (inst, label) => {
  const project = inst.tracker.tmp(`b46-project-${label}`);
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [`b46${label}Marker`]: true, toggles: {} }, null, 2)}\n`);
  const r = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  if (r.status !== 0) throw new Error(`ukit install in ${label} consumer failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(path.join(project, INSTALL_META_REL)), `the ${label} consumer recorded its install ledger`);
  return project;
};

// ---------------------------------------------------------------------------
// registryAuthorityDrive: the publication-authority boundary, observed on the real registry —
// the authoritative channel names ONE latest; a version outside the published set is refused by
// `npm view` AND by a real global install (nothing lands at the prefix); the pinned published
// candidate's SERVED bytes (real `npm pack`) hash to the registry's own dist.integrity, and a
// claim about different bytes never passes the same check. Real case selection (the full
// published version history) is inspected BEFORE any verification claim is recorded.
// ---------------------------------------------------------------------------
let authorityPromise = null;
export const registryAuthorityDrive = () => {
  if (!authorityPromise) authorityPromise = runRegistryAuthority().catch((e) => { authorityPromise = null; throw e; });
  return authorityPromise;
};
const BOGUS_VERSION = '99.99.99';
async function runRegistryAuthority() {
  const inst = await baseInstallDrive();
  const versions = await registryVersions();
  const manifest = registryManifest(STAMP);
  must(typeof manifest['dist.integrity'] === 'string' && manifest['dist.integrity'].startsWith('sha512-'), `the registry publishes a sha512 integrity for ${STAMP}`);
  must(typeof manifest['dist.tarball'] === 'string' && manifest['dist.tarball'].includes('/ukit/-/'), `the registry names the real tarball URL (${manifest['dist.tarball']})`);

  // Negative control A: an unpublished version is outside the authority scope for reads.
  const bogusView = npmViewSync(['view', `${PKG}@${BOGUS_VERSION}`, 'version'], { timeoutMs: 90_000 });
  must(bogusView.status !== 0, `npm view of the unpublished version ${BOGUS_VERSION} is refused (exit ${bogusView.status})`);

  // Negative control B: a real install of the unpublished version refuses and lands nothing.
  const prefixBogus = inst.tracker.tmp('b46-prefix-bogus');
  const homeBogus = inst.tracker.tmp('b46-home-bogus');
  const bogusInstall = npmSync(['i', '-g', `${PKG}@${BOGUS_VERSION}`, '--prefix', prefixBogus], {
    env: isolatedEnv({ home: homeBogus, prefix: prefixBogus }), timeoutMs: 300_000,
  });
  must(bogusInstall.status !== 0, `a real npm i -g of the unpublished version ${BOGUS_VERSION} is refused (exit ${bogusInstall.status})`);
  must(!fs.existsSync(binIn(prefixBogus)), 'the refused install lands no ukit bin at the target prefix');

  // The pinned published candidate: served bytes == the registry's own integrity description.
  const packDir = inst.tracker.tmp('b46-pack');
  const pack = npmSync(['pack', `${PKG}@${STAMP}`, '--pack-destination', packDir], { timeoutMs: 300_000 });
  if (pack.status !== 0) throw new Error(`npm pack ${PKG}@${STAMP} failed (${pack.status}): ${String(pack.stderr).slice(-400)}`);
  const tgzName = String(pack.stdout).trim().split('\n').pop().trim();
  const tgzPath = path.join(packDir, tgzName);
  must(fs.existsSync(tgzPath) && tgzName === `ngockhoale-ukit-${STAMP}.tgz`, `the registry serves the exact pinned candidate as ${tgzName}`);
  const servedIntegrity = `sha512-${sha512Base64FileSync(tgzPath)}`;
  must(servedIntegrity === manifest['dist.integrity'], `the served tarball's sha512 matches the registry dist.integrity (${servedIntegrity.slice(0, 24)}…)`);
  const tamperedIntegrity = `sha512-${sha512Base64FileSync(path.join(inst.pkgRoot, 'package.json'))}`;
  must(tamperedIntegrity !== servedIntegrity, 'the integrity check really discriminates (a different artifact never matches)');

  return {
    kind: 'registry-authority-record', inst, versions, manifest,
    publishedVersionCount: versions.versions.length, latest: versions.latest,
    pinnedVersion: STAMP, selectionScope: `pinned published candidate ${STAMP} (registry latest observed ${versions.latest})`,
    bogus: { version: BOGUS_VERSION, viewStatus: bogusView.status, installStatus: bogusInstall.status, binAbsent: !fs.existsSync(binIn(prefixBogus)) },
    integrity: { servedIntegrity, registryIntegrity: manifest['dist.integrity'], tamperedIntegrity, tarballUrl: manifest['dist.tarball'], tgzName, tgzPath },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// doctorPermissionDrive: the INSTALLED CLI's doctor permission surface over a real consumer —
// `ukit doctor --json` (machine surface: {permissions, flight_recorder}) with material input
// variations covered by its contract: (A) a valid declared permissionMode change
// (unattended default -> balanced), (B) a corrupt config (declared unreadable -> effective
// unknown + a failure, exit 1), (C) the corrective restore matching the baseline posture, plus
// the version-specific update route (`ukit update --no-install`) on a consumer already at the
// published latest. A bare (never-installed) project records the genuinely inapplicable host
// scope (present:false — no UKit-managed surface).
// ---------------------------------------------------------------------------
let doctorPromise = null;
export const doctorPermissionDrive = () => {
  if (!doctorPromise) doctorPromise = runDoctorPermission().catch((e) => { doctorPromise = null; throw e; });
  return doctorPromise;
};
const doctorJson = (inst, project) => {
  const r = runUkit(inst.binPath, ['doctor', '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  let parsed = null;
  let parseError = null;
  try { parsed = JSON.parse(String(r.stdout).trim()); } catch (e) { parseError = String(e.message); }
  must(parsed && parsed.permissions, `installed \`ukit doctor --json\` emits the permission report object (exit ${r.status}, parse: ${parseError ?? 'ok'}, stdout tail: ${String(r.stdout).slice(-200)})`);
  return { status: r.status, report: parsed.permissions, flight: parsed.flight_recorder ?? null };
};
async function runDoctorPermission() {
  const inst = await baseInstallDrive();
  const beforeHome = homeSnapshot();
  const project = await installConsumer(inst, 'doctor');
  must(homeSnapshot() && JSON.stringify(beforeHome) === JSON.stringify(homeSnapshot()), 'the real host home is untouched by the consumer install');
  const ledger = JSON.parse(fs.readFileSync(path.join(project, INSTALL_META_REL), 'utf8'));
  must(ledger.version === STAMP, `the install ledger records the installed candidate version (got ${ledger.version})`);
  const configPath = path.join(project, '.ukit/storage/config.json');
  const baselineConfigBytes = fs.readFileSync(configPath, 'utf8');

  // Baseline posture: fresh consumer, default declared mode.
  const baseline = doctorJson(inst, project);
  must(baseline.status === 0, `the baseline doctor run exits 0 (failures: ${JSON.stringify(baseline.report.failures ?? [])})`);
  must(baseline.report.declared === 'unattended' && baseline.report.effective === 'unattended', `the fresh consumer declares and enforces the default unattended mode (got ${baseline.report.declared} -> ${baseline.report.effective})`);
  must(Array.isArray(baseline.report.failures) && baseline.report.failures.length === 0, 'the baseline posture records no failures');
  must(baseline.report.hosts && Object.keys(baseline.report.hosts).length > 0, 'the report covers the host surfaces it manages');

  // Variation A (material input): a valid declared mode change is honored by the guard. The
  // alternate mode comes from the INSTALLED copy's own validation set (VALID_PERMISSION_MODES:
  // interactive | safe-auto | unattended in 5.2.83) — never assumed from the development tree.
  const validModes = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/runtimeConfig.js'),
    '(mod) => [...mod.VALID_PERMISSION_MODES]',
    inst.isoEnv,
  );
  const altMode = [...validModes].sort().find((m) => m !== 'unattended');
  must(typeof altMode === 'string' && altMode.length > 0, `the installed runtime offers a non-default permission mode to vary (valid: ${JSON.stringify(validModes)})`);
  fs.writeFileSync(configPath, `${JSON.stringify({ b46doctorMarker: true, toggles: {}, orchestration: { permissionMode: altMode } }, null, 2)}\n`);
  const balanced = doctorJson(inst, project);
  must(balanced.status === 0, `the alternate-mode (${altMode}) doctor run exits 0 (failures: ${JSON.stringify(balanced.report.failures ?? [])})`);
  must(balanced.report.declared === altMode && balanced.report.effective === altMode, `the declared mode change reaches the effective posture (got ${balanced.report.declared} -> ${balanced.report.effective})`);
  must(balanced.report.declared !== baseline.report.declared, 'the material input really changes the guard posture');

  // Variation B (corrupt input): an unreadable config degrades to unknown + a recorded failure.
  fs.writeFileSync(configPath, '{invalid-json');
  const corrupted = doctorJson(inst, project);
  must(corrupted.status === 1, `the corrupt-config doctor run exits 1 (got ${corrupted.status})`);
  must(corrupted.report.effective === 'unknown', `the unreadable declared mode degrades the effective posture to unknown (got ${corrupted.report.effective})`);
  must(Array.isArray(corrupted.report.failures) && corrupted.report.failures.length > 0, 'the corrupt input is recorded as a real failure, never silently defaulted');
  must(JSON.stringify(corrupted.report.failures).includes('corrupt-runtime-config'), 'the failure names the corrupt config as its cause (shipped vocabulary: corrupt-runtime-config)');

  // Corrective restore: the baseline posture is matched again after the fix.
  fs.writeFileSync(configPath, baselineConfigBytes);
  const restored = doctorJson(inst, project);
  must(restored.status === 0, `the restored doctor run exits 0 (failures: ${JSON.stringify(restored.report.failures ?? [])})`);
  const postureOf = (rep) => ({
    declared: rep.declared, effective: rep.effective,
    failures: JSON.stringify(rep.failures ?? []),
    hostKeys: Object.keys(rep.hosts ?? {}).sort(),
    hostPosture: Object.fromEntries(Object.entries(rep.hosts ?? {}).map(([h, i]) => [h, { present: i.present, enforcement: i.enforcement, effectiveMode: i.effectiveMode ?? null }])),
    checkLabels: (rep.checks ?? []).map((c) => c.label),
    allowUnsafeEval: rep.allowUnsafeEval,
  });
  const baselinePosture = postureOf(baseline.report);
  const restoredPosture = postureOf(restored.report);
  must(JSON.stringify(restoredPosture) === JSON.stringify(baselinePosture), 'the corrective restore matches the recorded baseline posture field-for-field');

  // The version-specific update route on a consumer already at the published latest.
  const update = runUkit(inst.binPath, ['update', '--no-install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 240_000 });
  must(update.status === 0, `installed \`ukit update --no-install\` completes (exit ${update.status}, stderr: ${String(update.stderr).slice(-300)})`);
  const updateOut = String(update.stdout);
  const alreadyLatest = updateOut.includes('(already the latest)');
  const updatedMatch = /Updated: (\d+\.\d+\.\d+) -> (\d+\.\d+\.\d+)/.exec(updateOut);
  must(alreadyLatest || (updatedMatch && semverAtLeast(updatedMatch[2], STAMP)), `the update route binds bump-tolerantly (already-latest=${alreadyLatest}, updated=${updatedMatch ? `${updatedMatch[1]} -> ${updatedMatch[2]}` : 'none'})`);

  // The genuinely inapplicable host scope: a bare project with no UKit-managed surface.
  const bare = inst.tracker.tmp('b46-bare-project');
  const bareRun = doctorJson(inst, bare);
  const absentHosts = Object.entries(bareRun.report.hosts ?? {}).filter(([, i]) => i.present === false).map(([h]) => h);
  must(absentHosts.length > 0, `the never-installed project records the inapplicable host scope (absent: ${absentHosts.join(', ')})`);

  return {
    kind: 'doctor-permission-record', inst, project, ledgerVersion: ledger.version,
    baseline: baselinePosture, altMode, alternate: postureOf(balanced.report), corrupted: { effective: corrupted.report.effective, failures: corrupted.report.failures }, restored: restoredPosture,
    exits: { baseline: baseline.status, alternate: balanced.status, corrupted: corrupted.status, restored: restored.status },
    update: { args: ['update', '--no-install'], alreadyLatest, updatedTo: updatedMatch ? updatedMatch[2] : null, outputTail: updateOut.slice(-300) },
    inapplicable: { project: 'bare (never installed)', absentHosts, scopeCondition: 'no UKit-managed surface exists — the host permission check has nothing to enforce' },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// boundedStoreDrive: the INSTALLED copy's append-only segment store driven over scenario roots —
// the real bounded-storage + delayed-sink implementation (retention.js appendRecord /
// rotateIfNeeded / enforceRetention, recovery.js recoverTail, readSegments.js readSegments).
// Scenarios: validation gate, byte-cap rotation (+ seq claim), empty-active no-op, age rotation,
// compression capability variation (stub zlib -> 'none'), unavailable sink (ioTimeoutMs 0 ->
// io_timeout), the disabled hard-cap flip, truncated-tail recovery, missing-root no-ops, and a
// deterministic replay-parity baseline across two fresh roots.
// ---------------------------------------------------------------------------
let boundedPromise = null;
export const boundedStoreDrive = () => {
  if (!boundedPromise) boundedPromise = runBoundedStore().catch((e) => { boundedPromise = null; throw e; });
  return boundedPromise;
};
const SEG_DRIVER_BODY = `
  const fs = require('node:fs');
  const path = require('node:path');
  const parent = process.env.B46_SEG_PARENT;
  const rv = Number(process.env.B46_RV);
  const mk = (n) => { const d = path.join(parent, n); fs.mkdirSync(d, { recursive: true }); return d; };
  // The shipped sidecar is per-format: a .zst payload pairs with NAME.meta.json; a plain
  // .jsonl payload REPLACES the extension (NAME.meta.json, no .jsonl inside).
  const metaOf = (n) => n.endsWith('.jsonl.zst') ? n + '.meta.json' : (n.endsWith('.jsonl') ? n.slice(0, -'.jsonl'.length) + '.meta.json' : n + '.meta.json');
  const rec = (i, extra = {}) => ({
    record_type: 'fact', semantic_name: 'execution.started', schema_version: 1,
    record_id: 'rec-b46-' + i, trace_id: 'tr-b46-seg', span_id: 'span-' + i,
    session_id: 'sess-b46-seg', boot_id: 'boot-b46-seg', writer_id: 'writer-b46-seg',
    sequence: i, wall_time_utc: new Date(Date.now() - 5000 + i).toISOString(),
    monotonic_ns: i * 1000000, importance: 'normal', privacy_class: 'internal',
    payload: {}, redaction_version: rv, ...extra,
  });
  // readSegments and recoverTail ship as their own modules (not retention.js re-exports) —
  // import them from the INSTALLED copy via the paths the parent passes in env.
  const rsm = await import(process.env.B46_READSEG_PATH);
  const rcm = await import(process.env.B46_RECOVERY_PATH);
  const drain = async (root) => { const it = rsm.readSegments(root); const ids = []; for await (const r of it) ids.push(r.record_id); return { ids, coverage: it.coverage, ok: it.ok }; };
  const out = {};
  // (1) clean appends + read-back
  const clean = mk('clean');
  out.cleanAppend = [await mod.appendRecord(clean, rec(0)), await mod.appendRecord(clean, rec(1)), await mod.appendRecord(clean, rec(2, { semantic_name: 'tool.completed', privacy_class: 'sensitive' }))];
  const c1 = await drain(clean);
  out.cleanRecords = c1.ids; out.cleanCoverage = c1.coverage; out.cleanOk = c1.ok;
  // (2) validation gate: a schema-invalid envelope is refused, not stored
  out.invalid = await mod.appendRecord(clean, { record_type: 'fact' });
  // (3) byte-cap rotation: seal, seq claim, active replaced, then the empty-active no-op
  const rot = mk('rotate');
  await mod.appendRecord(rot, rec(0));
  await mod.appendRecord(rot, rec(1));
  const r1 = await mod.rotateIfNeeded(rot, { maxSegmentBytes: 400 });
  out.byteRotate = { ok: r1.ok, rotated: r1.rotated, name: r1.name ?? null };
  if (r1.rotated) {
    out.byteClaimExists = fs.existsSync(path.join(rot, String(r1.name).split('-').slice(0, 2).join('-') + '.claim'));
    out.byteActiveGone = !fs.existsSync(path.join(rot, 'active.jsonl'));
    out.byteMeta = JSON.parse(fs.readFileSync(path.join(rot, metaOf(r1.name)), 'utf8'));
  }
  out.emptyRotate = await mod.rotateIfNeeded(rot, {});
  // (4) compression capability variation: a stub zlib without zstd seals uncompressed
  await mod.appendRecord(rot, rec(2));
  await mod.appendRecord(rot, rec(3));
  const r2 = await mod.rotateIfNeeded(rot, { maxSegmentBytes: 400, zlib: {} });
  out.stubRotate = { ok: r2.ok, rotated: r2.rotated, name: r2.name ?? null };
  out.stubMeta = r2.rotated ? JSON.parse(fs.readFileSync(path.join(rot, metaOf(r2.name)), 'utf8')) : null;
  const def = mk('defroot');
  await mod.appendRecord(def, rec(0));
  await mod.appendRecord(def, rec(1));
  const r3 = await mod.rotateIfNeeded(def, { maxSegmentBytes: 400 });
  out.defRotate = { ok: r3.ok, rotated: r3.rotated, name: r3.name ?? null };
  out.defMeta = r3.rotated ? JSON.parse(fs.readFileSync(path.join(def, metaOf(r3.name)), 'utf8')) : null;
  // (5) age rotation with an injectable clock
  const age = mk('ageroot');
  await mod.appendRecord(age, rec(0));
  out.ageRotate = await mod.rotateIfNeeded(age, { maxSegmentAgeMs: 1000, now: Date.now() + 60000 });
  // (6) unavailable sink: ioTimeoutMs 0 -> the bounded IO seam refuses with a static reason
  const un = mk('unavail');
  out.unavailableSink = await mod.appendRecord(un, rec(0), { ioTimeoutMs: 0 });
  // (7) the bounded cap: sealed facts evict before the store disables; the active
  // segment is never evicted, so a cap below the active size flips disabled.
  const dis = mk('disable');
  await mod.appendRecord(dis, rec(0));
  await mod.appendRecord(dis, rec(1), { maxSegmentBytes: 400 }); // append-time rotation seals rec(0)
  out.retentionEvict = await mod.enforceRetention(dis, { maxTotalBytes: 500 });
  out.retentionCap = await mod.enforceRetention(dis, { maxTotalBytes: 1 });
  out.disabledAppend = await mod.appendRecord(dis, rec(2));
  // (8) truncated-tail recovery: the complete prefix survives, the partial row is dropped
  const tail = mk('tail');
  await mod.appendRecord(tail, rec(0));
  await mod.appendRecord(tail, rec(1));
  await mod.appendRecord(tail, rec(2));
  const ap = path.join(tail, 'active.jsonl');
  const lines = fs.readFileSync(ap, 'utf8').split('\\n').filter(Boolean);
  fs.writeFileSync(ap, lines.slice(0, 2).join('\\n') + '\\n' + lines[2].slice(0, Math.floor(lines[2].length / 2)));
  out.recoverTail = await rcm.recoverTail(ap, {});
  const t1 = await drain(tail);
  out.tailRecords = t1.ids; out.tailCoverage = t1.coverage; out.tailOk = t1.ok;
  // (9) genuinely inapplicable scope: no store at all
  const missing = path.join(parent, 'absent-child');
  out.missingRotate = await mod.rotateIfNeeded(missing, {});
  out.missingRetention = await mod.enforceRetention(missing, {});
  // (10) replay-parity baseline: the identical sequence on two fresh roots
  const sig = async () => {
    const d = mk('replay-' + Math.random().toString(36).slice(2, 8));
    await mod.appendRecord(d, rec(0));
    await mod.appendRecord(d, rec(1));
    const rr = await mod.rotateIfNeeded(d, { maxSegmentBytes: 400 });
    const meta = rr.rotated ? JSON.parse(fs.readFileSync(path.join(d, metaOf(rr.name)), 'utf8')) : null;
    const dr = await drain(d);
    return {
      rotated: rr.rotated,
      seq: rr.name ? String(rr.name).split('-')[1] : null,
      compression: meta ? meta.compression : null,
      checksumPrefix: meta ? String(meta.checksum).slice(0, 2) : null,
      recordCount: dr.ids.length,
      claimExists: rr.name ? fs.existsSync(path.join(d, String(rr.name).split('-').slice(0, 2).join('-') + '.claim')) : null,
    };
  };
  out.replayA = await sig();
  out.replayB = await sig();
  return out;
`;
async function runBoundedStore() {
  const inst = await baseInstallDrive();
  const segParent = inst.tracker.tmp('b46-seg-parent');
  const redactionVersion = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    inst.isoEnv,
  );
  // The store modules the child imports live INSIDE the installed package — real caller resolution.
  const storePath = path.join(inst.pkgRoot, 'src/core/observability/segments/retention.js');
  must(fs.realpathSync(storePath).startsWith(`${inst.pkgRealPath}${path.sep}`), `the segment store is imported from the installed package root (${storePath})`);
  const readSegPath = path.join(inst.pkgRoot, 'src/core/observability/segments/readSegments.js');
  must(fs.realpathSync(readSegPath).startsWith(`${inst.pkgRealPath}${path.sep}`), `the segment reader is imported from the installed package root (${readSegPath})`);
  const recoveryPath = path.join(inst.pkgRoot, 'src/core/observability/segments/recovery.js');
  must(fs.realpathSync(recoveryPath).startsWith(`${inst.pkgRealPath}${path.sep}`), `the segment recovery module is imported from the installed package root (${recoveryPath})`);
  const res = installedModuleChild(storePath, `(async (mod) => { ${SEG_DRIVER_BODY} })`, {
    ...inst.isoEnv,
    B46_SEG_PARENT: segParent,
    B46_RV: String(redactionVersion),
    B46_READSEG_PATH: readSegPath,
    B46_RECOVERY_PATH: recoveryPath,
  });

  // (1) clean appends land and read back in order.
  for (const [i, a] of res.cleanAppend.entries()) must(a.ok === true && a.written === true, `clean append ${i} lands (got ${JSON.stringify(a)})`);
  must(JSON.stringify(res.cleanRecords) === JSON.stringify(['rec-b46-0', 'rec-b46-1', 'rec-b46-2']), `the store reads back every appended record in order (got ${JSON.stringify(res.cleanRecords)})`);
  must(res.cleanOk === true && res.cleanCoverage.corrupt_lines === 0, 'the clean read is undegraded');
  // (2) the validation gate refuses a schema-invalid envelope with its errors.
  must(res.invalid.ok === false && res.invalid.reason === 'invalid_record' && Array.isArray(res.invalid.errors) && res.invalid.errors.length > 0, `the validation gate refuses an invalid envelope with typed errors (got ${JSON.stringify(res.invalid)})`);
  // (3) the byte cap rotates: sealed segment, seq claim never released, active replaced.
  must(res.byteRotate.ok === true && res.byteRotate.rotated === true, `the byte cap rotates the active segment (got ${JSON.stringify(res.byteRotate)})`);
  must(/^seg-\d+-[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.jsonl(\.zst)?$/.test(res.byteRotate.name), `the sealed segment carries the shipped name contract (got ${res.byteRotate.name})`);
  must(res.byteClaimExists === true, 'the seq claim file exists — a sequence is never reused');
  must(res.byteActiveGone === true, 'the active segment is replaced by the seal');
  must(res.byteMeta && typeof res.byteMeta.checksum === 'string' && res.byteMeta.checksum.length > 0, 'the sealed segment sidecar carries its integrity checksum');
  must(res.emptyRotate.ok === true && res.emptyRotate.rotated === false, 'rotating an empty active is the documented no-op');
  // (4) the compression capability variation really changes the seal format.
  must(res.stubRotate.rotated === true && /\.jsonl$/.test(res.stubRotate.name), `the stub-zlib capability seal stays uncompressed on disk (got ${res.stubRotate.name})`);
  must(res.stubMeta && res.stubMeta.compression === 'none', `the stub-zlib seal records compression 'none' (got ${JSON.stringify(res.stubMeta?.compression)})`);
  must(res.defRotate.rotated === true && ['zst', 'none'].includes(res.defMeta?.compression), `the default seal records the runtime's real compression (got ${JSON.stringify(res.defMeta?.compression)})`);
  // (5) the age cap rotates under an injectable clock.
  must(res.ageRotate.ok === true && res.ageRotate.rotated === true, `the age cap rotates the active segment (got ${JSON.stringify(res.ageRotate)})`);
  // (6) the unavailable sink refuses with a static reason and stores nothing.
  must(res.unavailableSink.ok === false && res.unavailableSink.reason === 'io_timeout', `the unavailable sink is refused with the static io_timeout reason (got ${JSON.stringify(res.unavailableSink)})`);
  must(!fs.existsSync(path.join(segParent, 'unavail', 'active.jsonl')), 'the refused sink writes no partial record');
  // (7) the hard total cap flips the store disabled — bounded, never silent growth.
  must(res.retentionEvict.ok === true && res.retentionEvict.expired >= 1 && res.retentionEvict.disabled === false, `a workable cap evicts the sealed fact without disabling (got ${JSON.stringify(res.retentionEvict)})`);
  must(res.retentionCap.ok === true && res.retentionCap.disabled === true, `a cap below the active size flips the store disabled (got ${JSON.stringify(res.retentionCap)})`);
  must(res.disabledAppend.ok === false && res.disabledAppend.reason === 'disabled', `every append after the flip is refused as disabled (got ${JSON.stringify(res.disabledAppend)})`);
  // (8) truncated-tail recovery: the complete prefix survives, the partial row is dropped and counted.
  must(res.recoverTail.ok === true && res.recoverTail.recovered === true && res.recoverTail.droppedLines === 1 && res.recoverTail.droppedBytes > 0, `the partial tail row is dropped with its real byte count (got ${JSON.stringify(res.recoverTail)})`);
  must(JSON.stringify(res.tailRecords) === JSON.stringify(['rec-b46-0', 'rec-b46-1']), `the complete prefix survives recovery untouched (got ${JSON.stringify(res.tailRecords)})`);
  must(res.tailOk === true && res.tailCoverage.partial_tail_bytes === 0, `no partial tail bytes remain after recovery (got ${JSON.stringify(res.tailCoverage)})`);
  // (9) the missing-root scope is the documented no-op.
  must(res.missingRotate.ok === true && res.missingRotate.rotated === false, `rotating a missing store is a clean no-op (got ${JSON.stringify(res.missingRotate)})`);
  must(res.missingRetention.ok === true && res.missingRetention.expired === 0 && res.missingRetention.disabled === false, `retention over a missing store is a clean no-op (got ${JSON.stringify(res.missingRetention)})`);
  // (10) replay parity: the identical sequence produces the identical observable signature.
  must(JSON.stringify(res.replayA) === JSON.stringify(res.replayB), `the rotation behavior matches its own baseline across fresh roots (${JSON.stringify(res.replayA)} vs ${JSON.stringify(res.replayB)})`);
  must(res.replayA.rotated === true && res.replayA.claimExists === true && res.replayA.recordCount === 2, `the replayed baseline is itself real (got ${JSON.stringify(res.replayA)})`);

  return {
    kind: 'bounded-store-record', inst, segParent, storePath, redactionVersion, res,
    caseSelection: ['clean-appends', 'validation-gate', 'byte-cap-rotation', 'empty-active-noop', 'compression-capability', 'age-rotation', 'unavailable-sink', 'disabled-hard-cap', 'truncated-tail-recovery', 'missing-root-noop', 'replay-parity'],
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// missionVerifyDrive: the shipped mission verify chain in a real consumer — capture (local
// heuristic extraction, no network), the verifier with a REAL failing exit (refused, no evidence,
// journaled), a passing run (runBound), a review record, and a package-provenance receipt citing
// the PUBLISHED artifact's registry integrity (the real served bytes bound by
// registryAuthorityDrive); the retained records are read back from the mission events.
// ---------------------------------------------------------------------------
let missionPromise = null;
export const missionVerifyDrive = () => {
  if (!missionPromise) missionPromise = runMissionVerify().catch((e) => { missionPromise = null; throw e; });
  return missionPromise;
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
  const auth = await registryAuthorityDrive();
  const inst = auth.inst;
  const project = inst.tracker.tmp('b46-project-mission');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b46missionMarker: true, toggles: {} }, null, 2)}\n`);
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

  // (1) A REAL failing verify run: refused, no evidence, journaled with its observed exit.
  const bad = runUkit(inst.binPath, ['mission', 'verify', ac1, 'test', 'node -e "process.exit(3)"', '--run'], opts);
  must(bad.status === 1, `the failing run is refused with exit 1 (got ${bad.status})`);
  const badText = String(bad.stdout);
  must(badText.includes('exited 3'), 'the refusal names the observed exit code');
  must(badText.includes('no evidence recorded'), 'no evidence is recorded for the failing run');
  const eventsAfterBad = readMissionEvents(project, missionId);
  const badRuns = eventsAfterBad.filter((e) => e.kind === 'verify.run' && e.data?.observed?.exitCode === 3);
  must(badRuns.length === 1 && badRuns[0].data.status === 'failed', `the failed run is journaled with its observed exit code and status (${badRuns.length} journaled)`);
  must(String(badRuns[0].data.command).includes('process.exit(3)'), 'the journaled run keeps the exact command');

  // (2) A passing run gets recorded with its exit-code binding.
  const good = runUkit(inst.binPath, ['mission', 'verify', ac1, 'test', 'node -e 0', '--run', '--files', 'src/app.js'], opts);
  must(good.status === 0 && String(good.stdout).includes(`verified ${ac1} by test`), `the passing run records evidence (${String(good.stdout).slice(-200)})`);

  // (3) Review evidence through the same verifier entry point.
  const review = runUkit(inst.binPath, ['mission', 'verify', ac1, 'review', 'review: verify-chain behavior ok'], opts);
  must(review.status === 0 && String(review.stdout).includes(`verified ${ac1} by review`), `the review records evidence (${String(review.stdout).slice(-200)})`);

  // (4) Package provenance: the receipt cites the PUBLISHED artifact's registry integrity.
  const receiptRef = `${PKG}@${STAMP} registry dist.integrity ${auth.integrity.servedIntegrity}`;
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
    unverifiedReqs, requirementIds: unverifiedReqs,
    exits: { bad: bad.status, good: good.status, review: review.status, receipt: receipt.status },
    outputs: { bad: badText, good: String(good.stdout), review: String(review.stdout), receipt: String(receipt.stdout) },
    records: { test: testRec, review: reviewRecs[0], receipt: receiptRecs[0] },
    journaledRuns: events.filter((e) => e.kind === 'verify.run').map((e) => ({ status: e.data?.status, exitCode: e.data?.observed?.exitCode, command: e.data?.command })),
    receiptProvenance: { ref: receiptRef, integrity: auth.integrity.servedIntegrity, tarballUrl: auth.integrity.tarballUrl, unboundWarning },
    observedLatest: inst.observedLatest,
  };
}
