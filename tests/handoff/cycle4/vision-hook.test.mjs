#!/usr/bin/env node
/**
 * vision-hook.test.mjs
 * Tests for TASK-006: vision-router.sh — detect images and arm the enforcement gate.
 *
 * Exercises the hook by spawning the .sh with a JSON (or raw) payload on stdin, with
 * CLAUDE_PROJECT_DIR pointed at a fs.mkdtempSync project root so the real cache under
 * .ukit/storage/cache/vision/ is never touched. Plain Node script (node:assert/strict),
 * not a vitest spec. Prints "vision-hook OK" on success.
 *
 * Reuses TASK-002's fixtures (tests/handoff/cycle4/fixtures/) — no duplication.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const TEMPLATE_HOOK = path.join(worktreeRoot, 'templates', '.claude', 'hooks', 'vision-router.sh');
const LIVE_HOOK = path.join(worktreeRoot, '.claude', 'hooks', 'vision-router.sh');
const REAL_EXTRACTOR = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
const REAL_GATEWAY = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');

const fixturesDir = path.join(__dirname, 'fixtures');
const fixtureBasic = path.join(fixturesDir, 'transcript-basic.jsonl');
const fixtureMessy = path.join(fixturesDir, 'transcript-messy.jsonl');
const fixtureEmpty = path.join(fixturesDir, 'transcript-empty.jsonl');

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL - ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

/** Fresh, isolated project root. Optionally seeds a copy of the real extractor so
 * the hook's "$PROJECT_ROOT/.claude/ukit/index/extract-image.mjs" resolves inside
 * the sandbox rather than reaching into the real repo or missing entirely.
 *
 * TASK-008: also optionally seeds `.claude/ukit/index/unic-gateway.mjs` (real copy,
 * or a raw `gatewayBody` override for broken-module fixtures) and
 * `.ukit/storage/config.json` (an object, JSON-stringified, or a raw string for
 * malformed-config fixtures), so tests can exercise the router's tri-state remedy. */
function makeProjectRoot({ withExtractor = true, withGateway = false, gatewayBody = null, config = undefined } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-hook-'));
  if (withExtractor) {
    const indexDir = path.join(root, '.claude', 'ukit', 'index');
    fs.mkdirSync(indexDir, { recursive: true });
    fs.copyFileSync(REAL_EXTRACTOR, path.join(indexDir, 'extract-image.mjs'));
  }
  if (withGateway || gatewayBody != null) {
    const indexDir = path.join(root, '.claude', 'ukit', 'index');
    fs.mkdirSync(indexDir, { recursive: true });
    const body = gatewayBody != null ? gatewayBody : fs.readFileSync(REAL_GATEWAY, 'utf8');
    fs.writeFileSync(path.join(indexDir, 'unic-gateway.mjs'), body);
  }
  if (config !== undefined) {
    const configDir = path.join(root, '.ukit', 'storage');
    fs.mkdirSync(configDir, { recursive: true });
    const raw = typeof config === 'string' ? config : JSON.stringify(config);
    fs.writeFileSync(path.join(configDir, 'config.json'), raw);
  }
  return root;
}

/** Always strips ANTHROPIC_BASE_URL/OPENAI_BASE_URL from the spawned env and pins
 * UKIT_TEST_HOME to a fresh, empty tmp dir by default, so gateway detection inside
 * the hook never depends on (or is polluted by) the developer's real dotfiles.
 * `envOverlay` lets a case set ANTHROPIC_BASE_URL, or point UKIT_TEST_HOME at a
 * seeded fixture (e.g. a Codex config.toml), on top of that safe baseline. */
function runHook(hookPath, input, cwd, envOverlay = {}) {
  const defaultTestHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-hook-home-'));
  const baseEnv = { ...process.env, CLAUDE_PROJECT_DIR: cwd, UKIT_TEST_HOME: defaultTestHome };
  delete baseEnv.ANTHROPIC_BASE_URL;
  delete baseEnv.OPENAI_BASE_URL;
  const result = spawnSync('bash', [hookPath], {
    cwd,
    env: { ...baseEnv, ...envOverlay },
    input,
    encoding: 'utf8',
    timeout: 10000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runHookJson(hookPath, payload, cwd, envOverlay = {}) {
  return runHook(hookPath, JSON.stringify(payload), cwd, envOverlay);
}

function cacheVisionDir(root) {
  return path.join(root, '.ukit', 'storage', 'cache', 'vision');
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(full) : [full];
  });
}

/** Ground truth sha for a fixture — computed independently via the real extractor's
 * plain --json (default decode mode), never by re-implementing hashPayload() here.
 * NOTE: --detect always reports `images: []` (count-only), so it cannot supply a sha;
 * this intentionally uses a separate throwaway --out dir so nothing here touches the
 * hook's own cache directory under test. */
function extractorSha(fixturePath) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-hook-groundtruth-'));
  const res = spawnSync('node', [REAL_EXTRACTOR, '--session', fixturePath, '--out', out, '--json'], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `extractor ground-truth call must succeed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

// ---------------------------------------------------------------------------
// Test 1: pasted image → hint emitted
// ---------------------------------------------------------------------------
check('1: pasted image → hint emitted', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'cái này bị gì', transcript_path: fixtureBasic, session_id: 's1' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0, `expected exit 0, got ${res.status}, stderr=${res.stderr}`);
  assert.match(res.stdout, /UKIT VISION ROUTE/);
  assert.match(res.stdout, /ukit-vision-analyst/);
  assert.match(res.stdout, /unic-vision/);
  assert.match(res.stdout, /extract-image\.mjs/);
});

// ---------------------------------------------------------------------------
// Test 2: pasted image → pending marker written
// ---------------------------------------------------------------------------
check('2: pasted image → pending marker written', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'cái này bị gì', transcript_path: fixtureBasic, session_id: 's1' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);

  const markerDir = path.join(cacheVisionDir(cwd), 's1');
  const entries = fs.readdirSync(markerDir);
  assert.equal(entries.length, 1, `expected exactly one marker, got ${entries.join(',')}`);
  assert.match(entries[0], /^pending-[0-9a-f]{64}\.json$/);

  const expected = extractorSha(fixtureBasic);
  const shaFromMarker = entries[0].replace(/^pending-/, '').replace(/\.json$/, '');
  assert.equal(shaFromMarker, expected.images[0].sha, 'marker sha must match extractor --json sha');
});

// ---------------------------------------------------------------------------
// Test 3: local image path in prompt → hint
// ---------------------------------------------------------------------------
check('3: local image path in prompt → hint', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'xem giúp ./docs/shot.png' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0, `expected exit 0, got ${res.status}, stderr=${res.stderr}`);
  assert.match(res.stdout, /UKIT VISION ROUTE/);
});

// ---------------------------------------------------------------------------
// Test 4: image URL → fetch-then-save hint
// ---------------------------------------------------------------------------
check('4: image URL → fetch-then-save hint', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'check https://example.com/a.jpg' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /\.ukit\/storage\/cache\/vision/);
});

// ---------------------------------------------------------------------------
// Test 5: hint is compact
// ---------------------------------------------------------------------------
check('5: hint is compact', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'cái này bị gì', transcript_path: fixtureBasic, session_id: 's1' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  const lineCount = res.stdout.trim().split('\n').length;
  assert.ok(lineCount <= 20, `expected <=20 lines, got ${lineCount}`);
});

// ---------------------------------------------------------------------------
// Test 6: no image → silent, no markers
// ---------------------------------------------------------------------------
check('6: no image → silent, no markers', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'fix the typo in README' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '', 'stdout must be byte-empty after trim');
  assert.equal(walkFiles(cacheVisionDir(cwd)).length, 0, 'zero files in cache dir');
});

// ---------------------------------------------------------------------------
// Test 7: malformed stdin
// ---------------------------------------------------------------------------
check('7: malformed stdin', () => {
  const cwd = makeProjectRoot();
  const res = runHook(TEMPLATE_HOOK, 'not json', cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
  assert.doesNotMatch(res.stdout, /at Object|at Module|\.js:\d+:\d+/, 'no stack trace on stdout');
});

// ---------------------------------------------------------------------------
// Test 8: empty stdin
// ---------------------------------------------------------------------------
check('8: empty stdin', () => {
  const cwd = makeProjectRoot();
  const res = runHook(TEMPLATE_HOOK, '', cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

// ---------------------------------------------------------------------------
// Test 9: extractor missing → degrade silently
// ---------------------------------------------------------------------------
check('9: extractor missing → degrade silently', () => {
  const cwd = makeProjectRoot({ withExtractor: false });
  const payload = { prompt: 'cái này bị gì', transcript_path: fixtureBasic, session_id: 's1' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0, `must not crash when extractor is missing, stderr=${res.stderr}`);
  assert.equal(res.stdout.trim(), '', 'no local/url signal + missing extractor => silent');
});

// ---------------------------------------------------------------------------
// Test 10: transcript with zero images → silent
// ---------------------------------------------------------------------------
check('10: transcript with zero images → silent', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'tell me about this', transcript_path: fixtureEmpty, session_id: 's-empty' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
  assert.equal(walkFiles(cacheVisionDir(cwd)).length, 0, 'no markers for a zero-image transcript');
});

// ---------------------------------------------------------------------------
// Test 11: "imagine a better API name" does not trigger
// ---------------------------------------------------------------------------
check('11: "imagine a better API name" does not trigger', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'imagine a better API name' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
  assert.equal(walkFiles(cacheVisionDir(cwd)).length, 0);
});

// ---------------------------------------------------------------------------
// Test 12: alternate prompt field read
// ---------------------------------------------------------------------------
check('12: alternate prompt field read', () => {
  const cwd = makeProjectRoot();
  const payload = { user_prompt: 'look at shot.png' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /UKIT VISION ROUTE/);
});

// ---------------------------------------------------------------------------
// Test 13: multiple images → one marker each
// ---------------------------------------------------------------------------
check('13: multiple images → one marker each', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'check these', transcript_path: fixtureMessy, session_id: 's-messy' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const markerDir = path.join(cacheVisionDir(cwd), 's-messy');
  const entries = fs.readdirSync(markerDir);
  assert.equal(entries.length, 2, `expected 2 markers, got ${entries.join(',')}`);
  for (const entry of entries) {
    assert.match(entry, /^pending-[0-9a-f]{64}\.json$/);
  }
  assert.equal(new Set(entries).size, 2, 'markers must be distinct');
});

// ---------------------------------------------------------------------------
// Test 14: session id isolates markers
// ---------------------------------------------------------------------------
check('14: session id isolates markers', () => {
  const cwd = makeProjectRoot();
  const payload = { prompt: 'cái này bị gì', transcript_path: fixtureBasic, session_id: 's2' };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0);

  const visionRoot = cacheVisionDir(cwd);
  const markerDir = path.join(visionRoot, 's2');
  assert.ok(fs.existsSync(markerDir), 'markers must land under the session-id subdirectory');
  assert.equal(fs.readdirSync(markerDir).length, 1);

  const rootEntries = fs.existsSync(visionRoot)
    ? fs.readdirSync(visionRoot, { withFileTypes: true }).filter((e) => e.isFile())
    : [];
  assert.equal(rootEntries.length, 0, 'no marker file directly under the cache root');
});

// ---------------------------------------------------------------------------
// Test 15: mirror parity + exec bit
// ---------------------------------------------------------------------------
check('15: mirror parity + exec bit', () => {
  assert.ok(fs.existsSync(TEMPLATE_HOOK), `missing ${TEMPLATE_HOOK}`);
  assert.ok(fs.existsSync(LIVE_HOOK), `missing ${LIVE_HOOK}`);
  const a = fs.readFileSync(TEMPLATE_HOOK);
  const b = fs.readFileSync(LIVE_HOOK);
  assert.ok(a.equals(b), 'the two copies must be byte-identical');

  const modeOf = (p) => (fs.statSync(p).mode & 0o777).toString(8);
  assert.equal(modeOf(TEMPLATE_HOOK), '755');
  assert.equal(modeOf(LIVE_HOOK), '755');
});

// ---------------------------------------------------------------------------
// Ref lanes: a path/URL image must ARM the gate, not just print a hint. A hint-only
// lane would leave Edit/Write ungated for exactly the "analyse blind" case this cycle
// exists to prevent.
// ---------------------------------------------------------------------------

/** Smallest valid PNG — enough for the extractor to hash real bytes off disk. */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function markersIn(root, sessionId) {
  const dir = path.join(cacheVisionDir(root), sessionId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /^pending-[0-9a-f]{64}\.json$/.test(n));
}

function readMarker(root, sessionId, name) {
  return JSON.parse(fs.readFileSync(path.join(cacheVisionDir(root), sessionId, name), 'utf8'));
}

check('16 (CRITICAL): existing local image path → pending marker armed', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, { prompt: `xem giúp ${imgPath}`, session_id: 's-path' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);

  const markers = markersIn(cwd, 's-path');
  assert.equal(markers.length, 1, `expected one marker, got ${markers.join(',')}`);
  const marker = readMarker(cwd, 's-path', markers[0]);
  assert.equal(marker.source, 'path');
  assert.equal(marker.ref, imgPath);
  assert.match(res.stdout, /GATED/, 'an armed marker means the hint must say GATED');
});

check('17 (CRITICAL): image URL → pending marker armed', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'check https://example.com/a.jpg', session_id: 's-url' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);

  const markers = markersIn(cwd, 's-url');
  assert.equal(markers.length, 1, `expected one marker, got ${markers.join(',')}`);
  const marker = readMarker(cwd, 's-url', markers[0]);
  assert.equal(marker.source, 'url');
  assert.equal(marker.ref, 'https://example.com/a.jpg');
  assert.match(res.stdout, /GATED/);
});

check('18: unresolvable local path → hint, but no marker and no false GATED claim', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/nope.png', session_id: 's-ghost' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /UKIT VISION ROUTE/);
  assert.doesNotMatch(res.stdout, /GATED/, 'nothing was armed, so the gate must not be claimed');
  assert.equal(markersIn(cwd, 's-ghost').length, 0);
});

check('19: pasted + path + url in one prompt → one marker each, all distinct', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'a.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const payload = {
    prompt: `${imgPath} và https://example.com/b.jpg`,
    transcript_path: fixtureBasic,
    session_id: 's-mixed',
  };
  const res = runHookJson(TEMPLATE_HOOK, payload, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);

  const markers = markersIn(cwd, 's-mixed');
  assert.equal(markers.length, 3, `expected 3 markers, got ${markers.join(',')}`);
  assert.equal(new Set(markers).size, 3, 'markers must be distinct');
  const sources = markers.map((n) => readMarker(cwd, 's-mixed', n).source ?? 'pasted').sort();
  assert.deepEqual(sources, ['pasted', 'path', 'url']);
  assert.match(res.stdout, /pasted image, local file path, image URL/);
});

check('20: URL is not re-matched as a local path (no duplicate marker)', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'https://example.com/x/y.png thôi', session_id: 's-nodup' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const markers = markersIn(cwd, 's-nodup');
  assert.equal(markers.length, 1, `expected exactly one marker, got ${markers.join(',')}`);
  assert.equal(readMarker(cwd, 's-nodup', markers[0]).source, 'url');
});

check('21: non-image reference (.pdf/.txt) arms nothing and stays silent', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'read report.pdf and notes.txt', session_id: 's-nonimg' }, cwd);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
  assert.equal(markersIn(cwd, 's-nonimg').length, 0);
});

// ---------------------------------------------------------------------------
// TASK-008: tri-state remedy message — branch on unicMode instead of always
// naming `unic-vision`, which is not invokable when there is no UNIC gateway.
// ---------------------------------------------------------------------------

const FALLBACK_MODEL = 'claude-sonnet-4-6';
const visionConfig = (fallbackModel = FALLBACK_MODEL) => ({
  orchestration: { modelTiers: { vision: { fallbackModel } } },
});

check('TASK-008 #1: no gateway -> remedy names fallbackModel', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: visionConfig() });
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/shot.png' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, new RegExp(`model: "${FALLBACK_MODEL}"`));
  assert.match(res.stdout, /self-report/i);
  assert.doesNotMatch(res.stdout, /\[model: unic-vision\]/);
});

check('TASK-008 #2: gateway active -> remedy names unic-vision', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: visionConfig() });
  const res = runHookJson(
    TEMPLATE_HOOK,
    { prompt: 'xem giúp ./docs/shot.png' },
    cwd,
    { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
  );
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /\[model: unic-vision\]/);
  assert.match(res.stdout, /UNIC gateway active/);
  assert.doesNotMatch(res.stdout, new RegExp(FALLBACK_MODEL));
});

check('TASK-008 #3: Codex/Kilo config present, Claude not -> Case-1 remedy', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: visionConfig() });
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-hook-codexhome-'));
  fs.mkdirSync(path.join(codexHome, '.codex'), { recursive: true });
  fs.writeFileSync(
    path.join(codexHome, '.codex', 'config.toml'),
    'model = "unic-glm-5.1"\n\n[model_providers.unic]\nbase_url = "https://openai.unicjsc.com/v1"\nname = "unic"\n',
  );
  const res = runHookJson(
    TEMPLATE_HOOK,
    { prompt: 'xem giúp ./docs/shot.png' },
    cwd,
    { UKIT_TEST_HOME: codexHome },
  );
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, new RegExp(`model: "${FALLBACK_MODEL}"`));
  assert.doesNotMatch(res.stdout, /unic-vision/);
});

check('TASK-008 #4: gateway module absent -> strict unic-vision remedy', () => {
  const cwd = makeProjectRoot({ withGateway: false, config: visionConfig() });
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/shot.png' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /\[model: unic-vision\]/);
  assert.doesNotMatch(res.stdout, new RegExp(FALLBACK_MODEL));
});

check('TASK-008 #5: unicMode false but config unreadable -> strict remedy', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: '{ not json' });
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/shot.png' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /\[model: unic-vision\]/);
  assert.doesNotMatch(res.stdout, /model: ""|model: undefined|model: null/);
});

check('TASK-008 #6: custom fallbackModel is echoed verbatim', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: visionConfig('custom-vision-model') });
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/shot.png' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /custom-vision-model/);
});

check('TASK-008 #8b: broken gateway module -> strict remedy, exit 0', () => {
  const cwd = makeProjectRoot({ gatewayBody: 'not valid js (((', config: visionConfig() });
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'xem giúp ./docs/shot.png' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /\[model: unic-vision\]/);
});

check('TASK-008 #9: armed marker still says GATED in the fallback branch', () => {
  const cwd = makeProjectRoot({ withGateway: true, config: visionConfig() });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, { prompt: `xem giúp ${imgPath}`, session_id: 's-fallback-gated' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /GATED/);
  assert.match(res.stdout, new RegExp(`model: "${FALLBACK_MODEL}"`));
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('vision-hook OK');
