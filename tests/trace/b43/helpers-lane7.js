// @test-size medium
// Self-contained helpers for the batch-43 lane 7 rows (installed consumer + real registry evidence +
// telemetry verify steps over temp HOME — LIVE class). Pattern mirrors the b42 lane-8 machinery
// (reused by pattern, re-implemented locally — never imported across batch dirs): ledger row lookup
// over docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence,
// flip-safe gap ties, and memoized real drives shared by the per-row cases.
//
// The b43 lane-7 rows close against the REAL published package (5.2.83 was on npm at pool time;
// dist-tags latest may have moved). Every channel binding is BUMP-TOLERANT: the live latest is
// resolved at runtime from `npm view` (semverAtLeast against the pool stamp, never exact-equality
// on latest), while installs pin the RESOLVED latest — so equality on the installed copy is honest.
// The 10 V5-11 rows (278-280, 288-294) drive the installed managed assets + release-journal surfaces:
// dependents-verified-before-accept on the integrated result, ownership/preservation discriminators,
// intended-vs-observed operation counts, the staged-release journal (corrupt-ledger error capture,
// interrupted-intent adoption, recovery), transaction checkpoints/idempotence/rollback after a
// corrective change, the ordinary installed path, the real `ukit update --no-install` route
// reevaluated under a real npm downgrade without double-applying, the open-until-observed
// expectation, and the user-facing diagnostics. The 10 V5-19 rows (288-297) drive the INSTALLED
// CLI's observable state progression (timeline pending/stale receipts, support lag) and the
// admission/routing/job/review/release observation surfaces over isolated temp PREFIX + HOME.
//
// Drives (memoized promise singletons — one real run shared by the rows that need it):
//   (i)    registryFacts / registryVersions / registryManifest: real read-only npm views.
//   (ii)   exactInstallDrive: `npm i -g @ngockhoale/ukit@<resolved latest>` from the REAL registry
//          into a clean temp consumer; hermetic HOME seeded with template_user/playbooks.
//   (iii)  guardProvenanceDrive: the REAL publish-guard reconcile (git ls-remote + gh release view)
//          live + replayed against the published candidate, its refusal teeth, and the CLI handoff.
//   (iv)   stagedAckDrive: the shipped staged-release ledger discipline over an injected npm stub —
//          intent before mutation, receipt after, adoption of interrupted runs, verify-gate rollback,
//          corrupt-ledger error capture, and recovery (never touches the real registry).
//   (v)    updateRouteDrive: real published predecessor installed, earlier data + stored settings +
//          user memory seeded BEFORE the supported `ukit update --no-install` route over the real
//          registry, affected dependents verified with the LANDED CLI before acceptance, then the
//          resume path. Measures the route's wall time (updateMs).
//   (vi)   reevaluateDrive: route -> REAL npm downgrade (material input change) -> route again, with
//          user settings, Skills, memory, task state and store records checkpointed byte-exact.
//   (vii)  telemetryConsumerDrive: a real observability store + goal-fold (fresh running job + a
//          7h-stalled running job) read by the INSTALLED CLI; support bundle exported into the
//          isolated HOME (real measured support lag).
//   (viii) emptyConsumerDrive: a fresh consumer with no store — the honest unobservable-part status.
//   (ix)   mutationRecoveryDrive: validator-gated scoped fixture store, failure injection (corrupt
//          line -> typed read gap), recovery, user memory through the installed CLI.
// Every number comes from the real run — tests assert structural properties, never invented values.
// Each driving test persists one evidence artifact per row
// (docs/release/evidence/v5-batch43-lane7-<V5-XX>-<NNN>.json) and validates it back.
import { execFileSync, spawnSync } from 'node:child_process';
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
export const must = (cond, label) => { if (!cond) throw new Error(`b43 lane7 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding: between runs the registry channel may move past the recorded pool
// candidate. The honest invariant is "at or ahead — never behind"; exact-version binding stays on
// the pinned install / tag / release artifacts that carry their own identity.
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
// the row's master sentence in pool-plan-b43.md §Lane 7 and hashes to that row's textSha16.
export const SENTENCES = {
  'V5-11:278': 'Confirm affected dependents are verified before accepting safe planned operations with user settings, Skills, memory, and task state preserved on the integrated result.',
  'V5-11:279': 'Use a discriminating condition that would fail if ownership inventory and preservation were only partially implemented.',
  'V5-11:280': 'Compare the intended and observed operation counts or side effects for ownership inventory and preservation where duplication is a meaningful risk.',
  'V5-11:288': 'Capture actual error, wait, or recovery status if journal and interruption recovery cannot reach its passing outcome.',
  'V5-11:289': 'Recheck accepted proof for transaction checkpoints, idempotence, and rollback after a corrective change instead of reusing a result invalidated by that change.',
  'V5-11:290': 'Use the ordinary installed path for journal and interruption recovery where source-level tests would miss packaging or adapter behavior.',
  'V5-11:291': 'Reevaluate normal update can recover without double-applying or corrupting state if material inputs change before final integration.',
  'V5-11:292': 'Treat an effect claimed for journal and interruption recovery as open until the actual authoritative result can be observed.',
  'V5-11:293': 'Confirm the relevant user-facing result or supported diagnostic of transaction checkpoints, idempotence, and rollback is usable in the normal workflow.',
  'V5-11:294': 'Exercise transaction checkpoints, idempotence, and rollback through a supported runtime boundary with the intended fixture and policy.',
  'V5-19:288': 'Capture actual error, wait, or recovery status if observable state progression cannot reach its passing outcome.',
  'V5-19:289': 'Recheck accepted proof for admission, routing, job, review, and release observations after a corrective change instead of reusing a result invalidated by that change.',
  'V5-19:290': 'Use the ordinary installed path for observable state progression where source-level tests would miss packaging or adapter behavior.',
  'V5-19:291': 'Reevaluate material events identify where the task is and why it waits if material inputs change before final integration.',
  'V5-19:292': 'Treat an effect claimed for observable state progression as open until the actual authoritative result can be observed.',
  'V5-19:293': 'Confirm the relevant user-facing result or supported diagnostic of admission, routing, job, review, and release observations is usable in the normal workflow.',
  'V5-19:294': 'Exercise admission, routing, job, review, and release observations through a supported runtime boundary with the intended fixture and policy.',
  'V5-19:295': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along admission, routing, job, review, and release observations.',
  'V5-19:296': 'Keep a missing authentic observation for observable state progression visible with an exact prerequisite rather than recording a pass.',
  'V5-19:297': 'Check that valid unaffected state remains usable when a material input to admission, routing, job, review, and release observations changes.',
};

// textSha16 table — byte-copied from the b43 batch lane-rows artifact
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b43/lane7-rows.json, item[].textSha). Enforced below at
// import time: sha16(SENTENCES[item]) === ROW_SHA16[item] for exactly these 20 items — a drifted
// sentence or a drifted table throws before any test is registered.
export const ROW_SHA16 = {
  'V5-11:278': '854aed92247c4841',
  'V5-11:279': 'c349a65cf9ef06a9',
  'V5-11:280': '07eb29b09109dd29',
  'V5-11:288': '36c4ba809ee962fc',
  'V5-11:289': '1403455580a3d738',
  'V5-11:290': '99e50add9562c55d',
  'V5-11:291': '4a9a8a4634d22517',
  'V5-11:292': '4902223ea6c0e0f8',
  'V5-11:293': 'c298a359ef7216cd',
  'V5-11:294': 'c1cd0713eca7a726',
  'V5-19:288': '696ceb198c0156d1',
  'V5-19:289': '8e7e9feb3932c09f',
  'V5-19:290': 'a84a394579ee7b31',
  'V5-19:291': '9f6adbce1f4473da',
  'V5-19:292': '229cece5838ca78f',
  'V5-19:293': '6daddfdd4a8fbb07',
  'V5-19:294': 'b411625c297b0956',
  'V5-19:295': '125f484f826f4133',
  'V5-19:296': '2c14a134ad3f6914',
  'V5-19:297': '80e52b43e437fd9c',
};

// Import-time full-table byte check: 20 entries exactly, keys identical, every hash exact.
const SENTENCE_ITEMS = Object.keys(SENTENCES);
const SHA_ITEMS = Object.keys(ROW_SHA16);
if (SENTENCE_ITEMS.length !== 20 || SHA_ITEMS.length !== 20) {
  throw new Error(`b43 lane7 helper must register exactly 20 SENTENCES and 20 ROW_SHA16 entries (got ${SENTENCE_ITEMS.length} / ${SHA_ITEMS.length})`);
}
for (const item of SENTENCE_ITEMS) {
  if (!ROW_SHA16[item]) throw new Error(`b43 lane7 helper: ROW_SHA16 is missing the textSha16 for ${item}`);
  const actual = sha16(SENTENCES[item]);
  if (actual !== ROW_SHA16[item]) {
    throw new Error(`b43 lane7 helper: master sentence for ${item} hashes to ${actual}, lane7-rows.json textSha16 is ${ROW_SHA16[item]} — sentence drifted`);
  }
}
for (const item of SHA_ITEMS) {
  if (!SENTENCES[item]) throw new Error(`b43 lane7 helper: SENTENCES is missing the master sentence for ${item}`);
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
  must(actual === ROW_SHA16[itemId], `assertSentence[${itemId}]: master sentence hashes to lane7-rows.json textSha16 ${ROW_SHA16[itemId]} (got ${actual})`);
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
  must(sha16(sentence) === ROW_SHA16[itemId], `${label}: master sentence for ${itemId} hashes to the lane7-rows.json textSha16 ${ROW_SHA16[itemId]}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(titleArg).includes(`[${itemId}]`), `${label}: test title carries the item id [${itemId}]`);
  must(String(titleArg).includes(sentence), `${label}: test title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the live drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-11:278': 'live observation on real installed consumer / registry not available',
  'V5-11:279': 'live observation on real installed consumer / registry not available',
  'V5-11:280': 'live observation on real installed consumer / registry not available',
  'V5-11:288': 'live observation on real installed consumer / registry not available',
  'V5-11:289': 'live observation on real installed consumer / registry not available',
  'V5-11:290': 'live observation on real installed consumer / registry not available',
  'V5-11:291': 'live observation on real installed consumer / registry not available',
  'V5-11:292': 'live observation on real installed consumer / registry not available',
  'V5-11:293': 'live observation on real installed consumer / registry not available',
  'V5-11:294': 'live observation on real installed consumer / registry not available',
  'V5-19:288': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:289': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:290': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:291': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:292': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:293': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:294': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:295': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:296': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:297': 'needs a live installed-consumer or real stalled-run observation',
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
// v5-batch43-lane7-<V5-XX>-<NNN>.json (':' -> '-'). Stamped with the OBSERVED published version
// (resolved live from the registry, never hardcoded).
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
let observedPublished = null;
export const noteObservedPublished = (v) => { if (v && !observedPublished) observedPublished = v; };
export const observedPublishedVersion = () => observedPublished;
export const evidenceFileFor = (itemId) => {
  const [ws, id] = parseItem(itemId);
  return evidenceOut(path.join(EVIDENCE_DIR, `v5-batch43-lane7-${ws}-${id}.json`));
};
export const writeEvidence = (itemId, payload) => {
  const file = evidenceFileFor(itemId);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const doc = {
    lane: LANE,
    item: itemId,
    itemId,
    sentence: SENTENCES[itemId],
    textSha16: ROW_SHA16[itemId],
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-lane7-'));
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
// post-update managed-asset inventory).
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
    `  console.log('B43CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B43CHILD:').pop().trim());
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

// ---------------------------------------------------------------------------
// exactInstallDrive: exact `npm i -g @ngockhoale/ukit@<resolved latest>` from the REAL registry into
// a clean temp consumer. The install query pins the resolved live latest, so version equality
// against it is honest; every LATEST-channel binding elsewhere stays bump-tolerant.
// ---------------------------------------------------------------------------
let exactInstallPromise = null;
export const exactInstallDrive = () => {
  if (!exactInstallPromise) exactInstallPromise = runExactInstall().catch((e) => { exactInstallPromise = null; throw e; });
  return exactInstallPromise;
};
async function runExactInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b43-prefix-exact');
  const home = tracker.tmp('b43-home-exact');
  const project = tracker.tmp('b43-project-exact');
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
// guardProvenanceDrive (V5-11 rows): the shipped publish-guard provenance check run LIVE (git
// ls-remote + gh release view against the real origin) and replayed, plus the shipped refusal teeth
// (usage exit 2; missing-evidence exit 1; unpublished candidate refusals) through the real CLI
// entry. Read-only against the real remote throughout.
// ---------------------------------------------------------------------------
export const GUARD_URL = new URL('../../../scripts/release/publish-guard-core.mjs', import.meta.url);

let guardPromise = null;
export const guardProvenanceDrive = () => {
  if (!guardPromise) guardPromise = runGuardDrive().catch((e) => { guardPromise = null; throw e; });
  return guardPromise;
};
async function runGuardDrive() {
  const registry = await registryFacts();
  const guard = await import(GUARD_URL);

  // Operation replay: the same authoritative reconcile run twice over the same real remote state.
  const first = guard.checkRemoteProvenance(registry.version, remoteProvenanceRunners());
  const second = guard.checkRemoteProvenance(registry.version, remoteProvenanceRunners());
  must(first.ok === true, `the live provenance check passes for the published ${registry.version} (got ${JSON.stringify(first)})`);
  must(first.tag === `refs/tags/v${registry.version}`, `the live reconcile binds the real tag ref (got ${JSON.stringify(first.tag)})`);
  must(JSON.stringify(first) === JSON.stringify(second), 'the authoritative reconcile replay is byte-identical for unchanged evidence');

  // Refusal teeth through the real CLI entry: usage refusal exits 2; a missing-evidence run refuses
  // with exit 1 instead of fabricating a pass.
  const usage = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(usage.status === 2, `the guard usage refusal exits 2 (got ${usage.status})`);
  const scratch = tmpTracker().tmp('b43-guard-scratch');
  const refusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--verify-result', path.join(scratch, 'missing-verify.json'), '--review-receipt', path.join(scratch, 'missing-receipt.json')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(refusal.status === 1, `the missing-evidence refusal exits 1 (got ${refusal.status})`);
  must(String(refusal.stderr + refusal.stdout).includes('REFUSED'), 'the missing-evidence refusal names REFUSED verbatim');

  // In-process decision matrix over the SAME shipped logic: an unpublished candidate refuses at the
  // git-tag prerequisite (real remote read); a resolving tag with an unresolvable release refuses at
  // the github-release prerequisite (injected runner); injected missing evidence refuses fail-closed.
  const unpublished = guard.checkRemoteProvenance('0.0.3', remoteProvenanceRunners());
  must(unpublished.ok === false && unpublished.prerequisite === 'git-tag', `an unpublished candidate refuses at the git-tag prerequisite (got ${JSON.stringify(unpublished)})`);
  must(String(unpublished.reason).includes('remote tag missing'), 'the unpublished refusal names the missing remote tag');
  const ghMissing = guard.checkRemoteProvenance(registry.version, {
    runGit: () => `${'b'.repeat(40)}\trefs/tags/v${registry.version}`,
    runGh: () => { throw new Error('gh: release unresolvable (injected)'); },
  });
  must(ghMissing.ok === false && ghMissing.prerequisite === 'github-release', `a resolving tag with no release refuses at the github-release prerequisite (got ${JSON.stringify(ghMissing)})`);
  const thrown = guard.checkRemoteProvenance(registry.version, {
    runGit: () => { throw new Error('injected: missing remote evidence'); },
    runGh: () => { throw new Error('injected: missing release evidence'); },
  });
  must(thrown.ok === false && thrown.prerequisite === 'git-tag', `injected missing evidence refuses fail-closed (got ${JSON.stringify(thrown)})`);
  must(String(thrown.reason).includes('remote git tag check failed'), 'the injected-failure refusal surfaces the underlying error verbatim');

  // CLI handoff of the same logic: the standalone read-only provenance check passes the published
  // candidate and refuses the unpublished one.
  const cliPass = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', registry.version], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  must(cliPass.status === 0, `the CLI --check-remote pass exits 0 for the published candidate (got ${cliPass.status})`);
  must(String(cliPass.stdout).includes(`PASS: remote provenance for v${registry.version}`), 'the CLI pass names the provenance PASS verbatim');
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
// injected npm registry stub — intent before mutation, receipt after, adoption of interrupted runs,
// the verify-gate rollback, corrupt-ledger error capture, and recovery. Never touches the real
// registry (the npm function is the injected stub; no network).
// ---------------------------------------------------------------------------
let stagedPromise = null;
export const stagedAckDrive = () => {
  if (!stagedPromise) stagedPromise = runStagedAck().catch((e) => { stagedPromise = null; throw e; });
  return stagedPromise;
};
async function runStagedAck() {
  const staged = await import(new URL('../../../scripts/release/staged-release-core.mjs', import.meta.url));
  const tracker = tmpTracker();
  const scratch = tracker.tmp('b43-staged');
  const ledgerPath = path.join(scratch, 'staged-ledger.json');

  // In-memory npm registry stub factory: the npm function is injectable precisely so tests can
  // exercise the full staged decision matrix without any network or real publish.
  const makeStub = () => {
    const fake = { versions: new Set(), tags: {}, publishCalls: 0, distTagCalls: 0 };
    const stubNpm = (args) => {
      const a = Array.isArray(args) ? args : [];
      if (a[0] === 'view' && a[1] === `${PKG}@${POOL_STAMP}` && a[2] === 'version') {
        return fake.versions.has(POOL_STAMP) ? { status: 0, stdout: `${POOL_STAMP}\n` } : { status: 1, stdout: '', stderr: 'E404' };
      }
      if (a[0] === 'view' && a[1] === `${PKG}@${POOL_STAMP}` && a[2] === 'dist.integrity') {
        return fake.versions.has(POOL_STAMP) ? { status: 0, stdout: 'sha512-fakeintegrity\n' } : { status: 1, stdout: '' };
      }
      if (a[0] === 'view' && a[1] === PKG && a[2] === 'dist-tags') {
        return { status: 0, stdout: `${JSON.stringify(fake.tags)}\n` };
      }
      if (a[0] === 'publish') {
        fake.publishCalls += 1;
        fake.versions.add(POOL_STAMP);
        fake.tags.next = POOL_STAMP;
        return { status: 0, stdout: `+ ${PKG}@${POOL_STAMP}\n` };
      }
      if (a[0] === 'dist-tag' && a[1] === 'add') {
        fake.distTagCalls += 1;
        fake.tags.latest = POOL_STAMP;
        return { status: 0, stdout: '' };
      }
      return { status: 1, stdout: '', stderr: `stub: unsupported npm args ${JSON.stringify(a)}` };
    };
    return { fake, stubNpm };
  };
  const okVerify = (channel) => ({ ok: true, channel, isolated: true });

  // (1) The empty ledger reports 'not-started' — no state is ever reported without its receipt.
  const emptySummary = staged.describeRelease({ schema: 'ukit-staged-release/1', pkg: PKG, version: POOL_STAMP, steps: {} });
  must(emptySummary.state === 'not-started', `the empty ledger reports not-started (got ${emptySummary.state})`);

  // (2) The full staged run through the real shipped logic: publish-next -> verify-next ->
  //     promote-latest -> verify-latest, every mutation intent-then-receipt.
  const full = makeStub();
  const run = staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath, verify: okVerify, integrity: 'sha512-fakeintegrity' });
  must(run.ok === true, `the staged release run completes over the injected registry (${JSON.stringify(run.summary ?? {})})`);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const receiptStages = staged.STAGES.filter((s) => ledger.steps[s]?.receipt);
  must(receiptStages.length === 4, `all four stages carry receipts (got ${JSON.stringify(receiptStages)})`);
  const summary = staged.describeRelease(ledger);
  must(summary.state === 'usable', `the completed ledger is usable (got ${summary.state})`);
  const publishCallsAfterFull = full.fake.publishCalls;
  // Re-run the SAME completed ledger: receipts mean no step re-mutates (idempotence).
  const rerun = staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath, verify: okVerify, integrity: 'sha512-fakeintegrity' });
  must(rerun.ok === true, 'the re-run over the completed ledger completes without re-mutating');
  must(full.fake.publishCalls === publishCallsAfterFull, `the re-run performs zero new publish calls (got ${full.fake.publishCalls - publishCallsAfterFull} new)`);

  // (3) Refusal teeth: a version already on the registry WITHOUT a ledger intent refuses to publish
  //     over it — the staged acknowledgment never republishes.
  const conflictLedger = path.join(scratch, 'conflict-ledger.json');
  const conflict = staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath: conflictLedger, verify: okVerify });
  must(conflict.ok === false && conflict.stage === 'publish-next', `publishing over an existing version without intent refuses (got ${JSON.stringify({ ok: conflict.ok, stage: conflict.stage })})`);
  must(String(conflict.reason).includes('refusing to publish over it'), 'the conflict refusal names the refusal verbatim');

  // (4) Adoption, never republish: a ledger that already INTENDED publish-next, over a registry that
  //     already holds the version, adopts the existing publication — zero publish calls, and the
  //     in-flight work stays attributed to its ORIGINAL controller's intent.
  const adoptStub = makeStub();
  adoptStub.stubNpm(['publish', '--tag', 'next']); // the version is already on this registry
  const adoptCallsBefore = adoptStub.fake.publishCalls;
  const adoptIntentAt = new Date().toISOString();
  const adoptLedgerPath = path.join(scratch, 'adopt-ledger.json');
  fs.writeFileSync(adoptLedgerPath, `${JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: POOL_STAMP, steps: { 'publish-next': { intent: adoptIntentAt } } }, null, 2)}\n`);
  const adopted = staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: adoptStub.stubNpm, ledgerPath: adoptLedgerPath, verify: okVerify });
  const adoptLedger = JSON.parse(fs.readFileSync(adoptLedgerPath, 'utf8'));
  const adoptSummary = staged.describeRelease(adoptLedger);
  must(adopted.ok === true && adoptSummary.adopted === true, `an unreceipted intent over an existing publication is adopted, not republished (${JSON.stringify(adoptSummary)})`);
  must(adoptStub.fake.publishCalls === adoptCallsBefore, `adoption performs zero publish calls (got ${adoptStub.fake.publishCalls - adoptCallsBefore} new)`);
  must(adoptLedger.steps['publish-next'].intent === adoptIntentAt, 'the adopted step keeps the ORIGINAL controller intent timestamp');

  // (5) Rollback: a verify gate that fails stops the run BEFORE promote-latest — the latest tag
  //     never moves, and the failing stage is recorded with its reason.
  const rollbackStub = makeStub();
  const rollbackLedger = path.join(scratch, 'rollback-ledger.json');
  const rolled = staged.runStagedRelease({
    pkg: PKG, version: POOL_STAMP, npm: rollbackStub.stubNpm, ledgerPath: rollbackLedger,
    verify: (channel) => (channel === 'next' ? { ok: false, reason: 'injected verify failure (b43 lane7 rollback)' } : { ok: true, channel }),
  });
  must(rolled.ok === false && rolled.stage === 'verify-next', `a failing verify gate stops at verify-next (got ${JSON.stringify({ ok: rolled.ok, stage: rolled.stage })})`);
  const rollbackLedgerJson = JSON.parse(fs.readFileSync(rollbackLedger, 'utf8'));
  must(rollbackLedgerJson.steps['verify-next']?.failed, 'the failing stage is recorded in the journal with its reason');
  must(!rollbackLedgerJson.steps['promote-latest'], 'no promote-latest step exists after the rollback (latest never moved)');
  must(!rollbackStub.fake.tags.latest, 'the latest dist-tag is untouched after the rollback');

  // (6) CORRUPT JOURNAL: an unparseable ledger is an actual error, never silently restarted.
  const corruptLedgerPath = path.join(scratch, 'corrupt-ledger.json');
  fs.writeFileSync(corruptLedgerPath, '{"schema": "ukit-staged-release/1", "pkg": "@ngockhoale/ukit", TRUNCATED');
  let corruptError = null;
  try {
    staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath: corruptLedgerPath, verify: okVerify });
  } catch (e) { corruptError = { name: e?.name ?? 'Error', message: String(e?.message ?? e).slice(0, 300) }; }
  must(corruptError && /Unexpected|JSON|token/i.test(`${corruptError.name} ${corruptError.message}`), `the corrupt journal surfaces an actual parse error (got ${JSON.stringify(corruptError)})`);

  // (7) RECOVERY: heal the journal with the good receipts — the same run continues, still zero new
  //     publish calls (the recovered proof is rechecked from the healed journal, not fabricated).
  const healedPath = path.join(scratch, 'healed-ledger.json');
  fs.writeFileSync(healedPath, `${JSON.stringify(ledger, null, 2)}\n`);
  const healedCallsBefore = full.fake.publishCalls;
  const healed = staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath: healedPath, verify: okVerify, integrity: 'sha512-fakeintegrity' });
  must(healed.ok === true && healed.summary.state === 'usable', `the healed journal recovers to usable (got ${JSON.stringify(healed.summary)})`);
  must(full.fake.publishCalls === healedCallsBefore, 'the recovered run performs zero new publish calls');

  // (8) Ownership discriminator: a ledger belonging to another version refuses to load for this one.
  const foreignLedgerPath = path.join(scratch, 'foreign-ledger.json');
  fs.writeFileSync(foreignLedgerPath, `${JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: '0.0.3', steps: {} }, null, 2)}\n`);
  let foreignError = null;
  try {
    staged.runStagedRelease({ pkg: PKG, version: POOL_STAMP, npm: full.stubNpm, ledgerPath: foreignLedgerPath, verify: okVerify });
  } catch (e) { foreignError = String(e?.message ?? e).slice(0, 300); }
  must(foreignError && foreignError.includes('belongs to') && foreignError.includes('0.0.3'), `a foreign-owner journal refuses to load (got ${JSON.stringify(foreignError)})`);

  // (9) The user-facing Vietnamese report over the completed summary.
  const reportVi = staged.formatReleaseReportVi(summary);
  must(reportVi.includes(POOL_STAMP) && reportVi.includes('đã phát hành và xác minh dùng được từ latest'), 'the user-facing report names the version and the usable consumer result');

  return {
    kind: 'staged-ack-record', stages: staged.STAGES, ledgerPath, emptySummary,
    run: { ok: run.ok, summary: run.summary }, ledger, summary,
    rerun: { ok: rerun.ok, publishCallsDelta: full.fake.publishCalls - publishCallsAfterFull },
    conflict: { ok: conflict.ok, stage: conflict.stage, reason: conflict.reason },
    adoption: { ok: adopted.ok, summary: adoptSummary, publishCallsDelta: adoptStub.fake.publishCalls - adoptCallsBefore, originalIntentAt: adoptIntentAt },
    rollback: { ok: rolled.ok, stage: rolled.stage, reason: rolled.reason, ledger: rollbackLedgerJson, latestTagUntouched: !rollbackStub.fake.tags.latest },
    corrupt: corruptError, recovery: { ok: healed.ok, state: healed.summary.state, publishCallsDelta: full.fake.publishCalls - healedCallsBefore },
    ownership: { refused: Boolean(foreignError), message: foreignError },
    reportVi,
    stubCalls: { publish: full.fake.publishCalls, distTag: full.fake.distTagCalls },
  };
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
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B43_RECORDS: JSON.stringify(seedRecords) },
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

// A shared update-route runner: install a real published predecessor, seed the consumer (settings,
// user memory through the installed CLI, Skills, task state, observability store), run the supported
// `ukit update --no-install` route over the REAL npm registry, verify the affected dependents with
// the LANDED CLI BEFORE the route is accepted, then run the resume path. Measures the route's wall
// time. `seedIds` distinguishes the consumers so their stores never share ids.
const runMeasuredUpdateRoute = async ({ tracker, seedIds, label }) => {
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
    seeded, statusAfter, digestAfter, timelineAfter, pendingAfter,
    settingsAfterBytes: settingsAfter, memoryAfter, memoryStore, skillsAfter, skillsRoot,
    homeUntouched: true,
    readBack, jsonRead,
    drive: { isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true, seededBeforeUpdate: true, dependentsVerifiedBeforeAccept: true, fullResumePath: true },
  };
};

// ---------------------------------------------------------------------------
// updateRouteDrive: the real published predecessor installed into an isolated prefix, earlier data +
// stored settings + user memory seeded BEFORE the supported route, the affected dependents verified
// with the landed CLI BEFORE the route is accepted, then the resume path.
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
    seedIds: { missionId: 'M-b43-upd', goalId: 'G-b43-upd', sessionId: 'sess-b43-upd', traceOk: 'tr-b43-upd-ok', traceBad: 'tr-b43-upd-bad', jobId: 'jB43UpdRunning', settingsMarker: 'b43-lane7-earlier-settings', memoryAnchor: 'b43 lane7 user memory anchor preserved across update' },
  });
  return { kind: 'update-consumer-record', ...route };
}

// ---------------------------------------------------------------------------
// reevaluateDrive (V5-11:291): route -> REAL npm downgrade (the material input change) -> route
// again, with user settings, Skills, user memory, task state, and the observability store
// checkpointed byte-exact across all three checkpoints.
// ---------------------------------------------------------------------------
let reevaluatePromise = null;
export const reevaluateDrive = () => {
  if (!reevaluatePromise) reevaluatePromise = runReevaluate().catch((e) => { reevaluatePromise = null; throw e; });
  return reevaluatePromise;
};
async function runReevaluate() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b43-prefix-reeval');
  const home = tracker.tmp('b43-home-reeval');
  const project = tracker.tmp('b43-project-reeval');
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
  const settingsBytes = `${JSON.stringify({ lane7ReevaluateMarker: 'b43-reeval-settings', toggles: { compact: true } }, null, 2)}\n`;
  fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
  fs.writeFileSync(path.join(project, settingsRel), settingsBytes);
  const memoryAnchor = 'b43 reevaluation user memory anchor preserved across update';
  const memoryAdd = runUkit(binPath, ['memory', '--user', 'add', memoryAnchor], { home, prefix, cwd: project, timeoutMs: 120_000 });
  if (memoryAdd.status !== 0) throw new Error(`memory --user add failed (${memoryAdd.status}): ${String(memoryAdd.stderr).slice(-300)}`);
  must(String(memoryAdd.stdout).includes('[UKit] Added user record'), `user memory is really added through the installed CLI (stdout: ${String(memoryAdd.stdout).slice(-200)})`);
  const memoryStore = path.join(home, '.ukit/storage/memory/v2/records.json');
  must(fs.existsSync(memoryStore), 'the user memory store exists in the isolated HOME');
  const skillsRoot = path.join(home, '.ukit', 'playbooks');
  must(fs.existsSync(skillsRoot) && treeSnapshot(skillsRoot).length > 0, 'the shipped Skills (playbooks) are seeded in the isolated HOME');

  // Task state + observability store (validator-gated fixture records).
  const missionId = 'M-b43-reev';
  const sessionId = 'sess-b43-reev';
  const jobId = 'jB43ReevRunning';
  fs.mkdirSync(path.join(project, '.ukit/storage/mission', missionId), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: missionId })}\n`);
  const seedNow = Date.now();
  const fold = {
    v: 1, seq: 1, anchorId: 'anchor-b43-reev',
    sessions: {
      sessb43reev: {
        goal: { goalId: 'G-b43-reev', promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: [[jobId, { goalId: 'G-b43-reev', taskId: jobId, toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: seedNow - 60_000, heavy: 'release-verify', status: 'running', ts: seedNow - 60_000 }]],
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
    traceId: 'tr-b43-reev', spanId: 'span-r0', goalId: 'G-b43-reev', missionId,
    ts: seedNow - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-span-r0-${seq}`, hook: 'hook-chain-runner', elapsedMs, outcome: 'ok',
  });
  const latencyRows = [reevRow(0, 3), reevRow(1, 4)];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, `${sessionId}.jsonl`);
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);
  const records = [
    { record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: 'rec-reev-0', trace_id: 'tr-b43-reev', span_id: 'span-r0', session_id: sessionId, boot_id: 'boot-b43-reev', writer_id: 'writer-b43-reev', sequence: 0, wall_time_utc: new Date(seedNow).toISOString(), monotonic_ns: 0, importance: 'normal', privacy_class: 'internal', payload: {}, redaction_version: 1 },
    { record_type: 'fact', semantic_name: 'execution.completed', schema_version: 1, record_id: 'rec-reev-1', trace_id: 'tr-b43-reev', span_id: 'span-r0', session_id: sessionId, boot_id: 'boot-b43-reev', writer_id: 'writer-b43-reev', sequence: 1, wall_time_utc: new Date(seedNow + 1000).toISOString(), monotonic_ns: 1_000_000, importance: 'normal', privacy_class: 'internal', payload: { duration_ms: 12 }, redaction_version: 1 },
  ];
  const seedValidation = installedModuleChild(
    path.join(pkgRootIn(prefix), 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...isoEnv, B43_RECORDS: JSON.stringify(records) },
  );
  const invalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every reevaluation fixture record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // One checkpoint reads every preserved state class through the installed CLI + filesystem.
  const checkpoint = () => {
    const st = runUkit(binPath, ['telemetry', 'status', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
    if (st.status !== 0) throw new Error(`telemetry status failed (${st.status}): ${String(st.stderr).slice(-300)}`);
    const tl = runUkit(binPath, ['telemetry', 'timeline', '--json'], { home, prefix, cwd: project, timeoutMs: 120_000 });
    if (tl.status !== 0) throw new Error(`telemetry timeline failed (${tl.status}): ${String(tl.stderr).slice(-300)}`);
    const timelineJson = JSON.parse(String(tl.stdout).trim());
    const taskStatePending = (timelineJson.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id)).sort();
    must(taskStatePending.includes(jobId), `the fold's running job is a real pending receipt through the installed timeline (got ${JSON.stringify(taskStatePending)})`);
    return {
      settingsBytes: fs.readFileSync(path.join(project, settingsRel), 'utf8'),
      memoryBytes: fs.readFileSync(memoryStore, 'utf8'),
      skillsFiles: treeSnapshot(skillsRoot),
      taskStatePending,
      recordsCount: JSON.parse(String(st.stdout).trim()).segments.records,
    };
  };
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
    },
    hostHomeUntouched: true,
    seeded: { records: records.length, memoryAnchor, memoryStore, skillsRoot, foldFile, latencyFile, latencyRows: latencyRows.length, settingsRel },
  };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-19): a real observability store + task state, read by the INSTALLED
// CLI. Seeded records are validated by the INSTALLED copy's own schema validator before they are
// written. The fold carries a fresh running job (folds as pending) AND a 7h-stalled running job
// (folds as stale with its real age) — the observable state progression + wait surface.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b43-project-telemetry');
  // The shipped support gate stamps out any other redaction_version — seed with the installed copy's
  // own shipped constant so the support-level rows exercise the real projected path.
  const redactionVersion = supportRedactionVersion(inst);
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
    mk('tr-b43-clean', 'execution.started', 'span-a0', 0),
    mk('tr-b43-clean', 'tool.started', 'span-a1', 1, { privacy_class: 'sensitive', payload: {} }),
    mk('tr-b43-clean', 'tool.completed', 'span-a1', 2, { privacy_class: 'sensitive', payload: { duration_ms: 42 } }),
    mk('tr-b43-clean', 'execution.completed', 'span-a0', 3, { payload: { outcome: 'ok', duration_ms: 50 } }),
  ];
  const traceB = [
    mk('tr-b43-fail', 'execution.started', 'span-b0', 0),
    mk('tr-b43-fail', 'tool.failed', 'span-b1', 1, { privacy_class: 'sensitive', payload: { duration_ms: 7 } }),
    mk('tr-b43-fail', 'execution.failed', 'span-b0', 2, { payload: { duration_ms: 9 } }),
  ];
  const records = [...traceA, ...traceB];

  // Validate with the INSTALLED copy's validator — a malformed fixture fails the drive loudly.
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B43_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);

  // Task state the timeline folds: mission active + goal-fold with one FRESH running job (pending)
  // and one 7h-BACKDATED running job (stale, with its real age — the honest wait surface).
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-b43-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-b43-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-b43-obs',
    sessions: {
      sessb43obs: {
        goal: { goalId: 'G-b43-obs', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: [],
        jobs: [
          ['jB43Running', { goalId: 'G-b43-obs', taskId: 'jB43Running', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 }],
          ['jB43Stalled', { goalId: 'G-b43-obs', taskId: 'jB43Stalled', toolUseId: '', kind: 'bash', command: 'yarn test:full', startedAt: now - 7 * 3600 * 1000, heavy: 'test', status: 'running', ts: now - 7 * 3600 * 1000 }],
        ],
        work: null, workTotal: 2,
      },
    },
  };
  const foldFile = path.join(project, '.ukit/storage/mission/M-b43-obs/goal-fold.json');
  fs.writeFileSync(foldFile, `${JSON.stringify(fold, null, 2)}\n`);

  // The observability store: one open active segment holding both traces.
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Hook-latency rows (read COLD by buildTimeline): one session file, rows for both traces, stamped
  // with the goal/mission ids so the fold snapshot joins.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-b43-obs', missionId: 'M-b43-obs',
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    row('tr-b43-clean', 'span-a0', 0, 'ok', 3),
    row('tr-b43-clean', 'span-a1', 1, 'ok', 41),
    row('tr-b43-fail', 'span-b0', 0, 'ok', 2),
    row('tr-b43-fail', 'span-b1', 1, 'error', 8),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-b43-obs.jsonl');
  fs.writeFileSync(latencyFile, `${latencyRows.join('\n')}\n`);

  const run = (sub, args, { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === 0, `installed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());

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
  const fresh0 = entries0.find((p) => p.id === 'jB43Running');
  const stale0 = entries0.find((p) => p.id === 'jB43Stalled');
  must(fresh0 && fresh0.status === 'pending', `the fresh running job folds as pending (got ${JSON.stringify(fresh0)})`);
  must(stale0 && stale0.status === 'stale' && stale0.ageMin >= 360 && stale0.ageMin <= 480, `the 7h-stalled running job folds as stale with its real age (got ${JSON.stringify(stale0)})`);
  must(Number.isFinite(status0.support_lag_ms) && status0.support_lag_ms >= 0, `the baseline status carries a real support lag after the export (got ${status0.support_lag_ms})`);

  return {
    kind: 'telemetry-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath,
    supportRedactionVersion: redactionVersion,
    seeded: { records: records.length, traces: ['tr-b43-clean', 'tr-b43-fail'], latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records },
    fold: { foldFile, goalId: 'G-b43-obs', missionId: 'M-b43-obs', sessionKey: 'sessb43obs', freshJobId: 'jB43Running', staleJobId: 'jB43Stalled' },
    status0, digest0, timeline0, exportRun, fresh0, stale0,
    jsonRun, run,
    now,
  };
}

// A fresh consumer project with NO observability store and NO support bundle: the clear
// unobservable-part status surface the missing-observation rows require.
let emptyConsumerPromise = null;
export const emptyConsumerDrive = () => {
  if (!emptyConsumerPromise) emptyConsumerPromise = runEmptyConsumer().catch((e) => { emptyConsumerPromise = null; throw e; });
  return emptyConsumerPromise;
};
async function runEmptyConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b43-project-empty');
  must(!fs.existsSync(path.join(project, '.ukit')), 'the empty consumer really has no .ukit store yet');
  const run = (sub, args = [], { timeoutMs = 120_000, expectStatus = 0 } = {}) => {
    const r = runUkit(inst.binPath, ['telemetry', sub, ...args], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs });
    must(r.status === expectStatus, `installed \`ukit telemetry ${sub}\` exits ${expectStatus} (got ${r.status}; stdout: ${String(r.stdout).slice(-200)} | stderr: ${String(r.stderr).slice(-200)})`);
    return r;
  };
  const jsonRun = (sub, args = [], opts = {}) => JSON.parse(String(run(sub, ['--json', ...args], opts).stdout).trim());
  return { kind: 'empty-consumer-record', project, inst, isoEnv: inst.isoEnv, binPath: inst.binPath, run, jsonRun };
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
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B43_RECORDS))',
    { ...drive.isoEnv, B43_RECORDS: JSON.stringify(stamped) },
  );
  must((validation?.errors ?? ['no verdict']).length === 0, `${label}: the fixture passes the installed copy's shipped validator (${JSON.stringify(validation?.errors)})`);
  return stamped;
};

// ---------------------------------------------------------------------------
// mutationRecoveryDrive (V5-19:295): authorized scoped fixture store over the installed copy —
// validator-gated records, digest read, failure injection (corrupt line -> read_gaps), recovery,
// plus user memory state through the installed CLI.
// ---------------------------------------------------------------------------
let mutationPromise = null;
export const mutationRecoveryDrive = () => {
  if (!mutationPromise) mutationPromise = runMutationRecovery().catch((e) => { mutationPromise = null; throw e; });
  return mutationPromise;
};
async function runMutationRecovery() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b43-project-mutation');
  const mk = (seq) => ({
    record_type: 'fact', semantic_name: seq === 0 ? 'execution.started' : 'execution.completed', schema_version: 1,
    record_id: `rec-mut-${seq}`, trace_id: 'tr-b43-mut', span_id: `span-m${seq}`,
    session_id: 'sess-b43-mut', boot_id: 'boot-b43-mut', writer_id: 'writer-b43-mut',
    sequence: seq, wall_time_utc: new Date(Date.now() + seq * 1000).toISOString(), monotonic_ns: seq * 1_000_000,
    importance: 'normal', privacy_class: 'internal',
    payload: seq === 0 ? {} : { duration_ms: 9 }, redaction_version: 1,
  });
  const records = [mk(0), mk(1)];
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => { const recs = JSON.parse(process.env.B43_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...inst.isoEnv, B43_RECORDS: JSON.stringify(records) },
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
  fs.writeFileSync(obsFile, `${validBytes}{"corrupt-b43-truncated\n`);
  const statusCorrupt = jsonRun('status');
  must(statusCorrupt.segments.read_gaps >= 1, `the corrupt line surfaces as a typed read gap (got ${statusCorrupt.segments.read_gaps})`);

  // RECOVERY: restore the valid bytes -> read gaps back to zero, digest whole again.
  fs.writeFileSync(obsFile, validBytes);
  const statusHealed = jsonRun('status');
  const digestHealed = jsonRun('digest');
  must(statusHealed.segments.read_gaps === 0, 'the recovered store reports zero read gaps');
  must(digestHealed.coverage.records_read === 2, 'the recovered digest reads exactly the 2 records again');

  // User state along the same boundary: real record added through the installed CLI.
  const memoryAnchor = 'b43 mutation fixture user state anchor';
  const memoryAdd = runUkit(inst.binPath, ['memory', '--user', 'add', memoryAnchor], { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 });
  if (memoryAdd.status !== 0) throw new Error(`memory --user add failed (${memoryAdd.status}): ${String(memoryAdd.stderr).slice(-300)}`);
  must(String(memoryAdd.stdout).includes('[UKit] Added user record'), 'the user-state mutation really lands through the installed CLI');
  const memoryStore = path.join(inst.home, '.ukit/storage/memory/v2/records.json');
  must(fs.readFileSync(memoryStore, 'utf8').includes(memoryAnchor), 'the added user state is readable back from the user store');

  return {
    kind: 'mutation-recovery-record', project, inst, records: records.length,
    obsFile, digest0, status0, statusCorrupt, statusHealed, digestHealed, memoryAnchor, memoryStore,
    injection: { corruptLine: '{"corrupt-b43-truncated', readGapsAfter: statusCorrupt.segments.read_gaps },
    recovery: { readGapsAfter: statusHealed.segments.read_gaps, recordsRead: digestHealed.coverage.records_read },
    memory: { addedVia: 'ukit memory --user add', store: memoryStore },
  };
}
