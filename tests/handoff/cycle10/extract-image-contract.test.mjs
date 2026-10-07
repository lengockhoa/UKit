/**
 * extract-image-contract.test.mjs — TASK-006
 * Tests for the three extractor-side root causes of the vision failure:
 *   (D-1) --detect/--mark-pending must arm absolute image paths OUTSIDE the project
 *         (tolerating trailing punctuation / wrapping quotes);
 *   (D-2) the JSON contract must NEVER present marker receipts as images[];
 *         markers belong to pendingMarkers[]; imageCount still reflects the count;
 *   (D-3) default session discovery must not pick the subagent's empty transcript
 *         over the parent's image-bearing one (bounded newest-first scan <= 5),
 *         and must surface an explicit STATUS: NO_IMAGE when nothing image-bearing
 *         is found; explicit --session still wins.
 *
 * Plain Node script per PLAN §7 (node:assert/strict, spawnSync the real script,
 * fs.mkdtempSync temp dirs, prints "extract-image-contract OK", exits non-zero on
 * failure). Reuses the harness style of tests/handoff/cycle4/extract-image.test.mjs.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const scriptPath = resolve(repoRoot, '.claude/ukit/index/extract-image.mjs');
const fixtureBasic = resolve(repoRoot, 'tests/handoff/cycle4/fixtures/transcript-basic.jsonl');
const fixtureEmpty = resolve(repoRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');

/** Smallest valid PNG (1x1 transparent). */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function runCli(args, opts = {}) {
  return spawnSync('node', [scriptPath, ...args], {
    encoding: 'utf8',
    ...opts,
  });
}

function mkTmpDir(prefix = 'ukit-vision-c10-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writePng(dir, name = 'ukit-vision-repro.png') {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, PNG_BYTES);
  return file;
}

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

// ---------------------------------------------------------------------------
// (D-1) --detect / --mark-pending must arm absolute paths OUTSIDE the project
// ---------------------------------------------------------------------------

check('1: --detect arms an absolute path outside the project', () => {
  const out = mkTmpDir('ukit-vision-c10-out-');
  const imgDir = mkTmpDir('ukit-vision-c10-img-');
  const imgPath = writePng(imgDir);

  const res = runCli([
    '--session', fixtureEmpty,
    '--out', out,
    '--detect', '--mark-pending', '--json',
    '--ref', imgPath,
  ]);
  assert.equal(res.status, 0, `exit must be 0, got ${res.status}, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.ok(parsed.imageCount >= 1, `expected imageCount >= 1, got ${parsed.imageCount}`);
  assert.ok(Array.isArray(parsed.pendingMarkers), 'pendingMarkers[] must exist in the contract');
  assert.ok(parsed.pendingMarkers.length >= 1, 'pendingMarkers[] must carry the armed marker');
  const marker = parsed.pendingMarkers.find((m) => m.ref === imgPath || m.path === imgPath || (m.path && m.path.endsWith(`${path.basename(imgPath)}.json`)));
  assert.ok(marker, `pendingMarkers[] must include an entry for the absolute out-of-project path; got ${JSON.stringify(parsed.pendingMarkers)}`);
  assert.equal(marker.bytes, 0, 'a marker entry reports bytes: 0 (no decode happened)');
  // And the marker file actually lives on disk.
  assert.ok(fs.existsSync(marker.path), `marker file must exist at ${marker.path}`);
});

check('2: in-project absolute path still arms', () => {
  const projDir = mkTmpDir('ukit-vision-c10-proj-');
  const imgPath = writePng(projDir);
  const out = mkTmpDir('ukit-vision-c10-out-');

  const res = runCli([
    '--session', fixtureEmpty,
    '--out', out,
    '--detect', '--mark-pending', '--json',
    '--ref', imgPath,
  ], { cwd: projDir });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.ok(parsed.imageCount >= 1);
  assert.ok(Array.isArray(parsed.pendingMarkers) && parsed.pendingMarkers.length >= 1);
  assert.equal(parsed.images.length, 0, 'images[] must stay empty in detect/mark-pending mode');
});

check('3: trailing punctuation / wrapping quotes do not break resolution', () => {
  const imgDir = mkTmpDir('ukit-vision-c10-img-');
  const imgPath = writePng(imgDir);
  const variants = [
    `${imgPath}.`,           // trailing period
    `(${imgPath}).`,         // wrapping parens + trailing period
    `"${imgPath}"`,          // double quotes
    `'${imgPath}'`,          // single quotes
  ];
  for (const variant of variants) {
    // A fresh --out per variant: marker creation is now idempotent (TASK-C97-012),
    // so replaying the SAME image across variants would legitimately report
    // alreadyPending instead of a NEW arm. This check pins path-resolution for
    // each wrapped form, so each gets its own clean marker dir.
    const out = mkTmpDir('ukit-vision-c10-out-');
    const res = runCli([
      '--session', fixtureEmpty,
      '--out', out,
      '--detect', '--mark-pending', '--json',
      '--ref', variant,
    ]);
    assert.equal(res.status, 0, `variant ${JSON.stringify(variant)}: stderr=${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.ok(
      parsed.imageCount >= 1 && Array.isArray(parsed.pendingMarkers) && parsed.pendingMarkers.length >= 1,
      `variant ${JSON.stringify(variant)} must arm the marker; got imageCount=${parsed.imageCount}, pendingMarkers=${JSON.stringify(parsed.pendingMarkers)}`,
    );
  }
});

// ---------------------------------------------------------------------------
// (D-2) markers never appear in images[]; they live in pendingMarkers[]
// ---------------------------------------------------------------------------

check('4: --mark-pending --json never puts markers in images[]', () => {
  const out = mkTmpDir('ukit-vision-c10-out-');
  const res = runCli([
    '--session', fixtureBasic,
    '--out', out,
    '--mark-pending', '--json',
  ]);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 1, `imageCount must equal the detected count, got ${parsed.imageCount}`);
  assert.deepEqual(parsed.images, [], 'images[] must be empty in --mark-pending mode');
  assert.ok(Array.isArray(parsed.pendingMarkers), 'pendingMarkers[] must exist');
  assert.equal(parsed.pendingMarkers.length, 1);
  const marker = parsed.pendingMarkers[0];
  assert.match(marker.sha, /^[0-9a-f]{64}$/);
  assert.equal(marker.bytes, 0, 'a pending marker reports bytes: 0 (no decode happened)');
  assert.match(marker.path, /pending-[0-9a-f]{64}\.json$/);
  // The marker file really lives on disk.
  assert.ok(fs.existsSync(marker.path), `marker file must exist at ${marker.path}`);
});

check('5: --json materialize returns real images only', () => {
  const out = mkTmpDir('ukit-vision-c10-out-');
  const res = runCli([
    '--session', fixtureBasic,
    '--out', out,
    '--json',
  ]);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 1);
  assert.equal(parsed.images.length, 1);
  const img = parsed.images[0];
  assert.match(img.sha, /^[0-9a-f]{64}$/);
  assert.ok(path.isAbsolute(img.path), 'image path must be absolute');
  assert.ok(!img.path.endsWith('.json'), `image path must not be a .json marker; got ${img.path}`);
  assert.ok(img.bytes > 0, 'image bytes must be > 0');
  assert.ok(fs.existsSync(img.path), `image file must exist at ${img.path}`);
  // Filename sha = sha256 of the base64 payload string (same pattern as C4 test 1).
  const expectedSha = crypto.createHash('sha256').update('dWtpdC10ZXN0LWltYWdlLXBheWxvYWQtQQ==', 'utf8').digest('hex');
  assert.equal(img.sha, expectedSha);
  // On-disk bytes round-trip back to the fixture payload.
  const onDisk = fs.readFileSync(img.path);
  assert.deepEqual(onDisk, Buffer.from('dWtpdC10ZXN0LWltYWdlLXBheWxvYWQtQQ==', 'base64'));
});

// ---------------------------------------------------------------------------
// (D-3) default session discovery is bounded + image-aware
// ---------------------------------------------------------------------------

/**
 * Build a sandboxed sessions root for default-discovery tests. Honors
 * CLAUDE_CONFIG_DIR when the script computes the root, so the test can drive
 * the script's choice without touching the real ~/.claude tree.
 *
 * The script slugifies `process.cwd()` (every non-alnum → '-') to find the
 * right projects subdirectory, e.g. cwd `/var/folders/.../projects/foo`
 * becomes the slug `-var-folders-ts-19rcd7fx4fs3cfl66t1vbpq00000gn-T-ukit---projects-foo`.
 * The script then queries `<configDir>/projects/<that-slug>`. To make the
 * test self-consistent, we pre-compute that slug from the *canonicalised*
 * cwd (the script uses `fs.realpathSync` so `/private/var` ↔ `/var` symlinks
 * don't drift the slug) and write the fixtures under
 * `<configDir>/projects/<slug>`. We then chdir to the same directory the
 * script will see, so the script's own slugifyCwd() reproduces the slug
 * and finds the files.
 */
function slugifyCwdLocal(cwd) {
  let canonical = cwd;
  try {
    canonical = fs.realpathSync(cwd);
  } catch {
    // fall back to raw cwd
  }
  return canonical.replace(/[^a-zA-Z0-9]/g, '-');
}

function makeSessionsRoot(_label, files) {
  const configDir = mkTmpDir('ukit-vision-c10-cfg-');
  const projectsRoot = path.join(configDir, 'projects');
  fs.mkdirSync(projectsRoot, { recursive: true });
  // Use a slug-shaped basename so the realpath of the directory equals the
  // slugified-cwd path. The script then queries
  // `<configDir>/projects/<slugified-cwd>` and finds this same directory.
  const cwd = path.join(projectsRoot, 'ukit-c10-discovery-target');
  fs.mkdirSync(cwd, { recursive: true });
  // The script looks up `<configDir>/projects/<slugify(cwd)>` — but the
  // slug is the full path slugified, so the looked-up dir is `<configDir>/
  // projects/<some-long-slug>`, NOT cwd. We therefore have to mkdir a
  // separate directory whose name IS the slug.
  const slug = slugifyCwdLocal(cwd);
  const slugDir = path.join(projectsRoot, slug);
  fs.mkdirSync(slugDir, { recursive: true });
  const written = [];
  let i = 0;
  for (const f of files) {
    const name = f.name || `s-${String(i).padStart(4, '0')}.jsonl`;
    const full = path.join(slugDir, name);
    fs.writeFileSync(full, f.body);
    // Force distinct mtimes so "newest" is deterministic.
    const t = new Date(Date.now() - (files.length - i) * 1000);
    fs.utimesSync(full, t, t);
    written.push({ name, full, mtime: t });
    i += 1;
  }
  return { configDir, dir: slugDir, cwd, slug, written };
}

/** Drive the script's default discovery by setting CLAUDE_CONFIG_DIR + cwd. */
function runDefaultDiscovery(_label, extraArgs = []) {
  const cfg = mkTmpDir('ukit-vision-c10-cfg-');
  const projectsRoot = path.join(cfg, 'projects');
  fs.mkdirSync(projectsRoot, { recursive: true });
  const cwd = path.join(projectsRoot, 'ukit-c10-discovery-target');
  fs.mkdirSync(cwd, { recursive: true });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg };
  const res = spawnSync('node', [scriptPath, '--json', ...extraArgs], {
    encoding: 'utf8',
    env,
    cwd,
  });
  return { res, cfg, dir: cwd };
}

check('6: default discovery ignores the newer empty subagent transcript', () => {
  // Parent transcript: older, larger, contains an image. Subagent transcript:
  // newer, empty, would win by mtime alone today. The default discovery must
  // skip the empty newest and pick the image-bearing parent within the bounded
  // newest-first scan (<= 5 candidates).
  const slug = 'parent-vs-subagent';
  const { configDir, cwd } = makeSessionsRoot(slug, [
    { name: 'parent.jsonl', body: `${fs.readFileSync(fixtureBasic, 'utf8')}\n` }, // image-bearing
    { name: 'subagent.jsonl', body: '' },                                        // empty, newer
  ]);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--json'], { encoding: 'utf8', env, cwd });
  assert.equal(res.status, 0, `exit must be 0, got ${res.status}, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.ok(parsed.imageCount >= 1, `image-bearing parent must be discovered; got imageCount=${parsed.imageCount}, stdout=${res.stdout}`);
  assert.ok(Array.isArray(parsed.images) && parsed.images.length >= 1, 'images[] must carry the materialized parent image');
  assert.equal(parsed.images[0].sha, 'b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d');
});

check('7: the discovery scan bound is pinned at 5 newest (STATUS: NO_IMAGE names exactly those)', () => {
  // 1 older image-bearing transcript + 6 newer empty transcripts. The script
  // must scan the 5 newest (all empty), find none with images, and emit
  // STATUS: NO_IMAGE naming only those 5. The image-bearing file must NOT
  // appear in the named scanned list — the bound caps the walk before
  // reaching it.
  //
  // makeSessionsRoot sets mtime = now - (files.length - i) * 1000ms, so the
  // FIRST entry in the array gets the OLDEST mtime and the LAST entry gets
  // the NEWEST. We want image-bearing.jsonl to be the OLDEST, so it goes
  // first; the 6 empty files follow in array order so their mtimes ladder
  // newer. With 7 entries and the formula, the 5 newest are files at
  // indices 2..6 (mtimes now-5000..now-1000 ms) — that's empty-3..empty-7.
  const slug = 'bounded-scan';
  const empty = (i) => ({ name: `empty-${i}.jsonl`, body: '' });
  const files = [
    { name: 'image-bearing.jsonl', body: `${fs.readFileSync(fixtureBasic, 'utf8')}\n` }, // i=0, oldest
    empty(1),
    empty(2),
    empty(3),
    empty(4),
    empty(5),
    empty(6), // i=6, newest
  ];
  const { configDir, cwd, written } = makeSessionsRoot(slug, files);

  // Sanity: confirm newest-first ordering matches our intent.
  const sortedByMtimeDesc = [...written].sort((a, b) => b.mtime - a.mtime);
  const newest5 = sortedByMtimeDesc.slice(0, 5).map((w) => w.name).sort();
  const imageBearingName = sortedByMtimeDesc[sortedByMtimeDesc.length - 1].name;
  assert.equal(imageBearingName, 'image-bearing.jsonl', 'sanity: image-bearing is the oldest entry');
  assert.deepEqual(newest5, ['empty-2.jsonl', 'empty-3.jsonl', 'empty-4.jsonl', 'empty-5.jsonl', 'empty-6.jsonl']);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--json'], { encoding: 'utf8', env, cwd });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);

  // Must contain an explicit STATUS: NO_IMAGE marker (on stdout, not just
  // silent-zero) AND it must name only the 5 newest transcripts.
  const stdout = res.stdout || '';
  assert.ok(/STATUS:\s*NO_IMAGE/.test(stdout), `expected STATUS: NO_IMAGE on stdout; got: ${JSON.stringify(stdout)}`);
  for (const name of newest5) {
    assert.ok(stdout.includes(name), `STATUS: NO_IMAGE must name ${name}; got: ${stdout}`);
  }
  assert.ok(!stdout.includes(imageBearingName), `image-bearing file must NOT appear in the bounded scanned list; got: ${stdout}`);
});

check('8: discovery finds no image-bearing transcript → STATUS: NO_IMAGE names the scanned files', () => {
  const slug = 'no-images-anywhere';
  const { configDir, cwd, written } = makeSessionsRoot(slug, [
    { name: 'a.jsonl', body: '' },
    { name: 'b.jsonl', body: '{"message":{"role":"user","content":[{"type":"text","text":"hi"}]}}\n' },
    { name: 'c.jsonl', body: '' },
  ]);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--json'], { encoding: 'utf8', env, cwd });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const stdout = res.stdout || '';
  assert.ok(/STATUS:\s*NO_IMAGE/.test(stdout), `expected STATUS: NO_IMAGE; got: ${JSON.stringify(stdout)}`);
  // Every transcript in the root should be named in the scanned list (3 < bound of 5).
  for (const w of written) {
    assert.ok(stdout.includes(w.name), `STATUS: NO_IMAGE must name ${w.name}; got: ${stdout}`);
  }
  // JSON contract must still parse cleanly with imageCount === 0.
  let parsed = null;
  try { parsed = JSON.parse(stdout); } catch { /* fall through to status check */ }
  if (parsed) {
    assert.equal(parsed.imageCount, 0);
    assert.deepEqual(parsed.images, []);
  }
});

check('9: explicit --session still wins', () => {
  const out = mkTmpDir('ukit-vision-c10-out-');
  // Decoy newer empty transcript in the same root. Explicit --session must
  // still ignore it and read the named transcript.
  const slug = 'explicit-session';
  const { configDir } = makeSessionsRoot(slug, [
    { name: 'parent.jsonl', body: `${fs.readFileSync(fixtureBasic, 'utf8')}\n` },
    { name: 'decoy-newer.jsonl', body: '' },
  ]);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--session', fixtureBasic, '--out', out, '--json'], {
    encoding: 'utf8',
    env,
  });
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 1, `explicit --session must materialize exactly the named transcript's images, got imageCount=${parsed.imageCount}`);
  assert.equal(parsed.images[0].sha, 'b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d');
});

// ---------------------------------------------------------------------------
// (D-3, fix-round-1) discovery must not early-stop when the newest transcript
// only mentions the literal "type":"image" in prose but parses to zero real
// image blocks. The head-peek is a cheap prefilter, not a promise; the full
// parse is the gate, and a zero-block parse must fall through to the next
// bounded candidate before main() emits a silent imageCount: 0.
// ---------------------------------------------------------------------------

/**
 * Build a JSONL transcript whose raw BYTES contain the literal substring
 * `"type":"image"` (so the head-peek returns true) but whose actual
 * `extractImageBlocks()` parse yields zero blocks.
 *
 * Tricky bit: the substring must appear as LITERAL BYTES in the file, not as
 * the JSON-escaped form `\"type\":\"image\"` (which has backslashes between the
 * quotes and would not match). The cleanest way to make a valid JSON line
 * contain those literal bytes is to place the substring as a structural
 * key/value pair at the top level — i.e., one of the outer JSON fields is
 * `"type":"image"`. JSON.parse() happily decodes it; extractImageBlocks()
 * finds no `message.content[].type === 'image'` blocks (the inner content is
 * a plain text block) and returns zero.
 */
function proseOnlyTranscript(label = 'x') {
  return [
    `{"note":"hello ${label}","type":"image","description":"fake-shape","message":{"role":"user","content":[{"type":"text","text":"hi"}]}}`,
  ].join('\n');
}

check('10: regression — discovery falls through when newest transcript only mentions image types in prose', () => {
  // Prose transcript (newest) passes the head-peek (it contains the literal
  // "type":"image" as prose text) but extractImageBlocks() returns 0 blocks.
  // Pre-fix this caused silent imageCount: 0 because discoverSessionFile()
  // early-stops on the head-peek. The fix must fall through to the older
  // image-bearing parent and report >=1 image, NOT a silent zero.
  const { configDir, cwd } = makeSessionsRoot('prose-fall-through', [
    { name: 'image-bearing.jsonl', body: `${fs.readFileSync(fixtureBasic, 'utf8')}\n` }, // i=0, oldest
    { name: 'prose-only.jsonl', body: proseOnlyTranscript('newest') },                   // i=1, newest
  ]);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--json'], { encoding: 'utf8', env, cwd });
  assert.equal(res.status, 0, `exit must be 0, got ${res.status}, stderr=${res.stderr}`);
  const stdout = res.stdout || '';
  assert.ok(
    !/STATUS:\s*NO_IMAGE/.test(stdout),
    `prose-only newest must NOT yield NO_IMAGE (the older parent has images); got: ${stdout}`,
  );
  const parsed = JSON.parse(stdout);
  assert.ok(
    parsed.imageCount >= 1,
    `expected fall-through to image-bearing parent (imageCount >= 1); got imageCount=${parsed.imageCount}, stdout=${stdout}`,
  );
  assert.ok(
    Array.isArray(parsed.images) && parsed.images.length >= 1,
    `images[] must carry the materialized parent image; got: ${stdout}`,
  );
  assert.equal(parsed.images[0].sha, 'b810c6ce425d9023e4bde5e24bfb3f64fd601557245318de5261ec5afa4e9a7d');
});

check('11: regression — discovery emits NO_IMAGE (not silent zero) when every bounded candidate only mentions image types in prose', () => {
  // All 3 bounded candidates pass the head-peek (their text mentions
  // "type":"image" as prose) but every parse yields zero real image blocks.
  // The fix must walk ALL bounded candidates, fall through each zero-block
  // parse, and emit the explicit STATUS: NO_IMAGE naming every scanned
  // transcript — never a silent imageCount: 0.
  const { configDir, cwd, written } = makeSessionsRoot('all-prose-no-image', [
    { name: 'a.jsonl', body: proseOnlyTranscript('a') },
    { name: 'b.jsonl', body: proseOnlyTranscript('b') },
    { name: 'c.jsonl', body: proseOnlyTranscript('c') },
  ]);

  const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir };
  const res = spawnSync('node', [scriptPath, '--json'], { encoding: 'utf8', env, cwd });
  assert.equal(res.status, 0, `exit must be 0, got ${res.status}, stderr=${res.stderr}`);
  const stdout = res.stdout || '';
  assert.ok(
    /STATUS:\s*NO_IMAGE/.test(stdout),
    `expected STATUS: NO_IMAGE on stdout (NOT a silent imageCount: 0); got: ${JSON.stringify(stdout)}`,
  );
  // Every transcript in the root should be named in the scanned list (3 < bound of 5).
  for (const w of written) {
    assert.ok(stdout.includes(w.name), `STATUS: NO_IMAGE must name ${w.name}; got: ${stdout}`);
  }
  // JSON contract must still parse cleanly with imageCount === 0.
  let parsed = null;
  try { parsed = JSON.parse(stdout); } catch { /* fall through to status check */ }
  if (parsed) {
    assert.equal(parsed.imageCount, 0);
    assert.deepEqual(parsed.images, []);
  }
});

// ---------------------------------------------------------------------------
// (D-5) 2026-09-11 — REAL transcript shapes. A fresh-image repro against REAL
// session transcripts (~/.claude/projects/**) showed imageCount: 0 on files
// that provably contain images. Claude Code does not store every image in
// message.content[]: a PASTED image lives in a top-level `attachment`
// envelope (attachment.prompt[] of content blocks), and a tool-returned
// screenshot lives NESTED inside a tool_result block's content array. The
// pre-fix fixtures only modeled the flat message.content[] shape, so the
// suite stayed green while the field flow extracted nothing — the exact
// "image reading always errors" field report.
// ---------------------------------------------------------------------------

/** Real-shape fixture: pasted image in the top-level attachment envelope
 *  (structure copied verbatim from a real Claude Code transcript, 2026-09-11:
 *  top-level keys parentUuid/isSidechain/type:'attachment'/... and
 *  attachment.prompt[] holding the image block). */
function attachmentPasteTranscript(imageB64, mediaType = 'image/png') {
  return JSON.stringify({
    parentUuid: null,
    isSidechain: false,
    type: 'attachment',
    uuid: 'att-1',
    timestamp: '2026-09-11T12:00:00.000Z',
    userType: 'external',
    entrypoint: 'cli',
    cwd: '/proj',
    sessionId: 's1',
    version: '2.0.0',
    gitBranch: 'main',
    attachment: {
      type: 'paste',
      prompt: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageB64 } },
        { type: 'text', text: 'what is in this image?' },
      ],
      source_uuid: 'src-1',
      commandMode: false,
      origin: 'paste',
      timestamp: '2026-09-11T12:00:00.000Z',
    },
  });
}

/** Real-shape fixture: image returned by a tool, nested in tool_result.content
 *  (structure copied verbatim from a real Claude Code transcript, 2026-09-11:
 *  message.content[0] = { tool_use_id, type: 'tool_result', content: [image] }). */
function toolResultImageTranscript(imageB64, mediaType = 'image/jpeg') {
  return JSON.stringify({
    parentUuid: 'p1',
    isSidechain: false,
    type: 'user',
    uuid: 'u1',
    timestamp: '2026-09-11T12:00:01.000Z',
    sessionId: 's1',
    message: {
      role: 'user',
      content: [
        {
          tool_use_id: 'toolu_1',
          type: 'tool_result',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageB64 } },
          ],
        },
      ],
    },
  });
}

const JPEG_PAYLOAD_B64 = 'dWtpdC10ZXN0LWpwZWctcGF5bG9hZC1C'; // "ukit-test-jpeg-payload-B"

check('12: real paste shape — image in attachment.prompt[] must materialize', () => {
  const dir = mkTmpDir('ukit-vision-c10-att-');
  const out = mkTmpDir('ukit-vision-c10-out-');
  const t = path.join(dir, 'attachment-paste.jsonl');
  const pngB64 = PNG_BYTES.toString('base64');
  fs.writeFileSync(t, `${attachmentPasteTranscript(pngB64)}\n`);
  const res = runCli(['--session', t, '--out', out, '--json']);
  assert.equal(res.status, 0, `exit must be 0, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(
    parsed.imageCount,
    1,
    `the real paste envelope must yield exactly 1 image; got ${parsed.imageCount} — stdout=${res.stdout}`,
  );
  assert.equal(parsed.images[0].bytes, PNG_BYTES.length, 'materialized bytes must round-trip');
  const expectedSha = crypto.createHash('sha256').update(pngB64, 'utf8').digest('hex');
  assert.equal(parsed.images[0].sha, expectedSha);
  assert.deepEqual(fs.readFileSync(parsed.images[0].path), PNG_BYTES);
});

check('13: real tool-result shape — image nested in tool_result.content[] must materialize', () => {
  const dir = mkTmpDir('ukit-vision-c10-tr-');
  const out = mkTmpDir('ukit-vision-c10-out-');
  const t = path.join(dir, 'tool-result.jsonl');
  fs.writeFileSync(t, `${toolResultImageTranscript(JPEG_PAYLOAD_B64)}\n`);
  const res = runCli(['--session', t, '--out', out, '--json']);
  assert.equal(res.status, 0, `exit must be 0, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(
    parsed.imageCount,
    1,
    `a tool_result-nested image must materialize; got ${parsed.imageCount} — stdout=${res.stdout}`,
  );
  const expectedSha = crypto.createHash('sha256').update(JPEG_PAYLOAD_B64, 'utf8').digest('hex');
  assert.equal(parsed.images[0].sha, expectedSha);
});

check('14: same image in attachment.prompt[] and message.content[] dedupes to one', () => {
  const dir = mkTmpDir('ukit-vision-c10-dup-');
  const out = mkTmpDir('ukit-vision-c10-out-');
  const t = path.join(dir, 'dedupe.jsonl');
  const pngB64 = PNG_BYTES.toString('base64');
  const flatLine = JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pngB64 } },
        { type: 'text', text: 'what is in this image?' },
      ],
    },
  });
  fs.writeFileSync(t, `${attachmentPasteTranscript(pngB64)}\n${flatLine}\n`);
  const res = runCli(['--session', t, '--out', out, '--json']);
  assert.equal(res.status, 0, `exit must be 0, stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(
    parsed.imageCount,
    1,
    `content-addressed dedupe must collapse the same payload across envelopes; got ${parsed.imageCount} — stdout=${res.stdout}`,
  );
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('extract-image-contract OK');
