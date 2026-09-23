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
const TEMPLATE_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'vision-router.sh');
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

// Extract the deadline-scoped Node body so filesystem deadline regressions do not
// accidentally measure shell staging or advisory telemetry. Those wrapper paths
// have their own bounded-transport coverage; this helper targets the hot path.
function extractNodeProgram(hookSource) {
  const match = /\bnode\s*<<'(\w+)'/.exec(hookSource);
  if (!match) throw new Error('inline node heredoc not found');
  const tag = match[1];
  const afterTag = hookSource.indexOf('\n', match.index + match[0].length);
  const rest = hookSource.slice(afterTag + 1);
  const end = new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'm').exec(rest);
  if (!end) throw new Error(`node heredoc <<'${tag}' not terminated`);
  return rest.slice(0, end.index);
}

const VISION_NODE_PROGRAM = extractNodeProgram(fs.readFileSync(TEMPLATE_HOOK, 'utf8'))
  .replace(/^\s*NODE\s*$/m, '');

function runInlineNodeWithDeadline(program, input, cwd, envOverlay = {}, timeoutMs = 8000) {
  const inputFile = path.join(cwd, '.task-015-hook-input.json');
  fs.writeFileSync(inputFile, input, 'utf8');
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, ['-e', program], {
    cwd,
    env: {
      ...process.env,
      NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
      SLOW_SYNC_FS_MS: '6000',
      SLOW_SYNC_FS_ROOT: cwd,
      PROJECT_ROOT: cwd,
      INPUT_FILE: inputFile,
      ...envOverlay,
    },
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    elapsedMs: Date.now() - startedAt,
    timedOut: result.error?.code === 'ETIMEDOUT' || result.signal === 'SIGKILL',
  };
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
// Native-first contract (2026-09-11) — honored lane must tell the parent to
// Read the materialized images ITSELF before dispatching the specialist.
//
// Field evidence (UnicDB/BAGuide/AI-Gateway sessions, Aug–Sep 2026): the
// specialist dispatch lands on whatever backend the gateway routes the
// unic-vision alias to (MiniMax-M3, glm-5-turbo, …). When it lands on a
// backend that cannot receive the image through the Read tool_result, the
// analyst returns STATUS: WRONG_MODEL and — because the old hint had no
// fallback — the image ended up unread even though the parent (a Claude lane)
// could have read it natively. Native-first flips the order: verify your own
// vision by reading the file; dispatch only when your own Read yields no
// image; and when the specialist fails anyway, fall back instead of
// dead-ending.
// ---------------------------------------------------------------------------
check('13 (native-first): honored-lane hint reads images in the main session BEFORE dispatch', () => {
  const cwd = makeProjectRoot({ gatewayBody: GATEWAY_ALIAS_AVAILABLE });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-native-first',
  }, cwd, { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // The native-read instruction must come BEFORE the dispatch step in the hint.
  const nativeIdx = res.stdout.search(/yourself/i);
  const dispatchIdx = res.stdout.indexOf('ukit-vision-analyst');
  assert.ok(nativeIdx >= 0, `hint must tell the parent to Read the file itself; got:\n${res.stdout}`);
  assert.ok(dispatchIdx >= 0, 'hint must still keep the specialist dispatch step');
  assert.ok(
    nativeIdx < dispatchIdx,
    `native-read instruction (idx ${nativeIdx}) must precede the dispatch step (idx ${dispatchIdx}); got:\n${res.stdout}`,
  );
  // The native path must close the loop: write the receipts so the router
  // stays silent about these images on later prompts.
  assert.match(res.stdout, /analyzed-<sha>\.json/);
});

check('14 (native-first): hint defines the fallback when the specialist fails', () => {
  const cwd = makeProjectRoot({ gatewayBody: GATEWAY_ALIAS_AVAILABLE });
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-fallback',
  }, cwd, { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // WRONG_MODEL / NO_IMAGE from the specialist must NOT dead-end: the hint
  // must name both statuses and instruct a native read instead of leaving
  // the image unread.
  assert.match(res.stdout, /WRONG_MODEL/);
  assert.match(res.stdout, /NO_IMAGE/);
  const fallbackIdx = res.stdout.search(/WRONG_MODEL|NO_IMAGE/);
  assert.ok(
    res.stdout.slice(fallbackIdx).match(/read/i),
    `fallback text after the failure statuses must instruct a (native) read; got:\n${res.stdout}`,
  );
});

// ---------------------------------------------------------------------------
// TASK-015 — deadline-scoped async extractor (no execFileSync on the hot path)
// The extractor spawn must be async with an abort/kill tied to the hook
// deadline: execFileSync blocked the event loop, so the unref'd watchdog
// timer could never fire while it ran.
// ---------------------------------------------------------------------------
const SLOW_EXTRACTOR_BODY = `
import { writeFileSync } from 'node:fs';
try { writeFileSync(process.env.FAKE_EXTRACTOR_STARTED, 'started'); } catch {}
const buf = new SharedArrayBuffer(4);
Atomics.wait(new Int32Array(buf), 0, 0, 30000);
try { writeFileSync(process.env.FAKE_EXTRACTOR_DONE, 'done'); } catch {}
`;

const TRUNCATED_JSON_EXTRACTOR_BODY = `process.stdout.write('{"pendingMarkers": ');\n`;

const RACY_FAST_EXTRACTOR_BODY = `
const buf = new SharedArrayBuffer(4);
Atomics.wait(new Int32Array(buf), 0, 0, Number(process.env.RACY_EXTRACTOR_MS || 250));
process.stdout.write(JSON.stringify({ pendingMarkers: [], alreadyAnalyzed: [], sessionId: 's-t015-race' }));
`;

function writeFakeExtractor(root, body) {
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'index', 'extract-image.mjs'), body);
}

function noUnhandledRejection(stderr) {
  assert.doesNotMatch(
    stderr,
    /UnhandledPromise/i,
    `async extractor plumbing must never leak an unhandled rejection; stderr:\n${stderr}`,
  );
}

check('15 (TASK-015): extractor sleeping past the 3s self-deadline is cancelled; hook exits 0 in time', () => {
  const cwd = makeProjectRoot();
  writeFakeExtractor(cwd, SLOW_EXTRACTOR_BODY);
  const startedFile = path.join(cwd, 'extractor-started.txt');
  const doneFile = path.join(cwd, 'extractor-done.txt');
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const startedAt = Date.now();
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-t015-slow',
  }, cwd, {
    UKIT_HOOK_DEADLINE_MS: '3000',
    FAKE_EXTRACTOR_STARTED: startedFile,
    FAKE_EXTRACTOR_DONE: doneFile,
  });
  const elapsedMs = Date.now() - startedAt;
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(
    elapsedMs < 5000,
    `hook must exit by its 3s self-deadline (took ${elapsedMs}ms); stderr=${res.stderr}`,
  );
  assert.ok(fs.existsSync(startedFile), 'slow extractor must have been spawned');
  assert.ok(
    !fs.existsSync(doneFile),
    'sleeping extractor child must be cancelled by the deadline, never allowed to finish',
  );
  assert.match(res.stderr, /extractor/, 'deadline kill must leave a bounded diagnostic');
  noUnhandledRejection(res.stderr);
});

check('16 (TASK-015): malformed extractor output -> bounded visible diagnostic, still exit 0', () => {
  const cwd = makeProjectRoot();
  writeFakeExtractor(cwd, TRUNCATED_JSON_EXTRACTOR_BODY);
  // Path does not exist on disk; with the extractor's output unusable the
  // marker set stays empty, so the hook must degrade to the unresolved advisory.
  const imgPath = path.join(cwd, 'missing.png');
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-t015-bad',
  }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.match(res.stderr, /extractor call skipped/);
  assert.ok(
    res.stderr.includes('{"pendingMarkers"'),
    `diagnostic must surface a bounded excerpt of the malformed output; stderr=${res.stderr}`,
  );
  assert.ok(res.stderr.length < 2000, `diagnostic must stay bounded; got ${res.stderr.length} chars`);
  assert.match(res.stdout, /did not resolve/, 'malformed extractor output must degrade to the unresolved-path advisory');
});

check('17 (TASK-015): child exiting before the abort window yields one clean result, no unhandled rejection', () => {
  const cwd = makeProjectRoot();
  writeFakeExtractor(cwd, RACY_FAST_EXTRACTOR_BODY);
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  // Abort fires at deadline-500ms = 300ms; child finishes at 250ms — close wins.
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-t015-race-a',
  }, cwd, { UKIT_HOOK_DEADLINE_MS: '800', RACY_EXTRACTOR_MS: '250' });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  noUnhandledRejection(res.stderr);
  // Exactly one coherent outcome: the unresolved advisory (extractor armed no
  // new markers for an existing path) — never a crash or garbled double output.
  assert.match(res.stdout, /UKIT VISION ROUTE/);
});

check('18 (TASK-015): abort firing as the child exits is settled exactly once, exit 0', () => {
  const cwd = makeProjectRoot();
  writeFakeExtractor(cwd, RACY_FAST_EXTRACTOR_BODY);
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  // Abort fires at max(250, 500-500)=250ms — the same moment the 250ms child
  // exits. Whether abort or close wins the race must be invisible to the caller:
  // one settled result, bounded diagnostic at most, exit 0, no unhandled rejection.
  const startedAt = Date.now();
  const res = runHookJson(TEMPLATE_HOOK, {
    prompt: `xem giúp ${imgPath}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-t015-race-b',
  }, cwd, { UKIT_HOOK_DEADLINE_MS: '500', RACY_EXTRACTOR_MS: '250' });
  const elapsedMs = Date.now() - startedAt;
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  noUnhandledRejection(res.stderr);
  assert.ok(res.stderr.length < 2000, 'diagnostics must stay bounded');
  assert.ok(elapsedMs < 3000, `hook must not linger after the abort window (took ${elapsedMs}ms)`);
});

// ---------------------------------------------------------------------------
// TASK-015 fix round 1 (R4.5 review) — hot-path fs must not park the loop
// Removing execFileSync/Atomics.wait left the same deadline-blindness one layer
// down: a synchronous fs call parks the event loop, so the unref'd self-deadline
// can never fire while a project filesystem stalls. These checks slow every
// hook-authored sync fs call and assert the hook still ends inside a bound
// derived from its own self-deadline.
// ---------------------------------------------------------------------------
const SLOW_FS_PRELOAD = path.join(worktreeRoot, 'tests', 'hooks', 'fixtures', 'slow-sync-fs-preload.cjs');

function runHookWithDeadline(hookPath, input, cwd, envOverlay = {}, timeoutMs = 8000) {
  const startedAt = Date.now();
  const baseEnv = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
  delete baseEnv.ANTHROPIC_BASE_URL;
  delete baseEnv.OPENAI_BASE_URL;
  const result = spawnSync('bash', [hookPath], {
    cwd,
    env: {
      ...baseEnv,
      NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
      SLOW_SYNC_FS_MS: '6000',
      SLOW_SYNC_FS_ROOT: cwd,
      ...envOverlay,
    },
    input,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    elapsedMs: Date.now() - startedAt,
    timedOut: result.error?.code === 'ETIMEDOUT' || result.signal === 'SIGKILL',
  };
}

check('19 (TASK-015 fix): stalled payload read cannot outlive the self-deadline', () => {
  const cwd = makeProjectRoot();
  const res = runInlineNodeWithDeadline(VISION_NODE_PROGRAM, JSON.stringify({
    prompt: 'no image here',
    session_id: 's-t015f-payload-stall',
  }), cwd, {
    UKIT_HOOK_DEADLINE_MS: '2000',
  });


  assert.ok(!res.timedOut, 'hook never exited — the test-side SIGKILL bound caught the stall');
  assert.equal(res.status, 0, `hooks fail open; stderr=${res.stderr}`);
  assert.ok(
    res.elapsedMs < 3500,
    `a stalled payload read must not outlive the 2s self-deadline (took ${res.elapsedMs}ms)`,
  );
});

check('20 (TASK-015 fix): stalled path probes / gateway checks cannot outlive the self-deadline', () => {
  const cwd = makeProjectRoot();
  const imgPath = path.join(cwd, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  // Two prompt-derived local paths plus the gateway probe on the routing path:
  // every one of them is a sync fs call in the un-fixed hook.
  const input = JSON.stringify({
    prompt: `review ${imgPath} and ${path.join(cwd, 'other.png')}`,
    transcript_path: path.join(worktreeRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl'),
    session_id: 's-t015f-probe-stall',
  });
  const res = runInlineNodeWithDeadline(VISION_NODE_PROGRAM, input, cwd, {
    UKIT_HOOK_DEADLINE_MS: '2000',
    PROJECT_ROOT: cwd,
  });
  assert.ok(!res.timedOut, 'hook never exited — the test-side SIGKILL bound caught the stall');
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(
    res.elapsedMs < 3500,
    `stalled path/gateway probes must not outlive the 2s self-deadline (took ${res.elapsedMs}ms)`,
  );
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
