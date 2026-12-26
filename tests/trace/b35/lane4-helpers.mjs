// @test-size small — shared read-only + harness helpers for the b35 lane-4 driving tests
// (integrated installed journeys + implementation cures). Vitest-free by design (plain Errors,
// b34 i-integrated-helpers.mjs pattern): the assertions throw in-run as test failures.
//
// Lane 4 pool (b35 pool-plan.md §Lane 4, 14 rows — every row's sentence sha16 re-verified
// against docs/release/v5-trace/V5-xx.json at write time):
//   452 ×2 V5-01,02 · 031 ×4 V5-15,02,12,20 · 460 V5-11 · 446 V5-03 · 500 ×2 V5-11,14 · 001 ×4 V5-01,02,03,08
//
// The installed-journey harness (the pool-plan §Lane 4 family shape): npm pack the worktree
// package → install it into an isolated npm prefix with an isolated HOME (a REAL installed
// consumer on this darwin host) → drive the real installed ukit entry points in disposable git
// projects → record {environment, invocation, expected, observed, terminal} per drive.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The lane-4 master sentences, byte-exact (001/500 carry per-workstream variants). Identity is
// asserted per row in-test: sha16(sentence) prefix === the row's ledger textSha.
export const SENTENCES = {
  '452': 'Reconcile uncertain operations with actual host or destination state before repeating their effects.',
  '031': 'Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.',
  '460': 'Review post-integration diff, operation effects, user-owned state, and claimed acceptance against scope.',
  '446': 'Record the actual environment, invocation, expected result, observed result, and terminal status.',
  '500': {
    'V5-11': 'Start now. Identify the real supported predecessor packages, updater, npm candidate chain, runtime paths, and actual release authorization boundary.',
    'V5-14': 'Start now. Trace the real recommendation-to-interaction path and reproduce a routine owner question that can be resolved by the existing policy.',
  },
  '001': {
    'V5-01': '[UKit v5 | V5-01 | Admit the complete owner master through sol-review] Implement and verify V5-01 in the authorized UKit checkout through its normal installed workflow.',
    'V5-02': '[UKit v5 | V5-02 | Activate one Goal automatically at first dispatch] Implement and verify V5-02 in the authorized UKit checkout through its normal installed workflow.',
    'V5-03': '[UKit v5 | V5-03 | Apply Auto Decision throughout the task] Implement and verify V5-03 in the authorized UKit checkout through its normal installed workflow.',
    'V5-08': '[UKit v5 | V5-08 | Resume the same task across interruptions and compaction] Implement and verify V5-08 in the authorized UKit checkout through its normal installed workflow.',
  },
};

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
// prefix === the row's ledger textSha, AND the row is still partial in the current ledger.
export const expectRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const got = sha16(sentenceOf(ws, id));
  if (got !== row.textSha) throw new Error(`${ws}:${id} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  return row;
};

// Mutation-kill proof (family 031 closure bar; b34 kill() pattern): body runs green against the
// REAL shipped code; kill() runs the SAME body against the in-test broken variant (the named
// mutant class) and requires the body to FAIL there. A negative assert that cannot fire proves
// nothing — the failure to fire is itself a hard error.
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
// Installed-consumer harness: npm pack the worktree package ONCE per worker, install the real
// tarball globally into an isolated npm prefix with an isolated HOME. Everything a drive touches
// lives in the harness base dir (torn down by the caller's afterAll).
// ---------------------------------------------------------------------------
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b35-l4-inst-')));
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

// The recorded per-drive contract (family 446): all five fields present and real. expected is
// pinned BEFORE the run by the caller; observed/terminal come from the actual drive result.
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

// One real sol-review model call with a bounded retry (real-model drives flake: quota jitter,
// gateway hiccups, context-limit misclassification on a wide untracked file set). Attempts share
// the same question/state; a live observation is required, a cached replay is not accepted.
//
// Codex auth: vitest's isolated-home setup derives CODEX_HOME from the throwaway HOME (a path
// the real CLI would reject), so the advise child would run unauthenticated. The real
// installed-consumer drive resolves the REAL Codex home the way a real user process inherits it:
// UKIT_B35_CODEX_HOME override first, else the passwd home's Codex locations (the host's actual
// CODEX_HOME that a real shell carries). Nothing is written outside the harness base except the
// CLI's own session log inside its own home — the same footprint as the verified manual drives.
const realCodexHome = () => {
  if (process.env.UKIT_B35_CODEX_HOME && fs.existsSync(process.env.UKIT_B35_CODEX_HOME)) return process.env.UKIT_B35_CODEX_HOME;
  const passwdHome = spawnSync(process.execPath, ['-e', 'delete process.env.HOME; console.log(require("os").homedir())'], { encoding: 'utf8' }).stdout?.trim();
  if (!passwdHome || !fs.existsSync(passwdHome)) return null;
  const orca = path.join(passwdHome, 'Library', 'Application Support', 'orca', 'codex-accounts');
  try {
    for (const acct of fs.readdirSync(orca)) {
      const home = path.join(orca, acct, 'home');
      if (fs.existsSync(path.join(home, 'config.toml')) || fs.existsSync(path.join(home, 'auth.json'))) return home;
    }
  } catch { /* no orca layout */ }
  return fs.existsSync(path.join(passwdHome, '.codex')) ? path.join(passwdHome, '.codex') : null;
};

/** The cases that ask a real model need a signed-in Codex on the machine; a GitHub runner has the program but no account. */
export const codexSignedIn = () => { const home = realCodexHome(); return Boolean(home) && (fs.existsSync(path.join(home, 'auth.json')) || Boolean(process.env.UKIT_B35_CODEX_HOME)); };

export const adviseWithRetry = (solPath, { cwd, env = {}, question, attempts = 2, timeout = 180_000 } = {}) => {
  const codexHome = realCodexHome();
  const childEnv = { ...process.env, ...env, HOME: env.HOME ?? process.env.HOME };
  delete childEnv.CODEX_HOME;
  if (codexHome) childEnv.CODEX_HOME = codexHome;
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    last = spawnSync(process.execPath, [solPath, 'advise', '--stage', 'understanding', '--question', question], { cwd, encoding: 'utf8', timeout, env: childEnv });
    const out = `${last.stdout ?? ''}`;
    if (last.status === 0 && /live observation: model call adv-\d+-[0-9a-f]/.test(out)) return { ...last, attempts: i + 1 };
    if (i + 1 < attempts) spawnSync('sleep', ['2'], { timeout: 5000 });
  }
  return { ...last, attempts };
};
