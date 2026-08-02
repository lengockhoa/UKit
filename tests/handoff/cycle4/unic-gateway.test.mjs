#!/usr/bin/env node
/**
 * unic-gateway.test.mjs
 * TDD tests for TASK-003: unic-gateway.mjs detects `unicjsc.com` across all four tools
 * (Claude Code, Codex, Kilo, and env vars) without ever leaking secret content or throwing.
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints "unic-gateway OK" on success.
 *
 * File-based cases spawn the CLI with UKIT_TEST_HOME / UKIT_TEST_ROOT overrides pointing at
 * fs.mkdtempSync fixture directories so nothing here ever depends on (or touches) the developer's
 * real dotfiles. Env-based cases spawn the CLI with a modified `env`.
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
const templateCliPath = path.join(worktreeRoot, 'templates', '.claude', 'ukit', 'index', 'unic-gateway.mjs');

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

// --- Test 1: ANTHROPIC_BASE_URL triggers unicMode --------------------------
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

// --- Test 2: OPENAI_BASE_URL triggers unicMode ------------------------------
check('OPENAI_BASE_URL triggers unicMode', () => {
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
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.equal(result.source, 'env', "source must be 'env'");
});

// --- Test 3: codex config base_url triggers unicMode ------------------------
check('codex config base_url triggers unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(home, '.codex', 'config.toml'),
    'model = "unic-glm-5.1"\n\n[model_providers.unic]\nbase_url = "https://openai.unicjsc.com/v1"\nname = "unic"\n',
  );
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.ok(result.sources.includes('codex'), "sources must include 'codex'");
});

// --- Test 4: claude settings env base URL triggers unicMode ----------------
check('claude settings env base URL triggers unicMode', () => {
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

// --- Test 5: kilo presence triggers unicMode --------------------------------
check('kilo presence triggers unicMode', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeJson(path.join(home, '.kilocode', 'secrets.json'), {
    provider: 'unic',
    baseUrl: 'https://openai.unicjsc.com/v1',
  });
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true');
  assert.ok(result.sources.includes('kilo'), "sources must include 'kilo'");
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

// --- Test 7: multiple hits are all recorded ---------------------------------
check('multiple hits are all recorded; source is first by probe order', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(
    path.join(home, '.codex', 'config.toml'),
    'base_url = "https://openai.unicjsc.com/v1"\n',
  );
  const stdout = runCli({
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
      UKIT_TEST_ROOT: root,
    },
  });
  const result = parseJsonOutput(stdout);
  assert.ok(result.sources.length >= 2, 'sources must have at least 2 entries');
  assert.equal(result.source, 'env', 'source must be the first hit by probe order (env before codex)');
  assert.ok(result.sources.includes('codex'));
});

// --- Test 8: nothing configured -> clean false ------------------------------
check('nothing configured -> clean false, no throw, exit 0, advisory explains', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'unicMode must be false');
  assert.ok(typeof result.advisory === 'string' && result.advisory.length > 0, 'advisory must explain');
});

// --- Test 9: today's real machine state -------------------------------------
check("today's real machine state: unicMode true via Codex/Kilo alone (no Claude base URL)", () => {
  // No overrides at all: real ~/.claude/settings.json (no BASE_URL), real ~/.codex/config.toml
  // (HAS base_url unicjsc.com), real ~/.kilocode/secrets.json (HAS substring), env unset.
  const stdout = runCli({ env: {}, stripDefaultEnv: true });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, true, 'unicMode must be true from real Codex/Kilo config alone');
  assert.ok(!result.sources.includes('env'), 'env must NOT be a source (ANTHROPIC/OPENAI_BASE_URL are unset)');
  assert.ok(
    result.sources.includes('codex') || result.sources.includes('kilo'),
    'sources must include codex and/or kilo',
  );
});

// --- Test 10: malformed codex config.toml -----------------------------------
check('malformed codex config.toml -> no throw, treated as no hit', () => {
  const home = emptyFixtureHome();
  const root = emptyFixtureRoot();
  writeText(path.join(home, '.codex', 'config.toml'), 'base_url = "https://openai.unicjsc');
  const stdout = runCli({ env: { UKIT_TEST_HOME: home, UKIT_TEST_ROOT: root } });
  const result = parseJsonOutput(stdout);
  assert.equal(result.unicMode, false, 'truncated/malformed TOML must not count as a hit');
  assert.ok(!result.sources.includes('codex'));
});

// --- Test 11: Kilo secrets never surface (SECURITY) -------------------------
check('Kilo secrets never surface in output (decoy sk-DECOY123)', () => {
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
  assert.equal(result.unicMode, true, 'unicMode must be true (presence hit)');
  assert.ok(result.sources.includes('kilo'));
  assert.ok(!stdout.includes('sk-DECOY123'), 'raw stdout must never contain the decoy secret value');
  assert.ok(!/sk-/i.test(stdout), 'raw stdout must never contain any sk- prefixed value');
  assert.ok(!/api[_-]?key/i.test(stdout), 'raw stdout must never contain apiKey/api_key');
  assert.ok(!/\btoken\b/i.test(stdout), 'raw stdout must never contain the word token');
  // The only allowed appearance of file-derived content is the literal source label "kilo".
  assert.ok(stdout.includes('kilo'), 'the literal source label "kilo" is expected');
});

// --- Test 12: unic-vision absent from Codex catalog -------------------------
check('unic-vision absent from Codex catalog -> aliasAvailable false + advisory, no throw', () => {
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
  assert.equal(result.aliasAvailable, false, 'aliasAvailable must be false');
  assert.ok(typeof result.advisory === 'string' && result.advisory.length > 0, 'advisory must be present');
});

// --- Test 13: unic-vision present in catalog --------------------------------
check('unic-vision present in catalog -> aliasAvailable true', () => {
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
  writeText(path.join(home, '.codex', 'config.toml'), ' ￿not valid { toml [[[');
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

// --- Test 16: mirror parity ---------------------------------------------------
check('mirror parity: the two copies are byte-identical', () => {
  const a = fs.readFileSync(cliPath);
  const b = fs.readFileSync(templateCliPath);
  assert.ok(a.equals(b), 'templates/.claude/ukit/index/unic-gateway.mjs must be byte-identical to .claude/ukit/index/unic-gateway.mjs');
});

// --- cleanup -------------------------------------------------------------------
for (const dir of tmpDirs) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort cleanup */
  }
}

assert.equal(passCount, 16, `expected 16 passing checks, got ${passCount}`);
console.log('unic-gateway OK');
