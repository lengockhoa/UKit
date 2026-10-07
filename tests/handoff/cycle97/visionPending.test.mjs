#!/usr/bin/env node
/**
 * visionPending.test.mjs — TASK-C97-012 (MODULE05 SPEC FR-M5-001 / FR-M5-002)
 *
 * Idempotent unread image pending. The pre-fix extractor writes `pending-<sha>.json`
 * with the plain `fs.writeFileSync` path, so every later `--mark-pending` sweep rewrites
 * the unread marker bytes (new `ts`) and reports it in `pendingMarkers[]` as if it were
 * freshly armed. vision-router.sh keys "NEW image input" purely off `pendingMarkers[]`,
 * so the same unread image re-hints on every unrelated prompt.
 *
 * Contract under test (SPEC §7/§8):
 *   - marker creation is EXCLUSIVE (`wx`); an existing pending marker is never
 *     overwritten, refreshed, or reported as NEW;
 *   - `imageCount` counts newly created markers only; `pendingMarkers[]` carries only
 *     those; `images[]` stays empty;
 *   - the additive `alreadyPending[]` reports `{sha, path, mediaType, bytes:0, source?, ref?}`
 *     for a currently-selected input whose marker already existed; those local refs must
 *     be excluded from the router's unresolved-path advisory;
 *   - a corrupt existing marker is PRESERVED byte-identically, reported via
 *     `pendingDiagnostics[{sha, code:"pending-marker-corrupt"}]` plus exactly one stderr
 *     line `ukit-vision: pending marker corrupt sha=<sha> retained`, and its identity is
 *     still reported `alreadyPending` from the current resolved input — never fabricated
 *     as analyzed;
 *   - concurrent same-sha creators: exactly one reports NEW, the rest alreadyPending.
 *
 * Harness: plain node:test (vitest.config.js excludes tests/handoff/**). The real
 * template hook + the real installed-twin extractor tree are exercised; fixtures are
 * tiny disposable temp dirs only — no real user transcript or image is ever read.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const TEMPLATE_EXTRACTOR = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index', 'extract-image.mjs');
const INSTALLED_EXTRACTOR = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
const TEMPLATE_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'vision-router.sh');
const INSTALLED_HOOK = path.join(worktreeRoot, '.claude', 'hooks', 'vision-router.sh');
const FIXTURE_EMPTY = path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');

/** Smallest valid PNG (1x1 transparent) — disposable fixture bytes, not a real image. */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** A second, distinct tiny byte string so a new-image case has a different sha. */
const PNG_BYTES_B = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * A disposable fixture is never read back. mkdtemp under the OS tmp dir only — no
 * path ever points at ~/.claude or a real session transcript.
 */
function mkWork(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c97-012-${label}-`));
}

function writeTinyPng(dir, name, bytes = PNG_BYTES) {
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, name);
  fs.writeFileSync(full, bytes);
  return full;
}

function runExtractor(args, { extractor = INSTALLED_EXTRACTOR, cwd } = {}) {
  return spawnSync(process.execPath, [extractor, ...args], {
    encoding: 'utf8',
    cwd: cwd ?? worktreeRoot,
  });
}

function markerDirFor(outDir, sessionId) {
  return path.join(outDir, sessionId);
}

function listMarkers(outDir, sessionId) {
  const dir = markerDirFor(outDir, sessionId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /^pending-[0-9a-f]{64}\.json$/.test(n)).sort();
}

function parseJsonOut(res) {
  return JSON.parse(res.stdout.trim().split('\n')[0]);
}

/**
 * Stage an isolated project root carrying the real extractor (installed twin path —
 * the router shells out to `<root>/.claude/ukit/index/extract-image.mjs`). The hook is
 * spawned from `template_project/.../vision-router.sh` so both twins are exercised.
 */
function makeProjectRoot() {
  const root = mkWork('proj');
  const indexDir = path.join(root, '.claude', 'ukit', 'index');
  fs.mkdirSync(indexDir, { recursive: true });
  fs.copyFileSync(INSTALLED_EXTRACTOR, path.join(indexDir, 'extract-image.mjs'));
  return root;
}

function runHook(hookPath, payload, cwd, envOverlay = {}) {
  const baseEnv = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
  delete baseEnv.ANTHROPIC_BASE_URL;
  delete baseEnv.OPENAI_BASE_URL;
  const result = spawnSync('bash', [hookPath], {
    cwd,
    env: { ...baseEnv, ...envOverlay },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 15000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function cacheVisionDir(root) {
  return path.join(root, '.ukit', 'storage', 'cache', 'vision');
}

// ---------------------------------------------------------------------------
// 1 (happy / regression RED anchor): a second sweep over the SAME unread image
// must not re-arm, must not report it as NEW, and must not re-hint.
// ---------------------------------------------------------------------------

test('1: same unread cumulative image is alreadyPending, not NEW, on the second sweep', () => {
  const work = mkWork('repeat');
  const out = path.join(work, 'vision');
  const img = writeTinyPng(work, 'shot.png');
  const sessionId = 's-repeat';
  const args = ['--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId, '--detect', '--mark-pending', '--json', '--ref', img];

  const first = runExtractor(args);
  assert.equal(first.status, 0, `stderr=${first.stderr}`);
  const firstJson = parseJsonOut(first);
  assert.equal(firstJson.imageCount, 1, 'first sweep arms exactly one marker');
  assert.equal(firstJson.pendingMarkers.length, 1, 'first sweep reports one NEW marker');
  assert.deepEqual(firstJson.images, [], 'images[] stays empty in mark-pending mode');
  assert.ok(Array.isArray(firstJson.alreadyPending), 'additive alreadyPending[] must exist (SPEC §7)');
  assert.equal(firstJson.alreadyPending.length, 0, 'nothing is pending before the first arm');

  const markerDir = markerDirFor(out, sessionId);
  const [markerName] = listMarkers(out, sessionId);
  assert.ok(markerName, 'a pending marker was written');
  const markerPath = path.join(markerDir, markerName);
  const bytesBefore = fs.readFileSync(markerPath);
  const tsBefore = JSON.parse(bytesBefore.toString('utf8')).ts;

  const second = runExtractor(args);
  assert.equal(second.status, 0, `stderr=${second.stderr}`);
  const secondJson = parseJsonOut(second);
  assert.equal(secondJson.imageCount, 0, 'a repeated unread image is NOT newly armed (imageCount counts new markers only)');
  assert.deepEqual(secondJson.pendingMarkers, [], 'pendingMarkers[] carries NEW markers only');
  assert.deepEqual(secondJson.images, [], 'images[] stays empty in mark-pending mode');
  assert.equal(secondJson.alreadyPending.length, 1, 'the already-armed input is reported alreadyPending');
  assert.equal(secondJson.alreadyPending[0].sha, firstJson.pendingMarkers[0].sha);
  assert.equal(secondJson.alreadyPending[0].bytes, 0, 'alreadyPending never claims materialized bytes');

  const bytesAfter = fs.readFileSync(markerPath);
  assert.ok(bytesAfter.equals(bytesBefore), 'unread marker bytes must be byte-identical (no ts refresh)');
  assert.equal(JSON.parse(bytesAfter.toString('utf8')).ts, tsBefore, 'marker timestamp must not be refreshed');
});

// ---------------------------------------------------------------------------
// 2 (regression / router lane): an unread local ref that is already pending must
// NOT get the "named path did not resolve" advisory, and must not re-hint NEW.
// ---------------------------------------------------------------------------

test('2: unread already-pending local ref gets no NEW hint and no unresolved warning', () => {
  const root = makeProjectRoot();
  const img = writeTinyPng(root, 'shot.png');
  const payload = { prompt: `xem giúp ${img}`, transcript_path: FIXTURE_EMPTY, session_id: 's-unread' };

  const first = runHook(TEMPLATE_HOOK, payload, root);
  assert.equal(first.status, 0, `stderr=${first.stderr}`);
  assert.match(first.stdout, /UKIT VISION ROUTE/, 'first mention of a new image must hint');

  const second = runHook(TEMPLATE_HOOK, payload, root);
  assert.equal(second.status, 0, `stderr=${second.stderr}`);
  assert.ok(
    !/UKIT VISION ROUTE/.test(second.stdout),
    `a repeated unread image must not re-hint; got:\n${second.stdout}`,
  );
  assert.ok(
    !/did not resolve/.test(second.stdout),
    `an already-pending unread local ref must not be reported unresolved; got:\n${second.stdout}`,
  );
  assert.equal(
    listMarkers(cacheVisionDir(root), 's-unread').length,
    1,
    'exactly one pending marker (no churn)',
  );
});

// ---------------------------------------------------------------------------
// 3 (boundary): a distinct NEW image while an old one is still pending must arm
// exactly one new marker/hint and leave the old pending record untouched.
// ---------------------------------------------------------------------------

test('3: a distinct new image arms exactly one new marker and leaves old pending intact', () => {
  const work = mkWork('distinct');
  const out = path.join(work, 'vision');
  const imgA = writeTinyPng(work, 'a.png', PNG_BYTES);
  const imgB = writeTinyPng(work, 'b.png', PNG_BYTES_B);
  const sessionId = 's-distinct';
  const base = ['--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId, '--detect', '--mark-pending', '--json'];

  const first = runExtractor([...base, '--ref', imgA]);
  assert.equal(first.status, 0, `stderr=${first.stderr}`);
  const shaA = parseJsonOut(first).pendingMarkers[0].sha;
  const markerA = path.join(markerDirFor(out, sessionId), `pending-${shaA}.json`);
  const bytesABefore = fs.readFileSync(markerA);

  // Both images named on the second sweep: A is unread (already pending), B is new.
  const second = runExtractor([...base, '--ref', imgA, '--ref', imgB]);
  assert.equal(second.status, 0, `stderr=${second.stderr}`);
  const secondJson = parseJsonOut(second);
  assert.equal(secondJson.imageCount, 1, 'exactly one newly armed marker (B)');
  assert.equal(secondJson.pendingMarkers.length, 1, 'pendingMarkers[] holds only the NEW marker');
  assert.notEqual(secondJson.pendingMarkers[0].sha, shaA, 'the NEW marker is B, not the already-pending A');
  assert.equal(secondJson.alreadyPending.length, 1, 'A is reported alreadyPending');
  assert.equal(secondJson.alreadyPending[0].sha, shaA, 'alreadyPending carries A');
  assert.equal(listMarkers(out, sessionId).length, 2, 'two distinct markers on disk');

  assert.ok(
    fs.readFileSync(markerA).equals(bytesABefore),
    'the old unread pending marker is untouched by the new image',
  );
});

// ---------------------------------------------------------------------------
// 4 (concurrency): simultaneous creators of the same sha — exactly one NEW.
// ---------------------------------------------------------------------------

test('4: concurrent same-sha creators produce exactly one NEW, the rest alreadyPending', async () => {
  const work = mkWork('conc');
  const out = path.join(work, 'vision');
  const img = writeTinyPng(work, 'race.png');
  const sessionId = 's-race';
  const args = [
    INSTALLED_EXTRACTOR,
    '--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId,
    '--detect', '--mark-pending', '--json', '--ref', img,
  ];

  const runs = await Promise.all(
    Array.from({ length: 4 }, () => new Promise((resolve) => {
      const child = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: worktreeRoot });
      resolve({ status: child.status, stdout: child.stdout ?? '', stderr: child.stderr ?? '' });
    })),
  );

  const parsed = runs.map((r) => {
    assert.equal(r.status, 0, `stderr=${r.stderr}`);
    return parseJsonOut(r);
  });

  const newCount = parsed.reduce((n, p) => n + p.imageCount, 0);
  assert.equal(newCount, 1, `exactly one creator may report NEW; got ${newCount}`);
  assert.equal(
    parsed.filter((p) => p.pendingMarkers.length === 1).length,
    1,
    'exactly one creator lists a pendingMarker',
  );
  assert.equal(
    parsed.reduce((n, p) => n + p.alreadyPending.length, 0),
    3,
    'the other three creators report alreadyPending',
  );
  const markers = listMarkers(out, sessionId);
  assert.equal(markers.length, 1, `exactly one marker on disk; got ${markers.join(',')}`);
  const body = JSON.parse(fs.readFileSync(path.join(markerDirFor(out, sessionId), markers[0]), 'utf8'));
  assert.equal(body.sha, parsed.find((p) => p.imageCount === 1).pendingMarkers[0].sha);
  assert.ok(Number.isFinite(body.ts) && typeof body.mediaType === 'string', 'marker body is intact');
});

// ---------------------------------------------------------------------------
// 5 (corruption): a corrupt existing pending marker is preserved byte-identically
// and reported via pendingDiagnostics + one exact stderr line — never fabricated
// as analyzed.
// ---------------------------------------------------------------------------

test('5: corrupt pending marker is retained byte-identical with a bounded diagnostic', () => {
  const work = mkWork('corrupt');
  const out = path.join(work, 'vision');
  const img = writeTinyPng(work, 'shot.png');
  const sessionId = 's-corrupt';
  const args = ['--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId, '--detect', '--mark-pending', '--json', '--ref', img];

  // Arm the marker so the sha is the real one the extractor computes.
  const first = runExtractor(args);
  assert.equal(first.status, 0, `stderr=${first.stderr}`);
  const sha = parseJsonOut(first).pendingMarkers[0].sha;
  const markerPath = path.join(markerDirFor(out, sessionId), `pending-${sha}.json`);

  // Replace the body with bytes that are not valid JSON (simulated half-write).
  const corruptBytes = Buffer.from(`{"sha":"${sha}","mediaType":`, 'utf8');
  fs.writeFileSync(markerPath, corruptBytes);

  const second = runExtractor(args);
  assert.equal(second.status, 0, `stderr=${second.stderr}`);
  const secondJson = parseJsonOut(second);

  assert.deepEqual(
    fs.readFileSync(markerPath),
    corruptBytes,
    'corrupt marker bytes must be retained byte-identical, never replaced',
  );
  assert.ok(Array.isArray(secondJson.pendingDiagnostics), 'pendingDiagnostics[] must exist');
  assert.deepEqual(
    secondJson.pendingDiagnostics,
    [{ sha, code: 'pending-marker-corrupt' }],
    'exactly one bounded diagnostic naming the corrupt sha',
  );
  assert.equal(
    (second.stderr.match(/ukit-vision: pending marker corrupt sha=/g) || []).length,
    1,
    `exactly one corrupt stderr line; stderr=${JSON.stringify(second.stderr)}`,
  );
  assert.ok(
    second.stderr.includes(`ukit-vision: pending marker corrupt sha=${sha} retained`),
    `exact corrupt stderr line required; got ${JSON.stringify(second.stderr)}`,
  );
  assert.equal(secondJson.alreadyPending.length, 1, 'identity from the current resolved input is still reported');
  assert.equal(secondJson.alreadyPending[0].sha, sha, 'alreadyPending carries the current input sha');
  assert.equal(secondJson.imageCount, 0, 'a corrupt pending marker is never re-armed');
  assert.equal(
    fs.existsSync(path.join(markerDirFor(out, sessionId), `analyzed-${sha}.json`)),
    false,
    'corruption must never fabricate an analyzed receipt',
  );
});

test('6: permission-failed marker surfaces a bounded diagnostic, no false success', () => {
  const work = mkWork('perm');
  const out = path.join(work, 'vision');
  const img = writeTinyPng(work, 'shot.png');
  const sessionId = 's-perm';
  const args = ['--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId, '--detect', '--mark-pending', '--json', '--ref', img];

  const first = runExtractor(args);
  assert.equal(first.status, 0, `stderr=${first.stderr}`);
  const sha = parseJsonOut(first).pendingMarkers[0].sha;
  const markerPath = path.join(markerDirFor(out, sessionId), `pending-${sha}.json`);

  // Remove read permission on the marker: the sweep cannot read it to verify, so
  // it must degrade to a bounded diagnostic and never claim a NEW arm.
  fs.chmodSync(markerPath, 0o000);
  try {
    const second = runExtractor(args);
    assert.equal(second.status, 0, `stderr=${second.stderr}`);
    const secondJson = parseJsonOut(second);
    assert.equal(secondJson.imageCount, 0, 'an unreadable existing marker is never reported as NEW');
    assert.deepEqual(secondJson.pendingMarkers, [], 'pendingMarkers[] stays empty');
    assert.ok(
      (secondJson.pendingDiagnostics ?? []).some((d) => d.sha === sha),
      `an unreadable marker must be diagnosed; got ${JSON.stringify(secondJson.pendingDiagnostics)}`,
    );
  } finally {
    fs.chmodSync(markerPath, 0o600);
  }
});

// ---------------------------------------------------------------------------
// 7 (controls): valid analyzed skip and empty-input silence are preserved.
// ---------------------------------------------------------------------------

test('7: validated analyzed receipt still suppresses, and empty input stays silent', () => {
  const work = mkWork('controls');
  const out = path.join(work, 'vision');
  const sessionId = 's-control';
  const img = writeTinyPng(work, 'shot.png');
  const base = ['--session', FIXTURE_EMPTY, '--out', out, '--session-id', sessionId, '--detect', '--mark-pending', '--json'];

  const armed = runExtractor([...base, '--ref', img]);
  assert.equal(armed.status, 0, `stderr=${armed.stderr}`);
  const sha = parseJsonOut(armed).pendingMarkers[0].sha;

  // Close the case with a valid analyzed receipt, remove the pending marker.
  const markerDir = markerDirFor(out, sessionId);
  fs.writeFileSync(path.join(markerDir, `analyzed-${sha}.json`), JSON.stringify({ sha, model: 'test', ts: Date.now() }));
  fs.unlinkSync(path.join(markerDir, `pending-${sha}.json`));

  const closed = runExtractor([...base, '--ref', img]);
  assert.equal(closed.status, 0, `stderr=${closed.stderr}`);
  const closedJson = parseJsonOut(closed);
  assert.equal(closedJson.imageCount, 0, 'an analyzed ref is never re-armed');
  assert.equal(closedJson.alreadyAnalyzed.length, 1, 'analyzed control unchanged');
  assert.equal(closedJson.alreadyPending.length, 0, 'an analyzed ref is not also alreadyPending');

  // Empty input (no refs, no images) stays silent with no fabricated diagnostics.
  const emptyOut = path.join(work, 'vision-empty');
  const empty = runExtractor(['--session', FIXTURE_EMPTY, '--out', emptyOut, '--detect', '--mark-pending', '--json']);
  assert.equal(empty.status, 0, `stderr=${empty.stderr}`);
  const emptyJson = parseJsonOut(empty);
  assert.equal(emptyJson.imageCount, 0);
  assert.deepEqual(emptyJson.pendingMarkers ?? [], []);
  assert.deepEqual(emptyJson.alreadyPending ?? [], []);
  assert.deepEqual(emptyJson.pendingDiagnostics ?? [], []);
  assert.equal(empty.stderr.trim(), '', 'empty input is silent on stderr');
});

// ---------------------------------------------------------------------------
// 8 (mirror): template and installed extractor/hook twins are byte-identical.
// ---------------------------------------------------------------------------

test('8: template and installed extractor/hook twins are byte-identical', () => {
  for (const [a, b] of [[TEMPLATE_EXTRACTOR, INSTALLED_EXTRACTOR], [TEMPLATE_HOOK, INSTALLED_HOOK]]) {
    assert.ok(fs.existsSync(a), `missing ${a}`);
    assert.ok(fs.existsSync(b), `missing ${b}`);
    assert.ok(fs.readFileSync(a).equals(fs.readFileSync(b)), `${a} and ${b} must be byte-identical`);
  }
});
