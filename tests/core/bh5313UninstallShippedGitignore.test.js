import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { ensureGitignore } from '../../src/core/ensureGitignore.js';

const SHIPPED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.gitignore');

async function installed(dir, gitignoreText) {
  await fs.mkdir(path.join(dir, '.claude/ukit/.ukit'), { recursive: true });
  await fs.writeFile(path.join(dir, '.claude/ukit/.ukit/install.json'), JSON.stringify({
    tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(), files: [],
  }));
  await fs.writeFile(path.join(dir, '.gitignore'), gitignoreText);
  await ensureGitignore(dir);
}

describe('uninstall and the root .gitignore', () => {
  let dir;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5313-gi-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('removes the .gitignore install created when the owner never changed it', async () => {
    await installed(dir, await fs.readFile(SHIPPED, 'utf8'));
    await uninstallUkit({ projectRoot: dir });
    await expect(fs.lstat(path.join(dir, '.gitignore'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps the shipped .gitignore once the owner added a rule', async () => {
    const edited = `${await fs.readFile(SHIPPED, 'utf8')}\nmy-secret-dir/\n`;
    await installed(dir, edited);
    await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, '.gitignore'), 'utf8')).toContain('my-secret-dir/');
  });

  it('removes an untouched shipped .claude/.gitattributes and keeps an edited one', async () => {
    const shippedAttrs = await fs.readFile(path.resolve(path.dirname(SHIPPED), '.claude/.gitattributes'), 'utf8');
    await installed(dir, 'node_modules/\n');
    await fs.writeFile(path.join(dir, '.claude/.gitattributes'), shippedAttrs);
    await uninstallUkit({ projectRoot: dir });
    await expect(fs.lstat(path.join(dir, '.claude/.gitattributes'))).rejects.toMatchObject({ code: 'ENOENT' });

    await installed(dir, 'node_modules/\n');
    await fs.writeFile(path.join(dir, '.claude/.gitattributes'), `${shippedAttrs}*.ps1 text eol=crlf\n`);
    await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, '.claude/.gitattributes'), 'utf8')).toContain('*.ps1');
  });

  it('gives back the owner\'s own .gitignore without the UKit block', async () => {
    await installed(dir, 'node_modules/\ndist/\n');
    await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, '.gitignore'), 'utf8')).toBe('node_modules/\ndist/\n');
  });
});
