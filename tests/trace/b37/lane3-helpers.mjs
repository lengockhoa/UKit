// @test-size small
// Shared helpers for the batch-37 lane-3 driving tests (Director routing + guidance catalog
// remaining, V5-05 + V5-06). Shape mirrors tests/trace/b36/lane4-helpers.mjs (reused by pattern,
// not edited). Vitest-free by design: the assertions throw plain Errors so they fail in-run as
// test failures.
//
// Lane 3 pool (b37 pool-plan.md §Lane 3 — 20 table rows; every row's sentence sha16 re-verified
// against docs/release/v5-trace/V5-05.json / V5-06.json and /Volumes/KHOA_EXTENAL/ukit-release-tmp/b37/lane3-rows.json
// at write time):
//   V5-05: 071 · 099 · 160 · 173 · 190 · 201 · 216 · 221 · 224 · 229
//   V5-06: 044 · 051 · 052 · 071 · 094 · 099 · 132 · 140 · 153 · 228
//
// The installed-consumer harness (rows V5-05:221 / V5-06:140 — the drives that must run from the
// package or installed entry point): npm pack this worktree package → install the real tarball
// globally into an isolated npm prefix with an isolated HOME (a REAL installed consumer on this
// darwin host) → drive the real installed ukit entry points in disposable git projects. One
// install per worker process, shared lazily by both rows.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The lane-3 master sentences, byte-exact (071/099 carry per-workstream variants — same id,
// different sentence per ledger). Identity is asserted per row in-test: sha16(sentence) === the
// row's ledger textSha.
export const SENTENCES = {
  'V5-05': {
    '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps adapter role and provider semantics.',
    '099': 'Keep the owner of seven seeded presets responsible for canonical state and permit other roles to contribute scoped evidence.',
    '160': 'Keep the owner of read, implementation, and deep lanes responsible for canonical state and permit other roles to contribute scoped evidence.',
    '173': 'Reassess the chosen change for effort and justified escalation if it expands affected callers, supported behavior, or owner authority.',
    '190': 'Keep the owner of flexible team contribution responsible for canonical state and permit other roles to contribute scoped evidence.',
    '201': '[Implement Runtime fallback and constraints] Establish the current implementation and expected effect of lane adapter capabilities and owner permissions.',
    '216': 'Use a credible measured comparison when selecting a new primitive for lane adapter capabilities and owner permissions.',
    '221': '[Implement Normal installed and upgraded proof] Establish the current implementation and expected effect of final source-to-runtime and performance comparison.',
    '224': 'Reuse valid evidence from supported host probes and final consumer checks.',
    '229': 'Treat mismatched source identity or candidate scope at final source-to-runtime and performance comparison as a condition to reconcile before using the result.',
  },
  'V5-06': {
    '044': 'Trace generated packaging and update ownership from canonical sources.',
    '051': 'Reassess the chosen change for catalog and source ownership if it expands affected callers, supported behavior, or owner authority.',
    '052': 'Scope catalog and source ownership to the smallest actual code or configuration change that fulfills its acceptance contract.',
    '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps deterministic activation.',
    '094': 'Use a credible measured comparison when selecting a new primitive for requirement evaluator and rule authority.',
    '099': 'Keep the owner of mandatory, conditional, and advisory rules responsible for canonical state and permit other roles to contribute scoped evidence.',
    '132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps executable actions and evidence.',
    '140': 'Follow normal dispatcher and canonical verification calls from the package or installed entry point to the caller that actually owns the operation.',
    '153': 'Establish one managed active owner with preserved legitimate extension points as observable proof for this workstream on the candidate it affects.',
    '228': 'Confirm what could invalidate evidence of actual application rather than catalog size or mentions after a candidate, requirement, or environment change.',
  },
};

export const ROWS = [
  ['V5-05', '071'], ['V5-05', '099'], ['V5-05', '160'], ['V5-05', '173'],
  ['V5-05', '190'], ['V5-05', '201'], ['V5-05', '216'], ['V5-05', '221'],
  ['V5-05', '224'], ['V5-05', '229'],
  ['V5-06', '044'], ['V5-06', '051'], ['V5-06', '052'], ['V5-06', '071'],
  ['V5-06', '094'], ['V5-06', '099'], ['V5-06', '132'], ['V5-06', '140'],
  ['V5-06', '153'], ['V5-06', '228'],
];

export const sentenceOf = (ws, id) => {
  const row = SENTENCES[ws]?.[String(id)];
  if (!row) throw new Error(`lane3 sentence missing for ${ws}:${id}`);
  return row;
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === String(id));
  if (!req) throw new Error(`ledger row ${ws}:${id} missing in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha.
export const expectRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const got = sha16(sentenceOf(ws, id));
  if (got !== row.textSha) throw new Error(`${ws}:${id} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  return row;
};

// Flip-safe gap tie (b35 lane-3 / b36 lane-4 pattern): every lane-3 row's gap quotes a fragment
// of the row's OWN master sentence — byte-tied to the row identity, so a ledger gap that drifts
// off its sentence flips the test. (The ledger strips the '[Implement …]' workstream prefix from
// some quotes, so the tie is whitespace-normalized containment in the sentence, not a strict
// prefix.) Asserted only while the row is partial; once the auditor-gated apply flips the row,
// the tie is carried by the committed closure record.
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
export const expectGapTie = (ws, id, label) => {
  const row = ledgerRow(ws, id);
  if (row.status !== 'partial') {
    if (row.status !== 'done') throw new Error(`${label} — row ${ws}:${id} is neither partial nor done (status: ${row.status})`);
    return; // flipped: the tie is carried by the closure record
  }
  const gap = String(row.gap ?? '');
  const quoted = /"([^"]{20,})"/.exec(gap)?.[1];
  if (!quoted) throw new Error(`${label}: ledger gap for ${ws}:${id} quotes no sentence fragment (got: ${gap.slice(0, 160)})`);
  if (!norm(sentenceOf(ws, id)).includes(norm(quoted))) {
    throw new Error(`${label}: the gap's quoted fragment is not part of the ${ws}:${id} master sentence (quoted: "${quoted.slice(0, 80)}")`);
  }
};

// Mutation-kill proof (b34/b35/b36 kill() pattern): body runs green against the REAL shipped
// code; kill() runs the SAME body against the in-test broken variant (the named mutant class)
// and requires the body to FAIL there. A negative assert that cannot fire proves nothing — the
// failure to fire is itself a hard error.
export const kill = (what, body) => {
  let fired = false;
  let message = '';
  try {
    body();
  } catch (error) {
    fired = true;
    message = String(error?.message ?? '').split('\n')[0];
  }
  if (!fired) throw new Error(`mutation-kill (${what}): the paired negative assert must fire on the broken variant${message ? ` — it did not (last message: ${message})` : ''}`);
};

// Temp-dir fixture helper with teardown (every fixture releases what it builds).
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// ---------------------------------------------------------------------------
// Real router drives: the shipped route-task CLI spawned over a disposable fixture project with
// the managed catalog SKILL.md copies in place (the normal caller surface).
// ---------------------------------------------------------------------------
export const ROUTER_CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
export const ROUTE_CATALOG_PATH = path.join(ROOT, 'src', 'index', 'routeCatalog.js');
export const ROUTE_CATALOG_TWIN_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
export const TIER_LANE_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'tier-lane.mjs');
export const CONTRACTS_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'execution-contracts.mjs');
export const FIX_LOOP_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'fix-loop-escalation.mjs');
export const ROLEFLOW_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'roleflow.mjs');
export const PLAYBOOK_EXECUTION_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'playbook-execution.mjs');
export const TASK_ROUTING_PATH = path.join(ROOT, 'src', 'index', 'taskRouting.js');
export const CORPUS_PATH = path.join(ROOT, 'tests', 'fixtures', 'v3RouteCorpus.js');

// The managed catalog ids, read from the real src catalog (never a hand-picked subset).
export const managedCatalogIds = () => fs.readFileSync(ROUTE_CATALOG_PATH, 'utf8').match(/id: '([^']+)'/g)
  ?.map((m) => m.slice(5, -1)).filter(Boolean) ?? [];

// A disposable fixture project with EVERY managed skill copied in (so activation is gated only
// by the catalog signals, not by a hand-picked subset), src files, and optional extras.
export const makeB37Fixture = (base, name = 'route-fixture', { customSkills = [], playbook = null } = {}) => {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, 'src', 'core'), { recursive: true });
  for (const id of managedCatalogIds()) {
    fs.mkdirSync(path.join(root, '.claude', 'skills', id), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'template_project', '.claude', 'skills', id, 'SKILL.md'), path.join(root, '.claude', 'skills', id, 'SKILL.md'));
  }
  fs.writeFileSync(path.join(root, 'src', 'index.js'), 'export const main = () => 1;\n');
  fs.writeFileSync(path.join(root, 'src', 'core', 'fileOps.js'), 'export const op = (x) => x;\n');
  for (const { id, body } of customSkills) {
    fs.mkdirSync(path.join(root, '.claude', 'skills', id), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'skills', id, 'SKILL.md'), body);
  }
  if (playbook) {
    fs.mkdirSync(path.join(root, '.ukit', 'playbooks'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'playbooks', `${playbook.id}.md`), playbook.body);
  }
  return root;
};

export const runRouter = (root, prompt, target, { timeout = 90_000, env = {} } = {}) =>
  spawnSync(process.execPath, [ROUTER_CLI, prompt, '--target', target, '--root', root], { cwd: root, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, ...env } });

export const parseRoute = (stdout) => ({
  skills: /^skills: (.+)$/m.exec(stdout)?.[1]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [],
  modelTier: /^modelTier: (.+)$/m.exec(stdout)?.[1]?.trim() ?? null,
  playbook: /^playbook: ([a-z0-9-]+)/m.exec(stdout)?.[1] ?? null,
  delegate: /^delegate: (.+)$/m.exec(stdout)?.[1]?.trim() ?? null,
});

export const routeStatePath = (root) => path.join(root, '.claude', 'ukit', 'skill-router-state.json');

// ---------------------------------------------------------------------------
// Measured-comparison plumbing (b35/b36 shape): one child process per sample side — a
// process-lifetime maxRSS cannot be split between two sides of one process. BOTH sides execute
// the identical driver text; the side is selected only by the L3_SIDE env var.
// ---------------------------------------------------------------------------
export const runMeasuredChild = (driver, side, { cwd = ROOT, timeoutMs = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd, env: { ...process.env, L3_SIDE: side }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  const out = JSON.parse(r.stdout);
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const medianOf = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// The real provenance for a routing-drive comparison: the actual HEAD commit and the sha256
// fingerprint of the driven source file's bytes.
export const provenanceOf = (file) => ({
  commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  candidate: createHash('sha256').update(fs.readFileSync(file), 'utf8').digest('hex'),
});

export const fileSha256 = (file) => createHash('sha256').update(fs.readFileSync(file), 'utf8').digest('hex');

export const tplConfig = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project/ukit/storage/config.json'), 'utf8'));

// ---------------------------------------------------------------------------
// Installed-consumer harness (b36 lane-4 shape): npm pack the worktree package ONCE per worker,
// install the real tarball globally into an isolated npm prefix with an isolated HOME. Everything
// a drive touches lives in the harness base dir (torn down by the caller's afterAll).
// ---------------------------------------------------------------------------
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b37-l3-inst-')));
  const packDir = path.join(base, 'pack');
  fs.mkdirSync(packDir);
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const prefix = path.join(base, 'prefix');
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  const inst = spawnSync('npm', ['i', '-g', tgz, '--prefix', prefix, '--no-audit', '--no-fund'], { encoding: 'utf8', timeout: 300_000, env: { ...process.env, HOME: home } });
  if (inst.status !== 0) throw new Error(`the isolated global install failed: ${inst.stderr || inst.stdout}`);
  const bin = path.join(prefix, 'bin', 'ukit');
  if (!fs.existsSync(bin)) throw new Error(`the installed ukit binary is missing: ${bin}`);
  return { base, packDir, tgz, prefix, home, bin };
};

export const ensureInstalled = () => {
  installPromise ??= Promise.resolve().then(() => { installCtx = buildInstall(); return installCtx; });
  return installPromise;
};

export const disposeInstalled = () => {
  if (installCtx?.base) fs.rmSync(installCtx.base, { recursive: true, force: true });
  installCtx = null;
  installPromise = null;
};

// A disposable git project root under the installed harness base (a real consumer project).
export const makeProject = (base, name) => {
  const root = path.join(base, name);
  fs.mkdirSync(root, { recursive: true });
  const git = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@example.invalid']);
  git(['config', 'user.name', 'T']);
  fs.writeFileSync(path.join(root, 'README.md'), `# ${name} fixture\n`);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { root, git };
};

// Drive the REAL installed ukit CLI: cwd is the disposable project, HOME is the isolated harness
// home — nothing outside the harness base is touched.
export const runInstalled = (ctx, projectRoot, args, { timeout = 120_000, env = {} } = {}) =>
  spawnSync(ctx.bin, args, { cwd: projectRoot, encoding: 'utf8', timeout, env: { ...process.env, HOME: ctx.home, ...env } });

// The recorded per-drive contract (family 446): all five fields present and real.
export const driveRecord = ({ drive, environment, invocation, expected, observed, terminal }) => {
  const rec = { drive, environment, invocation, expected, observed, terminal };
  for (const k of ['drive', 'environment', 'invocation', 'expected', 'observed', 'terminal']) {
    if (rec[k] === undefined || rec[k] === null || String(typeof rec[k] === 'object' ? JSON.stringify(rec[k]) : rec[k]).trim() === '') {
      throw new Error(`drive record (${drive}): recorded field '${k}' is missing or empty — the 446 five-field contract is not met`);
    }
  }
  if (!environment.platform || !environment.node || !environment.cwd) {
    throw new Error(`drive record (${drive}): environment must carry the real platform/node/cwd`);
  }
  if (!Number.isInteger(terminal.exitCode)) {
    throw new Error(`drive record (${drive}): terminal must carry the real native exit code`);
  }
  return rec;
};

export const envOf = (cwd) => ({ platform: process.platform, node: process.version, cwd });
