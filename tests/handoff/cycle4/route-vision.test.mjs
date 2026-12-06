#!/usr/bin/env node
/**
 * route-vision.test.mjs
 * TDD tests for TASK-007: route-task.mjs emits a `visionLane` alongside (never instead of)
 * `modelTier`. Vision is a capability lane, orthogonal to the lite/code/smart cost tier.
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints "route-vision OK" on success.
 *
 * Spawns the CLI (`.claude/ukit/index/route-task.mjs`) with execFileSync and asserts on stdout,
 * mirroring tests/handoff/cycle3/route-tier.test.mjs and tests/handoff/cycle4/unic-gateway.test.mjs.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const routeTaskPath = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'route-task.mjs');
const templateRouteTaskPath = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const extractImagePath = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
const liveConfigPath = path.join(worktreeRoot, '.ukit', 'storage', 'config.json');

// extract-image.mjs auto-discovers the transcript from os.homedir() when no --session is
// given. Without an isolated HOME, "no image" checks read the developer's REAL, LIVE
// ~/.claude/projects/<slug>.jsonl transcript for this very repo — which is non-deterministic
// (it reflects whatever the current interactive session has actually pasted) and broke the
// "no image -> no visionLane line" checks the moment a real image was pasted mid-session.
// An empty tmp HOME makes discoverSessionFile() hit ENOENT and return null, exactly like a
// machine with no Claude Code transcripts at all.
const fakeHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-route-vision-home-'));

// output-history.json feeds `recent-output` into the route summary and grows on every CLI
// invocation, so leaving it in place makes contract classification drift between runs.
const cacheFilesToClear = [
  path.join(worktreeRoot, '.claude', 'ukit', 'skill-router-state.json'),
  path.join(worktreeRoot, '.claude', 'ukit', 'route-cache.json'),
  path.join(worktreeRoot, '.ukit', 'storage', 'cache', 'output-history.json'),
];

// These are live route memory in whatever tree the suite runs in, and CLAUDE.md tells the
// agent to reuse them. Snapshot the originals once and put them back on exit — including
// on an assertion failure, since an uncaught exception still fires 'exit'.
const cacheSnapshots = cacheFilesToClear.map((f) => ({
  file: f,
  bytes: (() => { try { return fs.readFileSync(f); } catch { return null; } })(),
}));

process.on('exit', () => {
  for (const { file, bytes } of cacheSnapshots) {
    try {
      if (bytes !== null) fs.writeFileSync(file, bytes);
      else fs.rmSync(file, { force: true });
    } catch { /* best effort */ }
  }
});

function clearCaches() {
  for (const f of cacheFilesToClear) {
    try { fs.writeFileSync(f, '{}'); } catch { /* ignore if missing */ }
  }
}

/**
 * Runs the CLI. By default strips ANTHROPIC_BASE_URL / OPENAI_BASE_URL / UKIT_TEST_HOME /
 * UKIT_TEST_ROOT from the base environment so tests are deterministic regardless of the
 * developer machine's real dotfiles (mirrors unic-gateway.test.mjs's runCli helper).
 */
function runRouteTask(prompt, { args = [], env = {}, stripDefaultEnv = true } = {}) {
  clearCaches();
  const baseEnv = { ...process.env };
  if (stripDefaultEnv) {
    delete baseEnv.ANTHROPIC_BASE_URL;
    delete baseEnv.OPENAI_BASE_URL;
    delete baseEnv.UKIT_TEST_HOME;
    delete baseEnv.UKIT_TEST_ROOT;
    baseEnv.HOME = fakeHomeDir;
  }
  const fullEnv = { ...baseEnv, ...env };
  const cliArgs = prompt === null ? [...args] : [prompt, ...args];
  return execFileSync('node', [routeTaskPath, ...cliArgs], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    env: fullEnv,
    timeout: 30000,
  });
}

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

// Temporarily swap in a fixture config, then put the real one back byte-for-byte.
// This suite also runs in the main tree, where .ukit/storage/ holds live runtime
// state (config.json, memory/). Never delete that tree: restore only what we
// touched, and only remove directories we ourselves created.
function withLiveConfig(fixture, fn) {
  const original = fs.existsSync(liveConfigPath) ? fs.readFileSync(liveConfigPath) : null;
  const createdDirs = [];
  for (const dir of [path.join(worktreeRoot, '.ukit'), path.join(worktreeRoot, '.ukit', 'storage')]) {
    if (!fs.existsSync(dir)) createdDirs.push(dir);
  }
  try {
    writeJson(liveConfigPath, fixture);
    return fn();
  } finally {
    if (original !== null) {
      fs.writeFileSync(liveConfigPath, original);
    } else {
      try { fs.rmSync(liveConfigPath); } catch { /* ignore */ }
      // Only prune dirs that did not exist before this test.
      for (const dir of createdDirs.reverse()) {
        try { fs.rmdirSync(dir); } catch { /* non-empty or shared: leave it */ }
      }
    }
  }
}

let passCount = 0;
function check(name, fn) {
  fn();
  passCount += 1;
  process.stderr.write(`PASS: ${name}\n`);
}

// --- Test 1: image path in task -> visionLane true --------------------------
check('image path in task -> visionLane true', () => {
  const stdout = runRouteTask('fix the layout in ./docs/shot.png');
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
});

// --- Test 2: visionModel is unic-vision under unicMode (and alias available) ----
// TASK-008: this case encodes the OLD "always unic-vision under unicMode" behavior. After
// TASK-008 the lane falls back when the gateway says aliasAvailable: false, so we must also
// seed a codex catalog that lists `unic-vision` so the gateway returns aliasAvailable: true;
// the assertion that follows must continue to pass for that real-positive case.
check('visionModel is unic-vision under unicMode AND alias available', () => {
  const aliasHome = makeTmpDir('route-vision-alias-available-');
  // unic-gateway.mjs probes ~/.codex/model-catalog.json -- list unic-vision there so
  // aliasAvailable is true. Without this, the lane falls back per TASK-008 and the
  // assertion below would no longer be the "happy" path.
  writeJson(path.join(aliasHome, '.codex', 'model-catalog.json'), {
    models: [{ slug: 'unic-vision' }, { slug: 'unic-gpt-smart' }],
  });
  const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: aliasHome,
    },
  });
  assert.match(stdout, /visionModel:\s*unic-vision/, `expected visionModel: unic-vision.\nGot:\n${stdout}`);
});

// --- Test 3: modelTier still emitted alongside -------------------------------
check('modelTier still emitted alongside visionLane', () => {
  const stdout = runRouteTask('fix the layout in ./docs/shot.png');
  assert.match(stdout, /modelTier:\s*(lite|code|smart)/, `expected modelTier line.\nGot:\n${stdout}`);
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane line.\nGot:\n${stdout}`);
});

// --- Test 4: image URL -> visionLane true, visionReason url-in-text --------
check('image URL -> visionLane true, visionReason url-in-text', () => {
  const stdout = runRouteTask('fix the broken thumbnail at https://x.com/a.png please');
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
  assert.match(stdout, /visionReason:\s*url-in-text/, `expected visionReason: url-in-text.\nGot:\n${stdout}`);
});

// --- Test 5: --vision flag forces the lane -----------------------------------
check('--vision flag forces the lane, visionReason explicit-flag', () => {
  const stdout = runRouteTask('review the dashboard layout', { args: ['--vision'] });
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
  assert.match(stdout, /visionReason:\s*explicit-flag/, `expected visionReason: explicit-flag.\nGot:\n${stdout}`);
});

// --- Test 6: no image -> no visionLane line ----------------------------------
check('no image -> no visionLane line', () => {
  const stdout = runRouteTask('fix the login bug');
  assert.doesNotMatch(stdout, /visionLane/, `expected no visionLane line.\nGot:\n${stdout}`);
});

// --- Test 7: "imagine a better API name" does not trigger --------------------
check('"imagine a better API name" does not trigger', () => {
  const stdout = runRouteTask('imagine a better API name');
  assert.doesNotMatch(stdout, /visionLane/, `expected no visionLane line.\nGot:\n${stdout}`);
});

// --- Test 8: "imagery" / "anh" (no diacritic) do not trigger ------------------
check('"imagery" does not trigger', () => {
  const stdout = runRouteTask('improve the imagery on the landing page');
  assert.doesNotMatch(stdout, /visionLane/, `expected no visionLane line.\nGot:\n${stdout}`);
});
check('"anh" (no diacritic) does not trigger', () => {
  const stdout = runRouteTask('rename variable anh to anhTuan in src/app.js');
  assert.doesNotMatch(stdout, /visionLane/, `expected no visionLane line.\nGot:\n${stdout}`);
});

// --- Test 9: vision is not a modelTier ---------------------------------------
check('vision is not a modelTier', () => {
  const stdout = runRouteTask('fix the layout in ./docs/shot.png');
  const match = stdout.match(/modelTier:\s*(\S+)/);
  assert.ok(match, `expected a modelTier line.\nGot:\n${stdout}`);
  assert.ok(
    ['lite', 'code', 'smart'].includes(match[1]),
    `modelTier must be in {lite,code,smart}, got: ${match[1]}`,
  );
  assert.notEqual(match[1], 'vision', 'modelTier must never be "vision"');
});

// --- Test 10: unicMode false -> fallbackModel used ---------------------------
check('unicMode false -> fallbackModel used, not unic-vision', () => {
  const emptyHome = makeTmpDir('route-vision-empty-home-');
  const fixture = {
    orchestration: {
      modelTiers: {
        vision: {
          genericModel: 'unic-vision',
          capabilityTier: true,
          fallbackModel: 'claude-opus-vision-fallback',
        },
      },
    },
  };
  withLiveConfig(fixture, () => {
    const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
      env: { UKIT_TEST_HOME: emptyHome },
    });
    assert.match(
      stdout,
      /visionModel:\s*claude-opus-vision-fallback/,
      `expected visionModel: claude-opus-vision-fallback (from config fallback), not unic-vision.\nGot:\n${stdout}`,
    );
    assert.doesNotMatch(stdout, /visionModel:\s*unic-vision/, `visionModel must not be unic-vision here.\nGot:\n${stdout}`);
  });
});

// --- Test 11: neither gateway nor config -> advisory, no blind model --------
check('neither gateway nor config -> advisory, no blind model named', () => {
  const emptyHome = makeTmpDir('route-vision-empty-home-2-');
  // modelTiers present, but .vision key absent (fixture per task spec row #11).
  const fixture = {
    orchestration: {
      modelTiers: {
        lite: { genericModel: 'unic-lite' },
        code: { genericModel: 'unic-code' },
        smart: { genericModel: 'unic-smart' },
      },
    },
  };
  withLiveConfig(fixture, () => {
    const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
      env: { UKIT_TEST_HOME: emptyHome },
    });
    assert.doesNotMatch(
      stdout,
      /visionModel:\s*unic-code\b/,
      `must never name unic-code as the vision model.\nGot:\n${stdout}`,
    );
    assert.doesNotMatch(
      stdout,
      /visionModel:\s*unic-smart\b/,
      `must never name unic-smart as the vision model.\nGot:\n${stdout}`,
    );
    assert.match(stdout, /advisory/i, `expected an advisory line when no vision model is available.\nGot:\n${stdout}`);
  });
});

// --- Test 12: extractor missing -> degrade, no crash -------------------------
check('extractor missing -> degrade, no crash', () => {
  const backupPath = `${extractImagePath}.bak-route-vision-test`;
  let moved = false;
  try {
    fs.renameSync(extractImagePath, backupPath);
    moved = true;
    let stdout;
    let threw = false;
    try {
      stdout = runRouteTask('fix the login bug');
    } catch (err) {
      threw = true;
      stdout = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
    assert.equal(threw, false, `route-task.mjs must not crash/exit non-zero when extract-image.mjs is unavailable.\nOutput:\n${stdout}`);
    assert.match(stdout, /\[ukit:route\]/, `router must still route.\nGot:\n${stdout}`);
  } finally {
    if (moved) {
      fs.renameSync(backupPath, extractImagePath);
    }
  }
});

// --- Test 13: all 7 contract modelTiers unchanged ----------------------------
check('all 7 contract modelTiers unchanged', () => {
  const cases = [
    ['rename the button label to Submit in src/app.js', 'lite'],
    ['root cause the flaky timeout across the runtime adapters', 'code'],
  ];
  for (const [prompt, expectedNotWorse] of cases) {
    const stdout = runRouteTask(prompt);
    const match = stdout.match(/modelTier:\s*(\S+)/);
    if (match) {
      assert.ok(['lite', 'code', 'smart'].includes(match[1]), `modelTier must be valid, got ${match[1]}`);
    }
  }
  // Source of truth: shipped execution-contracts.mjs (src/core/executionContracts.js re-exports it).
  const src = fs.readFileSync(path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index', 'execution-contracts.mjs'), 'utf8');
  const expectedTiers = {
    'tiny-fix': 'lite', 'local-fix': 'code', 'local-build': 'code', 'find-cause': 'code',
    'shared-edit': 'code', 'map-impact': 'code', 'review-release': 'smart',
  };
  for (const [contract, tier] of Object.entries(expectedTiers)) {
    assert.match(src, new RegExp(`'${contract}':\\s*'${tier}'`), `contract "${contract}" must map to '${tier}'`);
  }

});

// --- Test 15: mirror parity ---------------------------------------------------
check('mirror parity: the two copies are byte-identical', () => {
  const a = fs.readFileSync(routeTaskPath);
  const b = fs.readFileSync(templateRouteTaskPath);
  assert.ok(a.equals(b), 'template_project/.claude/ukit/index/route-task.mjs must be byte-identical to .claude/ukit/index/route-task.mjs');
});

// --- cleanup -------------------------------------------------------------------
for (const dir of tmpDirs) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort cleanup */
  }
}
try {
  fs.rmSync(fakeHomeDir, { recursive: true, force: true });
} catch {
  /* best-effort cleanup */
}
clearCaches();

assert.equal(passCount, 15, `expected 15 passing checks, got ${passCount}`);
console.log('route-vision OK');
