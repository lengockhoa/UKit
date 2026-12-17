// @test-size small
// b29 lane B3 (CT row V5-15:150): legitimate custom settings stay effective along the precise source
// read/edit on the current candidate — the safe-patch config is re-read from the project's
// .ukit/storage/config.json on every call (backupEnabled=false disables the whole hook; a custom
// largeFileLineThreshold re-classifies the same file from low-risk skip to backed-up large-file and
// back when removed), and the precise edit keeps its ownership protections (a symlink inside the
// project pointing outside is refused by realpath even though the lexical check passes; a stale
// expectSha refuses the patch without touching bytes) while a matching one patches exactly the
// anchored old text and preserves the file's newline/BOM profile. Real config file, real files, real
// hooks/resolver — no test-supplied classification. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backupIfNeeded, runBackupHook } from '../../../template_project/.claude/ukit/index/pre-edit-backup.mjs';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';

let root;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-settings-')));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { backupEnabled: true } }));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'small.mjs'), 'line one\nline two\nline three\nline four\nline five\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const setConfig = (safePatch) => fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch }));
const payload = (file) => JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } });
const fileBytes = (rel) => fs.readFileSync(path.join(root, rel));
const shaOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

describe('b29 B3: custom settings and ownership protections stay effective along the precise edit', () => {
  it('[V5-15-150-settings] the runtime config is re-read each call: threshold change re-classifies, disable kills the hook, removal restores the default', async () => {
    const target = payload('src/small.mjs');
    // default policy: a 5-line file is low risk — typed skip, no backup written
    expect(await backupIfNeeded({ projectRoot: root, payload: JSON.parse(target) })).toMatchObject({ status: 'skipped', reason: 'low-risk', file: path.join('src', 'small.mjs') });
    expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'backups'))).toBe(false);
    // the CUSTOM threshold from the project config file is effective: the same file becomes a
    // large-file strict case and gets a real rollback baseline on disk
    setConfig({ backupEnabled: true, largeFileLineThreshold: 3 });
    const backed = await backupIfNeeded({ projectRoot: root, payload: JSON.parse(target) });
    expect(backed).toMatchObject({ status: 'backed-up', file: path.join('src', 'small.mjs'), riskLabels: ['large-file'] });
    expect(fs.readFileSync(path.join(root, backed.rollbackPath), 'utf8')).toBe(fileBytes('src/small.mjs').toString('utf8'));
    // the settings stay live: removing the override restores the default classification on the next call
    setConfig({ backupEnabled: true });
    expect(await backupIfNeeded({ projectRoot: root, payload: JSON.parse(target) })).toMatchObject({ status: 'skipped', reason: 'low-risk' });
    // backupEnabled=false disables the whole hook (typed, silent at the CLI surface)
    setConfig({ backupEnabled: false });
    expect(await backupIfNeeded({ projectRoot: root, payload: JSON.parse(target) })).toEqual({ status: 'disabled' });
    const quiet = await runBackupHook({ projectRoot: root, payloadText: target });
    expect(quiet).toMatchObject({ code: 0, stdout: '', stderr: '' });
  });

  it('[V5-15-150-precise-edit] the anchored patch replaces exactly the old text and keeps the profile, a stale expectSha and an escaping symlink are refused with bytes untouched', async () => {
    // precise edit on the current candidate: unique anchor, one replacement, sha256 receipt
    const crlf = 'export const kind = "crlf";\r\nexport function alpha() {\r\n  return 1;\r\n}\r\n';
    fs.writeFileSync(path.join(root, 'src', 'crlf.mjs'), crlf);
    const beforeSha = shaOf(fileBytes(path.join('src', 'crlf.mjs')));
    const patched = await applySafePatch({
      projectRoot: root,
      filePath: 'src/crlf.mjs',
      anchor: 'export function alpha()',
      oldString: '  return 1;\r\n',
      newString: '  return 42;\r\n',
      expectSha: beforeSha,
    });
    expect(patched).toMatchObject({ status: 'patched', file: path.join('src', 'crlf.mjs'), anchor: 'export function alpha()' });
    expect(patched.sha256.before).toBe(beforeSha);
    expect(patched.sha256.after).not.toBe(beforeSha);
    expect(patched.after.profile).toMatchObject({ newline: 'CRLF', hasBom: false });
    expect(fileBytes(path.join('src', 'crlf.mjs')).toString()).toContain('return 42;');
    // ownership protection: a symlink inside the project pointing outside passes the lexical check but
    // is refused on the realpath comparison — and the outside target is never written through
    const outside = path.join('/tmp', `outside-settings-${Date.now()}.txt`);
    fs.writeFileSync(outside, 'outside-original\n');
    fs.symlinkSync(outside, path.join(root, 'src', 'link.mjs'));
    await expect(applySafePatch({
      projectRoot: root,
      filePath: 'src/link.mjs',
      anchor: 'outside-original',
      oldString: 'outside-original',
      newString: 'hijacked',
    })).rejects.toThrow(/^Path escapes project root:/);
    expect(fs.readFileSync(outside, 'utf8')).toBe('outside-original\n');
    // staleness guard: a snapshot digest that does not match the file on disk refuses the patch
    const bytes = fileBytes(path.join('src', 'crlf.mjs'));
    await expect(applySafePatch({
      projectRoot: root,
      filePath: 'src/crlf.mjs',
      anchor: 'export function alpha()',
      oldString: '  return 42;\r\n',
      newString: '  return 7;\r\n',
      expectSha: shaOf(Buffer.from('never-the-file')),
    })).rejects.toThrow('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fileBytes(path.join('src', 'crlf.mjs'))).toEqual(bytes);
    fs.rmSync(outside, { force: true });
  });
});
