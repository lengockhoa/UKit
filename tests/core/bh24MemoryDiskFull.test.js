import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMemory } from '../../src/cli/commands/memory.js';
import { createBackup } from '../../src/core/memory/storeBackup.js';
import { captureAnchors } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const roots = [];
async function project() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-full-'));
  roots.push(root);
  const projectRoot = path.join(root, 'project');
  const homeDir = path.join(root, 'home');
  await fs.mkdir(homeDir, { recursive: true });
  await fs.cp(path.join(repo, 'template_project/.claude/ukit'), path.join(projectRoot, '.claude/ukit'), { recursive: true });
  await fs.cp(path.join(repo, 'template_project/ukit/storage'), path.join(projectRoot, '.ukit/storage'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'docs'));
  await fs.writeFile(path.join(projectRoot, 'docs/MEMORY.md'), '# Memory\nkeep me\n');
  await fs.writeFile(path.join(projectRoot, 'package.json'), '{"name":"shop"}');
  return { projectRoot, homeDir };
}

/** Every write of a path matching `pattern` stores half and fails like a full disk. */
function fillDisk(pattern) {
  const write = fs.writeFile.bind(fs);
  vi.spyOn(fs, 'writeFile').mockImplementation(async (file, data, options) => {
    if (!pattern.test(String(file))) return write(file, data, options);
    await write(file, data.slice(0, Math.floor(data.length / 2)), options);
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('memory writes on a full disk', () => {
  it('promote leaves MEMORY.md as it was and no partial file next to it', async () => {
    const { projectRoot, homeDir } = await project();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await runMemory({ projectRoot, homeDir, argv: ['propose', 'Refunds need approval within seven days'] });
    fillDisk(/MEMORY\.md/);
    await expect(runMemory({ projectRoot, homeDir, argv: ['promote'] })).rejects.toThrow('ENOSPC');
    expect(await fs.readdir(path.join(projectRoot, 'docs'))).toEqual(['MEMORY.md']);
    expect(await fs.readFile(path.join(projectRoot, 'docs/MEMORY.md'), 'utf8')).toBe('# Memory\nkeep me\n');
  });

  it('a candidate that was stored is not reported as failed when only the old-format copy cannot be written', async () => {
    const { projectRoot, homeDir } = await project();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fillDisk(/[\\/]projects[\\/]/);
    await runMemory({ projectRoot, homeDir, argv: ['propose', 'Refunds need approval within seven days'] });
    const id = log.mock.calls.flat().join('\n').match(/Proposed (pc_[0-9a-f]+)/)?.[1];
    expect(id).toBeTruthy();
    await runMemory({ projectRoot, homeDir, argv: ['approve', id] });
    expect(warn.mock.calls.flat().join('\n')).toContain('could not be written');
  });

  it('names the full disk when the lock cannot be written, not a lock wait', async () => {
    const { projectRoot, homeDir } = await project();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    fillDisk(/\.lock[\\/]owner$/);
    await expect(runMemory({ projectRoot, homeDir, argv: ['propose', 'Refunds need approval within seven days'] }))
      .rejects.toThrow('could not write the lock (ENOSPC)');
  });

  it('a failed anchor save leaves no temporary file', async () => {
    const { projectRoot } = await project();
    await fs.writeFile(path.join(projectRoot, 'a.js'), '1');
    fillDisk(/anchors\.json\..*\.tmp$/);
    await captureAnchors(projectRoot, [{ id: 'record:mem_aaaaaaaaaaaa', type: 'derived_fact', text: 'see a.js', evidence: ['a.js'] }])
      .catch(() => {});
    const dir = path.join(projectRoot, '.ukit/storage/memory/v2');
    expect((await fs.readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('a failed backup leaves no folder that looks like a backup', async () => {
    const { projectRoot, homeDir } = await project();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await runMemory({ projectRoot, homeDir, argv: ['propose', 'Refunds need approval within seven days'] });
    fillDisk(/backups/);
    await expect(createBackup({ projectRoot })).rejects.toThrow('ENOSPC');
    expect(await fs.readdir(path.join(projectRoot, '.ukit/storage/memory/backups'))).toEqual([]);
  });
});
