// Owner files that are not UTF-8: what PowerShell and older Windows editors write must survive install and uninstall.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { ensureGitignore, removeGitignoreBlock } from '../../src/core/ensureGitignore.js';

let dir;
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x4-enc-'))); });
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });
const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

it.each([
  ['UTF-8 whose last letter ends in byte A0', Buffer.from('dist\nảnh/của bà\n')],
  ['an ANSI code page', Buffer.from('caf\xe9/\r\ndist\r\n', 'latin1')],
  ['a BOM and CRLF', Buffer.from('\uFEFFdự án/\r\n')],
])('.gitignore in %s keeps its bytes', async (_name, bytes) => {
  const file = path.join(dir, '.gitignore');
  fs.writeFileSync(file, bytes);
  expect(await ensureGitignore(dir)).toBe(true);
  expect(fs.readFileSync(file).includes(bytes.subarray(0, -1))).toBe(true);
  expect(await ensureGitignore(dir)).toBe(false);
  await removeGitignoreBlock(dir);
  expect(fs.readFileSync(file).equals(bytes)).toBe(true);
});

it('.gitignore in UTF-16 is left untouched and named', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const file = path.join(dir, '.gitignore');
  fs.writeFileSync(file, utf16('node_modules\r\n'));
  expect(await ensureGitignore(dir)).toBe(false);
  expect(fs.readFileSync(file).equals(utf16('node_modules\r\n'))).toBe(true);
  expect(warn.mock.calls.flat().join('\n')).toContain('UTF-16');
});

it('a UTF-16 CLAUDE.md keeps its rules readable after the merge', async () => {
  const targetPath = path.join(dir, 'CLAUDE.md');
  fs.writeFileSync(targetPath, utf16('# Của tôi\r\n\r\nLuật riêng\r\n'));
  const [entry] = await diffInstallPlan({ entries: [{ id: 'root-claude-md', targetPath, mergeStrategy: 'managed_template', renderedContent: '# UKit\n\n## Core\n\ntext\n' }] });
  expect(entry.action).toBe('update');
  expect(String(entry.renderedContent)).toContain('Luật riêng');
  expect(String(entry.renderedContent)).toContain('## Core');
});
