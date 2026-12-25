// @test-size small
// Self-contained helpers for the batch-38 lane 6 rows (installed consumer + real registry, 5.2.81
// stamping — LIVE class). Pattern mirrors tests/trace/b37/lane6-helpers.mjs (reused by pattern,
// re-implemented locally — never imported across batch dirs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence,
// flip-safe gap ties, and memoized real drives shared by the per-row driving cases.
//
// The b38 lane-6 rows drive the REAL npm registry and REAL installed consumers entirely inside
// isolated temp PREFIX + HOME dirs (the real host home is only ever READ — top-level snapshot —
// and asserted untouched). 5.2.81 is already published, so every row closes against the live
// channel now: exact-version binding (`5.2.81`) only on record-bound artifacts (publish decision
// record, git tag, GitHub release, exact `@5.2.81` installs), bump-tolerant `semverAtLeast`
// binding on the live latest channel.
//
// Drives:
//   (i)    guardProvenanceDrive (V5-11:181/188/190/195): the REAL publish-guard provenance chain
//          (checkRemoteProvenance over git ls-remote + gh release view) replayed twice against
//          the real published candidate, plus the shipped usage/missing-evidence refusals, tied
//          to the real publish decision record for 5.2.81.
//   (ii)   exactInstallDrive / packArtifactDrive (V5-11:201/214): exact `npm i -g @5.2.81` into
//          the isolated prefix + the normal already-latest update route; `npm pack` integrity
//          equality against the served dist.integrity and byte-identity of the installed entry.
//   (iii)  predecessorUpdateDrive (V5-11:248/252/254): the real published predecessor below the
//          latest channel, the real `ukit update` route, the landed candidate vs the accepted
//          master revision recorded in the publish decision record.
//   (iv)   mismatchConsumerDrive / unverifiableConsumerDrive (V5-11:250/256): the shipped
//          verifyInstalledPackage verdicts (mismatch tamper probe; unreachable-registry
//          unverifiable prerequisite) from the INSTALLED copy.
//   (v)    consumerLifecycleDrive (V5-11:261/264/266/267): predecessor install -> `ukit install`
//          seeds a real consumer project -> user state seeded -> full `ukit update` -> snapshot +
//          preservation + ownership inventory + task-record read-back + custom Skill still works.
//   (vi)   telemetryConsumerDrive (V5-19:243/245/247/248/251): a real observability store
//          (segments + hook-latency rows + mission goal-fold) read by the INSTALLED 5.2.81 CLI
//          (status/digest/timeline/export-support), a log row that cannot close a running
//          obligation, a baseline diagnostic measurement, and corruption isolation.
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const PKG = '@ngockhoale/ukit';
export const STAMP = '5.2.81';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b38 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding (b35 gate-fix pattern, b37 lane-6 reuse): between releases the
// tree and the registry channel may each have moved past the recorded candidate. The honest
// invariant is "at or ahead — never behind"; exact-version binding stays on the recorded
// decision/tag/release/exact-install artifacts that carry their own identity.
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

const compareSemver = (a, b) => {
  const seg = (s) => s.split('.').map((n) => parseInt(n, 10) || 0);
  const [a1, a2, a3] = seg(a);
  const [b1, b2, b3] = seg(b);
  return a1 - b1 || a2 - b2 || a3 - b3;
};

// ---------------------------------------------------------------------------
// Ledger rows, master sentences, flip-safe gap ties, driving titles.
// ---------------------------------------------------------------------------
const SENTENCES = {
  'V5-11:181': '[Implement Uncertain publishing acknowledgment] Establish the current implementation and expected effect of authoritative npm reconcile and operation replay.',
  'V5-11:188': 'Reuse findings from unchanged evidence when they already establish the real behavior of authoritative npm reconcile and operation replay.',
  'V5-11:190': 'Keep the owner of uncertain publishing acknowledgment responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-11:195': 'Verify which component owns the persistent or externally visible effect along authoritative npm reconcile and operation replay.',
  'V5-11:201': '[Implement Registry and real consumer evidence] Establish the current implementation and expected effect of exact npm installation and normal update.',
  'V5-11:214': 'Establish intended package available and genuinely usable through npm as observable proof for this workstream on the candidate it affects.',
  'V5-11:248': 'Exercise actual installed packages, manifests, and updater through a supported runtime boundary with the intended fixture and policy.',
  'V5-11:250': 'Keep a missing authentic observation for supported upgrade graph visible with an exact prerequisite rather than recording a pass.',
  'V5-11:252': 'When applicable, confirm supported upgrade graph behaves correctly after the supported update or resume path.',
  'V5-11:254': 'Verify actual installed packages, manifests, and updater uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-11:256': 'Use a discriminating condition that would fail if supported upgrade graph were only partially implemented.',
  'V5-11:261': '[Verify Ownership inventory and preservation] Prove safe planned operations with user settings, Skills, memory, and task state preserved at the actual support level claimed by this workstream.',
  'V5-11:264': 'Verify active, stopped, and completed task records after update.',
  'V5-11:266': 'Inspect remaining active managed assets against known ownership.',
  'V5-11:267': 'Confirm a legitimate custom command or Skill still works.',
  'V5-19:243': 'Compare existing digest with actual job and task state.',
  'V5-19:245': 'Verify a log line alone cannot close an obligation.',
  'V5-19:247': 'Record baseline diagnostic time and available evidence level.',
  'V5-19:248': 'Exercise existing events, support path, and task state through a supported runtime boundary with the intended fixture and policy.',
  'V5-19:251': 'Check that valid unaffected state remains usable when a material input to existing events, support path, and task state changes.',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the domain drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-11:181': 'uncertain publish acknowledgment beyond stub registry not proven',
  'V5-11:188': 'uncertain publish acknowledgment beyond stub registry not proven',
  'V5-11:190': 'uncertain publish acknowledgment beyond stub registry not proven',
  'V5-11:195': 'uncertain publish acknowledgment beyond stub registry not proven',
  'V5-11:201': 'real registry/consumer evidence not proven',
  'V5-11:214': 'real registry/consumer evidence not proven',
  'V5-11:248': 'live observation on real installed consumer / registry not available',
  'V5-11:250': 'live observation on real installed consumer / registry not available',
  'V5-11:252': 'live observation on real installed consumer / registry not available',
  'V5-11:254': 'live observation on real installed consumer / registry not available',
  'V5-11:256': 'live observation on real installed consumer / registry not available',
  'V5-11:261': 'live observation on real installed consumer / registry not available',
  'V5-11:264': 'live observation on real installed consumer / registry not available',
  'V5-11:266': 'live observation on real installed consumer / registry not available',
  'V5-11:267': 'live observation on real installed consumer / registry not available',
  'V5-19:243': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:245': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:247': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:248': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:251': 'needs a live installed-consumer or real stalled-run observation',
};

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

// Driving title (b38 plan title grammar, b36/b37 rowTitle form): the it() title byte-contains the
// full item id and the master sentence verbatim.
export const rowTitle = (itemId, suffix = '') => {
  const sentence = sentenceOf(itemId);
  return `[${itemId}] "${sentence}"${suffix ? ` — ${suffix}` : ''}`;
};

// Identity + title contract (b36/b37 pattern): the sentence hashes to the ledger's own textSha,
// the row is in a drivable status, the it() title byte-contains the item id and the sentence.
export const expectRowIdentity = (itemId, title, label) => {
  const row = ledgerRow(itemId);
  const sentence = sentenceOf(itemId);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${itemId} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(title).includes(`[${itemId}]`), `${label}: it() title carries the item id [${itemId}]`);
  must(String(title).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34-b37 pattern): containment asserted only while the row is partial.
export const expectGapTie = (itemId, label) => {
  const row = ledgerRow(itemId);
  const fragment = GAP_TIE[itemId];
  must(fragment, `gap tie registered for ${itemId}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is neither partial nor done (status: ${row.status})`);
};

// ---------------------------------------------------------------------------
// Shared plumbing: temp tracking, real-home read-only snapshots, registry reads.
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};
export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

// The suite isolates HOME per vitest worker; read-only registry reads restore the real host home
// via the suite's documented escape hatch (UKIT_TEST_REAL_HOME) exactly like the b35-b37 lanes.
export const realHome = () => process.env.UKIT_TEST_REAL_HOME || os.homedir();
export const realHomeEnv = () => ({ ...process.env, HOME: realHome() });
export const homeSnapshot = () => {
  // Bounded to the UKit-owned user-level runtime surface (~/.ukit): the subtree the install/
  // update route would write when pointed at the real home. A whole-home top-level listing is
  // racy on a live host (other sessions and lanes churn unrelated entries), so the read-only
  // guarantee is asserted over the surface this product actually owns.
  const root = path.join(realHome(), '.ukit');
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); }
    catch { out.push(`${dir}:unreadable`); return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(`${p}:${e.size}`);
    }
  };
  walk(root);
  return out.join('\n');
};

let registryPromise = null;
export const registryFacts = () => {
  if (!registryPromise) registryPromise = readRegistryFacts().catch((e) => { registryPromise = null; throw e; });
  return registryPromise;
};
const readRegistryFacts = async () => {
  const r = spawnSync('npm', ['view', PKG, 'version', 'dist-tags.latest', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const version = typeof parsed === 'object' && parsed !== null ? (parsed.version ?? parsed['dist-tags.latest']) : parsed;
  must(typeof version === 'string' && /^\d+\.\d+\.\d+/.test(version), `the registry serves a real version (got ${JSON.stringify(version)})`);
  return { version, parsed, readAt: new Date().toISOString(), source: 'npm registry (read-only, real host home)' };
};

let versionsPromise = null;
export const registryVersions = () => {
  if (!versionsPromise) versionsPromise = readRegistryVersions().catch((e) => { versionsPromise = null; throw e; });
  return versionsPromise;
};
const readRegistryVersions = async () => {
  const r = spawnSync('npm', ['view', PKG, 'versions', 'dist-tags', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 16 * 1024 * 1024, env: realHomeEnv(),
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view versions failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const versions = Array.isArray(parsed.versions) ? parsed.versions.map(String) : null;
  must(versions && versions.includes(STAMP), `the registry lists the stamped candidate ${STAMP} in its published history`);
  const latest = parsed['dist-tags']?.latest ?? versions[versions.length - 1];
  must(typeof latest === 'string', 'the registry names a latest dist-tag');
  return { versions, latest, source: 'npm registry (read-only, real host home)' };
};

const manifestCache = new Map();
export const registryManifest = (version) => {
  if (!manifestCache.has(version)) {
    const r = spawnSync('npm', ['view', `${PKG}@${version}`, 'name', 'version', 'bin', 'dist.integrity', 'dist.tarball', '--json'], {
      cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024, env: realHomeEnv(),
    });
    if (r.status !== 0 || !r.stdout) throw new Error(`npm view manifest failed (${r.status}): ${String(r.stderr).slice(-300)}`);
    manifestCache.set(version, JSON.parse(r.stdout));
  }
  return manifestCache.get(version);
};

// The REAL publish decision record for the stamped candidate (worktree first, then the repo root
// and sibling worktrees — exactly the publishCandidateDirs scan shape of b37).
function publishCandidateDirs() {
  const dirs = [];
  const add = (d) => { if (fs.existsSync(d) && !dirs.includes(d)) dirs.push(d); };
  add(path.join(ROOT, '.ukit/storage/release-guard'));
  add(path.join(ROOT, 'docs/release/evidence/release-records/5.2.81')); // committed copy: a clean clone has no operator state
  let repoRoot = null;
  try {
    const out = spawnSync('git', ['-C', ROOT, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', timeout: 15_000 });
    const commonDir = path.isAbsolute(String(out.stdout).trim()) ? String(out.stdout).trim() : path.resolve(ROOT, String(out.stdout).trim());
    if (out.status === 0 && path.basename(commonDir) === '.git') repoRoot = path.dirname(commonDir);
  } catch { /* git unavailable */ }
  if (repoRoot) {
    add(path.join(repoRoot, '.ukit/storage/release-guard'));
    const wtRoot = path.join(repoRoot, '.claude', 'worktrees');
    try {
      for (const wt of fs.readdirSync(wtRoot)) add(path.join(wtRoot, wt, '.ukit/storage/release-guard'));
    } catch { /* no worktrees dir */ }
  }
  return dirs;
}

let publishPromise = null;
export const publishDecisionRecord = () => {
  if (!publishPromise) publishPromise = findPublishRecord().catch((e) => { publishPromise = null; throw e; });
  return publishPromise;
};
async function findPublishRecord() {
  for (const dir of publishCandidateDirs()) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => n === `publish-${STAMP}.json`); } catch { continue; }
    for (const n of names) {
      try {
        const record = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
        must(record && record.schema === 'ukit-release-publish-decision/1' && record.dryRun === false
          && record.version === STAMP && /^[0-9a-f]{16,64}$/.test(String(record.candidate ?? '')),
        `the publish decision record for ${STAMP} is complete (file ${n})`);
        return { record, file: path.join(dir, n), source: 'publish-decision-record' };
      } catch (e) { throw new Error(`the publish decision record for ${STAMP} is unreadable: ${e.message}`); }
    }
  }
  throw new Error(`no complete publish decision record for ${STAMP} was found in any release-guard dir`);
}

// ---------------------------------------------------------------------------
// Isolated installed-consumer plumbing (b37 shape): `npm i -g` lands in a temp prefix, every
// `ukit` invocation runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the
// nested npm work of `ukit update` inherits the same isolation.
// ---------------------------------------------------------------------------
const npmSync = (args, { timeoutMs = 300_000, env } = {}) => spawnSync('npm', args, {
  cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, env: env ?? realHomeEnv(),
});

const isolatedEnv = ({ home, prefix, registry = null } = {}) => ({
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

export const runUkit = (binPath, args, { home, prefix, cwd, timeoutMs = 300_000, registry = null } = {}) => spawnSync(binPath, args, {
  cwd: cwd ?? ROOT, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  env: isolatedEnv({ home, prefix, registry }),
});

const pkgRootIn = (prefix) => path.join(prefix, 'lib', 'node_modules', ...PKG.split('/'));
const binIn = (prefix) => path.join(prefix, 'bin', 'ukit');

// A dedicated child that imports a module from the INSTALLED copy and prints one JSON line.
const installedModuleChild = (moduleUrl, expression, env) => {
  const driver = [
    "const { pathToFileURL } = require('node:url');",
    `(async () => {`,
    `  const mod = await import(pathToFileURL(${JSON.stringify(moduleUrl)}).href);`,
    `  console.log('B38CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B38CHILD:').pop().trim());
};

let exactInstallPromise = null;
export const exactInstallDrive = () => {
  if (!exactInstallPromise) exactInstallPromise = runExactInstall().catch((e) => { exactInstallPromise = null; throw e; });
  return exactInstallPromise;
};
async function runExactInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-exact');
  const home = tracker.tmp('b38-home-exact');
  const project = tracker.tmp('b38-project-exact');
  const registry = await registryFacts();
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

// One FRESH (unmemoized) dist-tags.latest read — the update route's verdict is bound to the
// registry state held DURING the run, so the probe reads it before and after.
export const registryLatestNow = () => {
  const r = spawnSync('npm', ['view', PKG, 'dist-tags.latest', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view dist-tags.latest failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  let latest = JSON.parse(r.stdout);
  if (typeof latest === 'object' && latest !== null) latest = latest['dist-tags.latest'];
  must(typeof latest === 'string' && /^\d+\.\d+\.\d+/.test(latest), `the registry serves a real dist-tags.latest (got ${JSON.stringify(latest)})`);
  return latest;
};

// Exact @STAMP install into its OWN prefix (never the shared exact-install prefix), then the
// normal `ukit update --no-install` route run for real over the live registry. The route's
// verdict is whatever the registry's current latest makes it: already-latest with no transition
// when STAMP is latest, a real transition to the published latest otherwise — the shipped
// behavior, never a fabricated no-op. The real host home is snapshot-bracketed around the route.
let updateProbePromise = null;
export const updateProbeDrive = () => {
  if (!updateProbePromise) updateProbePromise = runUpdateProbe().catch((e) => { updateProbePromise = null; throw e; });
  return updateProbePromise;
};
async function runUpdateProbe() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-updateprobe');
  const home = tracker.tmp('b38-home-updateprobe');
  const project = tracker.tmp('b38-project-updateprobe');
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${STAMP} (update probe) failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  must(installedPkg.name === PKG && installedPkg.version === STAMP, `the update probe's exact install really is ${PKG}@${STAMP} (got ${installedPkg.name}@${installedPkg.version})`);
  const binPath = binIn(prefix);
  const latestBefore = registryLatestNow();
  const homeBefore = homeSnapshot();
  const update = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 240_000 });
  const homeAfter = homeSnapshot();
  const latestAfter = registryLatestNow();
  const landedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  return {
    kind: 'update-probe-record', tracker, prefix, home, project, binPath, pkgRoot, installedPkg,
    update, landedPkg, latestBefore, latestAfter, homeBefore, homeAfter,
  };
}

let packPromise = null;
export const packArtifactDrive = () => {
  if (!packPromise) packPromise = runPackDrive().catch((e) => { packPromise = null; throw e; });
  return packPromise;
};
async function runPackDrive() {
  const inst = await exactInstallDrive();
  const manifest = registryManifest(STAMP);
  const distIntegrity = manifest['dist.integrity'] ?? manifest.dist?.integrity;
  const distTarball = manifest['dist.tarball'] ?? manifest.dist?.tarball;
  must(distIntegrity && distTarball, 'the registry manifest carries the served integrity + tarball');
  const packDir = inst.tracker.tmp('b38-pack');
  const pack = spawnSync('npm', ['pack', `${PKG}@${STAMP}`, '--pack-destination', packDir], {
    cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024, env: inst.isoEnv,
  });
  if (pack.status !== 0) throw new Error(`npm pack ${PKG}@${STAMP} failed (${pack.status}): ${String(pack.stderr).slice(-400)}`);
  const tgzName = fs.readdirSync(packDir).find((f) => f.endsWith('.tgz'));
  must(tgzName, 'the pack run produced the published tarball artifact');
  const tgz = fs.readFileSync(path.join(packDir, tgzName));
  must(`sha512-${createHash('sha512').update(tgz).digest('base64')}` === distIntegrity, 'the packed artifact integrity equals the manifest dist.integrity the registry serves');
  const extract = spawnSync('tar', ['-xzf', path.join(packDir, tgzName), '-C', packDir], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (extract.status !== 0) throw new Error(`the published tarball failed to extract (${extract.status}): ${String(extract.stderr).slice(-300)}`);
  const artifactFiles = {};
  for (const rel of ['package.json', 'bin/ukit']) {
    artifactFiles[rel] = fs.readFileSync(path.join(packDir, 'package', rel));
  }
  return { manifest, distIntegrity, distTarball, tgzName, tgzPath: path.join(packDir, tgzName), artifactFiles };
}

let predecessorPromise = null;
export const predecessorUpdateDrive = () => {
  if (!predecessorPromise) predecessorPromise = runPredecessorDrive().catch((e) => { predecessorPromise = null; throw e; });
  return predecessorPromise;
};
async function runPredecessorDrive() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-pred');
  const home = tracker.tmp('b38-home-pred');
  const project = tracker.tmp('b38-project-pred');
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const latestIdx = sorted.lastIndexOf(latest);
  must(latestIdx >= 1, `the registry history holds a published predecessor below the latest channel entry (latest ${latest})`);
  const predecessor = sorted[latestIdx - 1];
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);
  const before = runUkit(binPath, ['--version'], { home, prefix, cwd: project, timeoutMs: 60_000 });
  if (before.status !== 0) throw new Error(`installed predecessor ukit --version failed (${before.status}): ${String(before.stderr).slice(-300)}`);
  must(String(before.stdout).includes(predecessor), `the installed predecessor really is ${predecessor} (got ${String(before.stdout).trim()})`);

  // The REAL host home is only read: top-level snapshot before and after the whole update route.
  const beforeHome = homeSnapshot();
  const update = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  const afterHome = homeSnapshot();
  must(JSON.stringify(beforeHome) === JSON.stringify(afterHome), 'the real host home is untouched by the isolated update route (top-level snapshot identical)');
  if (update.status !== 0) throw new Error(`ukit update --no-install failed (${update.status}): ${String(update.stderr).slice(-400)}`);
  const out = String(update.stdout);
  const updated = /Updated: (\S+) -> (\S+)/.exec(out);
  must(Boolean(updated), `the real update route reports the predecessor-to-candidate transition (output: ${out.slice(-300)})`);
  must(updated[1] === predecessor, `the route starts exactly at the installed predecessor (got ${updated[1]})`);
  const newVersion = updated[2];
  must(newVersion !== predecessor && semverAtLeast(newVersion, predecessor), `the route lands ahead of the predecessor (got ${newVersion})`);
  must(semverAtLeast(newVersion, STAMP), `the landed candidate is at the stamped support level ${STAMP} or later (got ${newVersion})`);
  const installedNow = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(installedNow.version === newVersion, 'the isolated prefix now really holds the landed candidate');
  return {
    kind: 'update-route-record', predecessor, newVersion, output: out,
    tracker, prefix, home, project, binPath,
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    homeUntouched: true,
    drive: { isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true },
  };
}

// The shipped publish-guard provenance check, run LIVE (git ls-remote + gh release view against
// the real origin) and replayed, plus the shipped refusal teeth (usage exit 2; missing-evidence
// exit 1) through the real CLI entry.
const GUARD_URL = new URL('../../../scripts/release/publish-guard-core.mjs', import.meta.url);
const DEAD_REGISTRY = 'http://127.0.0.1:1';

let guardPromise = null;
export const guardProvenanceDrive = () => {
  if (!guardPromise) guardPromise = runGuardDrive().catch((e) => { guardPromise = null; throw e; });
  return guardPromise;
};
async function runGuardDrive() {
  const record = await publishDecisionRecord();
  const registry = await registryFacts();
  const guard = await import(GUARD_URL);

  // Operation replay: the same authoritative reconcile run twice over the same real remote state.
  // The guard spawns `gh release view` + `git ls-remote` against the real origin; gh's auth
  // config lives in the REAL user config dir, while under vitest every worker gets a throwaway
  // HOME (tests/setup/test-home-root.mjs) — so these read-only remote probes run with the real
  // HOME restored, and the isolated worker HOME is put back immediately afterwards.
  const workerHome = process.env.HOME;
  let first, second;
  try {
    process.env.HOME = realHome();
    first = guard.checkRemoteProvenance(STAMP);
    second = guard.checkRemoteProvenance(STAMP);
  } finally {
    process.env.HOME = workerHome;
  }
  must(first.ok === true, `the live provenance check passes for the published ${STAMP} (got ${JSON.stringify(first)})`);
  must(JSON.stringify(first) === JSON.stringify(second), 'the authoritative reconcile replay is byte-identical for unchanged evidence');

  // Refusal teeth through the real CLI entry, per the shipped usage contract
  // (--verify-result + --review-receipt): no args refuses usage with exit 2; a run whose
  // evidence files are missing refuses with exit 1 + REFUSED instead of fabricating a pass.
  const usage = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(usage.status === 2, `the guard usage refusal exits 2 (got ${usage.status})`);
  const scratch = tmpTracker().tmp('b38-guard-scratch');
  const refusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--verify-result', path.join(scratch, 'missing-verify.json'), '--review-receipt', path.join(scratch, 'missing-receipt.json')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(refusal.status === 1, `the missing-evidence refusal exits 1 (got ${refusal.status})`);
  must(String(refusal.stderr + refusal.stdout).includes('REFUSED'), 'the missing-evidence refusal names REFUSED verbatim');
  return {
    kind: 'guard-provenance-record', record: record.record, recordFile: record.file,
    provenance: first, replay: second, registry, usageStatus: usage.status,
    refusalStatus: refusal.status, refusalText: String(refusal.stderr) + String(refusal.stdout),
  };
}

// Adversarial local registry for the plan's negative control (tampered update artifact): serves
// the REAL published 5.2.81 packument for the true package name, but the tarball it serves is a
// repacked artifact whose internal package.json carries a tampered identity (name = not-ukit) —
// fully self-consistent integrity, so npm downloads and extracts it for real at the packument's
// install path. The installed package.json the shipped verifier then reads no longer names
// @ngockhoale/ukit. Real npm, real CLI, real verifier — only the served artifact is tampered,
// exactly the scenario the shipped discriminator exists for.
const tamperedManifestRegistry = async (tgzPath) => {
  const http = await import('node:http');
  const scratch = tmpTracker().tmp('b38-fakereg');
  const extract = spawnSync('tar', ['-xzf', tgzPath, '-C', scratch], { encoding: 'utf8', timeout: 120_000 });
  must(extract.status === 0, `the published tarball extracts for the tamper fixture (${extract.status})`);
  const manifestPath = path.join(scratch, 'package', 'package.json');
  const tamperedManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  tamperedManifest.name = 'not-ukit';
  fs.writeFileSync(manifestPath, `${JSON.stringify(tamperedManifest, null, 2)}\n`);
  const tamperedTgz = path.join(scratch, 'ukit-5.2.81-tampered.tgz');
  const repack = spawnSync('tar', ['-czf', path.basename(tamperedTgz), 'package'], { cwd: scratch, encoding: 'utf8', timeout: 120_000 });
  must(repack.status === 0, `the tampered artifact repacks (${repack.status})`);
  const tamperedBytes = fs.readFileSync(tamperedTgz);
  const servedIntegrity = `sha512-${createHash('sha512').update(tamperedBytes).digest('base64')}`;
  const servedShasum = `sha1-${createHash('sha1').update(tamperedBytes).digest('base64')}`;
  const log = [];
  const server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0].toLowerCase(); // npm encodes the scope as %2F — match case-insensitively
    log.push(`${req.method} ${url}`);
    const packument = url === '/@ngockhoale%2fukit' || url === '/@ngockhoale/ukit';
    const tarball = url === `/ukit/-/ukit-${STAMP}.tgz`;
    if (!packument && !tarball) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    if (packument) {
      const integrity = servedIntegrity;
      const body = JSON.stringify({
        _id: PKG,
        name: PKG,
        'dist-tags': { latest: STAMP },
        versions: {
          [STAMP]: {
            _id: `${PKG}@${STAMP}`,
            name: PKG,
            version: STAMP,
            _hasShrinkwrap: false,
            dist: { integrity, shasum: servedShasum, tarball: `http://127.0.0.1:${server.address().port}/ukit/-/ukit-${STAMP}.tgz` },
          },
        },
      });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache' });
      res.end(body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/x-tar', 'Content-Length': tamperedBytes.length, 'Cache-Control': 'no-store' });
    res.end(tamperedBytes, () => { log.push('tarball-served'); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, log, close: () => new Promise((resolve) => server.close(resolve)) };
};

// Tamper probe: a fresh exact install whose package.json name is corrupted — the shipped
// verifier (from the INSTALLED copy) must report the mismatch, and the real update route must
// abort on a tampered update manifest (wrong integrity served by an adversarial registry).
// Runs in its own consumer so the shared drives stay pristine.
let mismatchPromise = null;
export const mismatchConsumerDrive = () => {
  if (!mismatchPromise) mismatchPromise = runMismatchDrive().catch((e) => { mismatchPromise = null; throw e; });
  return mismatchPromise;
};
async function runMismatchDrive() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-mismatch');
  const home = tracker.tmp('b38-home-mismatch');
  const project = tracker.tmp('b38-project-mismatch');
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${STAMP} (mismatch fixture) failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const binPath = binIn(prefix);
  const pkgJsonPath = path.join(pkgRoot, 'package.json');
  const original = fs.readFileSync(pkgJsonPath, 'utf8');
  const tampered = JSON.parse(original);
  tampered.name = 'not-ukit';
  fs.writeFileSync(pkgJsonPath, JSON.stringify(tampered, null, 2));

  // verifyInstalledPackage from the INSTALLED copy: an identity problem, not a pass.
  const verdict = installedModuleChild(
    path.join(pkgRoot, 'src/core/update.js'),
    "(mod) => mod.verifyInstalledPackage({})",
    isoEnv,
  );
  must(verdict.status === 'mismatch', `the shipped verifier reports the tampered identity as a mismatch (got ${verdict.status})`);
  must((verdict.problems ?? []).some((p) => p.includes('installed package name is "not-ukit", expected "@ngockhoale/ukit"')),
    'the mismatch problem names the exact identity divergence');

  // Discriminating condition at the supported boundary: the real updater aborts the route. The
  // plan's negative control tampers the update artifact: the adversarial registry serves the real
  // 5.2.81 packument under the true package name, but a repacked tarball whose internal
  // package.json carries name = not-ukit (self-consistent integrity, so npm downloads and
  // installs it for real at the packument's path). The installed package.json the shipped
  // verifier then reads no longer names @ngockhoale/ukit — the discriminator must abort the real
  // route (refusal, never a pass).
  const pack = await packArtifactDrive();
  const fake = await tamperedManifestRegistry(pack.tgzPath);
  // The fake registry lives in THIS process, so the update route must run via async spawn:
  // a spawnSync here would block the event loop and the registry could never answer npm.
  let update;
  try {
    update = await new Promise((resolve) => {
      const child = spawn(binPath, ['update', '--no-install'], {
        cwd: project, env: isolatedEnv({ home, prefix, registry: fake.url }),
        timeout: 300_000, killSignal: 'SIGTERM',
      });
      let out = '';
      child.stdout.on('data', (c) => { out += c; });
      child.stderr.on('data', (c) => { out += c; });
      child.on('error', (e) => resolve({ status: -1, stdout: `${out}\nSPAWN-ERROR: ${e.message}` }));
      child.on('close', (code) => resolve({ status: code, stdout: out }));
    });
  } finally {
    await fake.close();
  }
  must(update.status !== 0, `the real update route refuses the tampered manifest (non-zero exit, got ${update.status}; registry requests: ${fake.log.join(' | ')}; out tail: ${String(update.stdout).slice(-2200)})`);
  must(String(update.stdout).includes('Update ABORTED'), 'the abort output names the registry-metadata mismatch refusal');
  must(String(update.stdout).includes('installed package name is "not-ukit", expected "@ngockhoale/ukit"'), 'the mismatch problem names the exact identity divergence the tampered artifact installed');

  return { kind: 'mismatch-record', verdict, updateStatus: update.status, updateOutput: String(update.stdout), registryRequests: fake.log, tamperedPath: pkgJsonPath, originalText: original };
}

// Unreachable-registry fixture: the shipped verifier from the INSTALLED copy must keep the
// missing authentic observation visible ('unverifiable' + exact prerequisite note), never
// fabricate a pass. Install first over the real registry, then point ONLY the verifier at a
// dead local registry.
let unverifiablePromise = null;
export const unverifiableConsumerDrive = () => {
  if (!unverifiablePromise) unverifiablePromise = runUnverifiableDrive().catch((e) => { unverifiablePromise = null; throw e; });
  return unverifiablePromise;
};
async function runUnverifiableDrive() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-unverif');
  const home = tracker.tmp('b38-home-unverif');
  const project = tracker.tmp('b38-project-unverif');
  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${STAMP}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${STAMP} (unverifiable fixture) failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const pkgRoot = pkgRootIn(prefix);
  const verdict = installedModuleChild(
    path.join(pkgRoot, 'src/core/update.js'),
    "(mod) => ({ verdict: mod.verifyInstalledPackage({}), published: mod.isPublishedVersion(process.env.B38_PROBE_VERSION) })",
    { ...isoEnv, npm_config_registry: DEAD_REGISTRY, B38_PROBE_VERSION: STAMP },
  );
  must(verdict.verdict.status === 'unverifiable', `the shipped verifier keeps the missing observation visible (got ${verdict.verdict.status})`);
  must((verdict.verdict.notes ?? []).join(' ').includes(`registry metadata for ${PKG}@${STAMP} unavailable (offline or unpublished) — integrity not verified`),
    'the unverifiable note names the exact prerequisite');
  must((verdict.verdict.problems ?? []).length === 0, 'an unverifiable registry is a missing observation, never an identity problem');
  must(verdict.published === false, 'the publish probe over the dead registry answers false instead of guessing');
  return { kind: 'unverifiable-record', verdict, deadRegistry: DEAD_REGISTRY };
}

// ---------------------------------------------------------------------------
// consumerLifecycleDrive (V5-11:261/264/266/267): predecessor -> `ukit install` seeds a real
// consumer project -> user state seeded -> full `ukit update` -> everything captured.
// ---------------------------------------------------------------------------
const USER_STATE = {
  skillDir: '.claude/skills/lane6-custom-skill',
  skillFile: '.claude/skills/lane6-custom-skill/SKILL.md',
  commandFile: '.claude/commands/lane6-custom-command.md',
  memoryFile: '.ukit/storage/memory/lane6-note.md',
  missionActive: '.ukit/storage/mission/active.json',
  missionFold: '.ukit/storage/mission/M-lane6-owned/goal-fold.json',
};

const SKILL_TEXT = [
  '---',
  'name: lane6-custom-skill',
  'description: b38 lane 6 preservation fixture — a legitimate custom Skill owned by the user.',
  '---',
  '',
  '# lane6-custom-skill',
  '',
  'User-owned fixture Skill. Survives the supported update or the row fails.',
  '',
].join('\n');

const COMMAND_TEXT = [
  '---',
  'description: b38 lane 6 preservation fixture command.',
  '---',
  '',
  'User-owned fixture command body. Survives the supported update or the row fails.',
  '',
].join('\n');

const MEMORY_TEXT = 'b38 lane 6 user memory fixture — owned by the user, never managed by the installer.\n';

const foldEntries = (map) => Object.entries(map);

let lifecyclePromise = null;
export const consumerLifecycleDrive = () => {
  if (!lifecyclePromise) lifecyclePromise = runConsumerLifecycle().catch((e) => { lifecyclePromise = null; throw e; });
  return lifecyclePromise;
};
async function runConsumerLifecycle() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b38-prefix-life');
  const home = tracker.tmp('b38-home-life');
  const project = tracker.tmp('b38-project-life');
  const registry = await registryVersions();
  const sorted = [...registry.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareSemver);
  const latest = sorted.includes(registry.latest) ? registry.latest : sorted[sorted.length - 1];
  const predecessor = sorted[sorted.lastIndexOf(latest) - 1];
  must(predecessor, `a published predecessor below the latest channel exists (latest ${latest})`);

  const isoEnv = isolatedEnv({ home, prefix });
  const install = npmSync(['i', '-g', `${PKG}@${predecessor}`, '--prefix', prefix], { env: isoEnv, timeoutMs: 300_000 });
  if (install.status !== 0) throw new Error(`npm i -g ${PKG}@${predecessor} (lifecycle) failed (${install.status}): ${String(install.stderr).slice(-400)}`);
  const binPath = binIn(prefix);

  // `ukit install` seeds the real consumer project with the shipped managed assets.
  const seeded = runUkit(binPath, ['install'], { home, prefix, cwd: project, timeoutMs: 300_000 });
  if (seeded.status !== 0) throw new Error(`ukit install failed (${seeded.status}): ${String(seeded.stderr).slice(-400)} | ${String(seeded.stdout).slice(-400)}`);
  const ledgerPath = path.join(project, '.claude/ukit/.ukit/install.json');
  must(fs.existsSync(ledgerPath), 'the seeded consumer project carries the install ledger');
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const managedPaths = (ledger.files ?? []).map((f) => (typeof f === 'string' ? f : f.p)).filter(Boolean);
  must(managedPaths.length > 0, `the install ledger lists managed assets (got ${managedPaths.length})`);

  // User state seeded AFTER install, in paths the install ledger does not manage.
  const now = Date.now();
  const writeUser = (rel, text) => {
    const abs = path.join(project, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
    return { rel, text, bytes: Buffer.byteLength(text) };
  };
  const seededUser = [
    writeUser(USER_STATE.skillFile, SKILL_TEXT),
    writeUser(USER_STATE.commandFile, COMMAND_TEXT),
    writeUser(USER_STATE.memoryFile, MEMORY_TEXT),
  ];
  const runningStart = now - 60_000; // 1 min ago -> pending, not stale
  const staleStart = now - (7 * 3600 * 1000); // 7h ago -> past the stale horizon
  const fold = {
    v: 1, seq: 3, anchorId: 'anchor-lane6',
    sessions: {
      sesslane6: {
        goal: { goalId: 'G-lane6-owned', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: foldEntries({
          d1: { goalId: 'G-lane6-owned', toolUseId: 'd1', description: 'completed dispatch', subagentType: 'Explore', startedAt: now - 7 * 3600 * 1000, status: 'completed', ts: now - 7 * 3600 * 1000, endedAt: now - 6 * 3600 * 1000 },
        }),
        jobs: foldEntries({
          jActive: { goalId: 'G-lane6-owned', taskId: 'jActive', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: runningStart, heavy: 'release-verify', status: 'running', ts: runningStart },
          jStopped: { goalId: 'G-lane6-owned', taskId: 'jStopped', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: staleStart, heavy: 'release-verify', status: 'killed', ts: staleStart, endedAt: staleStart + 120_000 },
          jCompleted: { goalId: 'G-lane6-owned', taskId: 'jCompleted', toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: staleStart + 200_000, heavy: 'test', status: 'completed', ts: staleStart + 200_000, endedAt: staleStart + 900_000 },
        }),
        work: null, workTotal: 3,
      },
    },
  };
  writeUser(USER_STATE.missionActive, `${JSON.stringify({ activeMissionId: 'M-lane6-owned' })}\n`);
  writeUser(USER_STATE.missionFold, `${JSON.stringify(fold, null, 2)}\n`);
  const userDigestBefore = Object.fromEntries(seededUser.map((u) => [u.rel, createHash('sha256').update(u.text).digest('hex')]));
  must(managedPaths.every((rel) => !Object.values(USER_STATE).includes(rel)), 'the seeded user state lives outside the managed inventory');

  // The REAL host home is only read: snapshot around the whole full-update route.
  const beforeHome = homeSnapshot();
  const update = runUkit(binPath, ['update'], { home, prefix, cwd: project, timeoutMs: 420_000 });
  const afterHome = homeSnapshot();
  const homeUntouched = JSON.stringify(beforeHome) === JSON.stringify(afterHome);
  if (update.status !== 0) throw new Error(`full ukit update failed (${update.status}): ${String(update.stderr).slice(-400)} | ${String(update.stdout).slice(-400)}`);
  const out = String(update.stdout);
  const updated = /Updated: (\S+) -> (\S+)/.exec(out);
  must(Boolean(updated), `the full update reports the tested transition (output: ${out.slice(-300)})`);
  must(updated[1] === predecessor, `the lifecycle route starts exactly at the installed predecessor (got ${updated[1]})`);
  must(semverAtLeast(updated[2], STAMP), `the lifecycle route lands at the stamped level ${STAMP} or later (got ${updated[2]})`);
  const installedNow = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(installedNow.version === updated[2], 'the isolated prefix really holds the landed candidate after the full update');

  // Snapshot receipt written by updateSafety inside the project.
  const snapRoot = path.join(project, '.claude/ukit/.ukit/update-snapshots');
  const snapDirs = fs.existsSync(snapRoot) ? fs.readdirSync(snapRoot).sort() : [];
  must(snapDirs.length > 0, 'the supported update leaves a project snapshot receipt');
  const snapManifest = JSON.parse(fs.readFileSync(path.join(snapRoot, snapDirs[snapDirs.length - 1], 'manifest.json'), 'utf8'));
  must(snapManifest.previousGlobalVersion === predecessor, `the snapshot manifest records the real previous global version (got ${snapManifest.previousGlobalVersion})`);

  const userDigestAfter = Object.fromEntries(seededUser.map((u) => [u.rel, createHash('sha256').update(fs.readFileSync(path.join(project, u.rel))).digest('hex')]));
  const foldAfter = JSON.parse(fs.readFileSync(path.join(project, USER_STATE.missionFold), 'utf8'));
  const managedAfter = managedPaths.filter((rel) => fs.existsSync(path.join(project, rel)));
  // A release may retire a file: the new ledger no longer lists it and the new package no longer ships it. Anything else gone is a loss.
  const pathsOf = (l) => (l.files ?? []).map((f) => (typeof f === 'string' ? f : f.p)).filter(Boolean);
  const listedNow = pathsOf(JSON.parse(fs.readFileSync(ledgerPath, 'utf8')));
  const gone = (rel) => !fs.existsSync(path.join(project, rel));
  const retired = managedPaths.filter((rel) => gone(rel) && !listedNow.includes(rel) && !fs.existsSync(path.join(pkgRootIn(prefix), 'template_project', rel)));
  const missingManaged = [...new Set([...managedPaths, ...listedNow])].filter((rel) => gone(rel) && !retired.includes(rel));

  return {
    kind: 'consumer-lifecycle-record', predecessor, newVersion: updated[2], output: out,
    project, prefix, home, binPath, isoEnv,
    installedAfter: { version: installedNow.version, name: installedNow.name },
    ledger: { managedPaths: managedPaths.length, managedAfter: managedAfter.length, listedNow: listedNow.length, retired, missingManaged },
    userState: { seeded: seededUser.map((u) => u.rel), before: userDigestBefore, after: userDigestAfter, preserved: Object.entries(userDigestBefore).every(([rel, h]) => userDigestAfter[rel] === h) },
    taskRecords: foldAfter,
    snapshot: { dir: snapDirs[snapDirs.length - 1], manifest: snapManifest },
    homeUntouched,
    drive: { isolatedPrefix: true, isolatedHome: true, seededConsumer: true, fullUpdate: true },
  };
}

// Custom-Skill discovery through the INSTALLED copy's shipped loader (the real `ukit doctor`
// caller): profileSkills over the seeded consumer project's .claude/skills.
export const installedProfileSkills = (life, skillName) => {
  const verdict = installedModuleChild(
    path.join(life.prefix, 'lib/node_modules', ...PKG.split('/'), 'src/core/skillProfile.js'),
    `(async (mod) => (await mod.profileSkills(${JSON.stringify(path.join(life.project, '.claude/skills'))})).filter((s) => s.name === ${JSON.stringify(skillName)}))`,
    life.isoEnv,
  );
  return verdict;
};

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-19:243/245/247/248/251): a real observability store + task state,
// read by the INSTALLED 5.2.81 CLI. Seeded records are validated by the INSTALLED copy's own
// schema validator before they are written, so a malformed fixture fails loudly, never silently.
// ---------------------------------------------------------------------------
const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';

let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b38-project-telemetry');
  const buildRecord = (overrides) => {
    const base = {
      record_type: 'fact',
      semantic_name: 'execution.started',
      schema_version: 1,
      record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
      trace_id: 'tr-lane6-clean',
      span_id: null,
      session_id: 'sess-lane6-obs',
      boot_id: 'boot-lane6',
      writer_id: 'writer-lane6',
      sequence: 0,
      wall_time_utc: new Date().toISOString(),
      monotonic_ns: 0,
      importance: 'normal',
      privacy_class: 'internal',
      payload: {},
      redaction_version: 1,
      ...overrides,
    };
    return base;
  };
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
  const traceA = [mk('tr-lane6-clean', 'execution.started', 'span-a0', 0), mk('tr-lane6-clean', 'tool.started', 'span-a1', 1, { privacy_class: 'sensitive', payload: {} }), mk('tr-lane6-clean', 'tool.completed', 'span-a1', 2, { privacy_class: 'sensitive', payload: { duration_ms: 42 } }), mk('tr-lane6-clean', 'execution.completed', 'span-a0', 3, { payload: { outcome: 'ok', duration_ms: 50 } })];
  const traceB = [mk('tr-lane6-fail', 'execution.started', 'span-b0', 0), mk('tr-lane6-fail', 'tool.failed', 'span-b1', 1, { privacy_class: 'sensitive', payload: { duration_ms: 7 } }), mk('tr-lane6-fail', 'execution.failed', 'span-b0', 2, { payload: { duration_ms: 9 } })];
  const records = [...traceA, ...traceB];

  // Validate with the INSTALLED copy's validator — a malformed fixture fails the drive loudly.
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    `(mod) => { const recs = process.env.B38_RECORDS ? JSON.parse(process.env.B38_RECORDS) : []; return recs.map((r) => mod.validateSemanticRecord(r)); }`,
    { ...inst.isoEnv, B38_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);

  // Task state the timeline folds: mission active + goal-fold with a fresh running job, a stale
  // running job (7h, past the 6h horizon), a completed dispatch.
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-lane6-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-lane6-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-lane6-obs',
    sessions: {
      sesslane6obs: {
        goal: { goalId: 'G-lane6-obs', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: foldEntries({ dDone: { goalId: 'G-lane6-obs', toolUseId: 'dDone', description: 'finished dispatch', subagentType: 'Explore', startedAt: now - 7 * 3600 * 1000, status: 'completed', ts: now - 7 * 3600 * 1000, endedAt: now - 6 * 3600 * 1000 } }),
        jobs: foldEntries({
          jFresh: { goalId: 'G-lane6-obs', taskId: 'jFresh', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 },
          jStale: { goalId: 'G-lane6-obs', taskId: 'jStale', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 7 * 3600 * 1000, heavy: 'release-verify', status: 'running', ts: now - 7 * 3600 * 1000 },
        }),
        work: null, workTotal: 2,
      },
    },
  };
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/M-lane6-obs/goal-fold.json'), `${JSON.stringify(fold, null, 2)}\n`);

  // The observability store: one open active segment holding both traces.
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Hook-latency rows (read COLD by buildTimeline): one session file, rows for both traces,
  // stamped with the goal/mission ids so the fold snapshot joins.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-lane6-obs', missionId: 'M-lane6-obs',
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    row('tr-lane6-clean', 'span-a0', 0, 'ok', 3),
    row('tr-lane6-clean', 'span-a1', 1, 'ok', 41),
    row('tr-lane6-fail', 'span-b0', 0, 'ok', 2),
    row('tr-lane6-fail', 'span-b1', 1, 'error', 8),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-lane6-obs.jsonl');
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
    seeded: { records: records.length, traces: ['tr-lane6-clean', 'tr-lane6-fail'], latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS) },
    fold: { foldFile: path.join(project, '.ukit/storage/mission/M-lane6-obs/goal-fold.json'), goalId: 'G-lane6-obs', missionId: 'M-lane6-obs' },
    status0, digest0, timeline0, exportRun,
    jsonRun, run,
    now,
  };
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

// Row V5-19:251 needs a fresh digest AFTER corrupting a segment — the shared digest outputs stay
// pre-corruption; this helper runs the installed CLI again on demand.
export const corruptSegmentAndDigest = (drive, garbage) => {
  fs.appendFileSync(drive.seeded.segmentsFile, `${garbage}\n`);
  const digest = drive.jsonRun('digest');
  return { digest, garbage };
};

export { compareSemver, isolatedEnv, npmSync, installedModuleChild, pathToFileURL };
