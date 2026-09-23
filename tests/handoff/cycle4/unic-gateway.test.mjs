#!/usr/bin/env node
/**
 * unic-gateway.test.mjs
 * TDD tests for TASK-007: unic-gateway.mjs's `unicMode` must reflect only what changes Claude
 * Code's OWN outbound endpoint — `process.env.ANTHROPIC_BASE_URL`, and the `env.ANTHROPIC_BASE_URL`
 * key inside project/home `.claude/settings.json`. Other tools' configs (Codex `config.toml`,
 * Kilo `secrets.json`, `OPENAI_BASE_URL`) describe a DIFFERENT tool's endpoint entirely and must
 * NEVER decide this session's `unicMode`.
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints "unic-gateway OK" on success.
 *
 * File-based cases spawn the CLI with UKIT_TEST_HOME / UKIT_TEST_ROOT overrides pointing at
 * fs.mkdtempSync fixture directories so nothing here ever depends on (or touches) the developer's
 * real dotfiles. Env-based cases spawn the CLI with a modified `env`. The regression case for "real
 * machine state" is the sole exception: it intentionally runs with no overrides at all, against the
 * developer's real dotfiles, because it is the whole point of TASK-007 (Codex/Kilo pointed at the
 * UNIC gateway on this machine must NOT flip unicMode true for a plain Claude Code session).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const cliPath = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
const templateCliPath = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index', 'unic-gateway.mjs');

// --- fixture helpers -------------------------------------------------------

const tmpDirs = [];
function makeTmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function writeText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text);
}

/**
 * Run the CLI with an optional env overlay. Always strips ANTHROPIC_BASE_URL / OPENAI_BASE_URL
 * from the base environment first (unless the overlay re-adds them) so fixture-only tests never
 * pick up a stray value from the outer shell.
 */
function runCli({ env = {}, args = ['--json'], stripDefaultEnv = true } = {}) {
  const baseEnv = { ...process.env };
  if (stripDefaultEnv) {
    delete baseEnv.ANTHROPIC_BASE_URL;
    delete baseEnv.OPENAI_BASE_URL;
    delete baseEnv.UKIT_TEST_HOME;
    delete baseEnv.UKIT_TEST_ROOT;
  }
  const fullEnv = { ...baseEnv, ...env };
  const stdout = execFileSync('node', [cliPath, ...args], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    env: fullEnv,
    timeout: 15000,
  });
  return stdout;
}

function parseJsonOutput(stdout) {
  return JSON.parse(stdout);
}

// Empty fixture "nothing configured" home/root (no dotfiles at all).
function emptyFixtureHome() {
  return makeTmpDir('unic-gateway-empty-home-');
}
function emptyFixtureRoot() {
  return makeTmpDir('unic-gateway-empty-root-');
}

let passCount = 0;
function check(name, fn) {
  fn();
  passCount += 1;
  process.stderr.write(`PASS: ${name}\n`);
}

// --- Test 1 (case 1, happy): nothing configured -> clean false --------------
check('nothing configured -> clean false, no throw, exit 0, advisory explains', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.deepEqual(result.sources, [], 'sources must be empty');
  assert.ok(typeof result.advisory === 'string' && result.advisory.length > 0, 'advisory must explain');
});

// --- Test 2 (case 2, happy/Case 2): ANTHROPIC_BASE_URL triggers unicMode ----
check('ANTHROPIC_BASE_URL triggers unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.equal(result.source, 'env', "source must be 'env'");
  assert.ok(result.sources.includes('env'), "sources must include 'env'");
});

// --- Test 3 (case 3, happy/Case 2): home claude settings triggers unicMode --
check('home claude settings env.ANTHROPIC_BASE_URL triggers unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.claude', 'settings.json'), {
    env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
  });
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.ok(result.sources.includes('claude-settings'), "sources must include 'claude-settings'");
});

// --- Test 4 (case 4, happy/Case 2): project claude settings triggers unicMode
check('project claude settings env.ANTHROPIC_BASE_URL triggers unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(root, '.claude', 'settings.json'), {
    env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
  });
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.ok(result.sources.includes('claude-settings'), "sources must include 'claude-settings'");
});

// --- Test 5: multiple hits recorded; source is first by probe order --------
check('multiple hits are all recorded; source is first by probe order', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.claude', 'settings.json'), {
    env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
  });
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.ok(result.sources.length >= 2, 'sources must have at least 2 entries');
  assert.equal(result.source, 'env', 'source must be the first hit by probe order (env before claude-settings)');
  assert.ok(result.sources.includes('claude-settings'));
});

// --- Test 6: visionModel is unic-vision when unicMode -----------------------
check('visionModel is unic-vision when unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true);
  assert.equal(result.visionModel, 'unic-vision');
});

// --- Test 7 (case 5, regression): Codex/Kilo config must not count -----------
check('codex/kilo endpoints do not flip Claude Code unicMode (hermetic rewrite of former real-machine test)', () => {
  // The original "real machine state" version of this test hardcoded an assumption about the
  // developer's own box (Claude not routed through UNIC) — it broke the moment the dev machine
  // legitimately started routing through unicjsc.com. Hermetic rewrite: empty home + project
  // root, but seed Codex config.toml and Kilo secrets.json with UNIC endpoints. Those describe
  // OTHER tools' endpoints, not Claude Code's, so unicMode must stay false.
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'base_url = "https://api.unicjsc.com/v1"\n');
  fs.mkdirSync(path.join(home, '.kilocode'), { recursive: true });
  fs.writeFileSync(path.join(home, '.kilocode', 'secrets.json'), JSON.stringify({ openai: 'https://unicjsc.com/x' }));
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false: Codex/Kilo config must not count');
  assert.deepEqual(result.sources, [], 'sources must be empty (codex/kilo are no longer probes)');
});

// --- Test 8 (case 6, regression): OPENAI_BASE_URL alone -> false ------------
check('OPENAI_BASE_URL alone -> false (regression, was a false-positive hit)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({
    env: {
      OPENAI_BASE_URL: 'https://openai.unicjsc.com/v1',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.deepEqual(result.sources, [], 'sources must be empty');
});

// --- Test 9 (case 7, regression): codex config.toml alone -> false ---------
check('codex config.toml base_url alone -> false (regression, was a false-positive hit)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(home, '.codex', 'config.toml'),
    'model = "unic-glm-5.1"\n\n[model_providers.unic]\nbase_url = "https://openai.unicjsc.com/v1"\nname = "unic"\n',
  );
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.ok(!result.sources.includes('codex'), "sources must NOT include 'codex'");
});

// --- Test 10 (case 8, regression): kilo secrets alone -> false --------------
check('kilo secrets alone -> false (regression, was a false-positive hit)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.kilocode', 'secrets.json'), {
    provider: 'unic',
    baseUrl: 'https://openai.unicjsc.com/v1',
  });
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.ok(!result.sources.includes('kilo'), "sources must NOT include 'kilo'");
});

// --- Test 11 (case 9, edge): settings.json env.OPENAI_BASE_URL is not a hit -
check('settings.json env.OPENAI_BASE_URL is NOT a hit (key-scoped probe)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.claude', 'settings.json'), {
    env: { OPENAI_BASE_URL: 'https://openai.unicjsc.com/v1' },
  });
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.ok(!result.sources.includes('claude-settings'), "sources must NOT include 'claude-settings'");
});

// --- Test 12 (case 10, edge): malformed settings.json + missing files -------
check('malformed settings.json + missing files -> no throw, exit 0, unicMode false', () => {
  const home = emptyFixtureHome();
  const root = path.join(os.tmpdir(), `unic-gateway-does-not-exist-root-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  writeText(path.join(home, '.claude', 'settings.json'), '{ not json');
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'malformed settings.json + missing root must not count as a hit');
});

// --- Test 13 (case 11, edge): kilo secrets never read and never surface -----
check('kilo secrets never read and never surface (decoy sk-DECOY123)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(home, '.kilocode', 'secrets.json'),
    JSON.stringify({
      provider: 'unic',
      apiKey: 'sk-DECOY123',
      baseUrl: 'https://openai.unicjsc.com/v1',
    }),
  );
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false: kilo secrets are never read at all now');
  assert.ok(!result.sources.includes('kilo'), "sources must NOT include 'kilo'");
  assert.ok(!stdout.includes('sk-DECOY123'), 'raw stdout must never contain the decoy secret value');
  assert.ok(!/sk-/i.test(stdout), 'raw stdout must never contain any sk- prefixed value');
  assert.ok(!/api[_-]?key/i.test(stdout), 'raw stdout must never contain apiKey/api_key');
  assert.ok(!stdout.toLowerCase().includes('kilo'), 'the "kilo" label must not appear at all: the probe is gone');
});

// --- Test 14: missing files everywhere ---------------------------------------
check('missing files everywhere -> no throw, unicMode false, exit 0', () => {
  const home = path.join(os.tmpdir(), `unic-gateway-does-not-exist-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const root = path.join(os.tmpdir(), `unic-gateway-does-not-exist-root-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false);
});

// --- Test 15: never exits non-zero -------------------------------------------
check('never exits non-zero, including malformed inputs', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(path.join(home, '.codex', 'config.toml'), ' ￿not valid { toml [[[');
  writeText(path.join(home, '.claude', 'settings.json'), '{ this is not json ');
  writeText(path.join(home, '.codex', 'model-catalog.json'), '[ not json');
  let exitCode = null;
  try {
    execFileSync('node', [cliPath, '--json'], {
      cwd: worktreeRoot,
      encoding: 'utf8',
      env: { ...process.env, UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root, ANTHROPIC_BASE_URL: '', OPENAI_BASE_URL: '' },
      timeout: 15000,
    });
    exitCode = 0;
  } catch (err) {
    exitCode = err.status;
  }
  assert.equal(exitCode, 0, `expected exit 0, got ${exitCode}`);
});

// --- Test 16 (2026-09-11 contract flip): catalog silence never denies --------
// The Codex model catalog is a DIFFERENT tool's config. Live evidence 2026-09-11: the alias
// dispatches and reads images fine through the real gateway on a machine whose catalog omits
// it (STATUS: OK / MODEL: unic-vision). Listing the alias is positive confirmation; omitting
// it is silence about ANOTHER tool's lane and must never deny it.
check('unic-vision absent from Codex catalog -> aliasAvailable stays true + informational advisory, no throw', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.codex', 'model-catalog.json'), {
    models: [{ slug: 'unic-gpt-smart' }, { slug: 'unic-glm-5.1' }],
  });
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.aliasAvailable, true, 'catalog silence is not denial: aliasAvailable must stay true');
  assert.equal(result.catalogListed, false, 'catalogListed must record that the catalog omitted the alias');
  assert.ok(typeof result.advisory === 'string' && result.advisory.length > 0, 'informational advisory must be present');
  assert.match(result.advisory, /unic-vision/, 'advisory must mention the unverified alias');
});

// --- Test 16b (2026-09-11 contract flip): catalog file missing entirely ------
// A machine that never used Codex CLI has no ~/.codex/model-catalog.json. The old degrade to
// aliasAvailable: false made the vision lane dead BY DEFAULT for every fresh user. Missing
// catalog = unknown = lane honored, with an advisory saying availability is unverified locally.
check('Codex model catalog missing entirely -> aliasAvailable stays true + unverified advisory, no throw', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.aliasAvailable, true, 'missing catalog must not deny the lane');
  assert.equal(result.catalogListed, null, 'catalogListed must be null when no catalog exists');
  assert.ok(typeof result.advisory === 'string' && result.advisory.length > 0, 'unverified-availability advisory must be present');
});

// --- Test 17 (case 13, edge): aliasAvailable still reported ------------------
check('unic-vision present in catalog -> aliasAvailable true, catalogListed true (positive confirmation)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.codex', 'model-catalog.json'), {
    models: [{ slug: 'unic-vision' }, { slug: 'unic-gpt-smart' }],
  });
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.aliasAvailable, true, 'aliasAvailable must be true');
  assert.equal(result.catalogListed, true, 'catalogListed must be true when the catalog lists the alias');
  assert.ok(!result.advisory || !/not listed|not found/i.test(result.advisory), 'no catalog-silence advisory when the alias is listed');
});

// --- Test 18 (case 12, happy): mirror parity ---------------------------------
check('mirror parity: the two copies are byte-identical', () => {
  const a = fs.readFileSync(cliPath);
  const b = fs.readFileSync(templateCliPath);
  assert.ok(a.equals(b), 'template_project/.claude/ukit/index/unic-gateway.mjs must be byte-identical to .claude/ukit/index/unic-gateway.mjs');
});

// ============================================================================
// TASK-004: omp-aware probe cases (cases 6-9, 13 of TASK-004.md's Test Cases table).
// Every pre-existing case above must keep passing unchanged (regression contract).
// ============================================================================

let skipCount = 0;
function skip(name, reason) {
  skipCount += 1;
  process.stderr.write(`SKIP: ${name} (${reason})\n`);
}

// --- Test 19 (TASK-004 case 6, edge): an omp session on unicjsc flips unicMode -
// TASK-004 was written before omp could be installed anywhere, so case 6 asserted a guessed
// variable, OMP_BASE_URL -> source 'omp-env'. omp v17.4.2 was inspected directly on 2026-08-22
// and the guess was wrong twice over: OMP_BASE_URL does not exist in omp at all, and omp's
// anthropic provider reads ANTHROPIC_BASE_URL -- the same variable probe 1 already covered. The
// probe and its 'omp-env' source were removed rather than left returning a permanent false.
// The case survives as the property it was really testing (an omp session pointed at the
// gateway is detected), now asserted on the variable omp actually reads, plus the negative that
// the retired one is inert.
check('an omp session pointed at unicjsc flips unicMode via ANTHROPIC_BASE_URL (TASK-004 case 6)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.equal(result.source, 'env', "source must be 'env'");
  assert.ok(result.sources.includes('env'), "sources must include 'env'");
  assert.equal(result.visionModel, 'unic-vision');

  // The retired variable must not quietly come back as a second way in.
  const stdoutRetired = runCli({
    env: {
      OMP_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: emptyFixtureHome(),
      UKIT_TEST_ROOT: emptyFixtureRoot(),
    },
  });
  const retired = parseJsonOutput(stdoutRetired);
  assert.equal(retired.unicMode, false, 'OMP_BASE_URL is not a variable omp reads; it must not flip unicMode');
  assert.deepEqual(retired.sources, [], 'sources must be empty for the retired variable');
});

// --- Test 20 (TASK-004 case 7, regression): other tools never flip unicMode ---
check('other tools still never flip unicMode: Codex+Kilo+OPENAI_BASE_URL on unicjsc, no omp/Claude signal (TASK-004 case 7)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(home, '.codex', 'config.toml'),
    'model = "unic-glm-5.1"\n\n[model_providers.unic]\nbase_url = "https://openai.unicjsc.com/v1"\nname = "unic"\n',
  );
  writeJson(path.join(home, '.kilocode', 'secrets.json'), {
    provider: 'unic',
    baseUrl: 'https://openai.unicjsc.com/v1',
  });
  const stdout = runCli({
    env: {
      OPENAI_BASE_URL: 'https://openai.unicjsc.com/v1',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false: no omp/Claude signal present');
  assert.deepEqual(result.sources, [], 'sources must be empty');
});

// --- Test 21 (TASK-004 case 8, happy): mirror parity holds after omp probes ---
check('unic-gateway mirror parity holds after omp probes are added (TASK-004 case 8)', () => {
  const a = fs.readFileSync(cliPath);
  const b = fs.readFileSync(templateCliPath);
  assert.ok(a.equals(b), 'the two copies must stay byte-identical after the omp-probe edit');
});

// --- Test 22 (TASK-004 case 9, edge): malformed .omp/config.yml never throws --
// Originally a fail-safe for the `.omp/config.yml` baseUrl probe. That probe is gone too --
// verified 2026-08-22, omp's settings schema has no baseUrl key at any level and
// `omp config get baseUrl` answers "Unknown setting" -- so the case now asserts the stronger
// property that replaced it: an `.omp/config.yml` of any shape, valid or not, is not evidence
// about this session's endpoint and never flips unicMode.
check('malformed .omp/config.yml never throws, unicMode stays false (TASK-004 case 9)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(root, '.omp', 'config.yml'),
    'baseUrl: [unterminated\n  nested:\n\t- broken tab indent\n:::not yaml at all:::\n',
  );
  let exitCode = null;
  let stdout = '';
  try {
    stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
    exitCode = 0;
  } catch (err) {
    exitCode = err.status;
    stdout = (err.stdout ?? '').toString();
  }
  assert.equal(exitCode, 0, `expected exit 0, got ${exitCode}`);
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'malformed .omp/config.yml must not count as a hit');
});

// --- Test 23 (TASK-004 case 13a, edge): inconclusive omp detection keeps the --
// --- binary default false (the fail-safe is static config, not this boolean) --
check('fail-safe direction under ambiguity (a): no omp signal -> unicMode false, sources empty, binary default unchanged (TASK-004 case 13a)', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'the binary default must stay false when no signal is found at all');
  assert.deepEqual(result.sources, [], 'sources must be empty');
});

// --- Test 23b (TASK-004 case 13b, edge): static config.yml resolves @vision --
// TASK-003 writes template_project/.omp/config.yml in the SAME wave as this task; this task does not
// declare a dependency on TASK-003's completion order (plan review Round 2), so skip with a
// message rather than hard-failing when the file is not there yet -- same shape as TASK-005 case 6.
//
// The key spelling was corrected on 2026-08-22. This case was authored against a file that did
// not exist yet, so it only ever took the skip branch and its regex went unexercised: it looked
// for a literal `@vision:` key. `@vision` is the AGENT-side reference (the `model:` frontmatter
// in .omp/agents/*.md); the config side that resolves it spells the key plainly, under
// `modelRoles`. Once TASK-003's file landed, the case started running and failed on its own
// typo. The property being checked is unchanged -- whatever @vision resolves through must be the
// literal unic-vision, never a vendor name.
{
  const ompConfigPath = path.join(worktreeRoot, 'template_project', '.omp', 'config.yml');
  const CASE_13B_NAME = 'fail-safe direction under ambiguity (b): @vision resolves to the literal unic-vision in template_project/.omp/config.yml (TASK-004 case 13b)';
  if (fs.existsSync(ompConfigPath)) {
    check(CASE_13B_NAME, () => {
      const raw = fs.readFileSync(ompConfigPath, 'utf8');
      const match = raw.match(/^\s+["']?@?vision["']?\s*:\s*["']?([^"'\r\n#]+?)["']?\s*(?:#.*)?$/m);
      assert.ok(match, 'a vision key must exist in template_project/.omp/config.yml modelRoles');
      assert.equal(match[1].trim(), 'unic-vision', '@vision must resolve to the literal unic-vision, never a vendor name');
    });
  } else {
    skip(CASE_13B_NAME, 'template_project/.omp/config.yml absent -- TASK-003 has not written it in this worktree yet');
  }
}

// --- cleanup -------------------------------------------------------------------
for (const dir of tmpDirs) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort cleanup */
  }
}

const TOTAL_DEFINED_CHECKS = 25; // 18 pre-existing (+16b from the 2026-09-11 flip) + 6 TASK-004 (case 13b may skip)
assert.equal(
  passCount + skipCount,
  TOTAL_DEFINED_CHECKS,
  `expected ${TOTAL_DEFINED_CHECKS} defined checks (pass+skip), got pass=${passCount} skip=${skipCount}`,
);
console.log('unic-gateway OK');
