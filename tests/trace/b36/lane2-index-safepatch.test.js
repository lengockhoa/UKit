// @test-size medium — honest resource profile: the rows drive the REAL shipped safe-patch helper
// (template_project/.claude/ukit/index/safe-patch.mjs — the file the install pipeline ships as
// `<project>/.claude/ukit/index/safe-patch.mjs`) over real fixture files, including real child
// processes (`node safe-patch.mjs … --json`) for the retained records, plus real fs byte-level
// preservation checks. Nothing is a source-only read.
//
// b36 lane 2 (pool-plan §Lane 2): rows V5-18:181, 189, 192, 200 — safe-patch scope/recovery/
// preservation, retained requirement+scope records, resolved dependencies, and the verified
// handoff to the next real caller. Every it() title carries the item id prefix and the exact
// master sentence; the identity bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is
// asserted in-test via expectRowIdentity.
//
// Clause coverage per row (every clause of the exact master sentence):
//   181 scope/recovery/preservation: the partial edit changes exactly the intended region
//       (byte-exact after-content), refusal diagnostics name every unmet precondition (anchor
//       not-found/ambiguous, old-text occurrence 0/2, outside the bounded window), ownership
//       refuses a nested same-file patch in-process, every refusal leaves the bytes untouched,
//       and a re-read recovery patch succeeds after the refusals.
//   189 retained records: the real CLI (--json) retains the explicit requirement reference
//       (command) and scope references (file relative path + anchor) on BOTH outcomes — the
//       patched receipt and the classified inapplicable refusal — with the evidence owner
//       (engineOf semantics) in each.
//   192 resolved dependencies: the fresh-snapshot dependency (expectSha), the unique-anchor
//       dependency, the bounded-window dependency (contextLines) and the strict-UTF-8
//       dependency are each refused until the caller resolves them, then the patch performs
//       the intended effect.
//   200 verified handoff: the receipt hands the next real caller a verified result (its
//       sha256.after matches the bytes on disk and becomes the next patch's expectSha), and a
//       refused patch hands a precise outstanding prerequisite (the exact re-read message, exit 1).
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { applySafePatch, SAFE_PATCH_LOCK_WAIT_MS } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import {
  EDIT_ANCHOR, EDIT_NEW, EDIT_OLD, EDIT_TARGET, FIXTURE_FILES, LEDGER_WS, ROOT,
  SAFE_PATCH_ENTRY, expectRowIdentity, expectEntryPoints, makeTmpTracker, pathOf,
  writeFixtureFiles,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const sha256Bytes = (bytes) => createHash('sha256').update(bytes).digest('hex');
const TALL_FILE = 'src/app/tall.js';
const tallBody = (marker) => [
  '// tall fixture: the anchor sits at the top, the patch target sits far below the bounded window',
  'export const tallAnchor = "anchor-top";',
  ...Array.from({ length: 18 }, (_, i) => `export const filler${i} = ${i};`),
  marker,
  'export const tallEnd = true;',
  '',
].join('\n');
const TALL_ANCHOR = 'anchor-top';
const TALL_OLD = 'export const deepTarget = "deep";';
const TALL_NEW = 'export const deepTarget = "deep-patched";';

const drive = (extra = {}) => {
  const root = tmp('ukit-b36-l2-safepatch-');
  writeFixtureFiles(root, extra);
  return root;
};

const runCli = (root, args) => spawnSync(process.execPath, [pathOf(SAFE_PATCH_ENTRY), ...args], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  timeout: 60_000,
});

describe('b36 lane 2 — safe-patch behaviour pins (V5-18)', () => {
  it('entry points: the shipped safe-patch helper and its lock constant are present', () => {
    expect(expectEntryPoints(), 'every named real entry point is present').toBe(true);
    expect(fs.existsSync(pathOf(SAFE_PATCH_ENTRY)), 'the shipped safe-patch helper exists').toBe(true);
    expect(SAFE_PATCH_LOCK_WAIT_MS, 'the cross-process lock wait is a real bound (fail closed, not unlocked writes)').toBe(15_000);
  });

  it('[V5-18:181] "[Implement Scope, recovery, and preservation] Establish the current implementation and expected effect of partial edits, diagnostics, and ownership." — byte-exact partial edit, refusal diagnostics, nested-ownership refusal, untouched bytes, recovery', async () => {
    expect(expect.getState().currentTestName, '181 the it() title carries the item id prefix').toContain('[V5-18:181]');
    expect(expect.getState().currentTestName, '181 the it() title byte-contains the master sentence').toContain('[Implement Scope, recovery, and preservation] Establish the current implementation and expected effect of partial edits, diagnostics, and ownership.');
    expectRowIdentity(LEDGER_WS, '181');
    const root = drive({ [TALL_FILE]: tallBody(TALL_OLD) });
    const targetAbs = path.join(root, EDIT_TARGET);
    const originalBytes = fs.readFileSync(targetAbs);
    // diagnostics: every unmet precondition names itself, and nothing is written
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'no-such-anchor', oldString: EDIT_OLD, newString: EDIT_NEW }), '181 a not-found anchor is diagnosed').rejects.toThrow('Anchor is not-found; expected unique anchor before patching.');
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import', oldString: EDIT_OLD, newString: EDIT_NEW }), '181 an ambiguous anchor is diagnosed').rejects.toThrow('Anchor is ambiguous; expected unique anchor before patching.');
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: 'return shout(`NOPE`);', newString: EDIT_NEW }), '181 a zero-occurrence old text is diagnosed').rejects.toThrow('Patch old text occurrence is 0; expected exactly 1.');
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: 'import {', newString: 'x' }), '181 a two-occurrence old text is diagnosed').rejects.toThrow('Patch old text occurrence is 2; expected exactly 1.');
    await expect(applySafePatch({ projectRoot: root, filePath: TALL_FILE, anchor: TALL_ANCHOR, oldString: TALL_OLD, newString: TALL_NEW }), '181 old text outside the bounded anchor window is diagnosed').rejects.toThrow('Patch old text is outside the bounded anchor window.');
    expect(fs.readFileSync(targetAbs).equals(originalBytes), '181 every refusal left the target bytes untouched').toBe(true);
    // ownership: a nested safe patch on the same file in this process is refused at once
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, beforeCommit: () => applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW }) }), '181 ownership refuses a nested same-file patch in-process').rejects.toThrow(/already running in this process/);
    expect(fs.readFileSync(targetAbs).equals(originalBytes), '181 the refused nested patch left the bytes untouched').toBe(true);
    // recovery: the same patch (re-read under the lock) now performs the intended effect
    const receipt = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW });
    expect(receipt.status, '181 the recovery patch reports patched').toBe('patched');
    // preservation: exactly the intended region changed — the rest of the file is byte-identical
    const expected = FIXTURE_FILES[EDIT_TARGET].replace(EDIT_OLD, EDIT_NEW);
    expect(fs.readFileSync(targetAbs, 'utf8'), '181 the partial edit changed exactly the intended region').toBe(expected);
    expect(receipt.sha256.before, '181 the receipt records the pre-patch digest').toBe(sha256Bytes(originalBytes));
    expect(receipt.sha256.after, '181 the receipt records the post-patch digest').toBe(sha256Bytes(fs.readFileSync(targetAbs)));
    // scope: the bounded-window scope resolves with a wider window and patches only the deep region
    const deepReceipt = await applySafePatch({ projectRoot: root, filePath: TALL_FILE, anchor: TALL_ANCHOR, oldString: TALL_OLD, newString: TALL_NEW, contextLines: 40 });
    expect(deepReceipt.status, '181 the wider-scope patch reports patched').toBe('patched');
    expect(fs.readFileSync(path.join(root, TALL_FILE), 'utf8'), '181 the deep region changed and the anchor region is preserved').toContain(TALL_NEW);
    expect(fs.readFileSync(path.join(root, TALL_FILE), 'utf8'), '181 the anchor region is preserved verbatim').toContain('export const tallAnchor = "anchor-top";');
  }, 60_000);

  it('[V5-18:189] "Retain explicit requirement and scope references while changing partial edits, diagnostics, and ownership." — real CLI --json runs: the patched receipt and the classified refusal each retain command + evidence owner + scope references', async () => {
    expect(expect.getState().currentTestName, '189 the it() title carries the item id prefix').toContain('[V5-18:189]');
    expect(expect.getState().currentTestName, '189 the it() title byte-contains the master sentence').toContain('Retain explicit requirement and scope references while changing partial edits, diagnostics, and ownership.');
    expectRowIdentity(LEDGER_WS, '189');
    const root = drive();
    // retained record on success: the real shipped CLI, run as a child process with --json
    const patched = runCli(root, ['--json', '--file', EDIT_TARGET, '--anchor', EDIT_ANCHOR, '--old', EDIT_OLD, '--new', EDIT_NEW]);
    expect(patched.status, '189 the CLI patch run exits 0').toBe(0);
    const receipt = JSON.parse(patched.stdout);
    expect(receipt.status, '189 the retained record names the outcome').toBe('patched');
    expect(receipt.command, '189 the retained record keeps the explicit requirement reference (the command)').toBe(`safe-patch --file ${EDIT_TARGET} --anchor ${EDIT_ANCHOR}`);
    expect(receipt.file, '189 the retained record keeps the scope reference (project-relative file)').toBe(EDIT_TARGET);
    expect(receipt.anchor, '189 the retained record keeps the scope reference (anchor)').toBe(EDIT_ANCHOR);
    expect(typeof receipt.evidenceOwner?.engine, '189 the retained record keeps its evidence owner (engineOf semantics)').toBe('string');
    expect(receipt.sha256?.after, '189 the retained record keeps the post-change digest').toBe(sha256Bytes(fs.readFileSync(path.join(root, EDIT_TARGET))));
    // retained record on refusal: a non-UTF-8 target is classified explicitly by the same CLI
    const blobAbs = path.join(root, 'assets/blob.bin');
    fs.mkdirSync(path.dirname(blobAbs), { recursive: true });
    fs.writeFileSync(blobAbs, Buffer.from([0xff, 0xfe, 0x01, 0x02]));
    const refused = runCli(root, ['--json', '--file', 'assets/blob.bin', '--anchor', 'any', '--old', 'x', '--new', 'y']);
    expect(refused.status, '189 the refused CLI run exits 1 (exit semantics unchanged)').toBe(1);
    const classified = JSON.parse(refused.stdout);
    expect(classified.status, '189 the refusal record names the explicit classification').toBe('inapplicable');
    expect(classified.reason, '189 the refusal record names the reason').toBe('not-strict-utf8-text');
    expect(classified.scope, '189 the refusal record names the scope condition').toBe('target:binary-like-bytes');
    expect(classified.command, '189 the refusal record retains the same explicit requirement reference').toBe('safe-patch --file assets/blob.bin --anchor any');
    expect(classified.file, '189 the refusal record retains the same scope reference').toBe('assets/blob.bin');
    expect(typeof classified.evidenceOwner?.engine, '189 the refusal record retains its evidence owner').toBe('string');
    expect(fs.readFileSync(blobAbs).equals(Buffer.from([0xff, 0xfe, 0x01, 0x02])), '189 the refused target bytes are untouched').toBe(true);
  }, 60_000);

  it('[V5-18:192] "Identify dependencies that must be resolved before partial edits, diagnostics, and ownership can safely perform the intended effect." — each dependency (fresh snapshot, unique anchor, bounded window, strict UTF-8) refuses until resolved, then the effect lands', async () => {
    expect(expect.getState().currentTestName, '192 the it() title carries the item id prefix').toContain('[V5-18:192]');
    expect(expect.getState().currentTestName, '192 the it() title byte-contains the master sentence').toContain('Identify dependencies that must be resolved before partial edits, diagnostics, and ownership can safely perform the intended effect.');
    expectRowIdentity(LEDGER_WS, '192');
    const root = drive({ [TALL_FILE]: tallBody(TALL_OLD) });
    const targetAbs = path.join(root, EDIT_TARGET);
    // dependency 1 — the fresh-snapshot digest: a stale expectSha refuses; resolving it (re-read)
    // lets the same patch perform the intended effect.
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: 'deadbeefdeadbeef' }), '192 the stale-snapshot dependency is refused').rejects.toThrow('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    const freshSha = sha256Bytes(fs.readFileSync(targetAbs));
    const resolved = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: freshSha });
    expect(resolved.status, '192 the resolved snapshot dependency lets the patch land').toBe('patched');
    expect(fs.readFileSync(targetAbs, 'utf8'), '192 the intended effect is in the file').toContain(EDIT_NEW);
    // dependency 2 — a unique anchor: the ambiguous short anchor refuses; the caller resolves it
    // with the precise unique anchor and the patch lands.
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import', oldString: 'import { shout } from "../util/string.js";', newString: 'import { shout } from "../util/string.js"; // pinned' }), '192 the ambiguous-anchor dependency is refused').rejects.toThrow('Anchor is ambiguous; expected unique anchor before patching.');
    const pinned = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import { shout }', oldString: 'import { shout } from "../util/string.js";', newString: 'import { shout } from "../util/string.js"; // pinned' });
    expect(pinned.status, '192 the resolved anchor dependency lets the patch land').toBe('patched');
    expect(fs.readFileSync(targetAbs, 'utf8'), '192 the pinned import landed').toContain('// pinned');
    // dependency 3 — the bounded anchor window: the deep target refuses inside the default window
    // and lands once the caller widens the window.
    await expect(applySafePatch({ projectRoot: root, filePath: TALL_FILE, anchor: TALL_ANCHOR, oldString: TALL_OLD, newString: TALL_NEW }), '192 the bounded-window dependency is refused').rejects.toThrow('Patch old text is outside the bounded anchor window.');
    const widened = await applySafePatch({ projectRoot: root, filePath: TALL_FILE, anchor: TALL_ANCHOR, oldString: TALL_OLD, newString: TALL_NEW, contextLines: 40 });
    expect(widened.status, '192 the resolved window dependency lets the patch land').toBe('patched');
    // dependency 4 — strict UTF-8 bytes: a binary-like target refuses with an explicit
    // classification instead of performing the effect.
    const blobAbs = path.join(root, 'assets/blob.bin');
    fs.mkdirSync(path.dirname(blobAbs), { recursive: true });
    const blobBytes = Buffer.from([0xff, 0xfe, 0x01, 0x02]);
    fs.writeFileSync(blobAbs, blobBytes);
    await expect(applySafePatch({ projectRoot: root, filePath: 'assets/blob.bin', anchor: 'any', oldString: 'x', newString: 'y' }), '192 the strict-UTF-8 dependency is refused with a classification').rejects.toMatchObject({ classification: { status: 'inapplicable', reason: 'not-strict-utf8-text', scope: 'target:binary-like-bytes' } });
    expect(fs.readFileSync(blobAbs).equals(blobBytes), '192 the refused binary target is untouched').toBe(true);
  }, 60_000);

  it('[V5-18:200] "Specify how partial edits, diagnostics, and ownership hands off a verified result or precise outstanding prerequisite to the next real caller." — the receipt hands the next caller a verified result (digest reuse) and a refusal hands the exact prerequisite', async () => {
    expect(expect.getState().currentTestName, '200 the it() title carries the item id prefix').toContain('[V5-18:200]');
    expect(expect.getState().currentTestName, '200 the it() title byte-contains the master sentence').toContain('Specify how partial edits, diagnostics, and ownership hands off a verified result or precise outstanding prerequisite to the next real caller.');
    expectRowIdentity(LEDGER_WS, '200');
    const root = drive();
    const targetAbs = path.join(root, EDIT_TARGET);
    // first caller patches and receives the receipt
    const first = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW });
    expect(first.status, '200 the first caller completed a verified patch').toBe('patched');
    // the next real caller verifies the handed-off result against the bytes on disk
    expect(first.file, '200 the receipt hands the scope reference to the next caller').toBe(EDIT_TARGET);
    expect(first.anchor, '200 the receipt hands the anchor to the next caller').toBe(EDIT_ANCHOR);
    expect(first.sha256.after, '200 the receipt hands a digest that matches the bytes on disk (verified result)').toBe(sha256Bytes(fs.readFileSync(targetAbs)));
    // the next caller reuses the handed-off digest as its own snapshot precondition and lands
    const second = await applySafePatch({ projectRoot: root, filePath: first.file, anchor: 'import { shout }', oldString: 'import { shout } from "../util/string.js";', newString: 'import { shout } from "../util/string.js"; // chained', expectSha: first.sha256.after });
    expect(second.status, '200 the next caller chained a verified patch off the handed-off digest').toBe('patched');
    expect(second.sha256.before, '200 the chained receipt started from the handed-off digest').toBe(first.sha256.after);
    // a refusal hands the next caller a precise outstanding prerequisite, verbatim, exit 1
    const stale = runCli(root, ['--json', '--file', EDIT_TARGET, '--anchor', EDIT_ANCHOR, '--old', EDIT_NEW, '--new', EDIT_OLD, '--expect-sha', 'deadbeefdeadbeef']);
    expect(stale.status, '200 the refused handoff exits 1').toBe(1);
    expect(stale.stdout, '200 a diagnostic without a classification writes no --json record').toBe('');
    expect(stale.stderr, '200 the precise outstanding prerequisite is handed to the caller verbatim (re-read before patching)').toContain('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fs.readFileSync(targetAbs, 'utf8'), '200 the refused handoff changed nothing').toContain(EDIT_NEW);
    // and the same caller, after resolving the prerequisite (fresh read), completes
    const recovered = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_NEW, newString: EDIT_OLD, expectSha: sha256Bytes(fs.readFileSync(targetAbs)) });
    expect(recovered.status, '200 the caller that resolved the prerequisite completes the revert').toBe('patched');
    expect(fs.readFileSync(targetAbs, 'utf8'), '200 the file is back at the seed bytes plus the chained import marker (every landed effect accounted for)').toBe(FIXTURE_FILES[EDIT_TARGET].replace('import { shout } from "../util/string.js";', 'import { shout } from "../util/string.js"; // chained'));
  }, 60_000);
});
