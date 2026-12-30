import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { recordFor, removeUnchangedManagedSections } from '../../src/core/managedTemplateMerge.js';

const TEMPLATE = '# CLAUDE.md - x\n<!-- generated -->\n\n## Core Rule\n- one\n\n## Skills\n- two\n';

describe('removeUnchangedManagedSections', () => {
  const recorded = recordFor(TEMPLATE, { markdown: true });

  it('keeps the owner text and drops the sections UKit wrote', () => {
    const owner = `# Mine\nuse tabs\n\n## Core Rule\n- one\n\n## Skills\n- two\n`;
    expect(removeUnchangedManagedSections({ existing: owner, recorded })).toEqual({ content: '# Mine\nuse tabs\n', changed: true });
  });

  it('keeps a UKit section the owner edited and an owner-only section', () => {
    const owner = `${TEMPLATE.replace('- two', '- two\n- mine')}\n## Extra\nkeep\n`;
    const { content } = removeUnchangedManagedSections({ existing: owner, recorded });
    expect(content).toContain('- mine');
    expect(content).toContain('## Extra\nkeep');
    expect(content).not.toContain('## Core Rule');
  });

  it('keeps CRLF and the BOM', () => {
    const owner = '﻿# Mine\r\n\r\n## Core Rule\r\n- one\r\n\r\n## Skills\r\n- two\r\n';
    expect(removeUnchangedManagedSections({ existing: owner, recorded }).content).toBe('﻿# Mine\r\n');
  });

  it('returns null content when nothing of the owner is left, and changes nothing without a record', () => {
    expect(removeUnchangedManagedSections({ existing: TEMPLATE, recorded }).content).toBeNull();
    expect(removeUnchangedManagedSections({ existing: TEMPLATE, recorded: null })).toEqual({ content: TEMPLATE, changed: false });
  });
});

describe('uninstall of CLAUDE.md that holds owner text next to UKit sections', () => {
  let dir;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh536-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('leaves only the owner text', async () => {
    await fs.mkdir(path.join(dir, '.claude/ukit/.ukit'), { recursive: true });
    await fs.writeFile(path.join(dir, 'CLAUDE.md'), '# Mine\nuse tabs\n\n## Core Rule\n- one\n\n## Skills\n- two\n');
    await fs.writeFile(path.join(dir, '.claude/ukit/.ukit/install.json'), JSON.stringify({
      tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(),
      files: [{ p: 'CLAUDE.md', t: 'config' }],
      managedSections: { 'CLAUDE.md': recordFor(TEMPLATE, { markdown: true }) },
    }));
    const result = await uninstallUkit({ projectRoot: dir });
    expect(result.wasInstalled).toBe(true);
    expect(await fs.readFile(path.join(dir, 'CLAUDE.md'), 'utf8')).toBe('# Mine\nuse tabs\n');
  });
});
