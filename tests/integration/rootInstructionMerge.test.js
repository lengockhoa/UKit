import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmp;

beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rootmerge-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

const pc = () => ({
  projectRoot: tmp,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(tmp, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(tmp, '.claude', 'ukit', '.ukit', 'backups'),
});
const install = (v) => runInstallPipeline({ packageVersion: v, pathConfig: pc(), dryRun: false });
const read = (f) => fs.readFile(path.join(tmp, f), 'utf8');
const write = (f, s) => fs.writeFile(path.join(tmp, f), s);
const FILES = ['CLAUDE.md', 'AGENTS.md'];

// Simulate a v3 install: v3 recorded no per-section baseline in install.json.
async function dropBaseline() {
  const metaPath = pc().installMetaPath;
  const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  delete meta.managedHashes;
  delete meta.managedSections;
  await fs.writeFile(metaPath, JSON.stringify(meta));
}

describe('root CLAUDE.md / AGENTS.md section merge', () => {
  it('manifest declares both as managed_template', async () => {
    const m = await loadManifest(path.join(ROOT, 'manifests', 'platform.full.yaml'));
    const items = m.items ?? m.files;
    for (const id of ['root-claude-md', 'root-agents-md']) {
      expect(items.find((i) => i.id === id).mergeStrategy).toBe('managed_template');
    }
  });

  it.each(FILES)('%s: untouched file stays byte-identical on update', async (f) => {
    await install('1.0.0');
    const first = await read(f);
    await install('1.0.0');
    expect(await read(f)).toBe(first);
  });

  it.each(FILES)('%s: release bump refreshes the versioned heading once, no duplicate section', async (f) => {
    await install('1.0.0');
    await install('1.0.1');
    const after = await read(f);
    expect(after.match(/Shared Runtime/g)).toHaveLength(1);
    expect(after).toContain('## UKit v1.0.1 Shared Runtime');
  });

  it.each(FILES)('%s: owner section appended is kept verbatim and in place', async (f) => {
    await install('1.0.0');
    const owner = '\n## Owner Notes\nOWNER-MARKER-1\n- keep me\n';
    await write(f, (await read(f)) + owner);
    await install('1.0.1');
    const after = await read(f);
    expect(after.endsWith(owner)).toBe(true);
    expect(after.match(/## Owner Notes/g)).toHaveLength(1);
  });

  it.each(FILES)('%s: v3-style file (no baseline) keeps owner section, refreshes stale UKit section', async (f) => {
    await install('1.0.0');
    const fresh = await read(f);
    const stale = fresh.replace('## Core Rule\n', '## Core Rule\nSTALE-V3-LINE\n');
    expect(stale).not.toBe(fresh);
    await write(f, `${stale}\n## Owner Notes\nOWNER-MARKER-2\n`);
    await dropBaseline();
    await install('1.0.1');
    const after = await read(f);
    expect(after).toContain('OWNER-MARKER-2');
    expect(after).not.toContain('STALE-V3-LINE');
  });

  it('owner edit inside a UKit section with a recorded baseline is kept (documented behaviour)', async () => {
    await install('1.0.0');
    const edited = (await read('CLAUDE.md')).replace('## Core Rule\n', '## Core Rule\nOWNER-INLINE-EDIT\n');
    await write('CLAUDE.md', edited);
    await install('1.0.1');
    const after = await read('CLAUDE.md');
    expect(after).toContain('OWNER-INLINE-EDIT');
    expect(after.match(/## Core Rule/g)).toHaveLength(1);
  });

  it('a replaced v3-style file is backed up first', async () => {
    await install('1.0.0');
    const fresh = await read('CLAUDE.md');
    await write('CLAUDE.md', fresh.replace('## Core Rule\n', '## Core Rule\nSTALE\n'));
    await dropBaseline();
    await install('1.0.1');
    const dir = path.join(tmp, '.claude', 'ukit', '.ukit', 'backups');
    const names = (await fs.readdir(dir)).filter((n) => n.startsWith('CLAUDE.md.'));
    const bodies = await Promise.all(names.map((n) => fs.readFile(path.join(dir, n), 'utf8')));
    expect(bodies.some((b) => b.includes('STALE'))).toBe(true);
  });

  it('self-install (UKit repo) keeps the skip protection for existing root files', async () => {
    await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit' }));
    const own = '# hand-curated\n\n## Release Policy\nrepo only\n';
    await write('CLAUDE.md', own);
    await install('1.0.0');
    expect(await read('CLAUDE.md')).toBe(own);
  });
});
