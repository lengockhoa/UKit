import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runDecision } from '../../src/cli/commands/decision.js';
import { runMarkerStore } from '../../src/cli/commands/markerStore.js';
import { runPlaybook } from '../../src/cli/commands/playbook.js';

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-args-')); });
afterEach(async () => {
  process.exitCode = 0;
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe('CLI arguments are not silently accepted', () => {
  it('decision rejects a base URL without a scheme and writes nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await runDecision({ projectRoot: root, homeDir: root, argv: ['--base-url', 'openai.unicjsc.com', '--key', 'k-1234567890'] });
    expect(process.exitCode).toBe(1);
    await expect(fs.access(path.join(root, '.ukit', 'storage', 'gatewayDecision.json'))).rejects.toThrow();
  });

  it.each([[['migrat', '--apply']], [['migrate', '--aply', '--writers-stopped']]])('marker-store rejects %j', async (argv) => {
    await expect(runMarkerStore({ projectRoot: root, argv })).rejects.toThrow('Unknown argument');
  });

  it('playbook list rejects an unknown flag', async () => {
    await expect(runPlaybook({ projectRoot: root, homeDir: root, argv: ['list', '--jsno'] })).rejects.toThrow('Unknown argument');
  });
});
