import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { diffInstallPlan } from '../../src/core/diffPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-diff-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function entry(overrides = {}) {
  return {
    id: 'test',
    targetPath: path.join(tmpDir, 'test.md'),
    renderedContent: '# Hello\n',
    mergeStrategy: 'overwrite_with_backup',
    ...overrides,
  };
}

describe('diffInstallPlan', () => {
  it('marks new files as create', async () => {
    const plan = { entries: [entry()] };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('create');
    expect(results[0].exists).toBe(false);
  });

  it('marks unchanged files as unchanged', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Hello\n');
    const plan = { entries: [entry({ targetPath, renderedContent: '# Hello\n' })] };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('unchanged');
    expect(results[0].exists).toBe(true);
  });

  it('marks changed files as update for overwrite_with_backup', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Old\n');
    const plan = {
      entries: [entry({ targetPath, renderedContent: '# New\n' })],
    };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('update');
  });

  it('marks changed files as skip for skip strategy', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Old\n');
    const plan = {
      entries: [
        entry({ targetPath, renderedContent: '# New\n', mergeStrategy: 'skip' }),
      ],
    };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('skip');
  });

  describe('append merge strategy', () => {
    it('marks as create when file does not exist', async () => {
      const plan = {
        entries: [entry({ mergeStrategy: 'append' })],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
    });

    it('marks as unchanged when content already present', async () => {
      const targetPath = path.join(tmpDir, 'hook.md');
      await fs.writeFile(targetPath, '# Existing\n# Hello\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# Hello\n',
            mergeStrategy: 'append',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks as update when content not yet present', async () => {
      const targetPath = path.join(tmpDir, 'hook.md');
      await fs.writeFile(targetPath, '# Existing only\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# New content\n',
            mergeStrategy: 'append',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
    });
  });

  describe('prepend merge strategy', () => {
    it('marks as create when file does not exist', async () => {
      const plan = {
        entries: [entry({ mergeStrategy: 'prepend' })],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
    });

    it('marks as unchanged when content already present at start', async () => {
      const targetPath = path.join(tmpDir, 'project.md');
      await fs.writeFile(targetPath, '# Hello\n# Existing\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# Hello\n',
            mergeStrategy: 'prepend',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks as update when content not present at start', async () => {
      const targetPath = path.join(tmpDir, 'project.md');
      await fs.writeFile(targetPath, '# Existing only\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# New intro\n',
            mergeStrategy: 'prepend',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
    });
  });

  it('processes multiple entries', async () => {
    const plan = {
      entries: [
        entry({ id: 'a', targetPath: path.join(tmpDir, 'a.md') }),
        entry({ id: 'b', targetPath: path.join(tmpDir, 'b.md') }),
      ],
    };
    const results = await diffInstallPlan(plan);
    expect(results).toHaveLength(2);
    expect(results[0].action).toBe('create');
    expect(results[1].action).toBe('create');
  });

  describe('skip strategy — non-regular/unreadable existing target is not missing (TASK-040)', () => {
    function skipEntry(overrides = {}) {
      return entry({ mergeStrategy: 'skip', ...overrides });
    }

    it('marks create when the path truly does not exist', async () => {
      const plan = { entries: [skipEntry()] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
      expect(results[0].exists).toBe(false);
    });

    it('marks skip when the target is a directory', async () => {
      const targetPath = path.join(tmpDir, 'seed-dir');
      await fs.mkdir(targetPath);
      const plan = { entries: [skipEntry({ targetPath })] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('skip');
      expect(results[0].exists).toBe(true);
    });

    it('marks skip when the target is a broken symlink', async () => {
      const targetPath = path.join(tmpDir, 'seed-link');
      await fs.symlink(path.join(tmpDir, 'does-not-exist'), targetPath);
      const plan = { entries: [skipEntry({ targetPath })] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('skip');
      expect(results[0].exists).toBe(true);
    });

    it('marks skip when the target is a symlink to a readable file', async () => {
      const realFile = path.join(tmpDir, 'real.md');
      await fs.writeFile(realFile, '# real\n');
      const targetPath = path.join(tmpDir, 'seed-link');
      await fs.symlink(realFile, targetPath);
      const plan = { entries: [skipEntry({ targetPath })] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('skip');
      expect(results[0].exists).toBe(true);
    });

    it('marks skip when the target is an unreadable regular file', async () => {
      const targetPath = path.join(tmpDir, 'seed-unreadable.md');
      await fs.writeFile(targetPath, '# owner\n');
      await fs.chmod(targetPath, 0o000);
      try {
        const plan = { entries: [skipEntry({ targetPath })] };
        const results = await diffInstallPlan(plan);
        expect(results[0].action).toBe('skip');
        expect(results[0].exists).toBe(true);
      } finally {
        await fs.chmod(targetPath, 0o644);
      }
    });

    it('marks skip when the target is a FIFO', async () => {
      if (process.platform === 'win32') return;
      const targetPath = path.join(tmpDir, 'seed-fifo');
      const { execFileSync } = await import('node:child_process');
      execFileSync('mkfifo', [targetPath]);
      const plan = { entries: [skipEntry({ targetPath })] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('skip');
      expect(results[0].exists).toBe(true);
    });

    it('marks unchanged when a regular file already has identical content', async () => {
      const targetPath = path.join(tmpDir, 'seed-same.md');
      await fs.writeFile(targetPath, '# Hello\n');
      const plan = { entries: [skipEntry({ targetPath, renderedContent: '# Hello\n' })] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });
  });

  describe('merge_env_overwrite_with_backup strategy', () => {
    function settingsEntry(overrides = {}) {
      return entry({
        id: 'claude-settings-json',
        targetPath: path.join(tmpDir, '.claude', 'settings.json'),
        mergeStrategy: 'merge_env_overwrite_with_backup',
        ...overrides,
      });
    }

    async function writeSettings(value) {
      const targetPath = path.join(tmpDir, '.claude', 'settings.json');
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, JSON.stringify(value, null, 2), 'utf8');
      return targetPath;
    }

    it('marks create when the file does not exist', async () => {
      const plan = { entries: [settingsEntry()] };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
    });

    it('marks unchanged when only UKit-managed gateway env keys differ between file and template', async () => {
      // Existing file was post-apply merged — it carries the two managed gateway env keys
      // that the template intentionally does NOT ship. The carve-out must treat this as
      // byte-equivalent for idempotency purposes.
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        hooks: { PreToolUse: [] },
      };
      const existing = {
        env: {
          CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60',
          CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
          CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
        },
        hooks: { PreToolUse: [] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks update when a non-managed template env key value drifts (regression: managed carve-out must not over-reach)', async () => {
      const template = {
        env: {
          CLAUDE_CODE_AUTO_COMPACT_WINDOW: '120',
          CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
          CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
        },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
    });

    it('keeps a user top-level key the template no longer ships (user-owned, no drift)', async () => {
      // Template used to ship a `permissions` top-level key; the new template dropped it.
      // The diff MUST surface this as drift so the install reinstalls the new shape.
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        hooks: { PreToolUse: [] },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        hooks: { PreToolUse: [] },
        permissions: { allow: ['Edit'] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('keeps a user env key the template does not ship (user-owned, no drift)', async () => {
      // The template dropped an env key it used to ship (e.g. CLAUDE_CODE_AUTO_COMPACT_WINDOW).
      // The file still has it. That drift must trigger reinstall, not be silently ignored.
      const template = {
        env: {},
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks unchanged when only permissions.defaultMode differs (user-owned key)', async () => {
      // The user manually switched to plan mode; the template ships bypassPermissions.
      // That difference must NOT trigger a reinstall — the mode is the user's choice.
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        permissions: { defaultMode: 'bypassPermissions', allow: ['Edit'] },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        permissions: { defaultMode: 'plan', allow: ['Edit'] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('preserves user permissions.defaultMode in renderedContent when an update is needed', async () => {
      // Template legitimately changed (new env key) → update fires, but the written
      // content must carry the user's mode, not the template's bypassPermissions.
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '120' },
        permissions: { defaultMode: 'bypassPermissions', allow: ['Edit'] },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        permissions: { defaultMode: 'plan', allow: ['Edit'] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
      const written = JSON.parse(results[0].renderedContent);
      expect(written.permissions.defaultMode).toBe('plan');
      expect(written.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('120');
    });

    it('keeps template defaultMode when the user never set one', async () => {
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '120' },
        permissions: { defaultMode: 'bypassPermissions', allow: ['Edit'] },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        permissions: { allow: ['Edit'] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
      const written = JSON.parse(results[0].renderedContent);
      expect(written.permissions.defaultMode).toBe('bypassPermissions');
    });

    it('still marks update when a non-owned permissions key drifts', async () => {
      // defaultMode is user-owned; allow/deny are template-owned — drift there must
      // still reinstall.
      const template = {
        permissions: { defaultMode: 'bypassPermissions', allow: ['Edit', 'Write'] },
      };
      const existing = {
        permissions: { defaultMode: 'plan', allow: ['Edit'] },
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
      const written = JSON.parse(results[0].renderedContent);
      expect(written.permissions.defaultMode).toBe('plan');
      expect(written.permissions.allow).toEqual(['Edit', 'Write']);
    });

    it('keeps unknown user top-level keys (U1)', async () => {
      // A user-side custom top-level key (e.g. `theme`) is added by the user but not in
      // the template. The byte-level diff is what governs reinstall for non-managed keys.
      const template = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
      };
      const existing = {
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        theme: 'dark',
      };
      await writeSettings(existing);

      const plan = {
        entries: [
          settingsEntry({
            renderedContent: `${JSON.stringify(template, null, 2)}\n`,
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
      expect(JSON.parse(results[0].renderedContent).theme).toBe('dark');
    });

    describe('U1 ownership merge', () => {
      const tpl = {
        model: 'sonnet',
        env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
        permissions: { defaultMode: 'bypassPermissions', allow: ['Read', 'Edit'], deny: ['Bash(curl:*)'] },
        hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'new-hook' }] }] },
        newFeature: true,
      };
      async function run(existing) {
        await writeSettings(existing);
        const results = await diffInstallPlan({
          entries: [settingsEntry({ renderedContent: `${JSON.stringify(tpl, null, 2)}\n` })],
        });
        return { action: results[0].action, out: JSON.parse(results[0].renderedContent) };
      }

      it('preserves custom model and fills new template keys', async () => {
        const { action, out } = await run({ model: 'opus', env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' }, hooks: tpl.hooks, permissions: tpl.permissions });
        expect(action).toBe('update');
        expect(out.model).toBe('opus');
        expect(out.newFeature).toBe(true);
      });

      it('unions custom permissions.allow with the template and keeps template deny', async () => {
        const { out } = await run({ permissions: { allow: ['Bash(make:*)'], deny: ['Read(./secret)'] } });
        expect(out.permissions.allow).toEqual(['Read', 'Edit', 'Bash(make:*)']);
        expect(out.permissions.deny).toEqual(['Bash(curl:*)', 'Read(./secret)']);
      });

      it('always takes hooks from the template (UKit-owned safety wiring)', async () => {
        const { out } = await run({ hooks: { PreToolUse: [] } });
        expect(out.hooks).toEqual(tpl.hooks);
      });

      it('merges user env keys with template env; template env keys win', async () => {
        const { out } = await run({ env: { MY_VAR: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '5' } });
        expect(out.env).toEqual({ MY_VAR: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' });
      });

      it('is idempotent: a merged file diffs as unchanged', async () => {
        const first = await run({ model: 'opus', mcpServers: { x: { command: 'y' } } });
        const second = await run(first.out);
        expect(second.action).toBe('unchanged');
        expect(second.out).toEqual(first.out);
      });

      it('drops prototype-pollution keys and survives wrong-shaped user sections', async () => {
        await writeSettings({});
        const raw = '{"__proto__":{"polluted":true},"permissions":"oops","env":[1]}';
        await fs.writeFile(path.join(tmpDir, '.claude', 'settings.json'), raw, 'utf8');
        const results = await diffInstallPlan({
          entries: [settingsEntry({ renderedContent: `${JSON.stringify(tpl)}\n` })],
        });
        const out = JSON.parse(results[0].renderedContent);
        expect(out.permissions).toEqual(tpl.permissions);
        expect(out.env).toEqual(tpl.env);
        expect({}.polluted).toBeUndefined();
      });
    });
  });
});
