import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runCli } from '../../src/cli/index.js';

// Minimal stubs so runCli doesn't touch the filesystem
vi.mock('../../src/cli/commands/install.js', () => ({
  runInstall: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/diff.js', () => ({
  runDiff: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/doctor.js', () => ({
  runDoctor: vi.fn().mockResolvedValue(undefined),
  printDoctorHelp: vi.fn(),
  DOCTOR_HELP_FLAGS: new Set(['--help', '-h']),
}));
vi.mock('../../src/cli/commands/uninstall.js', () => ({
  runUninstall: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/indexTools.js', () => ({
  runIndexTools: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/status.js', () => ({
  runStatus: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/memory.js', () => ({
  runMemory: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/playbook.js', () => ({
  runPlaybook: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/cli/commands/update.js', () => ({
  runUpdate: vi.fn().mockResolvedValue(undefined),
}));

import { runInstall } from '../../src/cli/commands/install.js';
import { runDiff } from '../../src/cli/commands/diff.js';
import { runDoctor } from '../../src/cli/commands/doctor.js';
import { runUninstall } from '../../src/cli/commands/uninstall.js';
import { runIndexTools } from '../../src/cli/commands/indexTools.js';
import { runStatus } from '../../src/cli/commands/status.js';
import { runMemory } from '../../src/cli/commands/memory.js';
import { runPlaybook } from '../../src/cli/commands/playbook.js';
import { runUpdate } from '../../src/cli/commands/update.js';

const base = { packageRoot: '/pkg', projectRoot: '/proj', packageVersion: '1.4.0' };

beforeEach(() => vi.clearAllMocks());

describe('runCli — command routing', () => {
  it('defaults to install when no argv', async () => {
    await runCli({ ...base, argv: [] });
    expect(runInstall).toHaveBeenCalledOnce();
  });

  it('routes install command explicitly', async () => {
    await runCli({ ...base, argv: ['install'] });
    expect(runInstall).toHaveBeenCalledOnce();
  });

  it('routes diff command', async () => {
    await runCli({ ...base, argv: ['diff'] });
    expect(runDiff).toHaveBeenCalledOnce();
  });

  it('routes doctor command', async () => {
    await runCli({ ...base, argv: ['doctor'] });
    expect(runDoctor).toHaveBeenCalledOnce();
  });

  it('routes uninstall command', async () => {
    await runCli({ ...base, argv: ['uninstall'] });
    expect(runUninstall).toHaveBeenCalledOnce();
  });

  it('routes index command', async () => {
    await runCli({ ...base, argv: ['index', 'build'] });
    expect(runIndexTools).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: '/proj', argv: ['build'] }),
    );
  });

  it('routes alias "ukit build index"', async () => {
    await runCli({ ...base, argv: ['build', 'index'] });
    expect(runIndexTools).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: '/proj', argv: ['build'] }),
    );
  });

  it('routes status command', async () => {
    await runCli({ ...base, argv: ['status'] });
    expect(runStatus).toHaveBeenCalledOnce();
  });

  it('routes memory command', async () => {
    await runCli({ ...base, argv: ['memory', 'list'] });
    expect(runMemory).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: '/proj', argv: ['list'] }),
    );
  });

  it('routes playbook command', async () => {
    await runCli({ ...base, argv: ['playbook', 'list'] });
    expect(runPlaybook).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: '/proj', argv: ['list'] }),
    );
  });

  it('routes update command', async () => {
    await runCli({ ...base, argv: ['update'] });
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ packageVersion: '1.4.0', argv: [] }),
    );
  });

  it('doctor --help shows help and does not run doctor', async () => {
    await runCli({ ...base, argv: ['doctor', '--help'] });
    expect(runDoctor).not.toHaveBeenCalled();
  });

  it('P2 fix: --tools flag without explicit install command routes to install', async () => {
    await runCli({ ...base, argv: ['--tools=none'] });
    expect(runInstall).toHaveBeenCalledOnce();
  });

  it('P2 fix: passes full argv when flag is the first argument', async () => {
    await runCli({ ...base, argv: ['--tools=codex,opencode'] });
    expect(runInstall).toHaveBeenCalledWith(
      expect.objectContaining({ argv: ['--tools=codex,opencode'] }),
    );
  });

  it('passes remaining argv to install when explicit', async () => {
    await runCli({ ...base, argv: ['install', '--tools=none'] });
    expect(runInstall).toHaveBeenCalledWith(
      expect.objectContaining({ argv: ['--tools=none'] }),
    );
  });

  it('throws on unknown command', async () => {
    await expect(runCli({ ...base, argv: ['foobar'] })).rejects.toThrow('Unknown command');
  });

  it('--help does not call runInstall', async () => {
    await runCli({ ...base, argv: ['--help'] });
    expect(runInstall).not.toHaveBeenCalled();
  });

  it('-h does not call runInstall', async () => {
    await runCli({ ...base, argv: ['-h'] });
    expect(runInstall).not.toHaveBeenCalled();
  });

  it('--version does not call runInstall', async () => {
    await runCli({ ...base, argv: ['--version'] });
    expect(runInstall).not.toHaveBeenCalled();
  });

  it('-v does not call runInstall', async () => {
    await runCli({ ...base, argv: ['-v'] });
    expect(runInstall).not.toHaveBeenCalled();
  });

  it('help output reinforces the single-command workflow', async () => {
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });

    try {
      await runCli({ ...base, argv: ['help'] });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('remember only `ukit install`');
    expect(combined).toContain('fill the docs baseline once');
    expect(combined).toContain('Values: claude, codex, omp');
    expect(combined).toContain('Advanced / maintainer commands:');
    expect(combined).toContain('status             Show UKit runtime status');
    expect(combined).toContain('memory             Inspect shared UKit memory');
  });
});
