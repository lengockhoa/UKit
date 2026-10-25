import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { uninstallUkit } from '../../src/core/uninstall.js';

let tmpDir;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-sidecar-'));
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function write(relPath, content = 'content') {
  const full = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content);
}
async function exists(relPath) {
  try {
    await fs.lstat(path.join(tmpDir, relPath));
    return true;
  } catch {
    return false;
  }
}
async function markAsInstalled(files, extra = {}) {
  const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, JSON.stringify({
    tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(), files, ...extra,
  }));
}
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

describe('uninstallUkit — CR-13 .ukit-new sidecar', () => {
  it('removes a recorded UKit-generated .ukit-new sidecar; keeps an unrecorded owner sidecar', async () => {
    const generated = 'new template';
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config' }], {
      sidecars: { 'docs/AI_HANDOFF/RULES.md.ukit-new': sha(Buffer.from(generated)) },
    });
    await write('docs/AI_HANDOFF/RULES.md', 'hand-edited');
    await write('docs/AI_HANDOFF/RULES.md.ukit-new', generated);

    const dry = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
    expect(dry.wouldRemove).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'));
    expect(await exists('docs/AI_HANDOFF/RULES.md.ukit-new')).toBe(true);

    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('docs/AI_HANDOFF/RULES.md.ukit-new')).toBe(false);
  });

  it('preserves a .ukit-new file beside a tracked file when no hash is recorded', async () => {
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config' }]);
    await write('docs/AI_HANDOFF/RULES.md', 'hand-edited');
    await write('docs/AI_HANDOFF/RULES.md.ukit-new', 'owner-authored');

    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('docs/AI_HANDOFF/RULES.md.ukit-new')).toBe(true);
    expect(result.preservedSidecars).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'));
  });

  it('does not touch a .ukit-new file whose owner is not tracked', async () => {
    await markAsInstalled([{ p: 'CLAUDE.md', t: 'config' }]);
    await write('CLAUDE.md');
    await write('docs/other.md.ukit-new', 'user file');

    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('docs/other.md.ukit-new')).toBe(true);
  });
});

describe('uninstallUkit — CR-13 managed_template owner preservation', () => {
  const TEMPLATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/docs/AI_HANDOFF/RULES.md');
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

  it('RED->GREEN: keeps a hand-edited RULES.md byte-identical and reports it as preserved', async () => {
    const edited = '# RULES hand-edited by owner\n';
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config', h: sha(await fs.readFile(TEMPLATE)) }]);
    await write('docs/AI_HANDOFF/RULES.md', edited);

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(await fs.readFile(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md'), 'utf8')).toBe(edited);
    expect(result.preservedOwnerEdited).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md'));
  });

  it('removes an unedited managed RULES.md whose bytes match the recorded hash', async () => {
    const shipped = await fs.readFile(TEMPLATE);
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config', h: sha(shipped) }]);
    await write('docs/AI_HANDOFF/RULES.md', shipped);

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('docs/AI_HANDOFF/RULES.md')).toBe(false);
    expect(result.preservedOwnerEdited).toEqual([]);
  });

  it('legacy managed child with no hash: kept when it differs from the shipped template, removed when equal', async () => {
    const shipped = await fs.readFile(TEMPLATE);
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config' }]);
    await write('docs/AI_HANDOFF/RULES.md', 'legacy owner edit\n');
    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('docs/AI_HANDOFF/RULES.md')).toBe(true);

    // First uninstall removes install.json; re-arm the ledger for the second pass.
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config' }]);
    await write('docs/AI_HANDOFF/RULES.md', shipped);
    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('docs/AI_HANDOFF/RULES.md')).toBe(false);
  });

  it('dry-run writes nothing and lists the owner-edited file as preserved', async () => {
    await markAsInstalled([{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config', h: 'a'.repeat(64) }]);
    await write('docs/AI_HANDOFF/RULES.md', 'owner edit\n');
    const before = await fs.readFile(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md'), 'utf8');

    const dry = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });

    expect(dry.preservedOwnerEdited).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md'));
    expect(await fs.readFile(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md'), 'utf8')).toBe(before);
    expect(await exists('.claude/ukit/.ukit/install.json')).toBe(true);
  });
});
