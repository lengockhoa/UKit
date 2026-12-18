// @test-size small
// b29 lane D3 (memory rows): legitimate custom settings in the project's real `.ukit/storage/config.json`
// (`memory.sources`, read through the product's own runtime config reader) stay effective along the
// hook recall through the canonical state owner's loader, while the ownership boundary holds (a
// source outside the project is never followed — the recall abstains); stored copies carry a digest
// of the anchored file and are rechecked against its CURRENT content (fresh / file-changed /
// file-missing / locator-escape); and known platform/host differences are preserved at the
// persistent memory formats and across a normal update cycle (win32-spelled source entries and
// win32-spelled install-ledger entries are normalized to the portable posix form; the update
// snapshot restores the original bytes and removes files the failed refresh created).
// 3 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeConfig, mkRoot } from './_d3-helpers.js';
import { recallForHook } from '../../../template_project/.claude/ukit/runtime/memory-recall.mjs';
import { resolveRecordFreshness } from '../../../template_project/.claude/ukit/runtime/memory-freshness.mjs';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../../src/core/updateSafety.js';

let root; let outside;
beforeEach(() => { root = mkRoot('ukit-b29d3-mem-'); });
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (outside) { fs.rmSync(outside, { recursive: true, force: true }); outside = null; }
});
const mk = (rel, content) => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

describe('b29 D3: memory settings, stored-copy recheck, platform formats across update', () => {
  it('[V5-19:211] custom memory.sources from config.json govern what hook recall loads through the canonical owner, and the ownership boundary holds: a source outside the project is never followed and the recall abstains', async () => {
    mk('docs/MEMORY.md', '- Default marker phrase xyzzy lives here\n');
    mk('docs/memory/custom.md', '- Prefer yarn over npm for installs\n');
    // the custom setting: recall loads ONLY the configured source — the default docs/MEMORY.md,
    // which also exists on disk, is not consulted.
    const customCfg = await writeConfig(root, { memory: { sources: ['docs/memory/custom.md'] } });
    const res = await recallForHook({ projectRoot: root, query: 'yarn installs', config: customCfg });
    expect(res.ranked).toHaveLength(1);
    expect(res.ranked[0].doc.provenance).toMatch(/^docs\/memory\/custom\.md:1$/);
    expect(res.ranked[0].doc.text).toContain('Prefer yarn over npm for installs');
    expect(res.ranked.map((e) => e.doc.provenance).join(' ')).not.toContain('docs/MEMORY.md');
    const resDefault = await recallForHook({ projectRoot: root, query: 'xyzzy default marker', config: customCfg });
    expect(resDefault.ranked).toHaveLength(0);
    // ownership: with the default sources a traversal source would leak nothing — a configured
    // source pointing outside the project is refused, so a file outside holding the secret is
    // never read and the recall honestly abstains.
    outside = fs.mkdtempSync(path.join(path.dirname(root), 'ukit-b29d3-out-'));
    fs.writeFileSync(path.join(outside, 'leaked.md'), '- SECRET-OUTSIDE-MARKER\n');
    const escapeCfg = await writeConfig(root, { memory: { sources: [path.join('..', path.basename(outside), 'leaked.md')] } });
    const esc = await recallForHook({ projectRoot: root, query: 'SECRET-OUTSIDE-MARKER', config: escapeCfg });
    expect(esc.ranked).toHaveLength(0);
    expect(JSON.stringify(esc)).not.toContain('SECRET-OUTSIDE-MARKER');
  });

  it('[V5-19:208] stored memory copies are rechecked against the current content of the file they anchor: unchanged digests read fresh, a changed or deleted source reads stale, and a locator outside the project is never followed', async () => {
    mk('src/notes.js', 'export const notes = 1;\n');
    const fp = sha1('export const notes = 1;\n');
    // the stored copy anchors the file by digest: with the file unchanged the record is fresh.
    const fresh = await resolveRecordFreshness({
      evidence: [{ kind: 'file', locator: 'src/notes.js', fingerprint: `sha1:${fp}` }],
    }, { projectRoot: root });
    expect(fresh).toMatchObject({ state: 'fresh', detail: 'file-match' });
    // the anchor is rechecked against the CURRENT file: an edited source makes the stored copy stale.
    mk('src/notes.js', 'export const notes = 2;\n');
    const changed = await resolveRecordFreshness({
      evidence: [{ kind: 'file', locator: 'src/notes.js', fingerprint: `sha1:${fp}` }],
    }, { projectRoot: root });
    expect(changed).toMatchObject({ state: 'stale', detail: 'file-changed' });
    // a deleted source is stale too — the copy never reads as current against a missing owner.
    fs.rmSync(path.join(root, 'src/notes.js'));
    const gone = await resolveRecordFreshness({
      evidence: [{ kind: 'file', locator: 'src/notes.js', fingerprint: `sha1:${fp}` }],
    }, { projectRoot: root });
    expect(gone).toMatchObject({ state: 'stale', detail: 'file-missing' });
    // and a locator outside the project is unverifiable, never followed: even with a real file
    // there, the verdict degrades to unknown instead of reading it.
    outside = fs.mkdtempSync(path.join(path.dirname(root), 'ukit-b29d3-out2-'));
    const outsideFile = path.join(outside, 'x.js');
    fs.writeFileSync(outsideFile, 'x');
    const escaped = await resolveRecordFreshness({
      evidence: [{ kind: 'file', locator: path.relative(root, outsideFile), fingerprint: `sha1:${sha1('x')}` }],
    }, { projectRoot: root });
    expect(escaped).toMatchObject({ state: 'unknown', detail: 'locator-unverifiable' });
  });

  it('[V5-17:194] platform/host differences are preserved at the persistent memory formats and a normal update: win32-spelled source entries load through recall, win32-spelled install-ledger entries snapshot to the portable form, and restore puts back the original bytes and removes files the failed refresh created', async () => {
    // persistent memory format: a win32-spelled source entry (as a Windows host would persist it)
    // reaches the same doc — the format, not the host spelling, is the contract.
    mk('docs/memory/win.md', '- Windows-hosted convention marker wfitz\n');
    const winCfg = await writeConfig(root, { memory: { sources: [path.win32.join('docs', 'memory', 'win.md')] } });
    const res = await recallForHook({ projectRoot: root, query: 'wfitz windows convention', config: winCfg });
    expect(res.ranked).toHaveLength(1);
    expect(res.ranked[0].doc.provenance).toMatch(/^docs\/memory\/win\.md:1$/);
    expect(res.ranked[0].doc.text).toContain('wfitz');
    // normal update at the persistent formats: the install ledger is written on the host's
    // separator (win32 here) and the snapshot normalizes it to the portable posix rel path…
    mk('notes/memo.md', 'memo original\n');
    const metaDir = path.join(root, '.claude', 'ukit', '.ukit');
    fs.mkdirSync(metaDir, { recursive: true });
    fs.writeFileSync(path.join(metaDir, 'install.json'), JSON.stringify({
      tool: 'ukit', schemaVersion: 2, version: '9.9.8',
      files: [{ p: path.win32.join('notes', 'memo.md'), t: 'config' }],
    }));
    const snap = await createUpdateSnapshot({ projectRoot: root });
    const manifest = JSON.parse(fs.readFileSync(path.join(snap.dir, 'manifest.json'), 'utf8'));
    const entry = manifest.files.find((f) => f.rel === 'notes/memo.md');
    expect(entry).toMatchObject({ existed: true, mode: expect.any(Number) });
    expect(entry.sha256).toBe(crypto.createHash('sha256').update('memo original\n').digest('hex'));
    // …the failed refresh then rewrites the file and tracks a new one (win32 entries again)…
    mk('notes/memo.md', 'memo corrupted by failed refresh\n');
    mk('notes/extra.md', 'created by the failed refresh\n');
    fs.writeFileSync(path.join(metaDir, 'install.json'), JSON.stringify({
      tool: 'ukit', schemaVersion: 2, version: '9.9.9',
      files: [
        { p: path.win32.join('notes', 'memo.md'), t: 'config' },
        { p: path.win32.join('notes', 'extra.md'), t: 'config' },
      ],
    }));
    // …and restore puts the original bytes back (hash-verified) and removes the refresh's file.
    // Three tracked files existed at snapshot time: the memo, the ledger itself and config.json.
    const done = await restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
    expect(done).toMatchObject({ ok: true, restored: 3, failures: [], mismatches: [] });
    expect(fs.readFileSync(path.join(root, 'notes/memo.md'), 'utf8')).toBe('memo original\n');
    expect(fs.existsSync(path.join(root, 'notes/extra.md'))).toBe(false);
  });
});
