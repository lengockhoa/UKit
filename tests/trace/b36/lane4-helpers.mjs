// @test-size small
// Shared helpers for the batch-36 lane-4 driving tests (director routing + guidance catalog,
// V5-05 + V5-06). Shape mirrors tests/trace/b35/lane4-helpers.mjs (reused by pattern, not
// edited) and b35 lane3-helpers.mjs for the flip-safe gap ties. Vitest-free by design: the
// assertions throw plain Errors so they fail in-run as test failures.
//
// Lane 4 pool (b36 pool-plan.md §Lane 4 — 20 table rows; every row's sentence sha16 re-verified
// against docs/release/v5-trace/V5-05.json / V5-06.json at write time):
//   V5-05: 002 · 051 · 061 · 068 · 081 · 094 · 112 · 129 · 155 · 223
//   V5-06: 002 · 041 · 047 · 049 · 068 · 081 · 142 · 161 · 187 · 222
//
// The installed-consumer harness (rows V5-05:002 / V5-06:002 — the gaps name an
// "installed-consumer test of the stated behaviour" as the honest cure): npm pack this worktree
// package → install the real tarball globally into an isolated npm prefix with an isolated HOME
// (a REAL installed consumer on this darwin host) → drive the real installed ukit entry points
// in disposable git projects.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The lane-4 master sentences, byte-exact (002/068/081 carry per-workstream variants — same id,
// different sentence per ledger). Identity is asserted per row in-test: sha16(sentence) === the
// row's ledger textSha.
export const SENTENCES = {
  '002': {
    'V5-05': 'Your task is to keep Director on Claude Code with model null and route each assignment using live eligibility, preserved presets, and evidence-based effort.',
    'V5-06': 'Your task is to activate relevant managed and project guidance through normal callers with traceable decisions, verification, and preserved user customization.',
  },
  '041': '[Implement Catalog and source ownership] Establish the current implementation and expected effect of current managed templates, project guidance, and installed Skills.',
  '047': 'Keep catalog expansion tied to the approved v5 scope.',
  '049': 'Use the repository’s real schema and entry points for catalog and source ownership where their semantics are sufficient.',
  '051': 'Reassess the chosen change for director engine and default model if it expands affected callers, supported behavior, or owner authority.',
  '061': '[Implement Adapter role and provider semantics] Establish the current implementation and expected effect of Claude Code, OMP, and configured Codex integration.',
  '068': {
    'V5-05': 'Keep the owner of adapter role and provider semantics responsible for canonical state and permit other roles to contribute scoped evidence.',
    'V5-06': 'Keep the owner of deterministic activation responsible for canonical state and permit other roles to contribute scoped evidence.',
  },
  '081': {
    'V5-05': '[Implement Seven seeded presets] Establish the current implementation and expected effect of canonical seeded lane registry and managed ownership.',
    'V5-06': '[Implement Mandatory, conditional, and advisory rules] Establish the current implementation and expected effect of requirement evaluator and rule authority.',
  },
  '094': 'Use a credible measured comparison when selecting a new primitive for canonical seeded lane registry and managed ownership.',
  '112': 'Reassess the chosen change for default and custom lane migration if it expands affected callers, supported behavior, or owner authority.',
  '129': 'Keep the owner of validation and invalid settings responsible for canonical state and permit other roles to contribute scoped evidence.',
  '142': 'Compare duplicate rules by authority, triggers, behavior, and live callers.',
  '155': 'Use a credible measured comparison when selecting a new primitive for per-assignment workload characterization.',
  '161': '[Implement User customization and migration] Establish the current implementation and expected effect of owner-managed policy and ordinary ukit update.',
  '187': 'Use V5-16 and V5-18 actual boundaries without duplicating their engines.',
  '222': 'Measure observed rule use, execution effect, and repeated work for representative tasks.',
  '223': 'Compare route quality, wait time, reruns, and work completion under equivalent requirements.',
};

export const ROWS = [
  ['V5-05', '002'], ['V5-05', '051'], ['V5-05', '061'], ['V5-05', '068'],
  ['V5-05', '081'], ['V5-05', '094'], ['V5-05', '112'], ['V5-05', '129'],
  ['V5-05', '155'], ['V5-05', '223'],
  ['V5-06', '002'], ['V5-06', '041'], ['V5-06', '047'], ['V5-06', '049'],
  ['V5-06', '068'], ['V5-06', '081'], ['V5-06', '142'], ['V5-06', '161'],
  ['V5-06', '187'], ['V5-06', '222'],
];

export const sentenceOf = (ws, id) => {
  const s = SENTENCES[String(id)];
  const row = typeof s === 'string' ? s : s[ws];
  if (!row) throw new Error(`lane4 sentence missing for ${ws}:${id}`);
  return row;
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === String(id));
  if (!req) throw new Error(`ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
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

// Flip-safe gap tie (b35 lane-3 pattern), specialized for this lane's two gap shapes:
//  (a) the two re-triaged rows (V5-05:002 / V5-06:002) record the named cure in the gap —
//      'installed-consumer test of the stated behaviour' must still be there;
//  (b) every other row's gap quotes a fragment of the row's OWN master sentence — byte-tied to
//      the row identity, so a ledger gap that drifts off its sentence flips the test. (The
//      ledger strips the '[Implement …]' workstream prefix from some quotes, so the tie is
//      whitespace-normalized containment in the sentence, not a strict prefix.)
// Asserted only while the row is partial; once the auditor-gated apply flips the row, the tie is
// carried by the committed closure record.
const INSTALLED_CURE = 'installed-consumer test of the stated behaviour';
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
export const expectGapTie = (ws, id, label) => {
  const row = ledgerRow(ws, id);
  if (row.status !== 'partial') {
    if (row.status !== 'done') throw new Error(`${label} — row ${ws}:${id} is neither partial nor done (status: ${row.status})`);
    return; // flipped: the tie is carried by the closure record
  }
  const gap = String(row.gap ?? '');
  if (gap.includes(INSTALLED_CURE)) return;
  const quoted = /"([^"]{20,})"/.exec(gap)?.[1];
  if (!quoted) throw new Error(`${label}: ledger gap for ${ws}:${id} quotes no sentence fragment (got: ${gap.slice(0, 160)})`);
  if (!norm(sentenceOf(ws, id)).includes(norm(quoted))) {
    throw new Error(`${label}: the gap's quoted fragment is not part of the ${ws}:${id} master sentence (quoted: "${quoted.slice(0, 80)}")`);
  }
};

// Mutation-kill proof (b34/b35 kill() pattern): body runs green against the REAL shipped code;
// kill() runs the SAME body against the in-test broken variant (the named mutant class) and
// requires the body to FAIL there. A negative assert that cannot fire proves nothing — the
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
// Installed-consumer harness (b35 lane-4 shape): npm pack the worktree package ONCE per worker,
// install the real tarball globally into an isolated npm prefix with an isolated HOME. Everything
// a drive touches lives in the harness base dir (torn down by the caller's afterAll).
// ---------------------------------------------------------------------------
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l4-inst-')));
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

// ---------------------------------------------------------------------------
// Real router drives: the shipped route-task CLI spawned over a disposable fixture project with
// the managed catalog SKILL.md copies in place (the normal caller surface).
// ---------------------------------------------------------------------------
export const ROUTER_CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
export const CATALOG_SKILL_IDS = ['code-review', 'debugging-toolkit', 'discover-security', 'uiux'];

export const makeRouteFixture = (base, name = 'route-fixture') => {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, 'src', 'core'), { recursive: true });
  for (const id of CATALOG_SKILL_IDS) {
    fs.mkdirSync(path.join(root, '.claude', 'skills', id), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'template_project', '.claude', 'skills', id, 'SKILL.md'), path.join(root, '.claude', 'skills', id, 'SKILL.md'));
  }
  fs.writeFileSync(path.join(root, 'src', 'index.js'), 'export const main = () => 1;\n');
  fs.writeFileSync(path.join(root, 'src', 'core', 'fileOps.js'), 'export const op = (x) => x;\n');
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
// Measured-comparison plumbing (b35 lane-3 shape): one child process per sample side — a
// process-lifetime maxRSS cannot be split between two sides of one process. BOTH sides execute
// the identical driver text; the side is selected only by the L4_SIDE env var.
// ---------------------------------------------------------------------------
export const runMeasuredChild = (driver, side, { cwd = ROOT, timeoutMs = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd, env: { ...process.env, L4_SIDE: side }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024,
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
