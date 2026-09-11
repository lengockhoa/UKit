#!/usr/bin/env node
/**
 * vision-lane-fallback.test.mjs
 * TDD tests for TASK-008: route-task.mjs's `resolveVisionModel` must honor the gateway's
 * `aliasAvailable` advisory. When the gateway reports `aliasAvailable: false`, the vision lane
 * must NOT force-dispatch to `unic-vision`; instead it must fall through to the configured
 * `orchestration.modelTiers.vision.fallbackModel` (or, when no fallback is configured, return
 * `visionModel: null` plus a visionAdvisory that explains the unavailability so callers skip
 * the lane and prefer native read). A missing `aliasAvailable` field keeps today's behavior.
 *
 * Also covers defect #5: installed `.claude/agents/ukit-vision-analyst.md` must be mode 0644
 * and content-byte-identical to the template (which is git-committed 100644).
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints "vision-lane-fallback OK"
 * on success. tests/handoff/** is excluded from vitest config.
 *
 * Spawns the CLI (`route-task.mjs`) with execFileSync and asserts on stdout, mirroring
 * tests/handoff/cycle4/route-vision.test.mjs.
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
const templateRouteTaskPath = path.join(worktreeRoot, 'templates', '.claude', 'ukit', 'index', 'route-task.mjs');
const liveConfigPath = path.join(worktreeRoot, '.ukit', 'storage', 'config.json');
const templateAgentPath = path.join(worktreeRoot, 'templates', '.claude', 'agents', 'ukit-vision-analyst.md');
const installedAgentPath = path.join(worktreeRoot, '.claude', 'agents', 'ukit-vision-analyst.md');

// extract-image.mjs auto-discovers the transcript from os.homedir() when no --session is given.
// Without an isolated HOME the "no image" cases read the developer's REAL ~/.claude/projects
// transcript, which is non-deterministic. An empty tmp HOME makes discoverSessionFile() return
// null, exactly like a machine with no Claude Code transcripts at all.
const fakeHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-fallback-home-'));

// output-history.json / skill-router-state.json / route-cache.json are live state that the
// router reads/writes; snapshot and restore so the suite is deterministic regardless of the
// developer's actual cache state.
const cacheFilesToClear = [
  path.join(worktreeRoot, '.claude', 'ukit', 'skill-router-state.json'),
  path.join(worktreeRoot, '.claude', 'ukit', 'route-cache.json'),
  path.join(worktreeRoot, '.ukit', 'storage', 'cache', 'output-history.json'),
];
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

// --- helpers ----------------------------------------------------------------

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

// Temporarily swap in a fixture config, then put the real one back byte-for-byte. Same shape
// as route-vision.test.mjs:writeJsonLiveConfig — restore only what we touched, never delete.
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
      for (const dir of createdDirs.reverse()) {
        try { fs.rmdirSync(dir); } catch { /* non-empty or shared: leave it */ }
      }
    }
  }
}

/**
 * Run the route-task CLI with a custom home (where unic-gateway.mjs probes ~/.codex/), env,
 * and prompt. Strips ANTHROPIC_BASE_URL / OPENAI_BASE_URL / UKIT_TEST_HOME / UKIT_TEST_ROOT
 * from the base environment unless an override is passed, mirroring unic-gateway.test.mjs.
 */
function runRouteTask(prompt, { env = {}, stripDefaultEnv = true } = {}) {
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
  return execFileSync('node', [routeTaskPath, prompt], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    env: fullEnv,
    timeout: 30000,
  });
}

// Mirror route-vision.test.mjs: prepare a home with a codex/model-catalog.json so the
// unic-gateway probe can read `aliasAvailable` from it.
function seedCodexCatalog(homeDir, catalog) {
  fs.mkdirSync(path.join(homeDir, '.codex'), { recursive: true });
  writeJson(path.join(homeDir, '.codex', 'model-catalog.json'), catalog);
}

// --- test runner ------------------------------------------------------------

let passCount = 0;
function check(name, fn) {
  fn();
  passCount += 1;
  process.stderr.write(`PASS: ${name}\n`);
}

// --- Case 1 (regression D-4): aliasAvailable=false -> fall through -----------
// RED today: resolveVisionModel returns 'unic-vision' unconditionally when unicMode is true,
// regardless of aliasAvailable. With this fix, when the gateway says the alias is NOT
// available, route-task.mjs must NOT force-dispatch to unic-vision; it must fall through to
// the configured fallback (or return an advisory).
check('aliasAvailable false -> non-unic-vision lane + advisory (gateway says alias unavailable)', () => {
  const home = makeTmpDir('vision-fallback-alias-unavailable-');
  // Empty codex catalog (no unic-vision) -> aliasAvailable: false from unic-gateway.mjs
  seedCodexCatalog(home, { models: [{ slug: 'unic-gpt-smart' }, { slug: 'unic-glm-5.1' }] });
  const fixture = {
    orchestration: {
      modelTiers: {
        vision: {
          fallbackModel: 'claude-opus-vision-fallback',
        },
      },
    },
  };
  withLiveConfig(fixture, () => {
    const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
      env: {
        ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
        UKIT_TEST_HOME: home,
      },
    });
    assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
    assert.doesNotMatch(
      stdout,
      /visionModel:\s*unic-vision\b/,
      `visionModel must NOT be unic-vision when gateway says alias is unavailable.\nGot:\n${stdout}`,
    );
    assert.match(
      stdout,
      /visionModel:\s*claude-opus-vision-fallback/,
      `expected visionModel: claude-opus-vision-fallback (config fallback) when alias unavailable.\nGot:\n${stdout}`,
    );
    // Routed output must state the vision lane is unavailable so callers know to skip the
    // lane and prefer native read instead of forcing a failing dispatch.
    assert.match(
      stdout,
      /visionAdvisory:[^\n]*(?:unavailable|alias|fallback)/i,
      `expected visionAdvisory explaining the vision lane is unavailable.\nGot:\n${stdout}`,
    );
  });
});

// --- Case 1b: aliasAvailable=false + NO fallback -> visionModel null ---------
// When neither the alias nor a fallback is available, the lane must NOT force-dispatch a
// blind model. It must return visionModel: null + a visionAdvisory.
check('aliasAvailable false + no fallback -> visionModel null + advisory (no blind dispatch)', () => {
  const home = makeTmpDir('vision-fallback-no-fallback-');
  seedCodexCatalog(home, { models: [{ slug: 'unic-gpt-smart' }] });
  // Config explicitly omits orchestration.modelTiers.vision.fallbackModel so the resolution
  // cannot pick anything to route to.
  const fixture = { orchestration: { modelTiers: { lite: { genericModel: 'unic-lite' } } } };
  withLiveConfig(fixture, () => {
    const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
      env: {
        ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
        UKIT_TEST_HOME: home,
      },
    });
    assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
    assert.doesNotMatch(
      stdout,
      /visionModel:\s*\S+/,
      `visionModel must NOT be set when no model can be resolved.\nGot:\n${stdout}`,
    );
    assert.match(
      stdout,
      /visionAdvisory:[^\n]+/,
      `expected visionAdvisory explaining the vision lane cannot be dispatched.\nGot:\n${stdout}`,
    );
  });
});

// --- Case 2 (happy): aliasAvailable=true -> unic-vision honored --------------
check('aliasAvailable true -> unic-vision honored (today\'s behavior preserved when alias is listed)', () => {
  const home = makeTmpDir('vision-fallback-alias-available-');
  seedCodexCatalog(home, { models: [{ slug: 'unic-vision' }, { slug: 'unic-gpt-smart' }] });
  const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
    env: {
      ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com',
      UKIT_TEST_HOME: home,
    },
  });
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true.\nGot:\n${stdout}`);
  assert.match(
    stdout,
    /visionModel:\s*unic-vision\b/,
    `expected visionModel: unic-vision when alias is available.\nGot:\n${stdout}`,
  );
});

// --- Case 3 (edge -- missing field): gateway.aliasAvailable absent ----------
// Today the gateway always emits the field, but the contract says "missing field keeps
// today's behavior" -- i.e. when `aliasAvailable` is `undefined`, the strict check
// `aliasAvailable === false` must NOT match, so the old unic-vision path applies. This
// is a source-level invariant: the new code must use strict equality, not truthiness.
check('source uses strict === false on aliasAvailable (so undefined keeps today\'s behavior)', () => {
  const source = fs.readFileSync(routeTaskPath, 'utf8');
  // Must compare with === false so undefined doesn't trip the new branch.
  assert.match(
    source,
    /aliasAvailable\s*===\s*false/,
    'resolveVisionModel must use strict === false on gateway.aliasAvailable so a missing field keeps today\'s unic-vision behavior',
  );
});

// --- Case 4 (edge -- non-unic mode): unicMode=false -> no unic-vision -------
// "non-unic mode has no vision lane routed, unchanged from today". Verify unicMode false
// never names unic-vision (the existing fallback path is unchanged).
check('unicMode false -> no unic-vision (unchanged behavior; uses fallback or advisory)', () => {
  const home = makeTmpDir('vision-fallback-non-unic-');
  // No ANTHROPIC_BASE_URL, no home settings -> unicMode: false.
  const fixture = {
    orchestration: {
      modelTiers: {
        vision: { fallbackModel: 'claude-opus-vision-fallback' },
      },
    },
  };
  withLiveConfig(fixture, () => {
    const stdout = runRouteTask('fix the layout in ./docs/shot.png', {
      env: { UKIT_TEST_HOME: home },
    });
    assert.doesNotMatch(
      stdout,
      /visionModel:\s*unic-vision\b/,
      `unic-vision must NOT be returned when unicMode is false.\nGot:\n${stdout}`,
    );
    assert.match(
      stdout,
      /visionModel:\s*claude-opus-vision-fallback/,
      `expected the configured fallback when unicMode is false.\nGot:\n${stdout}`,
    );
  });
});

// --- Case 5 (hygiene): installed vision agent file mode parity --------------
// "Installed `.claude/agents/ukit-vision-analyst.md` is mode 0644 and byte-identical in content
// to the template". The git mode for the template is 100644 and must not regress. The
// chmod is the deliverable here -- if the installed file is missing or at the wrong mode,
// the test fails (RED).
check('installed .claude/agents/ukit-vision-analyst.md is mode 0644, content byte-identical to template', () => {
  // Template must already be git mode 100644 (verify the durable invariant).
  const gitLsFiles = execFileSync(
    'git',
    ['ls-files', '-s', 'templates/.claude/agents/ukit-vision-analyst.md'],
    { cwd: worktreeRoot, encoding: 'utf8' },
  );
  // Format: "<mode> <hash> <stage>\t<path>" (whitespace between fields is one or more spaces,
  // and a tab separates the stage from the path).
  assert.match(
    gitLsFiles,
    /\b100644\b\s+\S+\s+\S+\s+templates\/.claude\/agents\/ukit-vision-analyst\.md/,
    `template must be git mode 100644.\nGot:\n${gitLsFiles}`,
  );

  // The installed file must exist, be mode 0644, and be byte-identical to the template.
  assert.ok(
    fs.existsSync(installedAgentPath),
    `installed ${installedAgentPath} must exist (the deliverable is to install it).`,
  );
  const installedStat = fs.statSync(installedAgentPath);
  const installedMode = installedStat.mode & 0o777;
  assert.equal(
    installedMode,
    0o644,
    `installed ${installedAgentPath} must be mode 0644 (got 0o${installedMode.toString(8)}).`,
  );

  const templateBytes = fs.readFileSync(templateAgentPath);
  const installedBytes = fs.readFileSync(installedAgentPath);
  assert.ok(
    templateBytes.equals(installedBytes),
    `installed ${installedAgentPath} must be byte-identical to template ${templateAgentPath}.`,
  );
});

// --- Case 6 (regression): C4 route-vision + unic-gateway suites stay green --
check('C4 route-vision suite stays green (byte-parity + modelTiers + new aliasAware case)', () => {
  execFileSync('node', [path.join(worktreeRoot, 'tests', 'handoff', 'cycle4', 'route-vision.test.mjs')], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    timeout: 120000,
    stdio: 'pipe',
  });
});
check('C4 unic-gateway suite stays green (no diff in this cycle, contract unchanged)', () => {
  execFileSync('node', [path.join(worktreeRoot, 'tests', 'handoff', 'cycle4', 'unic-gateway.test.mjs')], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    timeout: 120000,
    stdio: 'pipe',
  });
});
// And mirror-parity must still hold between the two route-task copies.
check('mirror parity: template route-task.mjs is byte-identical to installed route-task.mjs', () => {
  const a = fs.readFileSync(routeTaskPath);
  const b = fs.readFileSync(templateRouteTaskPath);
  assert.ok(a.equals(b), 'templates/.claude/ukit/index/route-task.mjs must be byte-identical to .claude/ukit/index/route-task.mjs');
});

// --- cleanup ----------------------------------------------------------------

for (const dir of tmpDirs) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
}
try { fs.rmSync(fakeHomeDir, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
clearCaches();

assert.equal(passCount, 9, `expected 9 passing checks, got ${passCount}`);
console.log('vision-lane-fallback OK');
