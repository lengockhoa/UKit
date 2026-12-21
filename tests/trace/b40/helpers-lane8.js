// @test-size small
// Self-contained helpers for the batch-40 lane 8 rows (installed consumer + real registry
// evidence + telemetry verify steps — LIVE class, b39 lane-8 continuation). Pattern mirrors the
// b39 lane-8 machinery (reused by pattern, re-implemented locally — never imported across batch
// dirs): ledger row lookup over docs/release/v5-trace/V5-xx.json, sha16 over the
// whitespace-normalized master sentence, flip-safe gap ties, and memoized real drives shared by
// the per-row cases.
//
// The b40 lane-8 rows close directly against the REAL published 5.2.81 (already on npm — no
// publishGate, no POST-PUBLISH rows in this pool; npm dist-tags latest is 5.2.82 via ukit-63, so
// channel bindings stay bump-tolerant with semverAtLeast and installs PIN @5.2.81). The 10 V5-11
// rows drive the real registry / authoritative reconcile / exact-install / staged-ledger surfaces
// (scripts/release/publish-guard-core.mjs + staged-release-core.mjs) plus the real `ukit update`
// route. The 10 V5-19 rows drive the INSTALLED 5.2.81 CLI (telemetry/observability + mission
// fold + support bundle) over isolated temp PREFIX + HOME consumers.
//
// Drives:
//   (i)    guardProvenanceDrive (V5-11:194/209/210/212/213/215/217): the REAL publish-guard
//          reconcile (checkRemoteProvenance over git ls-remote + gh release view) run live and
//          replayed against the real published candidate, its refusal teeth, and the real publish
//          decision record for 5.2.81.
//   (ii)   registryFacts / registryVersions / registryManifest (V5-11:194/202/215): real
//          read-only npm views over the real host home.
//   (iii)  exactInstallDrive (V5-11:194/210/212/213): exact `npm i -g @5.2.81` from the REAL
//          registry into a clean temp consumer; hermetic HOME seeded with template_user/playbooks.
//   (iv)   installCompareDrive (V5-11:216): two real candidate install primitives (pinned exact
//          spec vs latest-channel spec) measured into fresh temp prefixes; the recorded decision
//          cites the measured comparison.
//   (v)    stagedAckDrive (V5-11:212): the shipped staged-release ledger discipline driven
//          offline over an injected npm registry stub — intent before mutation, receipt after.
//   (vi)   updateConsumerDrive (V5-11:208): the real published predecessor installed, earlier
//          data + stored settings seeded BEFORE the supported `ukit update --no-install` route
//          over the real npm registry, then read back after the update AND after the resume path.
//   (vii)  telemetryConsumerDrive (V5-19 rows): a real observability store (segments +
//          hook-latency rows + mission goal-fold) read by the INSTALLED 5.2.81 CLI
//          (status/digest/timeline/export-support), records validated by the installed copy's own
//          shipped schema validator before they are written.
//   (viii) emptyConsumerDrive (V5-11:217): a fresh consumer with no store — the honest
//          unobservable-part status surface.
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values.
import { execFileSync, spawnSync } from 'node:child_process';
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
export const must = (cond, label) => { if (!cond) throw new Error(`b40 lane8 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// Bump-tolerant channel binding (b35 gate-fix pattern, b37-b39 lane-6/8 reuse): between releases
// the tree and the registry channel may each have moved past the recorded candidate. The honest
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
  'V5-11:194': 'Preserve known supported platform and host differences at authoritative npm reconcile and operation replay.',
  'V5-11:202': 'Query the correct registry and intended dist-tag after authorized release.',
  'V5-11:208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of exact npm installation and normal update.',
  'V5-11:209': 'Keep an exact recovery or fallback condition for a material failure of registry and real consumer evidence.',
  'V5-11:210': 'Preserve supported input and failure semantics when improving registry and real consumer evidence.',
  'V5-11:212': 'Keep scoped in-flight or accepted work for registry and real consumer evidence attributable to its original controller and operation when relevant.',
  'V5-11:213': 'Record the actual trigger, input representation, return value, and side effects that affect registry and real consumer evidence.',
  'V5-11:215': 'Bind decisions for registry and real consumer evidence to current task, requirement, and candidate where their validity depends on those inputs.',
  'V5-11:216': 'Use a credible measured comparison when selecting a new primitive for exact npm installation and normal update.',
  'V5-11:217': 'Keep clear status for any part of registry and real consumer evidence that an installed adapter cannot currently observe or execute.',
  'V5-19:257': 'Compare the intended and observed operation counts or side effects for authoritative state and telemetry ownership where duplication is a meaningful risk.',
  'V5-19:258': 'Verify that logs, plans, or unsupported predictions are not used in place of diagnosis follows observations to real authority and outcome.',
  'V5-19:259': 'Distinguish supported live observation from controlled replay when reporting diagnosis follows observations to real authority and outcome.',
  'V5-19:260': 'Compare any reported time or resource effect for authoritative state and telemetry ownership against an equivalent representative workload.',
  'V5-19:261': '[Verify Correlation and compact event schema] Prove one task can be traced across events and actual receipts at the actual support level claimed by this workstream.',
  'V5-19:262': 'Start a task with more than one assignment and same-looking job commands.',
  'V5-19:264': 'Verify a wrong-owner event remains associated with its origin.',
  'V5-19:265': 'Diagnose the active root without relying on display names.',
  'V5-19:266': 'Reconnect and confirm the same job remains discoverable.',
  'V5-19:267': 'Record exact link from digest to source receipt.',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the domain drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-11:194': 'uncertain publish acknowledgment beyond stub registry not proven',
  'V5-11:202': 'querying the correct registry is not verified',
  'V5-11:208': 'real registry/consumer evidence not proven',
  'V5-11:209': 'real registry/consumer evidence not proven',
  'V5-11:210': 'real registry/consumer evidence not proven',
  'V5-11:212': 'real registry/consumer evidence not proven',
  'V5-11:213': 'real registry/consumer evidence not proven',
  'V5-11:215': 'real registry/consumer evidence not proven',
  'V5-11:216': 'real registry/consumer evidence not proven',
  'V5-11:217': 'real registry/consumer evidence not proven',
  'V5-19:257': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:258': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:259': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:260': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:261': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:262': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:264': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:265': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:266': 'needs a live installed-consumer or real stalled-run observation',
  'V5-19:267': 'needs a live installed-consumer or real stalled-run observation',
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

// Driving title (b40 mixed-lane grammar — SENTENCES keyed the FULL item id): the second argument
// IS the row's master sentence and must byte-equal the SENTENCES entry (byte-exactness guard) —
// a drifted sentence throws before any it() is registered.
export const rowTitle = (itemId, sentence, suffix = '') => {
  const registered = sentenceOf(itemId);
  must(sentence === registered, `rowTitle sentence for ${itemId} must byte-equal the SENTENCES entry (got: ${JSON.stringify(sentence)})`);
  return `[${itemId}] "${sentence}"${suffix ? ` — ${suffix}` : ''}`;
};

// Identity + title contract (b36/b37/b38/b39 pattern): the sentence hashes to the ledger's own
// textSha, the row is in a drivable status, the it() title byte-contains the item id and the
// sentence verbatim.
export const expectRowIdentity = (itemId, title, label) => {
  const row = ledgerRow(itemId);
  const sentence = sentenceOf(itemId);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${itemId} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${itemId} is in a drivable status (got ${row.status})`);
  must(String(title).includes(`[${itemId}]`), `${label}: it() title carries the item id [${itemId}]`);
  must(String(title).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34-b39 pattern): containment asserted only while the row is partial.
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-lane8-'));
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

// The suite isolates HOME per vitest worker (tests/setup/isolated-home.mjs); read-only registry
// reads restore the real host home via the suite's documented escape hatch (UKIT_TEST_REAL_HOME)
// exactly like the b35-b39 lanes.
export const realHome = () => process.env.UKIT_TEST_REAL_HOME || os.homedir();
export const realHomeEnv = () => ({ ...process.env, HOME: realHome() });

// Remote-provenance runners that mirror the shipped runRemoteCommand exactly (execFileSync, utf8,
// bounded timeout, fail-closed error carrying the child's stderr) but restore the REAL host home
// for the child only. The suite isolates the worker HOME, where `gh` finds no auth config and every
// live provenance check would fail closed for environmental, not evidentiary, reasons; git/gh here
// stay strictly read-only (ls-remote + release view), same read-only-real-home rule as the
// registry reads above.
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
const remoteProvenanceRunners = () => ({ runGit: realHomeRunner('git'), runGh: realHomeRunner('gh') });
export const homeSnapshot = () => {
  try { return fs.readdirSync(realHome()).sort(); } catch { return null; }
};

let registryPromise = null;
export const registryFacts = () => {
  if (!registryPromise) registryPromise = readRegistryFacts().catch((e) => { registryPromise = null; throw e; });
  return registryPromise;
};
const readRegistryFacts = async () => {
  const url = spawnSync('npm', ['config', 'get', 'registry'], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  if (url.status !== 0 || !url.stdout) throw new Error(`npm config get registry failed (${url.status}): ${String(url.stderr).slice(-300)}`);
  const registryUrl = String(url.stdout).trim();
  const r = spawnSync('npm', ['view', PKG, 'version', 'dist-tags.latest', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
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
  const r = spawnSync('npm', ['view', PKG, 'versions', 'dist-tags', '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 16 * 1024 * 1024, env: realHomeEnv(),
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`npm view versions failed (${r.status}): ${String(r.stderr).slice(-300)}`);
  const parsed = JSON.parse(r.stdout);
  const versions = Array.isArray(parsed.versions) ? parsed.versions.map(String) : null;
  must(versions && versions.includes(STAMP), `the registry lists the stamped candidate ${STAMP} in its published history`);
  const latest = parsed['dist-tags']?.latest ?? versions[versions.length - 1];
  must(typeof latest === 'string', 'the registry names a latest dist-tag');
  return { versions, latest, distTags: parsed['dist-tags'] ?? {}, source: 'npm registry (read-only, real host home)' };
};

const manifestCache = new Map();
export const registryManifest = (version) => {
  if (!manifestCache.has(version)) {
    const r = spawnSync('npm', ['view', `${PKG}@${version}`, 'name', 'version', 'bin', 'engines', 'dist.integrity', 'dist.tarball', '--json'], {
      cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024, env: realHomeEnv(),
    });
    if (r.status !== 0 || !r.stdout) throw new Error(`npm view manifest failed (${r.status}): ${String(r.stderr).slice(-300)}`);
    manifestCache.set(version, JSON.parse(r.stdout));
  }
  return manifestCache.get(version);
};

// The REAL publish decision record for the stamped candidate (worktree first, then the repo root
// and sibling worktrees — exactly the publishCandidateDirs scan shape of b37-b39).
function publishCandidateDirs() {
  const dirs = [];
  const add = (d) => { if (fs.existsSync(d) && !dirs.includes(d)) dirs.push(d); };
  add(path.join(ROOT, '.ukit/storage/release-guard'));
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
// Isolated installed-consumer plumbing (b37-b39 shape): `npm i -g` lands in a temp prefix, every
// `ukit` invocation runs with HOME/PREFIX/npm_config_prefix pointed at the temp dirs, and the
// nested npm work of `ukit update` inherits the same isolation. The hermetic HOME is seeded with
// template_user/playbooks so the installed journeys see the shipped playbook set like a real
// installed user profile.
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

const pkgRootIn = (prefix) => path.join(prefix, 'lib', 'node_modules', ...PKG.split('/'));
const binIn = (prefix) => path.join(prefix, 'bin', 'ukit');

// The support-bundle gate (sanitizeForSupport) reject-stamps any record whose redaction_version
// is not the INSTALLED copy's shipped REDACTION_VERSION (observed shipped behavior: records
// stamped with any other value are all rejected — records_projected 0, no digest receipts). The
// support-level rows therefore stamp every fixture with the installed copy's OWN constant,
// resolved here from the installed published module (never hardcoded — bump-tolerant).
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

// Parse a real export-support bundle into its receipt facts (shipped support/1 surface):
// digest receipts are PSEUDONYMIZED per projection (`digest-<hex16>.md`, content
// `trace_id: ref-<hex16>` — raw ids never reach written bytes), the SUMMARY declares which
// digest is the failed one, and records.jsonl carries the same projection's pseudonymous
// trace refs so digest receipts are exactly cross-linkable to their source records receipt.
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

// A dedicated child that imports a module from the INSTALLED copy and prints one JSON line.
const installedModuleChild = (moduleUrl, expression, env) => {
  const driver = [
    "const { pathToFileURL } = require('node:url');",
    `(async () => {`,
    `  const mod = await import(pathToFileURL(${JSON.stringify(moduleUrl)}).href);`,
    `  console.log('B40CHILD:' + JSON.stringify(await (${expression})(mod)));`,
    `})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the installed-module child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  return JSON.parse(String(r.stdout).split('B40CHILD:').pop().trim());
};

let exactInstallPromise = null;
export const exactInstallDrive = () => {
  if (!exactInstallPromise) exactInstallPromise = runExactInstall().catch((e) => { exactInstallPromise = null; throw e; });
  return exactInstallPromise;
};
async function runExactInstall() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b40-prefix-exact');
  const home = tracker.tmp('b40-home-exact');
  const project = tracker.tmp('b40-project-exact');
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
// guardProvenanceDrive (V5-11 reconcile rows): the shipped publish-guard provenance check run
// LIVE (git ls-remote + gh release view against the real origin) and replayed, plus the shipped
// refusal teeth (usage exit 2; missing-evidence exit 1) through the real CLI entry.
// ---------------------------------------------------------------------------
const GUARD_URL = new URL('../../../scripts/release/publish-guard-core.mjs', import.meta.url);
export const DEAD_REGISTRY = 'http://127.0.0.1:1';

let guardPromise = null;
export const guardProvenanceDrive = () => {
  if (!guardPromise) guardPromise = runGuardDrive().catch((e) => { guardPromise = null; throw e; });
  return guardPromise;
};
async function runGuardDrive() {
  const record = await publishDecisionRecord();
  const registry = await registryFacts();
  const guard = await import(GUARD_URL);

  // Operation replay: the same authoritative reconcile run twice over the same real remote state
  // (runners restore the real host home for the read-only git/gh children — see realHomeRunner).
  const first = guard.checkRemoteProvenance(STAMP, remoteProvenanceRunners());
  const second = guard.checkRemoteProvenance(STAMP, remoteProvenanceRunners());
  must(first.ok === true, `the live provenance check passes for the published ${STAMP} (got ${JSON.stringify(first)})`);
  must(JSON.stringify(first) === JSON.stringify(second), 'the authoritative reconcile replay is byte-identical for unchanged evidence');

  // Refusal teeth through the real CLI entry: usage refusal exits 2; a missing-evidence run
  // refuses with exit 1 instead of fabricating a pass.
  const usage = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(usage.status === 2, `the guard usage refusal exits 2 (got ${usage.status})`);
  // Missing-evidence refusal through the real CLI: both evidence paths given but absent on disk —
  // the gate fails CLOSED with exit 1 and the verbatim REFUSED marker.
  const scratch = tmpTracker().tmp('b40-guard-scratch');
  const refusal = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--verify-result', path.join(scratch, 'missing-verify.json'), '--review-receipt', path.join(scratch, 'missing-receipt.json')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  must(refusal.status === 1, `the missing-evidence refusal exits 1 (got ${refusal.status})`);
  must(String(refusal.stderr + refusal.stdout).includes('REFUSED'), 'the missing-evidence refusal names REFUSED verbatim');

  // In-process decision matrix over the SAME shipped logic: an unpublished candidate refuses at the
  // git-tag prerequisite (real remote read); a resolving tag with an unresolvable release refuses
  // at the github-release prerequisite (injected runner). Both fail closed before any result exists.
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
    kind: 'guard-provenance-record', record: record.record, recordFile: record.file,
    provenance: first, replay: second, registry, usageStatus: usage.status,
    refusalStatus: refusal.status, refusalText: String(refusal.stderr) + String(refusal.stdout),
    unpublished, ghMissing, thrown,
    cli: { passStatus: cliPass.status, passText: String(cliPass.stdout), refusalStatus: cliRefusal.status, refusalText: String(cliRefusal.stderr) },
  };
}

// ---------------------------------------------------------------------------
// installCompareDrive (V5-11:216): two REAL candidate primitives for the exact npm installation
// operation, each measured into its own fresh isolated temp prefix; the recorded selection
// decision cites the measured comparison, never a preference.
// ---------------------------------------------------------------------------
let installComparePromise = null;
export const installCompareDrive = () => {
  if (!installComparePromise) installComparePromise = runInstallCompare().catch((e) => { installComparePromise = null; throw e; });
  return installComparePromise;
};
async function runInstallCompare() {
  const tracker = tmpTracker();
  const registry = await registryVersions();
  const measure = async (label, spec, home, prefix) => {
    seedPlaybooks(home);
    const t0 = Date.now();
    const r = npmSync(['i', '-g', spec, '--prefix', prefix], { env: isolatedEnv({ home, prefix }), timeoutMs: 300_000 });
    const ms = Date.now() - t0;
    if (r.status !== 0) throw new Error(`the ${label} install of ${spec} failed (${r.status}): ${String(r.stderr).slice(-400)}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
    must(pkg.name === PKG, `the ${label} install really installed ${PKG} (got ${pkg.name})`);
    return { label, spec, ms, installedVersion: pkg.version };
  };
  const pinned = await measure('pinned-exact-spec', `${PKG}@${STAMP}`, tracker.tmp('b40-home-pin'), tracker.tmp('b40-prefix-pin'));
  const channel = await measure('latest-channel-spec', `${PKG}@latest`, tracker.tmp('b40-home-chan'), tracker.tmp('b40-prefix-chan'));
  must(pinned.installedVersion === STAMP, `the pinned-exact-spec primitive installs exactly ${STAMP} (got ${pinned.installedVersion})`);
  must(semverAtLeast(channel.installedVersion, STAMP), `the latest-channel primitive lands at or past ${STAMP} (got ${channel.installedVersion})`);
  must(Number.isFinite(pinned.ms) && pinned.ms >= 0 && Number.isFinite(channel.ms) && channel.ms >= 0, 'both primitives carry real measured wall times');
  // The selection decision: only the pinned-exact-spec primitive satisfies "exact npm
  // installation" (the channel primitive can move mid-run — observed 5.2.81 -> 5.2.82), so the
  // decision cites the measured comparison and the exactness requirement, never a preference.
  const decision = {
    chosen: 'pinned-exact-spec',
    measured: { 'pinned-exact-spec': pinned.ms, 'latest-channel-spec': channel.ms },
    reason: `measured both primitives over the real registry (pinned ${pinned.ms}ms vs channel ${channel.ms}ms); the channel primitive resolves a moving dist-tag (latest may move past ${STAMP} at any time) so it cannot guarantee exact installation — the pinned exact spec installs exactly ${STAMP} every run and is the selected primitive for exact npm installation`,
  };
  must(decision.measured['pinned-exact-spec'] === pinned.ms && decision.measured['latest-channel-spec'] === channel.ms, 'the recorded decision cites the actually measured comparison numbers');
  return {
    kind: 'install-compare-record', tracker, registry,
    primitives: [pinned, channel], decision,
    installs: { pinned, channel },
  };
}

// ---------------------------------------------------------------------------
// stagedAckDrive (V5-11:212): the shipped staged-release ledger discipline driven offline over an
// injected npm registry stub — intent before mutation, receipt after, never republishes. Never
// touches the real registry.
// ---------------------------------------------------------------------------
let stagedPromise = null;
export const stagedAckDrive = () => {
  if (!stagedPromise) stagedPromise = runStagedAck().catch((e) => { stagedPromise = null; throw e; });
  return stagedPromise;
};
async function runStagedAck() {
  const staged = await import(new URL('../../../scripts/release/staged-release-core.mjs', import.meta.url));
  const tracker = tmpTracker();
  const scratch = tracker.tmp('b40-staged');
  const ledgerPath = path.join(scratch, 'staged-ledger.json');

  // In-memory npm registry stub factory: the npm function is injectable precisely so tests can
  // exercise the full staged decision matrix without any network or real publish. Each scenario
  // gets its own registry state so a publish in one never leaks into another.
  const makeStub = () => {
    const fake = { versions: new Set(), tags: {}, publishCalls: 0 };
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
    kind: 'staged-ack-record', ledgerPath, emptySummary, run: { ok: run.ok, summary: run.summary },
    ledger, summary,
    conflict: { ok: conflict.ok, stage: conflict.stage, reason: conflict.reason, summary: conflict.summary },
    adoption: { ok: adopted.ok, summary: adoptSummary, publishCallsDelta: adoptStub.fake.publishCalls - adoptCallsBefore, originalIntentAt: adoptIntentAt, adoptLedger },
  };
}

// ---------------------------------------------------------------------------
// updateConsumerDrive (V5-11:208): the real published predecessor installed into an isolated
// prefix, earlier data (observability store + task state) AND stored settings seeded in the
// consumer project BEFORE the supported `ukit update --no-install` route over the real npm
// registry, then read back after the update AND after the resume path.
// ---------------------------------------------------------------------------
const OBS_SEGMENTS = '.ukit/storage/observability/segments/active.jsonl';
const HOOK_LATENCY_DIR = '.ukit/storage/cache/hook-latency';

const foldEntries = (map) => Object.entries(map);

let updateConsumerPromise = null;
export const updateConsumerDrive = () => {
  if (!updateConsumerPromise) updateConsumerPromise = runUpdateConsumer().catch((e) => { updateConsumerPromise = null; throw e; });
  return updateConsumerPromise;
};
async function runUpdateConsumer() {
  const tracker = tmpTracker();
  const prefix = tracker.tmp('b40-prefix-upd');
  const home = tracker.tmp('b40-home-upd');
  const project = tracker.tmp('b40-project-upd');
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

  // Earlier data + stored settings seeded BEFORE the supported update: a real observability store
  // (two traces, the shipped validator gates every record), mission task state, and a stored
  // settings file the consumer wrote itself.
  const inst = { binPath, home, prefix, project, isoEnv, tracker };
  const segmentsRel = OBS_SEGMENTS;
  fs.mkdirSync(path.join(project, path.dirname(segmentsRel)), { recursive: true });
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-lane8-upd'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-lane8-upd' })}\n`);
  // Stored settings: a config file the earlier installed copy generated in the consumer project.
  const settingsRel = '.ukit/storage/config.json';
  const settingsBytes = `${JSON.stringify({ lane8SettingsMarker: 'b40-earlier-settings', toggles: { compact: true } }, null, 2)}\n`;
  fs.mkdirSync(path.join(project, path.dirname(settingsRel)), { recursive: true });
  fs.writeFileSync(path.join(project, settingsRel), settingsBytes);
  const seedNow = Date.now();
  const mkSeed = (traceId, semantic, spanId, seq, failed = false) => ({
    record_type: 'fact', semantic_name: semantic, schema_version: 1,
    record_id: `rec-upd-${traceId}-${seq}`, trace_id: traceId, span_id: spanId,
    session_id: 'sess-lane8-upd', boot_id: 'boot-lane8-upd', writer_id: 'writer-lane8-upd',
    sequence: seq, wall_time_utc: new Date(seedNow - (10 - seq) * 1000).toISOString(),
    monotonic_ns: seq * 1_000_000, importance: 'normal',
    privacy_class: String(semantic).startsWith('tool.') ? 'sensitive' : 'internal',
    payload: failed ? { duration_ms: 5 } : {}, redaction_version: 1,
  });
  const seedRecords = [
    mkSeed('tr-lane8-upd-ok', 'execution.started', 'span-u0', 0),
    mkSeed('tr-lane8-upd-ok', 'execution.completed', 'span-u0', 1),
    mkSeed('tr-lane8-upd-bad', 'execution.started', 'span-v0', 0),
    mkSeed('tr-lane8-upd-bad', 'execution.failed', 'span-v0', 1, true),
  ];
  const seedValidation = installedModuleChild(
    path.join(pkgRootIn(prefix), 'src/core/observability/schema/validate.js'),
    `(mod) => { const recs = process.env.B40_RECORDS ? JSON.parse(process.env.B40_RECORDS) : []; return recs.map((r) => mod.validateSemanticRecord(r)); }`,
    { ...isoEnv, B40_RECORDS: JSON.stringify(seedRecords) },
  );
  const seedInvalid = seedValidation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(seedInvalid.length === 0, `every seeded pre-update record passes the shipped validator (invalid: ${JSON.stringify(seedInvalid)})`);
  fs.writeFileSync(path.join(project, segmentsRel), `${seedRecords.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const seedFold = {
    v: 1, seq: 1, anchorId: 'anchor-lane8-upd',
    sessions: {
      sesslane8upd: {
        goal: { goalId: 'G-lane8-upd', promptId: 'P-1', ts: seedNow - 3600 * 1000 },
        dispatches: [],
        jobs: foldEntries({
          jUpdRunning: { goalId: 'G-lane8-upd', taskId: 'jUpdRunning', toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: seedNow - 60_000, heavy: 'test', status: 'running', ts: seedNow - 60_000 },
        }),
        work: null, workTotal: 1,
      },
    },
  };
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/M-lane8-upd/goal-fold.json'), `${JSON.stringify(seedFold, null, 2)}\n`);
  // Hook-latency rows: timeline traces group ONLY from these rows (goal/mission stamped), so the
  // task state folds onto the traces after the supported update exactly like a real session.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const updRow = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-lane8-upd', missionId: 'M-lane8-upd',
    ts: seedNow - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const updLatencyRows = [
    updRow('tr-lane8-upd-ok', 'span-u0', 0, 'ok', 3),
    updRow('tr-lane8-upd-ok', 'span-u0', 1, 'ok', 4),
    updRow('tr-lane8-upd-bad', 'span-v0', 0, 'ok', 2),
    updRow('tr-lane8-upd-bad', 'span-v0', 1, 'error', 6),
  ];
  const updLatencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-lane8-upd.jsonl');
  fs.writeFileSync(updLatencyFile, `${updLatencyRows.join('\n')}\n`);
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });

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

  // The resume path on the SAME consumer: already the latest, no second transition claimed.
  const resume = runUkit(binPath, ['update', '--no-install'], { home, prefix, cwd: project, timeoutMs: 240_000 });
  must(resume.status === 0, `the post-update resume path completes (${String(resume.stderr).slice(-300)})`);
  must(String(resume.stdout).includes('(already the latest)'), 'the resume path reports the landed candidate as already the latest');
  must(!String(resume.stdout).includes('Updated:'), 'no second transition is claimed on the resume path');

  // Read-back with the LANDED candidate's CLI: the seeded earlier data + stored settings survive
  // the supported update and the resume path.
  const landedPkgRoot = pkgRootIn(prefix);
  const readBack = (sub, args = [], { timeoutMs = 120_000 } = {}) => {
    const r = runUkit(binPath, ['telemetry', sub, ...args], { home, prefix, cwd: project, timeoutMs });
    must(r.status === 0, `landed \`ukit telemetry ${sub}\` exits 0 (stdout: ${String(r.stdout).slice(-300)} | stderr: ${String(r.stderr).slice(-300)})`);
    return r;
  };
  const statusAfter = JSON.parse(String(readBack('status', ['--json']).stdout).trim());
  const digestAfter = JSON.parse(String(readBack('digest', ['--json']).stdout).trim());
  const timelineAfter = JSON.parse(String(readBack('timeline', ['--json']).stdout).trim());
  must(statusAfter.segments.records === seedRecords.length, `the seeded records survive the update (status reads ${statusAfter.segments.records}, seeded ${seedRecords.length})`);
  must(digestAfter.traces_total === 2, `the digest over the surviving store still summarizes both traces (got ${digestAfter.traces_total})`);
  const pendingAfter = (timelineAfter.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  must(pendingAfter.includes('jUpdRunning'), `the task state's running job is still folded after the update (pending: ${JSON.stringify(pendingAfter)})`);
  const settingsAfter = fs.readFileSync(path.join(project, settingsRel), 'utf8');
  must(settingsAfter === settingsBytes, 'the stored settings file survives the supported update byte-identical');

  return {
    kind: 'update-consumer-record', predecessor, newVersion, output: out, resumeOutput: String(resume.stdout),
    tracker, prefix, home, project, binPath, isoEnv, landedPkgRoot,
    registry: { latest, versions: sorted.length, source: registry.source },
    installedPkgAfter: { version: installedNow.version, name: installedNow.name },
    seeded: { records: seedRecords.length, segmentsFile: path.join(project, segmentsRel), traces: ['tr-lane8-upd-ok', 'tr-lane8-upd-bad'], latencyRows: updLatencyRows.length, latencyFile: updLatencyFile, settingsRel, settingsBytes },
    fold: { foldFile: path.join(project, '.ukit/storage/mission/M-lane8-upd/goal-fold.json'), goalId: 'G-lane8-upd', missionId: 'M-lane8-upd' },
    statusAfter, digestAfter, timelineAfter,
    settingsAfterBytes: settingsAfter,
    homeUntouched: true,
    readBack,
    drive: { isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true, seededBeforeUpdate: true, fullResumePath: true },
  };
}

// ---------------------------------------------------------------------------
// telemetryConsumerDrive (V5-19): a real observability store + task state, read by the INSTALLED
// 5.2.81 CLI. Seeded records are validated by the INSTALLED copy's own schema validator before
// they are written, so a malformed fixture fails loudly, never silently.
// ---------------------------------------------------------------------------
let telemetryPromise = null;
export const telemetryConsumerDrive = () => {
  if (!telemetryPromise) telemetryPromise = runTelemetryConsumer().catch((e) => { telemetryPromise = null; throw e; });
  return telemetryPromise;
};
async function runTelemetryConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b40-project-telemetry');
  // The shipped support gate stamps out any other redaction_version — seed with the installed
  // copy's own shipped constant so the support-level rows exercise the real projected path.
  const redactionVersion = supportRedactionVersion(inst);
  const buildRecord = (overrides) => {
    const base = {
      record_type: 'fact',
      semantic_name: 'execution.started',
      schema_version: 1,
      record_id: `rec-${createHash('sha256').update(JSON.stringify(overrides)).digest('hex').slice(0, 12)}`,
      trace_id: 'tr-lane8-clean',
      span_id: null,
      session_id: 'sess-lane8-obs',
      boot_id: 'boot-lane8',
      writer_id: 'writer-lane8',
      sequence: 0,
      wall_time_utc: new Date().toISOString(),
      monotonic_ns: 0,
      importance: 'normal',
      privacy_class: 'internal',
      payload: {},
      redaction_version: redactionVersion,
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
  const traceA = [mk('tr-lane8-clean', 'execution.started', 'span-a0', 0), mk('tr-lane8-clean', 'tool.started', 'span-a1', 1, { privacy_class: 'sensitive', payload: {} }), mk('tr-lane8-clean', 'tool.completed', 'span-a1', 2, { privacy_class: 'sensitive', payload: { duration_ms: 42 } }), mk('tr-lane8-clean', 'execution.completed', 'span-a0', 3, { payload: { outcome: 'ok', duration_ms: 50 } })];
  const traceB = [mk('tr-lane8-fail', 'execution.started', 'span-b0', 0), mk('tr-lane8-fail', 'tool.failed', 'span-b1', 1, { privacy_class: 'sensitive', payload: { duration_ms: 7 } }), mk('tr-lane8-fail', 'execution.failed', 'span-b0', 2, { payload: { duration_ms: 9 } })];
  const records = [...traceA, ...traceB];

  // Validate with the INSTALLED copy's validator — a malformed fixture fails the drive loudly.
  const validation = installedModuleChild(
    path.join(inst.pkgRoot, 'src/core/observability/schema/validate.js'),
    `(mod) => { const recs = process.env.B40_RECORDS ? JSON.parse(process.env.B40_RECORDS) : []; return recs.map((r) => mod.validateSemanticRecord(r)); }`,
    { ...inst.isoEnv, B40_RECORDS: JSON.stringify(records) },
  );
  const invalid = validation.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  must(invalid.length === 0, `every seeded observability record passes the shipped validator (invalid: ${JSON.stringify(invalid)})`);

  // Task state the timeline folds: mission active + goal-fold with two same-looking running jobs
  // (identical command strings, distinct assignment ids) and a completed dispatch.
  fs.mkdirSync(path.join(project, '.ukit/storage/mission/M-lane8-obs'), { recursive: true });
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/active.json'), `${JSON.stringify({ activeMissionId: 'M-lane8-obs' })}\n`);
  const fold = {
    v: 1, seq: 2, anchorId: 'anchor-lane8-obs',
    sessions: {
      sesslane8obs: {
        goal: { goalId: 'G-lane8-obs', promptId: 'P-1', ts: now - 8 * 3600 * 1000 },
        dispatches: foldEntries({ dDone: { goalId: 'G-lane8-obs', toolUseId: 'dDone', description: 'finished dispatch', subagentType: 'Explore', startedAt: now - 7 * 3600 * 1000, status: 'completed', ts: now - 7 * 3600 * 1000, endedAt: now - 6 * 3600 * 1000 } }),
        jobs: foldEntries({
          jFresh: { goalId: 'G-lane8-obs', taskId: 'jFresh', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 60_000, heavy: 'release-verify', status: 'running', ts: now - 60_000 },
          // Both jobs are started FRESH (inside the shipped 6h stale horizon): the task really
          // starts with two RUNNING assignments, and the timeline must discover BOTH as pending —
          // a job seeded past the horizon is moved to `stale` by design, which would make the
          // same-looking pair undiscoverable as pending and would not test the dedup risk.
          jStale: { goalId: 'G-lane8-obs', taskId: 'jStale', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 90_000, heavy: 'release-verify', status: 'running', ts: now - 90_000 },
        }),
        work: null, workTotal: 2,
      },
    },
  };
  fs.writeFileSync(path.join(project, '.ukit/storage/mission/M-lane8-obs/goal-fold.json'), `${JSON.stringify(fold, null, 2)}\n`);

  // The observability store: one open active segment holding both traces.
  fs.mkdirSync(path.join(project, path.dirname(OBS_SEGMENTS)), { recursive: true });
  fs.writeFileSync(path.join(project, OBS_SEGMENTS), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);

  // Hook-latency rows (read COLD by buildTimeline): one session file, rows for both traces,
  // stamped with the goal/mission ids so the fold snapshot joins.
  fs.mkdirSync(path.join(project, HOOK_LATENCY_DIR), { recursive: true });
  const row = (traceId, spanId, seq, outcome, elapsedMs) => JSON.stringify({
    traceId, spanId, goalId: 'G-lane8-obs', missionId: 'M-lane8-obs',
    ts: now - (10 - seq) * 1000, hookEvent: 'PostToolUse', toolName: 'Bash',
    toolUseId: `tool-${spanId}`, hook: 'hook-chain-runner', elapsedMs, outcome,
  });
  const latencyRows = [
    row('tr-lane8-clean', 'span-a0', 0, 'ok', 3),
    row('tr-lane8-clean', 'span-a1', 1, 'ok', 41),
    row('tr-lane8-fail', 'span-b0', 0, 'ok', 2),
    row('tr-lane8-fail', 'span-b1', 1, 'error', 8),
  ];
  const latencyFile = path.join(project, HOOK_LATENCY_DIR, 'sess-lane8-obs.jsonl');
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
    seeded: { records: records.length, traces: ['tr-lane8-clean', 'tr-lane8-fail'], latencyRows: latencyRows.length, latencyFile, segmentsFile: path.join(project, OBS_SEGMENTS), recordsJson: records },
    fold: { foldFile: path.join(project, '.ukit/storage/mission/M-lane8-obs/goal-fold.json'), goalId: 'G-lane8-obs', missionId: 'M-lane8-obs', sessionKey: 'sesslane8obs' },
    status0, digest0, timeline0, exportRun,
    jsonRun, run,
    now,
  };
}

// A fresh consumer project with NO observability store and NO support bundle: the clear
// unobservable-part status surface row V5-11:217 requires.
let emptyConsumerPromise = null;
export const emptyConsumerDrive = () => {
  if (!emptyConsumerPromise) emptyConsumerPromise = runEmptyConsumer().catch((e) => { emptyConsumerPromise = null; throw e; });
  return emptyConsumerPromise;
};
async function runEmptyConsumer() {
  const inst = await exactInstallDrive();
  const project = inst.tracker.tmp('b40-project-empty');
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
    trace_id: 'tr-lane8-clean', span_id: null, session_id: 'sess-lane8-obs',
    boot_id: 'boot-lane8', writer_id: 'writer-lane8', sequence: 0,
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
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B40_RECORDS))',
    { ...drive.isoEnv, B40_RECORDS: JSON.stringify(stamped) },
  );
  must((validation?.errors ?? ['no verdict']).length === 0, `${label}: the fixture passes the installed copy's shipped validator (${JSON.stringify(validation?.errors)})`);
  return stamped;
};

export { compareSemver, isolatedEnv, npmSync, installedModuleChild, pathToFileURL, GUARD_URL };
