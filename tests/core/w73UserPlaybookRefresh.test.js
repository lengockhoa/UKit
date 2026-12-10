// Wave 7 (N=3): V5-06 managed user playbook refresh. An unedited UKit seed follows the template; an owner
// override is never overwritten, never deleted, and is reported by relative path. Temp dirs only.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { refreshUserPlaybooks } from '../../src/core/userPlaybookRefresh.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'w73-refresh-')); fs.mkdirSync(path.join(root, 'playbooks')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const target = (name) => path.join(root, 'playbooks', name);
const entry = (name, content, extra = {}) => ({ type: 'file', targetPath: target(name), renderedContent: content, ...extra });

describe('refreshUserPlaybooks keeps owner content and reports it', () => {
  // V5-06 #484
  it('an owner-edited playbook keeps its bytes and is listed as an override while the unedited seed is refreshed', async () => {
    fs.writeFileSync(target('bug-fix.md'), 'OWNER EDIT');
    fs.writeFileSync(target('refactor.md'), 'old seed');
    const res = await refreshUserPlaybooks({
      diff: [entry('bug-fix.md', 'NEW bug'), entry('refactor.md', 'NEW refactor')],
      userRoot: root,
      recordedFiles: { 'playbooks/bug-fix.md': sha('old seed'), 'playbooks/refactor.md': sha('old seed') },
    });
    expect(fs.readFileSync(target('bug-fix.md'), 'utf8')).toBe('OWNER EDIT');
    expect(res.overrides).toEqual(['playbooks/bug-fix.md']);
    expect(fs.readFileSync(target('refactor.md'), 'utf8')).toBe('NEW refactor');
    expect(res.refreshed).toEqual(['playbooks/refactor.md']);
  });

  // V5-06 #208
  it('stored install records are read to decide ownership: the recorded hash is what marks a file as an unedited seed', async () => {
    fs.writeFileSync(target('a.md'), 'seed v1');
    const kept = await refreshUserPlaybooks({ diff: [entry('a.md', 'seed v2')], userRoot: root, recordedFiles: { 'playbooks/a.md': sha('something else') } });
    expect(kept.overrides).toEqual(['playbooks/a.md']);
    expect(fs.readFileSync(target('a.md'), 'utf8')).toBe('seed v1');
    const refreshed = await refreshUserPlaybooks({ diff: [entry('a.md', 'seed v2')], userRoot: root, recordedFiles: { 'playbooks/a.md': sha('seed v1') } });
    expect(refreshed.refreshed).toEqual(['playbooks/a.md']);
    expect(fs.readFileSync(target('a.md'), 'utf8')).toBe('seed v2');
  });

  // V5-06 #176
  it('the returned files map records the template hash of every refreshed or current seed so the next run can continue from it', async () => {
    fs.writeFileSync(target('a.md'), 'v1');
    fs.writeFileSync(target('b.md'), 'same');
    const res = await refreshUserPlaybooks({
      diff: [entry('a.md', 'v2'), entry('b.md', 'same')],
      userRoot: root,
      recordedFiles: { 'playbooks/a.md': sha('v1'), 'playbooks/other.md': 'keep-me' },
    });
    expect(res.files['playbooks/a.md']).toBe(sha('v2'));
    expect(res.files['playbooks/b.md']).toBe(sha('same'));
    expect(res.files['playbooks/other.md']).toBe('keep-me');
  });

  // V5-06 #180
  it('failure semantics are preserved: a missing file, a symlink, a directory and a link entry are skipped without error or deletion', async () => {
    fs.writeFileSync(path.join(root, 'real.md'), 'real');
    fs.symlinkSync(path.join(root, 'real.md'), target('sym.md'));
    fs.mkdirSync(target('dir.md'));
    const res = await refreshUserPlaybooks({
      diff: [entry('absent.md', 'x'), entry('sym.md', 'x'), entry('dir.md', 'x'), entry('linked.md', 'x', { type: 'link' })],
      userRoot: root,
      recordedFiles: {},
    });
    expect(res.refreshed).toEqual([]);
    expect(res.overrides).toEqual([]);
    expect(fs.readFileSync(path.join(root, 'real.md'), 'utf8')).toBe('real');
    expect(fs.lstatSync(target('sym.md')).isSymbolicLink()).toBe(true);
    expect(fs.statSync(target('dir.md')).isDirectory()).toBe(true);
    expect(fs.existsSync(target('absent.md'))).toBe(false);
  });

  it('only files under playbooks are in scope: a managed file elsewhere in the user root is never touched', async () => {
    fs.writeFileSync(path.join(root, 'settings.json'), 'old');
    const res = await refreshUserPlaybooks({
      diff: [{ type: 'file', targetPath: path.join(root, 'settings.json'), renderedContent: 'new' }],
      userRoot: root,
      recordedFiles: { 'settings.json': sha('old') },
    });
    expect(fs.readFileSync(path.join(root, 'settings.json'), 'utf8')).toBe('old');
    expect(res.refreshed).toEqual([]);
  });

  it('a v3 seed with no recorded hashes is an override unless it byte-equals a known shipped version', async () => {
    fs.writeFileSync(target('custom.md'), 'owner wrote this');
    const res = await refreshUserPlaybooks({ diff: [entry('custom.md', 'tpl')], userRoot: root, recordedFiles: undefined });
    expect(res.refreshed).toEqual([]);
    expect(res.overrides).toEqual(['playbooks/custom.md']);
    expect(fs.readFileSync(target('custom.md'), 'utf8')).toBe('owner wrote this');
  });
});
