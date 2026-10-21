import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmp;

const pc = () => ({
  projectRoot: tmp,
  templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
  manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(tmp, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(tmp, '.claude', 'ukit', '.ukit', 'backups'),
});
const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: pc(), dryRun: false });
const readJson = async (rel) => JSON.parse(await fs.readFile(path.join(tmp, rel), 'utf8'));
const writeJson = (rel, v) => fs.writeFile(path.join(tmp, rel), `${JSON.stringify(v, null, 2)}\n`);

beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cfgpres-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

describe('U1/U2 config preservation through the real install pipeline', () => {
  it('default install, then same-version reinstall, leaves both configs byte-identical', async () => {
    await install('3.4.28');
    const s1 = await fs.readFile(path.join(tmp, '.claude/settings.json'), 'utf8');
    const c1 = await fs.readFile(path.join(tmp, '.ukit/storage/config.json'), 'utf8');
    await install('3.4.28');
    expect(await fs.readFile(path.join(tmp, '.claude/settings.json'), 'utf8')).toBe(s1);
    expect(await fs.readFile(path.join(tmp, '.ukit/storage/config.json'), 'utf8')).toBe(c1);
  });

  it('upgrade old→new keeps user settings/config customisations, updates version and hooks', async () => {
    await install('3.4.27');
    const settings = await readJson('.claude/settings.json');
    const templateHooks = settings.hooks;
    settings.model = 'opus';
    settings.permissions.allow.push('Bash(make:*)');
    settings.permissions.defaultMode = 'plan';
    settings.env.MY_TEAM_VAR = 'x';
    settings.statusLine = { type: 'command', command: 'echo hi' };
    settings.hooks = { PreToolUse: [] }; // tampered / stale hook wiring
    await writeJson('.claude/settings.json', settings);

    const config = await readJson('.ukit/storage/config.json');
    config.version = '3.4.27';
    config.subagents = { ...config.subagents, smallTaskModel: 'my-model' };
    config.autonomy.level = 'free-run';
    config.orchestration.allowUnsafeEval = true;
    config.teamSpecific = { keep: 'me' };
    await writeJson('.ukit/storage/config.json', config);

    await install('3.4.28');

    const s = await readJson('.claude/settings.json');
    expect(s.model).toBe('opus');
    expect(s.permissions.allow).toContain('Bash(make:*)');
    expect(s.permissions.defaultMode).toBe('plan');
    expect(s.env.MY_TEAM_VAR).toBe('x');
    expect(s.statusLine).toEqual({ type: 'command', command: 'echo hi' });
    expect(s.hooks).toEqual(templateHooks); // UKit-owned wiring restored

    const c = await readJson('.ukit/storage/config.json');
    expect(c.version).toBe('3.4.28');
    expect(c.subagents.smallTaskModel).toBe('my-model');
    expect(c.autonomy.level).toBe('free-run');
    expect(c.teamSpecific).toEqual({ keep: 'me' });
    expect(c.orchestration.allowUnsafeEval).toBe(false); // security opt-in must be re-confirmed

    // a timestamped backup of the pre-migration file exists
    const walk = async (d) => (await fs.readdir(d, { withFileTypes: true })).flatMap((e) => (e.isDirectory() ? [] : [e.name]));
    const backups = await walk(path.join(tmp, '.claude/ukit/.ukit/backups/.ukit/storage'));
    expect(backups.some((n) => n.startsWith('config.json.') && n.endsWith('.bak'))).toBe(true);
  });

  it('retains the template default while preserving explicit user choices across upgrades', async () => {
    await install('3.4.27');
    expect((await readJson('.claude/settings.json')).permissions.defaultMode).toBe('bypassPermissions');
    for (const mode of ['bypassPermissions', 'default', 'plan', 'acceptEdits', 'dontAsk']) {
      const settings = await readJson('.claude/settings.json');
      settings.permissions.defaultMode = mode;
      settings.hooks = { PreToolUse: [] }; // force the actual merge/write path
      await writeJson('.claude/settings.json', settings);
      await install('3.4.28');
      expect((await readJson('.claude/settings.json')).permissions.defaultMode).toBe(mode);
      await install('3.4.28');
      expect((await readJson('.claude/settings.json')).permissions.defaultMode).toBe(mode);
    }
    const settings = await readJson('.claude/settings.json');
    delete settings.permissions.defaultMode; // absent scalar falls back to the established template default
    settings.hooks = { PreToolUse: [] };
    await writeJson('.claude/settings.json', settings);
    await install('3.4.28');
    expect((await readJson('.claude/settings.json')).permissions.defaultMode).toBe('bypassPermissions');

    const otherRoot = path.join(tmp, 'independent-project');
    await fs.mkdir(otherRoot);
    await runInstallPipeline({
      packageVersion: '3.4.28',
      pathConfig: {
        ...pc(), projectRoot: otherRoot,
        installMetaPath: path.join(otherRoot, '.claude/ukit/.ukit/install.json'),
        backupRoot: path.join(otherRoot, '.claude/ukit/.ukit/backups'),
      },
      dryRun: false,
    });
    const other = JSON.parse(await fs.readFile(path.join(otherRoot, '.claude/settings.json'), 'utf8'));
    expect(other.permissions.defaultMode).toBe('bypassPermissions');
  });

  it('a user config that would be invalid after merge is left untouched (migration failure)', async () => {
    await install('3.4.27');
    const config = await readJson('.ukit/storage/config.json');
    config.autonomy.level = 'turbo';
    await writeJson('.ukit/storage/config.json', config);
    const before = await fs.readFile(path.join(tmp, '.ukit/storage/config.json'), 'utf8');
    await install('3.4.28');
    expect(await fs.readFile(path.join(tmp, '.ukit/storage/config.json'), 'utf8')).toBe(before);
  });

  it('preserves OMP-specific settings (.omp/config.yml modelRoles) across reinstall', async () => {
    await install('3.4.27');
    const ompPath = path.join(tmp, '.omp', 'config.yml');
    let text = await fs.readFile(ompPath, 'utf8');
    if (!/^modelRoles:/m.test(text)) text += '\nmodelRoles:\n  default: my/custom-model\n';
    else text = text.replace(/^modelRoles:.*\n(?:[ \t]+.*\n)*/m, 'modelRoles:\n  default: my/custom-model\n');
    await fs.writeFile(ompPath, text);
    await install('3.4.28');
    expect(await fs.readFile(ompPath, 'utf8')).toContain('my/custom-model');
  });
});
