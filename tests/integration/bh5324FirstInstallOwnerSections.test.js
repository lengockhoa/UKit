import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

// The owner's own CLAUDE.md/AGENTS.md had sections under headings UKit also uses ("## Working Rules", "## Skills").
// The first install replaced their text with UKit's, and uninstall then stripped those sections, so it was gone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OWNER = '# Team rules\n\n## Working Rules\n\n- OWNER-RULE-1\n\n## Skills\n\nOWNER-SKILLS-2\n';
let tmp;

beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5324-sections-')); });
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

describe('first install keeps owner sections that share a UKit heading', () => {
  it.each(['CLAUDE.md', 'AGENTS.md'])('%s: owner text kept on install and update', async (f) => {
    await fs.writeFile(path.join(tmp, f), OWNER);
    await install('1.0.0');
    const first = await read(f);
    expect(first).toContain('OWNER-RULE-1');
    expect(first).toContain('OWNER-SKILLS-2');
    expect(first.match(/^## Working Rules$/gm)).toHaveLength(1);
    await install('1.0.1');
    const second = await read(f);
    expect(second).toContain('OWNER-RULE-1');
    expect(second).toContain('OWNER-SKILLS-2');
  });

  it('uninstall gives the owner file back unchanged', async () => {
    await fs.writeFile(path.join(tmp, 'CLAUDE.md'), OWNER);
    await install('1.0.0');
    await uninstallUkit({ projectRoot: tmp });
    expect(await read('CLAUDE.md')).toBe(OWNER);
  });
});
