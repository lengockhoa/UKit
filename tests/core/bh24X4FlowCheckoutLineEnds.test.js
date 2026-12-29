// Git on Windows checks files out with CRLF. A file whose line ends changed is still UKit's; an edited one is the owner's.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyDiffResults } from '../../src/core/applyPlan.js';
import { contentHashes } from '../../src/core/fileOps.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

let dir;
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x4-eol-'))); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const sha = (value) => createHash('sha256').update(value).digest('hex');
const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

it('contentHashes matches line-end twins only, and never for binary bytes', () => {
  expect(contentHashes('a\r\nb\r\n')).toContain(sha('a\nb\n'));
  expect(contentHashes('a\nb\n')).toContain(sha('a\r\nb\r\n'));
  expect(contentHashes('a\r\nc\r\n')).not.toContain(sha('a\nb\n'));
  expect(contentHashes(Buffer.from('\0\r\n'))).toEqual([sha('\0\r\n')]);
});

describe('after a CRLF checkout', () => {
  it('uninstall removes an unedited file and keeps an edited one', async () => {
    const h = sha('one\ntwo\n');
    put('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files: [{ p: '.claude/hooks/a.mjs', h }, { p: '.claude/hooks/b.mjs', h }] }));
    const same = put('.claude/hooks/a.mjs', 'one\r\ntwo\r\n');
    const edited = put('.claude/hooks/b.mjs', 'one\r\nmine\r\n');
    const result = await uninstallUkit({ projectRoot: dir });
    expect(fs.existsSync(same)).toBe(false);
    expect(fs.readFileSync(edited, 'utf8')).toBe('one\r\nmine\r\n');
    expect(result.preservedOwnerEdited).toEqual([edited]);
  });

  it.each([['one\r\n', false], ['mine\r\n', true]])('install reports %j as edited: %s', async (onDisk, ownerEdited) => {
    const targetPath = put('.claude/hooks/a.sh', onDisk);
    const { replaced } = await applyDiffResults(
      [{ id: 'a', targetPath, type: 'hook', action: 'update', exists: true, mergeStrategy: 'overwrite_with_backup', existingContent: onDisk, renderedContent: 'two\n' }],
      { projectRoot: dir, backupRoot: path.join(dir, 'backups'), recordedManagedHashes: new Map([[targetPath, sha('one\n')]]) },
    );
    expect(replaced.map((r) => r.ownerEdited)).toEqual([ownerEdited]);
    expect(fs.readFileSync(targetPath, 'utf8')).toBe('two\n');
  });
});
