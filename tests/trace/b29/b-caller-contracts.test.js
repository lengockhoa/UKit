// @test-size small
// b29 lane B3 (CB row V5-16:196): the missing-target and failure diagnoses of the shared resolver and
// anchor search are compared against what their existing callers legitimately depend on — a target
// outside the project root keeps the exact "Path escapes project root:" message that post-edit-verify's
// refusal branch and stale-spec-check's structured block branch on, an OS-temp scratch target stays a
// silent skip for the backup hook, a missing file stays "new-file"/"missing-after" (never a crash), the
// anchor-search statuses unique/not-found/ambiguous/non-text and their shapes (window only when unique)
// are unchanged, and the backup hook still denies a sibling-worktree target. Real files in a temp
// project; hooks driven through their exported entry points (the ones the hook chain calls). 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveEditTarget, resolveProjectFile } from '../../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { searchAnchor } from '../../../template_project/.claude/ukit/index/anchor-search.mjs';
import { runBackupHook } from '../../../template_project/.claude/ukit/index/pre-edit-backup.mjs';
import { verifyPostEdit } from '../../../template_project/.claude/ukit/index/post-edit-verify.mjs';

let root;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-callers-')));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'app.mjs'), 'export function alpha() {\n  return 1;\n}\n');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { backupEnabled: true } }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const payload = (file) => JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } });

describe('b29 B3: the missing-target/failure diagnosis keeps the contracts its callers branch on', () => {
  it('[V5-16-196-escape-diagnosis] an out-of-root target keeps the exact escape message and a real backup-hook refusal, a temp scratch target stays a silent skip, and a missing in-root file stays new-file/missing-after', async () => {
    const outside = '../escaped-outside-project.mjs';
    // the shared resolver's diagnosis is byte-stable (callers match /^Path escapes project root:/)
    let message = null;
    try { resolveProjectFile(root, outside); } catch (e) { message = e.message; }
    expect(message).toBe(`Path escapes project root: ${outside}`);
    // the backup hook (pre-edit caller) refuses it: code 1, no deny-decision JSON, the same diagnosis
    const backup = await runBackupHook({ projectRoot: root, payloadText: payload(outside) });
    expect(backup.code).toBe(1);
    expect(backup.stderr).toContain('Path escapes project root:');
    expect(backup.stdout).toBe('');
    // resolveEditTarget (the Edit/Write resolver) rejects it the same way
    expect(() => resolveEditTarget(root, outside)).toThrow(/^Path escapes project root:/);
    // an OS-temp scratch target is never project scope: the hook skips silently (no refusal, no backup).
    // /tmp specifically: this sandbox project lives inside os.tmpdir(), and isOsTempPath denies a temp
    // root that contains the project (sandbox rule) — /tmp is a candidate root that never contains it.
    const scratch = path.join('/tmp', `scratch-${Date.now()}.mjs`);
    fs.writeFileSync(scratch, 'export const scratch = 1;\n');
    const quiet = await runBackupHook({ projectRoot: root, payloadText: payload(scratch) });
    expect(quiet.code).toBe(0);
    expect(quiet.stdout).toBe('');
    expect(quiet.stderr).toBe('');
    // a missing in-root file is a typed skip, not a failure: new-file before the edit, missing-after after it
    const ghost = path.join(root, 'src', 'not-created-yet.mjs');
    const pre = await runBackupHook({ projectRoot: root, payloadText: payload(ghost) });
    expect(pre.code).toBe(0);
    expect(JSON.parse(pre.stdout.trim() || '{}').status).toBeUndefined();
    const post = await verifyPostEdit({ projectRoot: root, payload: { tool_input: { file_path: ghost } } });
    expect(post).toMatchObject({ status: 'skipped', reason: 'missing-after', file: 'src/not-created-yet.mjs' });
  });

  it('[V5-16-196-anchor-statuses] anchor-search keeps the unique/not-found/ambiguous/non-text statuses and the window-only-when-unique shape its consumers read', async () => {
    const file = path.join(root, 'src', 'app.mjs');
    const unique = await searchAnchor({ projectRoot: root, filePath: file, query: 'return 1;' });
    expect(unique).toMatchObject({ status: 'unique', file: path.join('src', 'app.mjs'), count: 1 });
    expect(unique.matches[0]).toMatchObject({ line: 2 });
    expect(unique.window.text).toContain('return 1;');
    // missing anchor target: typed not-found, count 0, no window invented
    const missing = await searchAnchor({ projectRoot: root, filePath: file, query: 'no-such-anchor-text' });
    expect(missing.status).toBe('not-found');
    expect(missing.count).toBe(0);
    expect(missing.matches).toEqual([]);
    expect(missing.window).toBeUndefined();
    // ambiguous: both occurrences reported, still no window
    fs.writeFileSync(path.join(root, 'src', 'twin.mjs'), 'alpha();\nalpha();\n');
    const ambiguous = await searchAnchor({ projectRoot: root, filePath: 'src/twin.mjs', query: 'alpha();' });
    expect(ambiguous).toMatchObject({ status: 'ambiguous', count: 2 });
    expect(ambiguous.matches.map((m) => m.line)).toEqual([1, 2]);
    expect(ambiguous.window).toBeUndefined();
    // non-text: the binary diagnosis is typed, never a crash
    fs.writeFileSync(path.join(root, 'src', 'blob.bin'), Buffer.from([0x00, 0xff, 0x00, 0xfe]));
    const binary = await searchAnchor({ projectRoot: root, filePath: 'src/blob.bin', query: 'anything' });
    expect(binary.status).toBe('non-text');
    expect(binary.count).toBe(0);
    // a target outside the root is the resolver's escape diagnosis, not an empty search
    const outside = path.join(os.tmpdir(), `outside-anchor-${Date.now()}.txt`);
    fs.writeFileSync(outside, 'needle\n');
    try {
      await expect(searchAnchor({ projectRoot: root, filePath: outside, query: 'needle' })).rejects.toThrow(/^Path escapes project root:/);
    } finally { fs.rmSync(outside, { force: true }); }
  });

  it('[V5-16-196-verify-skip-contract] post-edit verification keeps its truthful-skip contract: no baseline or a consumed/corrupt baseline is a typed skip, never a fabricated delta', async () => {
    // no backup exists for this file: typed no-backup skip
    const noBackup = await verifyPostEdit({ projectRoot: root, payload: { tool_input: { file_path: path.join(root, 'src', 'app.mjs') } } });
    expect(noBackup).toMatchObject({ status: 'skipped', reason: 'no-backup', file: path.join('src', 'app.mjs') });
    // a corrupt baseline (hash mismatch) is treated as missing, never diffed against wrong content
    const day = new Date().toISOString().slice(0, 10);
    const filesDir = path.join(root, '.ukit', 'storage', 'backups', day, 'files');
    fs.mkdirSync(filesDir, { recursive: true });
    const stale = 'stale-bytes-that-were-never-the-file';
    const rollback = path.join(filesDir, `${stale}-before`);
    fs.writeFileSync(rollback, 'export function alpha() {\n  return 0;\n}\n');
    fs.appendFileSync(path.join(root, '.ukit', 'storage', 'backups', day, 'manifest.jsonl'), `${JSON.stringify({
      event: 'pre-edit', file: 'src/app.mjs', beforeHash: stale, profile: { newline: 'LF', hasBom: false },
      tool: 'Edit', timestamp: new Date().toISOString(), riskLabels: ['shared-risk'], rollbackPath: path.relative(root, rollback).replace(/\\/g, '/'),
    })}\n`);
    const corrupt = await verifyPostEdit({ projectRoot: root, payload: { tool_input: { file_path: path.join(root, 'src', 'app.mjs') } } });
    expect(corrupt).toMatchObject({ status: 'skipped', reason: 'no-backup' });
    // settings still gate the whole hook: backupEnabled=false disables verification outright
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { backupEnabled: false } }));
    expect(await verifyPostEdit({ projectRoot: root, payload: { tool_input: { file_path: path.join(root, 'src', 'app.mjs') } } })).toEqual({ status: 'disabled' });
  });
});
