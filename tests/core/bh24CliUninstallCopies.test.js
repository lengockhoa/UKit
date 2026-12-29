// An owner who keeps settings in a file named like a UKit copy, linked from the live name, must keep it on uninstall.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { buildPathConfig } from '../../src/core/paths.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OWN = '{\n  "env": {\n    "OWNER_MARK": "keep"\n  }\n}\n';

let projectRoot;
let homeDir;

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24copy-proj-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24copy-home-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('uninstall: files behind a link', () => {
  it.skipIf(process.platform === 'win32')('keeps the only original of a linked settings.local.json', async () => {
    const live = path.join(projectRoot, '.claude', 'settings.local.json');
    await fs.mkdir(path.dirname(live), { recursive: true });
    await fs.writeFile(`${live}.ukit-backup`, OWN);
    await fs.symlink('settings.local.json.ukit-backup', live);
    const pathConfig = buildPathConfig({ packageRoot, projectRoot });
    await runInstallPipeline({ packageVersion: '0.0.0', pathConfig, dryRun: false, homeDir });
    await uninstallUkit({ projectRoot });
    expect(await fs.readFile(live, 'utf8')).toBe(OWN);
  });
});
