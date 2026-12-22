// helpers-lane8.js — batch 47, lane 8 (class=live, MIXED grammar: SENTENCES keyed the FULL item
// id '<V5-XX:NNN>', driving titles it(rowTitle('<V5-XX:NNN>', …))). Pool rows: the ten V5-11
// 395-406 rows (registry publication / reconcile-replay / predecessor update / platform selection)
// and the ten V5-19 393-402 rows (telemetry lifecycle diagnosis / owner events and gate
// observations / stop-resume-authorization trace).
//
// Every driving case runs REAL entry points — no tautologies:
//   (i)    registryFacts/registryVersions/registryManifest: read-only `npm view @ngockhoale/ukit`
//          reads against the real registry (5.2.83 published; bindings bump-tolerant, installs pin
//          the observed published version).
//   (ii)   baseInstallDrive: a real `npm i -g @ngockhoale/ukit@<pinned>` into a clean temp prefix
//          with a hermetic HOME, plus the real caller resolution of the installed bin.
//   (iii)  registryAuthorityDrive: the publication-authority boundary — negative controls (an
//          unpublished version is refused by `npm view` AND by a real install, with the verbatim
//          npm error recorded), a real `npm pack` whose served bytes hash to the registry's own
//          dist.integrity, and a publication-stability check (the stamped candidate appears
//          exactly once in the registry history and the latest channel does not move).
//   (iv)   reconcileReplayDrive: authoritative npm reconcile and operation replay — reinstalling
//          the pinned candidate is idempotent, and after a shipped file is removed the replay
//          restore restores it byte-identical from the registry artifact.
//   (v)    doctorPermissionDrive: the INSTALLED CLI's doctor permission surface (`--json`) over a
//          real consumer, with material input variations (valid mode, corrupt config, restored
//          baseline), the version-specific update route (`ukit update --no-install`), and the
//          genuinely inapplicable bare-project scope.
//   (vi)   missionVerifyDrive: the shipped mission verify chain in a real consumer — capture, a
//          REAL failing verify run (refused, journaled), a passing run, review, and a
//          package-provenance receipt citing the published artifact's registry integrity.
//   (vii)  predecessorUpdateDrive: install the real published PREDECESSOR of the live latest,
//          provision a marked consumer, then run the real `ukit update` and observe the upgrade
//          plus the preserved consumer state (marker config + install ledger + usable CLI).
//   (viii) compilerFreePlatformDrive: the installed artifact carries no native build surface
//          (no gypfile, no install hooks, no binding.gyp / .node artifacts), its engines floor
//          is met by the running node, and the CLI really executes on this platform.
//   (ix)   lifecycleDiagnosisDrive: the INSTALLED telemetry diagnosis surface — `ukit telemetry
//          status --json` before/after appending authentic owner events through the installed
//          segment store gate, the gate's refusal of an invalid envelope, corruption read-gaps,
//          the shipped semantic-state vocabulary (stopped/blocked states), the trusted no-result
//          bare-project read, and one real active mission job.
//
// Every number comes from the real run. Each driving case persists one evidence artifact per row
// (docs/release/evidence/v5-batch47-lane8-<V5-XX>-<NNN>.json) stamped with the observed published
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
export const BATCH = 'b47';

// Plain assertion (not a framework expect) so the drives also run standalone under node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b47 lane8 assertion failed: ${label}`); };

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
  const seg = (s) => String(s).split('.').map((n) => parseInt(n, 10) || 0);
  const [a1, a2, a3] = seg(a);
  const [b1, b2, b3] = seg(b);
  return a1 - b1 || a2 - b2 || a3 - b3;
};

// ---------------------------------------------------------------------------
// Ledger rows, master sentences, flip-safe gap ties, driving titles.
// ---------------------------------------------------------------------------
// Master sentences (exact) — keyed the FULL item id (mixed-lane grammar). Each entry byte-equals
// the row's master sentence in pool-plan-b47.md §Lane 8 and hashes (RAW) to that row's textSha16.
export const SENTENCES = {
  'V5-11:395': 'Link committed effect detected without a redundant publication to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-11:396': 'Check the behavior of authoritative npm reconcile and operation replay for a material input or capability variation covered by its contract.',
  'V5-11:397': 'Record any genuinely inapplicable case for uncertain publishing acknowledgment with its actual scope condition.',
  'V5-11:398': 'Retain command, evidence owner, and exact resulting status for authoritative npm reconcile and operation replay in the existing task record.',
  'V5-11:399': 'Reconcile receipt, actual result, and requested scope before finalizing uncertain publishing acknowledgment.',
  'V5-11:400': 'Capture committed effect detected without a redundant publication with a direct reference to the actual observed operation.',
  'V5-11:401': '[Verify Registry and real consumer evidence] Prove intended package available and genuinely usable through npm at the actual support level claimed by this workstream.',
  'V5-11:404': 'Exercise supported predecessor update using the actual npm candidate.',
  'V5-11:405': 'Observe the feature and preserved state in installed execution.',
  'V5-11:406': 'Verify applicable compiler-free platform selection.',
  'V5-19:393': 'Verify that the chosen implementation of sTOP, resume, and authorization trace respects concrete project, owner, and operation limits.',
  'V5-19:394': 'Verify actual caller resolution and artifact version before treating diagnosis distinguishes stopped, blocked, and ready states as installed-consumer evidence.',
  'V5-19:395': 'Link diagnosis distinguishes stopped, blocked, and ready states to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-19:396': 'Check the behavior of authentic owner events and gate observations for a material input or capability variation covered by its contract.',
  'V5-19:397': 'Record any genuinely inapplicable case for sTOP, resume, and authorization trace with its actual scope condition.',
  'V5-19:398': 'Retain command, evidence owner, and exact resulting status for authentic owner events and gate observations in the existing task record.',
  'V5-19:399': 'Reconcile receipt, actual result, and requested scope before finalizing sTOP, resume, and authorization trace.',
  'V5-19:400': 'Capture diagnosis distinguishes stopped, blocked, and ready states with a direct reference to the actual observed operation.',
  'V5-19:401': '[Verify Useful diagnostic journey] Prove diagnosis reaches exact cause and safe next eligible action at the actual support level claimed by this workstream.',
  'V5-19:402': 'Diagnose one real active job or trusted no-result condition.',
};

// textSha16 table — byte-copied from the b47 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/lane8-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any case is registered.
export const ROW_SHA16 = {
  'V5-11:395': '6df0792977916cb6',
  'V5-11:396': '768b3688ae014799',
  'V5-11:397': 'a954a0644843081c',
  'V5-11:398': '6b116679c7de0374',
  'V5-11:399': '6a503b83abb825c1',
  'V5-11:400': 'fc212fc90ea6d154',
  'V5-11:401': '2943a373cfd356f1',
  'V5-11:404': '3a81e318b20fb213',
  'V5-11:405': '9896496bcea16b6b',
  'V5-11:406': '956c9fb77bc6c01d',
  'V5-19:393': '2e6bcf98a304dae6',
  'V5-19:394': '6074c9c1c8d3f7c6',
  'V5-19:395': 'a05407b694eee6c0',
  'V5-19:396': '0bf2ec698831c73e',
  'V5-19:397': '8788ce978a134086',
  'V5-19:398': 'ea2b4570540988b8',
  'V5-19:399': '9535ff49703b6c5e',
  'V5-19:400': 'e149ab547e9bd15f',
  'V5-19:401': '94b54811e4bdf759',
  'V5-19:402': 'ada64e943aaaef6d',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b47 lane8 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b47 lane8 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b47 lane8 helper: master sentence for ${item} hashes to ${actual}, lane8-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b47 lane8 helper: SENTENCES is missing the master sentence for ${item}`);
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

// Driving title (b47 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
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
  'V5-11:395': 'live observation on real installed consumer / registry not available',
  'V5-11:396': 'live observation on real installed consumer / registry not available',
  'V5-11:397': 'live observation on real installed consumer / registry not available',
  'V5-11:398': 'live observation on real installed consumer / registry not available',
  'V5-11:399': 'live observation on real installed consumer / registry not available',
  'V5-11:400': 'live observation on real installed consumer / registry not available',
  'V5-11:401': 'live observation on real installed consumer / registry not available',
  'V5-11:404': 'live observation on real installed consumer / registry not available',
  'V5-11:405': 'live observation on real installed consumer / registry not available',
  'V5-11:406': 'live observation on real installed consumer / registry not available',
  'V5-19:393': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:394': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:395': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:396': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:397': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:398': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:399': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:400': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:401': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:402': 'needs a live installed-consumer or real stalled-run observation',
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
// v5-batch47-lane8-<V5-XX>-<NNN>.json (':' -> '-'). Every artifact is stamped with the observed
// published version (the pinned install candidate + the live registry latest observed at runtime).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch47-lane8-${ws}-${id}.json`));
};
// Secrets never reach an artifact. The recorded env is an ALLOWLIST of the few vars the evidence
// needs to identify its runtime (PATH/HOME/PREFIX/tmp/UKIT_*/npm_config_*) — the parent env is
// never copied wholesale, and any secret-shaped key or value is dropped.
const ENV_ALLOWLIST = [/^PATH$/, /^HOME$/, /^PREFIX$/, /^TMPDIR$/, /^LANG$/, /^TZ$/, /^UKIT_/, /^npm_config_/];
const SECRET_KEY_RE = /(token|secret|credential|password|_auth|auth[._-])/i;
export const redactEnv = (env) => {
  const out = {};
  for (const [k, v] of Object.entries(env ?? {})) {
    if (SECRET_KEY_RE.test(k)) continue;
    if (!ENV_ALLOWLIST.some((re) => re.test(k))) continue;
    if (SECRET_KEY_RE.test(String(v))) continue;
    out[k] = String(v);
  }
  return out;
};
// Sink net for every evidence write: secret-shaped keys are dropped entirely (never a redacted
// placeholder carrying the key name), everything else is walked recursively.
const SECRET_FIELD_RE = /(token|api_?key|secret|credential|password|bearer|_auth|auth[._-])/i;
const stripSecrets = (value) => {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_FIELD_RE.test(k)) continue;
      out[k] = stripSecrets(v);
    }
    return out;
  }
  return value;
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
    ...stripSecrets(payload),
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b47-lane8-'));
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
    `  console.log('B47CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B47CHILD:').pop().trim());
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
  const prefix = tracker.tmp('b47-prefix-base');
  const home = tracker.tmp('b47-home-base');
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
  const project = inst.tracker.tmp(`b47-project-${label}`);
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [`b47${label}Marker`]: true, toggles: {} }, null, 2)}\n`);
  const r = runUkit(inst.binPath, ['install'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  if (r.status !== 0) throw new Error(`ukit install in ${label} consumer failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(path.join(project, INSTALL_META_REL)), `the ${label} consumer recorded its install ledger`);
  return project;
};

// ---------------------------------------------------------------------------
// registryAuthorityDrive: the publication-authority boundary, observed on the real registry —
// the authoritative channel names ONE latest; a version outside the published set is refused by
// `npm view` (with the verbatim error recorded for the scope condition) AND by a real global
// install (nothing lands at the prefix); the pinned published candidate's SERVED bytes (real
// `npm pack`) hash to the registry's own dist.integrity; and the publication is stable: the
// stamped candidate appears EXACTLY ONCE in the registry history and the latest channel does not
// move across the whole drive window (no redundant publication, none created here).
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

  // Publication stability: the committed effect exists exactly once — no redundant publication.
  const stampOccurrences = versions.versions.filter((v) => v === STAMP).length;
  must(stampOccurrences === 1, `the stamped candidate appears exactly once in the registry history (got ${stampOccurrences} occurrences)`);
  const latestAfter = await (async () => {
    const r = npmViewSync(['view', PKG, 'dist-tags.latest', '--json'], { timeoutMs: 90_000 });
    if (r.status !== 0 || !r.stdout) throw new Error(`npm view dist-tags.latest failed (${r.status}): ${String(r.stderr).slice(-300)}`);
    const parsed = JSON.parse(r.stdout);
    const v = typeof parsed === 'object' && parsed !== null ? parsed['dist-tags.latest'] : parsed;
    must(typeof v === 'string' && /^\d+\.\d+\.\d+/.test(v), `the re-read latest is a real version (got ${JSON.stringify(v)})`);
    return v;
  })();
  must(latestAfter === versions.latest, `the latest channel does not move across the drive window (${versions.latest} -> ${latestAfter})`);

  // Negative control A: an unpublished version is outside the authority scope for reads — the
  // verbatim refusal is recorded so the acknowledgment carries its actual scope condition.
  const bogusView = npmViewSync(['view', `${PKG}@${BOGUS_VERSION}`, 'version'], { timeoutMs: 90_000 });
  must(bogusView.status !== 0, `npm view of the unpublished version ${BOGUS_VERSION} is refused (exit ${bogusView.status})`);
  const bogusStderr = String(bogusView.stderr).trim();

  // Negative control B: a real install of the unpublished version refuses and lands nothing.
  const prefixBogus = inst.tracker.tmp('b47-prefix-bogus');
  const homeBogus = inst.tracker.tmp('b47-home-bogus');
  const bogusInstall = npmSync(['i', '-g', `${PKG}@${BOGUS_VERSION}`, '--prefix', prefixBogus], {
    env: isolatedEnv({ home: homeBogus, prefix: prefixBogus }), timeoutMs: 300_000,
  });
  must(bogusInstall.status !== 0, `a real npm i -g of the unpublished version ${BOGUS_VERSION} is refused (exit ${bogusInstall.status})`);
  must(!fs.existsSync(binIn(prefixBogus)), 'the refused install lands no ukit bin at the target prefix');

  // The pinned published candidate: served bytes == the registry's own integrity description.
  const packDir = inst.tracker.tmp('b47-pack');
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
    stampOccurrences, latestAfter, pinnedVersion: STAMP,
    selectionScope: `pinned published candidate ${STAMP} (registry latest observed ${versions.latest})`,
    bogus: { version: BOGUS_VERSION, viewStatus: bogusView.status, stderr: bogusStderr, installStatus: bogusInstall.status, binAbsent: !fs.existsSync(binIn(prefixBogus)) },
    integrity: { servedIntegrity, registryIntegrity: manifest['dist.integrity'], tamperedIntegrity, tarballUrl: manifest['dist.tarball'], tgzName, tgzPath },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// reconcileReplayDrive: authoritative npm reconcile and operation replay over a material input
// variation — reinstalling the pinned candidate over an existing install reconciles (exit 0, the
// version and the authoritative description are unchanged), and after a shipped file is REMOVED
// from the installed tree the replay really restores it byte-identical from the registry
// artifact (the capability variation the reconcile contract covers).
// ---------------------------------------------------------------------------
let replayPromise = null;
export const reconcileReplayDrive = () => {
  if (!replayPromise) replayPromise = runReconcileReplay().catch((e) => { replayPromise = null; throw e; });
  return replayPromise;
};
async function runReconcileReplay() {
  const inst = await baseInstallDrive();
  const manifestBefore = registryManifest(STAMP);
  const victimRel = 'src/core/status.js';
  const victimPath = path.join(inst.pkgRoot, victimRel);
  must(fs.existsSync(victimPath), `the shipped file the replay must reconcile exists in the installed tree (${victimRel})`);
  const victimBytesBefore = fs.readFileSync(victimPath);

  // Replay 1: the same authoritative install over the existing tree reconciles cleanly.
  const replay1 = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', inst.prefix], { env: inst.isoEnv, timeoutMs: 300_000 });
  must(replay1.status === 0, `the replay install of ${PKG}@${STAMP} exits 0 (got ${replay1.status})`);
  const pkgAfter1 = JSON.parse(fs.readFileSync(path.join(inst.pkgRoot, 'package.json'), 'utf8'));
  must(pkgAfter1.version === STAMP, `the reconciled tree still names the pinned version (got ${pkgAfter1.version})`);

  // Material input variation: remove a shipped file, then replay the same operation.
  fs.rmSync(victimPath);
  must(!fs.existsSync(victimPath), 'the removed shipped file is really gone before the replay');
  const replay2 = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', inst.prefix], { env: inst.isoEnv, timeoutMs: 300_000 });
  must(replay2.status === 0, `the post-damage replay install exits 0 (got ${replay2.status})`);
  must(fs.existsSync(victimPath), 'the replay restores the removed shipped file');
  const victimBytesAfter = fs.readFileSync(victimPath);
  must(victimBytesAfter.equals(victimBytesBefore), 'the restored file is byte-identical to the artifact the registry served');

  // Reconcile of the authoritative description: the registry receipt is stable across the replay.
  const manifestAfter = registryManifest(STAMP);
  must(manifestAfter['dist.integrity'] === manifestBefore['dist.integrity'], 'the registry integrity description is unchanged across the replay');
  const pkgAfter2 = JSON.parse(fs.readFileSync(path.join(inst.pkgRoot, 'package.json'), 'utf8'));
  must(pkgAfter2.version === STAMP, 'the installed artifact version is unchanged after the capability variation');

  return {
    kind: 'reconcile-replay-record', inst, victimRel,
    victimRestoredByteIdentical: victimBytesAfter.equals(victimBytesBefore),
    replayExits: { first: replay1.status, afterDamage: replay2.status },
    installedVersions: { before: STAMP, afterReplay1: pkgAfter1.version, afterReplay2: pkgAfter2.version },
    integrityBefore: manifestBefore['dist.integrity'], integrityAfter: manifestAfter['dist.integrity'],
    commands: [`npm i -g ${PKG}@${STAMP} --prefix <temp>`, `npm i -g ${PKG}@${STAMP} --prefix <temp> (after removing ${victimRel})`],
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
  fs.writeFileSync(configPath, `${JSON.stringify({ b47doctorMarker: true, toggles: {}, orchestration: { permissionMode: altMode } }, null, 2)}\n`);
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
  const bare = inst.tracker.tmp('b47-bare-project');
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
  const project = inst.tracker.tmp('b47-project-mission');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ b47missionMarker: true, toggles: {} }, null, 2)}\n`);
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

// ---------------------------------------------------------------------------
// predecessorUpdateDrive: exercise the supported predecessor update using the ACTUAL npm
// candidate — install the real published predecessor of the live latest (picked from the
// registry's own version history, hard-pinned), provision a marked consumer with it, then run
// the real `ukit update` (full install route) and observe: the upgrade lands the newer version
// at the prefix, and the consumer's own state (marker config value + install ledger + usable
// doctor surface) is preserved through installed execution.
// ---------------------------------------------------------------------------
let predecessorPromise = null;
export const predecessorUpdateDrive = () => {
  if (!predecessorPromise) predecessorPromise = runPredecessorUpdate().catch((e) => { predecessorPromise = null; throw e; });
  return predecessorPromise;
};
async function runPredecessorUpdate() {
  const versions = await registryVersions();
  const latest = versions.latest;
  const idx = versions.versions.indexOf(latest);
  must(idx > 0, `the live latest has a real published predecessor in the registry history (${latest} at index ${idx} of ${versions.versions.length})`);
  const predecessor = versions.versions[idx - 1];
  must(compareSemver(predecessor, latest) < 0, `the predecessor is strictly older than the live latest (${predecessor} < ${latest})`);

  const tracker = tmpTracker();
  const prefix = tracker.tmp('b47-prefix-pred');
  const home = tracker.tmp('b47-home-pred');
  seedPlaybooks(home);
  const isoEnv = isolatedEnv({ home, prefix });
  const installPred = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (installPred.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${installPred.status}): ${String(installPred.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const predPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  must(predPkg.version === predecessor, `the pinned predecessor really installed (got ${predPkg.version})`);
  const binPath = binIn(prefix);
  must(fs.existsSync(binPath), 'the predecessor exposes the ukit bin link');

  const project = tracker.tmp('b47-project-pred');
  fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
  const MARKER_KEY = 'b47predecessorPreservedState';
  const MARKER_VALUE = `preserved-through-${predecessor}-to-latest`;
  fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), `${JSON.stringify({ [MARKER_KEY]: MARKER_VALUE, toggles: {} }, null, 2)}\n`);
  const install = runUkit(binPath, ['install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  must(install.status === 0, `the predecessor consumer installs cleanly (exit ${install.status})`);
  const ledgerPath = path.join(project, INSTALL_META_REL);
  must(fs.existsSync(ledgerPath), 'the predecessor consumer recorded its install ledger');
  const ledgerBefore = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const configPath = path.join(project, '.ukit/storage/config.json');
  const configBefore = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  must(configBefore[MARKER_KEY] === MARKER_VALUE, 'the marker state exists before the update');

  // The REAL update (full install route) against the live latest channel.
  const update = runUkit(binPath, ['update'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  must(update.status === 0, `installed \`ukit update\` completes on the real candidate (exit ${update.status}, stderr: ${String(update.stderr).slice(-300)})`);
  const updateOut = String(update.stdout);
  const alreadyLatest = updateOut.includes('(already the latest)');
  const updatedMatch = /Updated: (\d+\.\d+\.\d+) -> (\d+\.\d+\.\d+)/.exec(updateOut);
  must(alreadyLatest || (updatedMatch && updatedMatch[1] === predecessor && semverAtLeast(updatedMatch[2], latest)), `the update output names the real transition (already-latest=${alreadyLatest}, updated=${updatedMatch ? `${updatedMatch[1]} -> ${updatedMatch[2]}` : 'none'})`);
  const target = updatedMatch ? updatedMatch[2] : predecessor;
  must(semverAtLeast(target, latest), `the update target is at or ahead of the live latest (${target} >= ${latest})`);
  const postPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  must(postPkg.version === target, `the prefix now serves the updated artifact version (got ${postPkg.version})`);

  // Preserved state in installed execution: the marker value survives, the ledger is current,
  // and the CLI still runs its diagnosis surface on the consumer.
  const configAfter = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  must(configAfter[MARKER_KEY] === MARKER_VALUE, `the preserved marker state survives the update (${MARKER_KEY})`);
  must(fs.existsSync(ledgerPath), 'the install ledger still exists after the update');
  const ledgerAfter = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const doctor = runUkit(binPath, ['doctor', '--json'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  let doctorParsed = null;
  try { doctorParsed = JSON.parse(String(doctor.stdout).trim()); } catch { /* recorded as null */ }
  must(doctor.status === 0 && doctorParsed?.permissions, `the updated installation still runs its diagnosis surface (exit ${doctor.status})`);

  return {
    kind: 'predecessor-update-record', tracker, prefix, home, project, binPath, pkgRoot,
    predecessor, latest, target,
    updateOutput: updateOut.slice(-400),
    alreadyLatest, updatedFrom: updatedMatch ? updatedMatch[1] : null, updatedTo: target,
    postInstalledVersion: postPkg.version,
    preserved: { markerKey: MARKER_KEY, markerValue: configAfter[MARKER_KEY], markerPreserved: configAfter[MARKER_KEY] === MARKER_VALUE, ledgerBefore, ledgerAfter },
    doctorPostUpdate: { exit: doctor.status, declared: doctorParsed?.permissions?.declared ?? null, effective: doctorParsed?.permissions?.effective ?? null },
    observedLatest: latest,
  };
}

// ---------------------------------------------------------------------------
// compilerFreePlatformDrive: the applicable compiler-free platform selection, observed on the
// INSTALLED artifact — the package declares no native build surface (no gypfile flag, no
// preinstall/install/postinstall hooks), the installed tree contains no binding.gyp and no
// compiled .node addons, the engines floor is met by the running node, and the CLI really
// executes on this platform (version + doctor diagnosis surfaces exit 0).
// ---------------------------------------------------------------------------
let platformPromise = null;
export const compilerFreePlatformDrive = () => {
  if (!platformPromise) platformPromise = runCompilerFreePlatform().catch((e) => { platformPromise = null; throw e; });
  return platformPromise;
};
const semverFloor = (range) => {
  // Shipped floors may be partial ("Node >=20" declares no dotted triple) — pad to a full triple.
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(range));
  return m ? `${m[1]}.${m[2] ?? 0}.${m[3] ?? 0}` : null;
};
async function runCompilerFreePlatform() {
  const inst = await baseInstallDrive();
  const pkg = inst.installedPkg;
  const scripts = pkg.scripts ?? {};
  const buildHooks = ['preinstall', 'install', 'postinstall'].filter((k) => typeof scripts[k] === 'string' && scripts[k].length > 0);
  must(buildHooks.length === 0, `the installed package declares no native build hooks (got ${JSON.stringify(buildHooks)})`);
  must(pkg.gypfile !== true, 'the installed package is not flagged as a gypfile');
  const tree = treeSnapshot(inst.pkgRoot);
  const gypFiles = tree.filter((p) => p === 'binding.gyp' || p.endsWith('/binding.gyp'));
  const nodeAddons = tree.filter((p) => p.endsWith('.node'));
  must(gypFiles.length === 0 && nodeAddons.length === 0, `the installed tree carries no native build surface (binding.gyp: ${gypFiles.length}, .node addons: ${nodeAddons.length})`);
  const engines = pkg.engines?.node ?? null;
  must(typeof engines === 'string' && engines.length > 0, `the installed package declares its node engine range (${JSON.stringify(engines)})`);
  const floor = semverFloor(engines);
  must(floor && semverAtLeast(process.version.replace(/^v/, ''), floor), `the running node ${process.version} satisfies the declared engine floor ${floor}`);
  // The platform the selection applies to really runs the CLI without any compiler.
  const versionRun = runUkit(inst.binPath, ['version'], { home: inst.home, prefix: inst.prefix, cwd: inst.tracker.tmp('b47-platform-cwd'), timeoutMs: 120_000 });
  must(versionRun.status === 0 && String(versionRun.stdout).includes(STAMP), `the installed CLI executes on this platform and reports its version (${String(versionRun.stdout).slice(0, 60)})`);
  const doctorRun = runUkit(inst.binPath, ['doctor', '--json'], { home: inst.home, prefix: inst.prefix, cwd: inst.tracker.tmp('b47-platform-cwd2'), timeoutMs: 300_000 });
  let doctorParsed = null;
  try { doctorParsed = JSON.parse(String(doctorRun.stdout).trim()); } catch { /* recorded as null */ }
  must(doctorRun.status === 0 && doctorParsed?.permissions, `the doctor diagnosis surface also runs compiler-free (exit ${doctorRun.status})`);
  return {
    kind: 'compiler-free-platform-record', inst: { ...inst, isoEnv: redactEnv(inst.isoEnv) },
    platform: { platform: process.platform, arch: process.arch, node: process.version },
    engines: { declared: engines, floor, satisfied: true },
    noBuildHooks: buildHooks, gypfile: pkg.gypfile ?? null,
    treeCounts: { files: tree.length, bindingGyp: gypFiles.length, nodeAddons: nodeAddons.length },
    surfaces: { versionExit: versionRun.status, doctorExit: doctorRun.status },
    observedLatest: inst.observedLatest,
  };
}

// ---------------------------------------------------------------------------
// lifecycleDiagnosisDrive: the INSTALLED telemetry lifecycle-diagnosis surface over a real
// consumer — `ukit telemetry status --json` baseline, authentic owner events appended through
// the installed segment store (semantic names chosen from the installed schema registry,
// including the shipped stopped/blocked vocabulary), the gate's refusal of an invalid envelope,
// the exact record-count delta, corruption read-gaps, the trusted no-result bare-project read,
// the shipped semantic-state definition, and one real active mission job. No registry writes.
// ---------------------------------------------------------------------------
let diagnosisPromise = null;
export const lifecycleDiagnosisDrive = () => {
  if (!diagnosisPromise) diagnosisPromise = runLifecycleDiagnosis().catch((e) => { diagnosisPromise = null; throw e; });
  return diagnosisPromise;
};
const telemetryJson = (inst, project, args) => {
  const r = runUkit(inst.binPath, ['telemetry', ...args, '--json'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 240_000 });
  let parsed = null;
  let parseError = null;
  try { parsed = JSON.parse(String(r.stdout).trim()); } catch (e) { parseError = String(e.message); }
  must(parsed && typeof parsed === 'object', `installed \`ukit telemetry ${args.join(' ')} --json\` emits JSON (exit ${r.status}, parse: ${parseError ?? 'ok'}, tail: ${String(r.stdout).slice(-200)})`);
  return { status: r.status, parsed, stdout: String(r.stdout) };
};
async function runLifecycleDiagnosis() {
  const inst = await baseInstallDrive();
  const project = await installConsumer(inst, 'diag');

  // The shipped semantic-state vocabulary comes from the INSTALLED copy — never assumed.
  const schema = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/registry.js'),
    "(mod) => ({ names: Object.keys(mod.SEMANTIC_REGISTRY), blockedDef: mod.SEMANTIC_REGISTRY['execution.blocked']?.definition ?? null })",
    inst.isoEnv,
  );
  must(Array.isArray(schema.names) && schema.names.length >= 3, `the installed schema registers its semantic states (${schema.names.length} names)`);
  must(schema.names.includes('execution.blocked'), 'the shipped vocabulary names the blocked execution state');
  must(typeof schema.blockedDef === 'string' && /stopped on an unmet precondition/i.test(schema.blockedDef), `the blocked state carries its shipped definition (${String(schema.blockedDef).slice(0, 80)})`);
  // Three DISTINCT semantic states for the diagnosis: the blocked state plus two more real ones.
  const others = schema.names.filter((n) => n !== 'execution.blocked').slice(0, 2);
  must(others.length === 2, 'two further real semantic states are available for the distinction');
  const stateNames = ['execution.blocked', ...others];

  // Trusted no-result condition FIRST (before any store content): a bare never-installed project.
  const bare = inst.tracker.tmp('b47-bare-diag');
  const bareStatus = telemetryJson(inst, bare, ['status']);
  must(bareStatus.status === 0, 'the bare-project telemetry status exits 0 (a trusted no-result, never a crash)');
  const bareSegments = bareStatus.parsed.segments ?? null;
  must(bareSegments && typeof bareSegments === 'object', 'the no-result read still reports its segments shape');
  must(bareSegments.records === null || bareSegments.records === 0, `the no-result condition records no invented content (records: ${JSON.stringify(bareSegments.records)})`);

  // Baseline diagnosis on the real consumer store.
  const storeRoot = path.join(project, '.ukit', 'storage', 'observability', 'segments');
  const statusOf = () => {
    const s = telemetryJson(inst, project, ['status']);
    must(s.status === 0, 'the consumer telemetry status exits 0');
    return s.parsed;
  };
  const baseline = statusOf();
  must(typeof baseline.stage === 'string' && baseline.stage.length > 0, `the diagnosis reports a real lifecycle stage (${baseline.stage})`);
  const baselineRecords = baseline.segments?.records ?? 0;
  must(Number.isFinite(baselineRecords), `the baseline diagnosis counts its records (${baselineRecords})`);

  // Authentic owner events appended through the INSTALLED store gate (real caller resolution).
  const redactionVersion = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    inst.isoEnv,
  );
  const retentionPath = path.join(inst.pkgRoot, 'src/core/observability/segments/retention.js');
  must(fs.realpathSync(retentionPath).startsWith(`${inst.pkgRealPath}${path.sep}`), `the segment store is imported from the installed package root (${retentionPath})`);
  const readSegPath = path.join(inst.pkgRoot, 'src/core/observability/segments/readSegments.js');
  must(fs.realpathSync(readSegPath).startsWith(`${inst.pkgRealPath}${path.sep}`), `the segment reader is imported from the installed package root (${readSegPath})`);
  fs.mkdirSync(storeRoot, { recursive: true });
  const diagOut = installedModuleChild(retentionPath, `(async (mod) => {
    const rsm = await import(process.env.B47_READSEG_PATH);
    const names = JSON.parse(process.env.B47_NAMES);
    const root = process.env.B47_STORE_ROOT;
    const rv = Number(process.env.B47_RV);
    const rec = (i, semantic) => ({
      record_type: 'fact', semantic_name: semantic, schema_version: 1,
      record_id: 'rec-b47-diag-' + i, trace_id: 'tr-b47-diag', span_id: 'span-' + i,
      session_id: 'sess-b47-diag', boot_id: 'boot-b47-diag', writer_id: 'writer-b47-diag',
      sequence: i, wall_time_utc: new Date(Date.now() - 4000 + i).toISOString(),
      monotonic_ns: i * 1000000, importance: 'normal', privacy_class: 'internal',
      payload: {}, redaction_version: rv,
    });
    const out = { appended: [] };
    for (let i = 0; i < names.length; i++) {
      out.appended.push({ ...(await mod.appendRecord(root, rec(i, names[i]))), record_id: 'rec-b47-diag-' + i, semantic: names[i] });
    }
    const it = rsm.readSegments(root);
    const rows = [];
    for await (const r of it) rows.push({ id: r.record_id, semantic: r.semantic_name });
    out.rows = rows; out.ok = it.ok; out.coverage = it.coverage;
    out.invalid = await mod.appendRecord(root, { record_type: 'fact' });
    const it2 = rsm.readSegments(root);
    let n2 = 0;
    for await (const _r of it2) n2 += 1;
    out.rowsAfterInvalid = n2; out.coverageAfterInvalid = it2.coverage;
    return out;
  })`, {
    ...inst.isoEnv,
    B47_READSEG_PATH: readSegPath,
    B47_NAMES: JSON.stringify(stateNames),
    B47_STORE_ROOT: storeRoot,
    B47_RV: String(redactionVersion),
  });

  // Every authentic owner event landed, the store reads them back with their distinct states.
  for (const [i, a] of diagOut.appended.entries()) must(a.ok === true && a.written === true, `authentic owner event ${i} (${a.semantic}) lands (got ${JSON.stringify(a)})`);
  must(diagOut.ok === true && diagOut.coverage.corrupt_lines === 0, 'the store read is undegraded after the appends');
  const readSemantics = diagOut.rows.map((r) => r.semantic);
  must(new Set(readSemantics).size === stateNames.length && stateNames.every((n) => readSemantics.includes(n)), `the store distinguishes the appended states (${JSON.stringify(readSemantics)})`);
  must(readSemantics.includes('execution.blocked'), 'the blocked state is among the read-back states');
  const rowsById = Object.fromEntries(diagOut.rows.map((r) => [r.id, r.semantic]));
  must(Object.keys(rowsById).length === stateNames.length, 'each state is keyed by its own record id');

  // The gate: an invalid envelope is refused, never stored — the record count is exact.
  must(diagOut.invalid.ok === false && diagOut.invalid.reason === 'invalid_record' && Array.isArray(diagOut.invalid.errors) && diagOut.invalid.errors.length > 0, `the gate refuses an invalid envelope with typed errors (got ${JSON.stringify(diagOut.invalid)})`);
  must(diagOut.rowsAfterInvalid === diagOut.rows.length, 'the refused envelope adds no record (the count is exact)');
  const afterAppend = statusOf();
  const afterAppendRecords = afterAppend.segments?.records ?? 0;
  must(afterAppendRecords === baselineRecords + stateNames.length, `the diagnosis counts exactly the accepted owner events (${baselineRecords} + ${stateNames.length} = ${afterAppendRecords})`);

  // Gate observation across a degraded store. Shipped contract: a torn (non-newline-terminated)
  // tail row in the ACTIVE segment is a hard-kill artifact — skipped and counted as
  // partial_tail_bytes, never parsed, never falsified into the stream, never a read gap.
  const activePath = path.join(storeRoot, 'active.jsonl');
  must(fs.existsSync(activePath), `the active segment exists after the appends (${activePath})`);
  const beforeCorruption = fs.readFileSync(activePath, 'utf8');
  const TORN = '{"record_type":"fact","torn":tru';
  const tornBytes = Buffer.byteLength(TORN);
  fs.appendFileSync(activePath, TORN);
  const degraded = statusOf();
  must(degraded.segments?.read_gaps === 0, `a torn active tail is not a read gap in the shipped contract (read_gaps: ${JSON.stringify(degraded.segments?.read_gaps)})`);
  must(degraded.segments?.records === afterAppendRecords, `the torn tail row is skipped, never parsed into the stream (records: ${JSON.stringify(degraded.segments?.records)}, expected ${afterAppendRecords})`);
  const tornRead = installedModuleChild(readSegPath, `(async (mod) => {
    const it = mod.readSegments(process.env.B47_STORE_ROOT);
    let n = 0;
    for await (const _r of it) n += 1;
    return { n, coverage: it.coverage, ok: it.ok };
  })`, { ...inst.isoEnv, B47_STORE_ROOT: storeRoot });
  must(tornRead.ok === true, 'the torn tail alone does not degrade the installed reader');
  must(tornRead.n === afterAppendRecords, `the installed reader yields exactly the parsed records (${tornRead.n} vs ${afterAppendRecords})`);
  must(tornRead.coverage.corrupt_lines === 0, `the torn tail is never misclassified as corruption (corrupt_lines: ${tornRead.coverage.corrupt_lines})`);
  must(tornRead.coverage.partial_tail_bytes === tornBytes, `the torn tail is counted where the shipped contract counts it (partial_tail_bytes: ${tornRead.coverage.partial_tail_bytes}, torn bytes: ${tornBytes})`);
  // Restore the store so later cases re-reading it see the honest undegraded baseline.
  fs.writeFileSync(activePath, beforeCorruption);
  const restored = statusOf();
  must((restored.segments?.read_gaps ?? 0) === 0 && restored.segments?.records === afterAppendRecords, 'the restored store reads undegraded again with its exact record count');

  // One real active job: the shipped mission chain names its active mission and ACs.
  const PROMPT = 'Diagnose the telemetry store gaps after a crashed flush and record the next safe recovery step.';
  const capture = runUkit(inst.binPath, ['mission', 'capture', PROMPT], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  must(capture.status === 0 && String(capture.stdout).includes('prompt captured'), `the capture records the diagnostic prompt (${String(capture.stdout).slice(-200)})`);
  const missionId = JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId;
  must(/^M-/.test(String(missionId)), `the consumer names its active mission (${missionId})`);
  const status = runUkit(inst.binPath, ['mission', 'status'], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 300_000 });
  must(status.status === 0, '`ukit mission status` exits 0 on the real active job');
  const statusText = String(status.stdout);
  const acMatch = /(\d+) AC\(s\)/.exec(statusText);
  must(acMatch && Number(acMatch[1]) >= 1, `the active job diagnosis counts its ACs (got ${statusText.split('\n')[0]})`);
  // A never-installed project has no active job — the trusted no-result side of the same surface.
  const bareMission = runUkit(inst.binPath, ['mission', 'status'], { home: inst.home, prefix: inst.prefix, cwd: bare, timeoutMs: 120_000 });
  const bareMissionText = String(bareMission.stdout);
  must(!/\d+ AC\(s\)/.test(bareMissionText), 'the bare project diagnoses no active job (no AC scope)');

  return {
    kind: 'lifecycle-diagnosis-record', inst, project, bare, storeRoot, activePath: activePath.slice(project.length + 1),
    schema: { blockedDefinition: schema.blockedDef, semanticNames: schema.names, stateNames },
    redactionVersion,
    baseline: { records: baselineRecords, stage: baseline.stage, counters: baseline.counters ?? null },
    appended: diagOut.appended.map((a) => ({ record_id: a.record_id, semantic: a.semantic, ok: a.ok })),
    rows: diagOut.rows, rowsAfterInvalid: diagOut.rowsAfterInvalid,
    invalidEnvelope: diagOut.invalid,
    afterAppendRecords, recordsDelta: afterAppendRecords - baselineRecords,
    degraded: { tornTailBytes: tornBytes, partialTailBytes: tornRead.coverage.partial_tail_bytes, corruptLines: tornRead.coverage.corrupt_lines, statusReadGaps: degraded.segments?.read_gaps, recordsWhileTorn: degraded.segments?.records }, restoredReadGaps: restored.segments?.read_gaps ?? 0,
    mission: { missionId, prompt: PROMPT, acCount: Number(acMatch[1]), statusLine: statusText.split('\n')[0], bareStatusExit: bareMission.status, bareStatusTail: bareMissionText.slice(-200) },
    bareNoResult: { records: bareSegments.records, active: bareSegments.active },
    observedLatest: inst.observedLatest,
  };
}
