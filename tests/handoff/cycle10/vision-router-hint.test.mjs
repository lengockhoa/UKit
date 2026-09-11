#!/usr/bin/env node
/**
 * vision-router-hint.test.mjs
 * TDD tests for TASK-007: vision-router.sh hook path-capture, hint forwarding,
 * hint purity, and lane fallback.
 *
 * Reuses the C4 harness pattern: spawn the real .sh with JSON payload on stdin,
 * point CLAUDE_PROJECT_DIR at an isolated fs.mkdtempSync project root seeded
 * with the real extract-image.mjs and (optionally) the real unic-gateway.mjs,
 * and assert on the stdout text plus the on-disk markers.
 *
 * Plain Node script (node:assert/strict). tests/handoff/** is excluded from
 * vitest, so this MUST be run via `node tests/handoff/cycle10/...` directly.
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

/** Build an isolated project root. Seeds the real extractor so the hook's
 * execFileSync call hits a sandbox copy. Optionally seeds unic-gateway.mjs
 * with a custom body so case 6 can stub `aliasAvailable: false`. */
function makeProjectRoot({ withGateway = false, gatewayBody = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-t007-'));
  const indexDir = path.join(root, '.claude', 'ukit', 'index');
  fs.mkdirSync(indexDir, { recursive: true });
  fs.copyFileSync(REAL_EXTRACTOR, path.join(indexDir, 'extract-image.mjs'));
  if (withGateway || gatewayBody != null) {
    const body = gatewayBody != null ? gatewayBody : fs.readFileSync(REAL_GATEWAY, 'utf8');
    fs.writeFileSync(path.join(indexDir, 'unic-gateway.mjs'), body);
  }
  return root;
}

function runHook(hookPath, input, cwd, envOverlay = {}) {
  const baseEnv = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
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

function markersIn(root, sessionId) {
  const dir = path.join(cacheVisionDir(root), sessionId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /^pending-[0-9a-f]{64}\.json$/.test(n));
}

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Gateway body that simulates `aliasAvailable: false` (UNIC gateway active in
 * env, but the Codex model catalog does not list `unic-vision`). This matches
 * what unic-gateway.mjs emits naturally in the lane-unavailable case.
 */
const GATEWAY_ALIAS_UNAVAILABLE = `
export function detectUnicGateway() {
  return {
    unicMode: true,
    source: 'env',
    sources: ['env'],
    visionModel: 'unic-vision',
    aliasAvailable: false,
    advisory: 'unic-vision not listed in the Codex model catalog; vision requests may fall back.',
  };
}
`;

/** Same shape, but aliasAvailable: true (lane honored). */
const GATEWAY_ALIAS_AVAILABLE = `
export function detectUnicGateway() {
  return {
    unicMode: true,
    source: 'env',
    sources: ['env'],
    visionModel: 'unic-vision',
    aliasAvailable: true,
  };
}
`;

/** Same shape, but aliasAvailable missing (older gateway, today’s behavior). */
const GATEWAY_ALIAS_MISSING = `
export function detectUnicGateway() {
  return {
    unicMode: true,
    source: 'env',
    sources: ['env'],
    visionModel: 'unic-vision',
  };
}
`;

// ---------------------------------------------------------------------------
// D-1 — out-of-project absolute path arms at the hook layer
// ---------------------------------------------------------------------------
check('1 (D-1): hook arms an absolute out-of-project path from prompt text', () => {
  const cwd = makeProjectRoot();
  // Image lives OUTSIDE the project root (tmpdir).
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-t007-out-'));
  const imgPath = path.join(outsideDir, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-out',
  }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const markers = markersIn(cwd, 's-out');
  assert.equal(markers.length, 1, `expected one marker for out-of-project path, got ${markers.join(',')}`);
  assert.match(res.stdout, /UKIT VISION ROUTE/, 'must emit the dispatch hint');
});

// ---------------------------------------------------------------------------
// D-1 — in-project absolute path still arms (no regression)
// ---------------------------------------------------------------------------
check('2 (D-1): in-project absolute path still arms', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-in',
  }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.equal(markersIn(cwd, 's-in').length, 1, 'in-project path must still arm');
  assert.match(res.stdout, /UKIT VISION ROUTE/);
});

// ---------------------------------------------------------------------------
// D-1 — punctuation / wrapping quotes do not break capture
// ---------------------------------------------------------------------------
check('3 (D-1): trailing punctuation / wrapping quotes do not break capture', () => {
  const cwd = makeProjectRoot();
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-t007-out-'));
  const imgPath = path.join(outsideDir, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const sessionPath = path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');

  for (const wrapped of [`'${imgPath}'.`, `(${imgPath}).`, `"${imgPath}"`]) {
    const sessionId = `s-punct-${Math.random().toString(36).slice(2, 8)}`;
    const res = runHookJson(TEMPLATE_HOOK, {
      prompt: `xem giúp ${wrapped}`,
      transcript_path: sessionPath,
      session_id: sessionId,
    }, cwd);
    assert.equal(res.status, 0, `stderr=${res.stderr} for ${wrapped}`);
    assert.equal(
      markersIn(cwd, sessionId).length, 1,
      `expected one marker for wrapped form ${wrapped}, got ${markersIn(cwd, sessionId).join(',')}`,
    );
  }
});

// ---------------------------------------------------------------------------
// D-3 — hint forwards payload's transcript_path as --session
// ---------------------------------------------------------------------------
check('4 (D-3): hint forwards the parent transcript path', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const fixtureTranscript = path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-basic.jsonl');
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: fixtureTranscript,
    session_id: 's-fwd',
  }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /UKIT VISION ROUTE/);
  // The hint MUST carry the parent transcript path so the parent can run
  // `extract-image.mjs --json --session <path>` and materialize from the
  // parent transcript (not the subagent's).
  assert.match(res.stdout, /--session/);
  assert.ok(
    res.stdout.includes(fixtureTranscript),
    `hint must contain the payload's transcript_path (${fixtureTranscript}); got:\n${res.stdout}`,
  );
});

// ---------------------------------------------------------------------------
// D-2 — hint never contains a pending-*.json marker path
// ---------------------------------------------------------------------------
check('5 (D-2): hint never contains a pending-*.json marker path', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-pure',
  }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // Defense in depth: hint text must not mention a marker receipt path.
  assert.doesNotMatch(
    res.stdout,
    /pending-[0-9a-f]{8,}\.json/,
    `hint must never contain a marker receipt path; got:\n${res.stdout}`,
  );
  // Hint must instruct materialization via the extractor's --json flag.
  assert.match(res.stdout, /extract-image\.mjs[^\n]*--json/);
});

// ---------------------------------------------------------------------------
// D-4 — aliasAvailable: false → fallback hint (native read, no unic-vision)
// ---------------------------------------------------------------------------
check('6 (D-4): aliasAvailable: false -> fallback hint', () => {
  const cwd = makeProjectRoot({ gatewayBody: GATEWAY_ALIAS_UNAVAILABLE });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-noalias',
  }, cwd, { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.doesNotMatch(res.stdout, /\[model: unic-vision\]/);
  assert.match(res.stdout, /vision lane unavailable/i);
  // Native-read instruction: must tell the parent it can read the image
  // directly (with verified native vision) instead of dispatching the analyst.
  assert.match(res.stdout, /native/i);
});

// ---------------------------------------------------------------------------
// happy — lane available → unic-vision honored
// ---------------------------------------------------------------------------
check('7 (happy): aliasAvailable: true -> unic-vision honored', () => {
  const cwd = makeProjectRoot({ gatewayBody: GATEWAY_ALIAS_AVAILABLE });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-alias',
  }, cwd, { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stdout, /\[model: unic-vision\]/);
  assert.match(res.stdout, /ukit-vision-analyst/);
});

// ---------------------------------------------------------------------------
// edge — gateway advisory without aliasAvailable → today's behavior
// ---------------------------------------------------------------------------
check('8 (edge): gateway advisory without aliasAvailable keeps today\'s behavior', () => {
  const cwd = makeProjectRoot({ gatewayBody: GATEWAY_ALIAS_MISSING });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-missing',
  }, cwd, { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // Missing field keeps the current unic-vision dispatch (today's behavior).
  assert.match(res.stdout, /\[model: unic-vision\]/);
});

// ---------------------------------------------------------------------------
// edge — empty prompt → silent
// ---------------------------------------------------------------------------
check('9 (edge): prompt with no image -> silent, no markers', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { prompt: 'just fix the typo in README' }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.equal(res.stdout.trim(), '');
  // No markers anywhere under cache.
  if (fs.existsSync(cacheVisionDir(cwd))) {
    const entries = fs.readdirSync(cacheVisionDir(cwd), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) continue;
      const sub = fs.readdirSync(path.join(cacheVisionDir(cwd), entry.name));
      assert.equal(sub.length, 0, `unexpected marker churn under ${entry.name}`);
    }
  }
});

// ---------------------------------------------------------------------------
// D-1 — regex pinning: false-positive image extensions must NOT arm
// ---------------------------------------------------------------------------
// Reviewer verdict (R4.5): the prior comment claimed `foo.pngbar` "still does
// not match", but `\S+` backtracking made the new LOCAL_PATH_RE match
// `foo.png` inside `foo.pngbar` — turning previously-silent prompts into
// false "did not resolve" advisories on every installed project. The fix
// adds `(?![A-Za-z0-9])` after the extension alternation so the extension
// must terminate at a non-alphanumeric boundary. These tests pin the
// invariant: tokens whose extension is followed by a letter/digit must NOT
// match (and therefore must NOT trigger the unresolved-path advisory).
check('11 (D-1 pinning): false-positive extensions (foo.pngbar) arm nothing', () => {
  const cwd = makeProjectRoot();
  // No real image exists; if the regex regresses to matching `foo.png` from
  // `foo.pngbar` it will try to resolve and arm, and the test will see a
  // marker or hint text. Both must be absent for a clean no-op.
  const sessionPath = path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');
  const falsePositives = ['foo.pngbar', 'shot.pngX', 'a.jpeg2', 'page.gifY', 'pic.webpZ'];
  for (const token of falsePositives) {
    const sessionId = `s-pin-${Math.random().toString(36).slice(2, 8)}`;
    const res = runHookJson(TEMPLATE_HOOK, {
      prompt: `xem giúp ${token} cho tôi`,
      transcript_path: sessionPath,
      session_id: sessionId,
    }, cwd);
    assert.equal(res.status, 0, `stderr=${res.stderr} for ${token}`);
    assert.equal(
      res.stdout.trim(), '',
      `expected silent (no hint) for false-positive token ${token}, got:\n${res.stdout}`,
    );
    assert.equal(
      markersIn(cwd, sessionId).length, 0,
      `expected zero markers for false-positive token ${token}, got ${markersIn(cwd, sessionId).join(',')}`,
    );
  }
});

check('12 (D-1 pinning): real extensions (foo.png, foo.png,) still arm after fix', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'foo.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const sessionPath = path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');
  // Wrapped/followed-by-punctuation forms must still arm — only the
  // alphanumeric-suffix case is pinned false-positive.
  const realForms = [
    { prompt: `xem ${imgPath}`, label: 'bare' },
    { prompt: `xem ${imgPath},`, label: 'trailing-comma' },
    { prompt: `xem (${imgPath}).`, label: 'paren-wrapped' },
    { prompt: `xem "${imgPath}"`, label: 'quote-wrapped' },
  ];
  for (const { prompt, label } of realForms) {
    const sessionId = `s-real-${label}-${Math.random().toString(36).slice(2, 8)}`;
    const res = runHookJson(TEMPLATE_HOOK, {
      prompt,
      transcript_path: sessionPath,
      session_id: sessionId,
    }, cwd);
    assert.equal(res.status, 0, `stderr=${res.stderr} for ${label}`);
    assert.equal(
      markersIn(cwd, sessionId).length, 1,
      `expected one marker for ${label} form, got ${markersIn(cwd, sessionId).join(',')}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Template + installed copy parity
// ---------------------------------------------------------------------------
check('10 (mirror): template and installed hook are byte-identical', () => {
  const a = fs.readFileSync(TEMPLATE_HOOK);
  const b = fs.readFileSync(LIVE_HOOK);
  assert.ok(a.equals(b), 'template and installed copies must be byte-identical');
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('vision-router-hint OK');
