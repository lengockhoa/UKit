/**
 * extract-image.test.mjs
 * Tests for TASK-002: extract-image.mjs — materialise transcript images + mark pending.
 * Plain Node script, node:assert/strict, exits non-zero on failure, prints
 * "extract-image OK" on success. NOT a vitest spec (vitest.config.js excludes
 * '**\/tests/handoff/**').
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const scriptPath = resolve(repoRoot, '.claude/ukit/index/extract-image.mjs');
const mirrorPath = resolve(repoRoot, 'template_project/.claude/ukit/index/extract-image.mjs');
const fixturesDir = resolve(__dirname, 'fixtures');
const fixtureBasic = path.join(fixturesDir, 'transcript-basic.jsonl');
const fixtureMessy = path.join(fixturesDir, 'transcript-messy.jsonl');
const fixtureEmpty = path.join(fixturesDir, 'transcript-empty.jsonl');

// base64 payloads embedded in the fixtures — kept here so tests can assert
// on decoded content / sha independently of reading+parsing the fixture.
const B64_A = 'dWtpdC10ZXN0LWltYWdlLXBheWxvYWQtQQ==';
const B64_B = 'dWtpdC10ZXN0LWltYWdlLXBheWxvYWQtQi1sb25nZXItY29udGVudA==';
const B64_TIFF = 'dWtpdC10ZXN0LXRpZmYtcGF5bG9hZA==';

const shaOf = (b64) => crypto.createHash('sha256').update(b64, 'utf8').digest('hex');
const SHA_A = shaOf(B64_A);
const SHA_B = shaOf(B64_B);
const SHA_TIFF = shaOf(B64_TIFF);

function runCli(args) {
  return spawnSync('node', [scriptPath, ...args], { encoding: 'utf8' });
}

function mkTmpOut() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-test-'));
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
// Test 1: extracts one png
// ---------------------------------------------------------------------------
check('1: extracts one png', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureBasic, '--out', out]);
  assert.equal(res.status, 0, `exit code must be 0, got ${res.status}, stderr=${res.stderr}`);
  const files = fs.readdirSync(out);
  assert.equal(files.length, 1, `expected 1 file, got ${files.length}: ${files.join(',')}`);
  assert.equal(files[0], `${SHA_A}.png`);
  const decoded = fs.readFileSync(path.join(out, files[0]));
  assert.deepEqual(decoded, Buffer.from(B64_A, 'base64'), 'decoded bytes must equal fixture payload');
});

// ---------------------------------------------------------------------------
// Test 2: --detect counts without writing
// ---------------------------------------------------------------------------
check('2: --detect counts without writing', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureBasic, '--out', out, '--detect']);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /imageCount:\s*1/);
  const files = fs.readdirSync(out);
  assert.equal(files.length, 0, 'out dir must stay empty in --detect mode');
});

// ---------------------------------------------------------------------------
// Test 3: --json shape is stable
// ---------------------------------------------------------------------------
check('3: --json shape is stable', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureBasic, '--out', out, '--json']);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(typeof parsed.imageCount, 'number');
  assert.ok(Array.isArray(parsed.images));
  assert.equal(parsed.images.length, parsed.imageCount);
  for (const img of parsed.images) {
    assert.match(img.sha, /^[0-9a-f]{64}$/, 'sha must be 64 hex chars');
    assert.ok(path.isAbsolute(img.path), 'path must be absolute');
    assert.equal(typeof img.mediaType, 'string');
    assert.ok(img.bytes > 0, 'bytes must be > 0');
  }
});

// ---------------------------------------------------------------------------
// Test 4: --mark-pending writes one marker per image, no decode
// ---------------------------------------------------------------------------
check('4: --mark-pending writes one marker per image, no decode', () => {
  const out = mkTmpOut();
  const jsonRes = runCli(['--session', fixtureBasic, '--out', out, '--json']);
  assert.equal(jsonRes.status, 0);
  const jsonShaSet = new Set(JSON.parse(jsonRes.stdout).images.map((i) => i.sha));
  // clean the out dir between runs so the marker run starts fresh
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  const res = runCli(['--session', fixtureBasic, '--out', out, '--mark-pending', '--session-id', 'basic']);
  assert.equal(res.status, 0);
  const markerDir = path.join(out, 'basic');
  const entries = fs.readdirSync(markerDir);
  assert.equal(entries.length, 1);
  assert.equal(entries[0], `pending-${SHA_A}.json`);
  assert.ok(jsonShaSet.has(SHA_A), 'marker sha must equal the --json sha for the same input');

  // no image files (.png etc) anywhere under out
  const walkFiles = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]
    );
  const allFiles = walkFiles(out);
  const imageFiles = allFiles.filter((f) => /\.(png|jpg|gif|webp)$/.test(f));
  assert.equal(imageFiles.length, 0, 'no .png file should be written by --mark-pending');
});

// ---------------------------------------------------------------------------
// Test 5: marker sha === image filename sha (the most important test)
// ---------------------------------------------------------------------------
check('5: marker sha === image filename sha', () => {
  const outExtract = mkTmpOut();
  const extractRes = runCli(['--session', fixtureBasic, '--out', outExtract]);
  assert.equal(extractRes.status, 0);
  const [imageFile] = fs.readdirSync(outExtract);
  const shaFromFilename = imageFile.replace(/\.(png|jpg|gif|webp)$/, '');

  const outMark = mkTmpOut();
  const markRes = runCli(['--session', fixtureBasic, '--out', outMark, '--mark-pending', '--session-id', 'x']);
  assert.equal(markRes.status, 0);
  const [markerFile] = fs.readdirSync(path.join(outMark, 'x'));
  const shaFromMarker = markerFile.replace(/^pending-/, '').replace(/\.json$/, '');

  assert.equal(shaFromMarker, shaFromFilename, 'marker sha must match extracted image filename sha exactly');
});

// ---------------------------------------------------------------------------
// Test 6: zero images is not an error
// ---------------------------------------------------------------------------
check('6: zero images is not an error', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureEmpty, '--out', out, '--json']);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 0);
  assert.deepEqual(parsed.images, []);
  const files = fs.readdirSync(out);
  assert.equal(files.length, 0);
});

// ---------------------------------------------------------------------------
// Test 7: malformed JSONL line skipped
// ---------------------------------------------------------------------------
check('7: malformed JSONL line skipped', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureMessy, '--out', out, '--json']);
  assert.equal(res.status, 0);
  assert.doesNotMatch(res.stdout, /at Object|at Module|\.js:\d+:\d+/, 'stdout must not contain a stack trace');
  const parsed = JSON.parse(res.stdout);
  assert.ok(parsed.imageCount >= 1);
});

// ---------------------------------------------------------------------------
// Test 8: image/tiff skipped
// ---------------------------------------------------------------------------
check('8: image/tiff skipped', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureMessy, '--out', out, '--json']);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.ok(!parsed.images.some((i) => i.sha === SHA_TIFF), 'no image with tiff sha');
  const files = fs.readdirSync(out);
  assert.ok(!files.some((f) => f.startsWith(SHA_TIFF)), 'no file from tiff payload');
  assert.ok(!files.some((f) => f.includes('tiff')), 'no filename built from raw media_type');
});

// ---------------------------------------------------------------------------
// Test 9: duplicate base64 dedupes
// ---------------------------------------------------------------------------
check('9: duplicate base64 dedupes', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureMessy, '--out', out, '--json']);
  assert.equal(res.status, 0);
  const files = fs.readdirSync(out);
  const aFiles = files.filter((f) => f.startsWith(SHA_A));
  assert.equal(aFiles.length, 1, 'the duplicated payload must produce exactly one file');
  // total distinct valid images in messy fixture: pngA (deduped) + pngB
  assert.equal(files.length, 2);
});

// ---------------------------------------------------------------------------
// Test 10: --limit 1 with two images
// ---------------------------------------------------------------------------
check('10: --limit 1 with two images', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureMessy, '--out', out, '--limit', '1']);
  assert.equal(res.status, 0);
  const files = fs.readdirSync(out);
  assert.equal(files.length, 1);
  assert.equal(files[0], `${SHA_B}.png`, 'the most recent image (pngB) must be the one kept');
});

// ---------------------------------------------------------------------------
// Test 11: >10 MB payload skipped
// ---------------------------------------------------------------------------
check('11: >10 MB payload skipped', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-fixture-'));
  const bigBuf = Buffer.alloc(11 * 1024 * 1024, 1); // 11 MB decoded
  const bigB64 = bigBuf.toString('base64');
  const line = JSON.stringify({
    message: {
      role: 'user',
      content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: bigB64 } }],
    },
    uuid: 'big-1',
  });
  const sessionFile = path.join(tmpDir, 'big.jsonl');
  fs.writeFileSync(sessionFile, `${line}\n`);

  const out = mkTmpOut();
  const res = runCli(['--session', sessionFile, '--out', out]);
  assert.equal(res.status, 0);
  const files = fs.readdirSync(out);
  assert.equal(files.length, 0, 'oversized image must not be written');
  assert.ok(res.stderr.length > 0, 'stderr must contain a warning');
});

// ---------------------------------------------------------------------------
// Test 12: missing --session file
// ---------------------------------------------------------------------------
check('12: missing --session file', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', '/tmp/nope-does-not-exist.jsonl', '--out', out, '--json']);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 0);
});

// ---------------------------------------------------------------------------
// Test 13: retention prunes to 20 newest
// ---------------------------------------------------------------------------
check('13: retention prunes to 20 newest', () => {
  const out = mkTmpOut();
  // seed 25 dummy image files matching the <sha>.<ext> pattern
  for (let i = 0; i < 25; i += 1) {
    const fakeSha = crypto.createHash('sha256').update(`dummy-${i}`).digest('hex');
    fs.writeFileSync(path.join(out, `${fakeSha}.png`), Buffer.from([i]));
  }
  assert.equal(fs.readdirSync(out).length, 25);

  const res = runCli(['--session', fixtureBasic, '--out', out]);
  assert.equal(res.status, 0);
  const files = fs.readdirSync(out);
  assert.ok(files.length <= 20, `expected <=20 files after retention, got ${files.length}`);
});

// ---------------------------------------------------------------------------
// Test 14: session marker dirs are isolated
// ---------------------------------------------------------------------------
check('14: session marker dirs are isolated', () => {
  const out = mkTmpOut();
  const resA = runCli(['--session', fixtureBasic, '--out', out, '--mark-pending', '--session-id', 'a']);
  assert.equal(resA.status, 0);
  const resB = runCli(['--session', fixtureBasic, '--out', out, '--mark-pending', '--session-id', 'b']);
  assert.equal(resB.status, 0);

  const dirA = fs.readdirSync(path.join(out, 'a'));
  const dirB = fs.readdirSync(path.join(out, 'b'));
  assert.equal(dirA.length, 1);
  assert.equal(dirB.length, 1);
  assert.equal(dirA[0], dirB[0], 'same fixture => same marker filename in each isolated dir');
  assert.ok(fs.existsSync(path.join(out, 'a', dirA[0])), 'marker exists under session-id a');
  assert.ok(fs.existsSync(path.join(out, 'b', dirB[0])), 'marker exists under session-id b');
});

// ---------------------------------------------------------------------------
// Test 15: mirror parity
// ---------------------------------------------------------------------------
check('15: mirror parity', () => {
  assert.ok(fs.existsSync(scriptPath), `missing ${scriptPath}`);
  assert.ok(fs.existsSync(mirrorPath), `missing ${mirrorPath}`);
  const a = fs.readFileSync(scriptPath);
  const b = fs.readFileSync(mirrorPath);
  assert.ok(a.equals(b), 'the two copies must be byte-identical');
});

// ---------------------------------------------------------------------------
// Test 16: .ukit/ stays gitignored
// ---------------------------------------------------------------------------
check('16: .ukit/ stays gitignored', () => {
  const res = spawnSync('git', ['check-ignore', '.ukit/storage/cache/vision/probe.png'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `.ukit/storage/cache/vision/probe.png must be gitignored, got status ${res.status}`);
});

// ---------------------------------------------------------------------------
// --ref: local paths / URLs named in a prompt become markers too, so the write gate
// covers all three input forms and not just pasted images.
// ---------------------------------------------------------------------------

const { resolveRefs } = await import(pathToFileURL(scriptPath).href);

/** Smallest valid PNG. */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function writeTmpImage(name = 'shot.png', bytes = PNG_BYTES) {
  const dir = mkTmpOut();
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

check('17: resolveRefs hashes a local file by its bytes', () => {
  const file = writeTmpImage();
  const [ref] = resolveRefs([file]);
  assert.equal(ref.source, 'path');
  assert.equal(ref.mediaType, 'image/png');
  assert.equal(ref.sha, crypto.createHash('sha256').update(PNG_BYTES).digest('hex'));
});

check('18: resolveRefs hashes a URL by its string, stably', () => {
  const url = 'https://example.com/a.jpg';
  const [ref] = resolveRefs([url]);
  assert.equal(ref.source, 'url');
  assert.equal(ref.mediaType, 'image/jpeg');
  assert.equal(ref.sha, crypto.createHash('sha256').update(url, 'utf8').digest('hex'));
  assert.equal(resolveRefs([url])[0].sha, ref.sha, 'same URL => same sha across calls');
});

check('19: resolveRefs drops non-images, missing files, and duplicates', () => {
  const file = writeTmpImage();
  const refs = resolveRefs([
    'report.pdf',
    'notes.txt',
    '/nope/does-not-exist.png',
    file,
    file, // duplicate content => single marker
    'https://example.com/x.gif',
    'https://example.com/x.gif',
  ]);
  assert.equal(refs.length, 2, `expected 2 refs, got ${JSON.stringify(refs.map((r) => r.value))}`);
  assert.deepEqual(refs.map((r) => r.source).sort(), ['path', 'url']);
});

check('20: resolveRefs tolerates query/fragment suffixes on a URL', () => {
  const [ref] = resolveRefs(['https://example.com/a.png?w=800&h=600']);
  assert.equal(ref.source, 'url');
  assert.equal(ref.mediaType, 'image/png');
});

check('21: --ref --mark-pending writes a marker carrying source + ref', () => {
  const out = mkTmpOut();
  const file = writeTmpImage();
  const res = runCli(['--session', fixtureEmpty, '--out', out, '--mark-pending', '--json', '--ref', file]);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  // TASK-006 / PLAN §3 D2: marker receipts belong in pendingMarkers[], not in
  // images[]; images[] is the materialized-only shape and stays empty in
  // mark-pending mode.
  assert.deepEqual(parsed.images, [], 'images[] must stay empty in --mark-pending mode');
  assert.equal(parsed.pendingMarkers.length, 1);
  assert.equal(parsed.pendingMarkers[0].source, 'path');
  assert.equal(parsed.pendingMarkers[0].ref, file);

  const markerDir = path.join(out, parsed.sessionId);
  const markers = fs.readdirSync(markerDir).filter((n) => n.startsWith('pending-'));
  assert.equal(markers.length, 1, `expected one marker, got ${markers.join(',')}`);
  const marker = JSON.parse(fs.readFileSync(path.join(markerDir, markers[0]), 'utf8'));
  assert.equal(marker.source, 'path');
  assert.equal(marker.ref, file);
});

check('22: --detect counts refs alongside pasted images', () => {
  const out = mkTmpOut();
  const res = runCli([
    '--session', fixtureBasic, '--out', out, '--detect', '--mark-pending', '--json',
    '--ref', 'https://example.com/a.png',
  ]);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.imageCount, 2, 'one pasted + one url ref');
  const markers = fs.readdirSync(path.join(out, parsed.sessionId)).filter((n) => n.startsWith('pending-'));
  assert.equal(markers.length, 2, `expected 2 markers, got ${markers.join(',')}`);
});

check('23: a ref never decodes an image file to disk', () => {
  const out = mkTmpOut();
  const res = runCli(['--session', fixtureEmpty, '--out', out, '--mark-pending', '--json', '--ref', 'https://example.com/a.png']);
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  const written = fs.readdirSync(path.join(out, parsed.sessionId));
  assert.deepEqual(
    written.filter((n) => !n.startsWith('pending-')),
    [],
    'refs are markers only — nothing is downloaded or decoded here',
  );
});

// ---------------------------------------------------------------------------
// Dedup bug: a fully-analyzed image must not keep re-arming pending-<sha>.json
// forever just because selectImages() still finds it in the recent window.
// ---------------------------------------------------------------------------

check('24: --mark-pending does not re-arm an already-analyzed image', () => {
  const out = mkTmpOut();
  const first = runCli(['--session', fixtureBasic, '--out', out, '--mark-pending', '--session-id', 'closed', '--json']);
  assert.equal(first.status, 0);
  assert.equal(JSON.parse(first.stdout).imageCount, 1, 'first run arms the pending marker');

  const markerDir = path.join(out, 'closed');
  fs.writeFileSync(
    path.join(markerDir, `analyzed-${SHA_A}.json`),
    JSON.stringify({ sha: SHA_A, model: 'test-vision', ts: Date.now() }),
  );
  fs.unlinkSync(path.join(markerDir, `pending-${SHA_A}.json`));

  const second = runCli(['--session', fixtureBasic, '--out', out, '--mark-pending', '--session-id', 'closed', '--json']);
  assert.equal(second.status, 0);
  const parsed = JSON.parse(second.stdout);
  assert.equal(parsed.imageCount, 0, 'an already-analyzed sha must not be re-selected');
  assert.ok(
    !fs.existsSync(path.join(markerDir, `pending-${SHA_A}.json`)),
    'pending marker must stay absent once the image is closed out',
  );
});

check('25: --detect excludes already-analyzed images from the count', () => {
  const out = mkTmpOut();
  const markerDir = path.join(out, 'closed2');
  fs.mkdirSync(markerDir, { recursive: true });
  fs.writeFileSync(
    path.join(markerDir, `analyzed-${SHA_A}.json`),
    JSON.stringify({ sha: SHA_A, model: 'test-vision', ts: Date.now() }),
  );

  const res = runCli(['--session', fixtureBasic, '--out', out, '--detect', '--session-id', 'closed2', '--json']);
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).imageCount, 0, 'detect must not count an already-analyzed image');
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('extract-image OK');
