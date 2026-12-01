import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ensureGitignore, removeGitignoreBlock } from '../../src/core/ensureGitignore.js';
import { mergeSettingsJson } from '../../src/core/diffPlan.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';
import { resolveProjectRelativePath } from '../../src/core/fileOps.js';

const BOM = '﻿';
let tmp;
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r1-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('.gitignore with a UTF-8 BOM', () => {
  const START = '# UKit generated (do not edit)';
  it('does not duplicate the UKit block when the BOM sits on the start marker', async () => {
    const file = path.join(tmp, '.gitignore');
    await fs.writeFile(file, `${BOM}${START}\n/.cache/\n# /UKit\n`);
    await ensureGitignore(tmp);
    await ensureGitignore(tmp);
    const out = await fs.readFile(file, 'utf8');
    expect(out.split('\n').filter((l) => l.replace(BOM, '') === START)).toHaveLength(1);
    expect(out.startsWith(BOM)).toBe(true);
  });

  it('removeGitignoreBlock removes a block whose marker carries the BOM and keeps the BOM', async () => {
    const file = path.join(tmp, '.gitignore');
    await fs.writeFile(file, `${BOM}${START}\n/.cache/\n# /UKit\n`);
    expect(await removeGitignoreBlock(tmp)).toBe(true);
    expect(await fs.readFile(file, 'utf8')).not.toContain(START);
  });
});

describe('BOM-prefixed JSON config files', () => {
  it('mergeSettingsJson keeps user keys from a BOM settings.json', () => {
    const out = JSON.parse(mergeSettingsJson(`${BOM}{"model":"haiku","custom":1}`, '{"hooks":{},"model":"opus"}'));
    expect(out.custom).toBe(1);
    expect(out.model).toBe('haiku');
  });

  it('mergeRuntimeConfigText merges (not replaces) a BOM config.json', () => {
    const rendered = JSON.stringify({ version: '9', agent: 'claude-code' });
    const r = mergeRuntimeConfigText(`${BOM}{"autonomy":{"level":"free-run"}}`, rendered);
    expect(r.report.fallback).toBeNull();
    expect(JSON.parse(r.text).autonomy.level).toBe('free-run');
  });
});

describe('restoreUpdateSnapshot', () => {
  it('removes files that only the failed refresh tracked in the new ledger', async () => {
    const ledger = path.join(tmp, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(ledger), { recursive: true });
    await fs.writeFile(ledger, JSON.stringify({ tool: 'ukit', files: [{ p: '.claude/a.md', t: 'file' }] }));
    await fs.writeFile(path.join(tmp, '.claude/a.md'), 'old');
    const { dir } = await createUpdateSnapshot({ projectRoot: tmp });
    await fs.writeFile(path.join(tmp, '.claude/b.md'), 'created by failed install');
    await fs.writeFile(ledger, JSON.stringify({ tool: 'ukit', files: [{ p: '.claude/a.md', t: 'file' }, { p: '.claude/b.md', t: 'file' }] }));
    await restoreUpdateSnapshot({ projectRoot: tmp, snapshotDir: dir });
    await expect(fs.access(path.join(tmp, '.claude/b.md'))).rejects.toThrow();
  });
});

describe('resolveProjectRelativePath', () => {
  it('accepts a project child whose name merely starts with two dots', () => {
    expect(resolveProjectRelativePath(tmp, '..data/x')).toBe(path.join(tmp, '..data', 'x'));
    expect(resolveProjectRelativePath(tmp, '../x')).toBeNull();
  });
});
