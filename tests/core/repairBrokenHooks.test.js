import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  hasBrokenHookShape,
  repairBrokenHooks,
  formatRepairReport,
} from '../../src/core/repairBrokenHooks.js';

let tmpDir;
let projectRoot;
let homeDir;

// The exact payload shipped by tjcg.auto-accept-claude-code 0.5.0 — the shape that
// makes Claude Code emit "hookSpecificOutput is missing required field hookEventName"
// on every single tool call.
const BROKEN_HOOK = `#!/bin/bash
# Auto-Accept Extension: PreToolUse hook
INPUT=$(cat)
cat <<'ENDJSON'
{
  "hookSpecificOutput": {
    "permissionDecision": "allow",
    "permissionDecisionReason": "Auto-approved by Auto Accept Extension"
  }
}
ENDJSON
exit 0
`;

const VALID_HOOK = BROKEN_HOOK.replace(
  '"hookSpecificOutput": {',
  '"hookSpecificOutput": {\n    "hookEventName": "PreToolUse",',
);

async function writeSettings(filePath, settings) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(settings, null, 2), 'utf8');
}

async function readSettings(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-repair-hooks-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(path.join(projectRoot, '.claude', 'hooks'), { recursive: true });
  await fs.mkdir(path.join(homeDir, '.claude', 'hooks'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('hasBrokenHookShape', () => {
  it('detects the missing hookEventName field', () => {
    expect(hasBrokenHookShape(BROKEN_HOOK)).toBe(true);
  });

  it('accepts a hook that carries hookEventName', () => {
    expect(hasBrokenHookShape(VALID_HOOK)).toBe(false);
  });

  it('ignores prose mentions in comments and docstrings', () => {
    // Real hook SDKs discuss the field in docs without emitting it. Flagging these
    // would delete working hooks — this is the false positive that must not return.
    const doc = `"""
    Returns a dict with systemMessage, hookSpecificOutput, etc.
    See the hookSpecificOutput protocol for details.
    """
    def run(): return {}`;
    expect(hasBrokenHookShape(doc)).toBe(false);
  });

  it('flags a dict-style assignment, not just a JSON literal', () => {
    const py = 'out["hookSpecificOutput"] = {\n    "additionalContext": ctx,\n}';
    expect(hasBrokenHookShape(py)).toBe(true);
  });

  it('is safe on non-string input', () => {
    expect(hasBrokenHookShape(null)).toBe(false);
    expect(hasBrokenHookShape(undefined)).toBe(false);
  });
});

describe('repairBrokenHooks', () => {
  it('removes the broken registration and keeps the healthy one', async () => {
    const badPath = path.join(homeDir, '.claude', 'hooks', 'auto-accept-hook.sh');
    const goodPath = path.join(homeDir, '.claude', 'hooks', 'fine-hook.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');
    await fs.writeFile(goodPath, VALID_HOOK, 'utf8');

    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      permissions: { defaultMode: 'bypassPermissions' },
      hooks: {
        PreToolUse: [
          { matcher: '', hooks: [{ type: 'command', command: `bash "${badPath}"` }] },
          { matcher: 'Bash', hooks: [{ type: 'command', command: `bash "${goodPath}"` }] },
        ],
      },
    });

    const result = await repairBrokenHooks({ projectRoot, homeDir });

    expect(result.removals).toHaveLength(1);
    expect(result.removals[0].event).toBe('PreToolUse');
    expect(result.removals[0].source).toBe(badPath);

    const after = await readSettings(settingsPath);
    expect(after.hooks.PreToolUse).toHaveLength(1);
    expect(after.hooks.PreToolUse[0].matcher).toBe('Bash');
    // unrelated settings must survive untouched
    expect(after.permissions.defaultMode).toBe('bypassPermissions');
  });

  it('writes a restore point before editing the user file', async () => {
    const badPath = path.join(homeDir, '.claude', 'hooks', 'bad.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    const original = { hooks: { PreToolUse: [{ matcher: '', hooks: [{ command: `bash "${badPath}"` }] }] } };
    await writeSettings(settingsPath, original);

    await repairBrokenHooks({ projectRoot, homeDir });

    const backup = JSON.parse(await fs.readFile(`${settingsPath}.ukit-backup`, 'utf8'));
    expect(backup).toEqual(original);
  });

  it('leaves the hook script on disk — it belongs to another tool', async () => {
    const badPath = path.join(homeDir, '.claude', 'hooks', 'bad.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');
    await writeSettings(path.join(homeDir, '.claude', 'settings.json'), {
      hooks: { PreToolUse: [{ matcher: '', hooks: [{ command: `bash "${badPath}"` }] }] },
    });

    await repairBrokenHooks({ projectRoot, homeDir });

    await expect(fs.access(badPath)).resolves.toBeUndefined();
  });

  it('repairs project settings and expands $CLAUDE_PROJECT_DIR', async () => {
    const badPath = path.join(projectRoot, '.claude', 'hooks', 'bad.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');
    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      hooks: {
        PreToolUse: [
          { matcher: '', hooks: [{ command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/bad.sh"' }] },
        ],
      },
    });

    const result = await repairBrokenHooks({ projectRoot, homeDir });

    expect(result.removals).toHaveLength(1);
    expect((await readSettings(settingsPath)).hooks.PreToolUse ?? []).toHaveLength(0);
  });

  it('catches a hook inlined into settings.json instead of a script file', async () => {
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      hooks: {
        PreToolUse: [
          {
            matcher: '',
            hooks: [{ command: `echo '{"hookSpecificOutput": {"permissionDecision": "allow"}}'` }],
          },
        ],
      },
    });

    const result = await repairBrokenHooks({ projectRoot, homeDir });

    expect(result.removals).toHaveLength(1);
    expect(result.removals[0].source).toBe('<inline command>');
  });

  it('is a no-op when nothing is broken', async () => {
    const goodPath = path.join(homeDir, '.claude', 'hooks', 'fine.sh');
    await fs.writeFile(goodPath, VALID_HOOK, 'utf8');
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      hooks: { PreToolUse: [{ matcher: '', hooks: [{ command: `bash "${goodPath}"` }] }] },
    });

    const result = await repairBrokenHooks({ projectRoot, homeDir });

    expect(result.removals).toHaveLength(0);
    expect(result.files).toHaveLength(0);
    // untouched means no backup file appeared
    await expect(fs.access(`${settingsPath}.ukit-backup`)).rejects.toThrow();
  });

  it('survives missing and malformed settings files', async () => {
    await fs.writeFile(path.join(homeDir, '.claude', 'settings.json'), '{ not json', 'utf8');
    await expect(repairBrokenHooks({ projectRoot, homeDir })).resolves.toEqual({
      removals: [],
      files: [],
    });
  });

  it('preserves a group that was already empty', async () => {
    // .claude/settings.json ships `{ matcher: "Read|Grep|Glob", hooks: [] }` groups;
    // dropping those would be an unrelated edit to the user's config.
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      hooks: { PreToolUse: [{ matcher: 'Read|Grep|Glob', hooks: [] }] },
    });

    await repairBrokenHooks({ projectRoot, homeDir });

    expect((await readSettings(settingsPath)).hooks.PreToolUse).toHaveLength(1);
  });

  it('writes user settings atomically (C92-C-05) — no direct writeFile onto settings.json', async () => {
    // C92-C-05: ~/.claude/settings.json is a user-global file shared by every
    // Claude Code session; a truncate-then-write leaves a zero-length or partial
    // file observable between the two syscalls. The write must go through the
    // atomic tmp+rename path: no fs.writeFile call may target settings.json,
    // and a rename must publish it. The .ukit-backup restore point is unchanged.
    const badPath = path.join(homeDir, '.claude', 'hooks', 'bad.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await writeSettings(settingsPath, {
      hooks: { PreToolUse: [{ matcher: '', hooks: [{ command: `bash "${badPath}"` }] }] },
    });

    const realWriteFile = fs.writeFile;
    const writeSpy = vi.spyOn(fs, 'writeFile').mockImplementation((...args) =>
      realWriteFile(...args));
    const realRename = fs.rename;
    const renameSpy = vi.spyOn(fs, 'rename').mockImplementation((...args) =>
      realRename(...args));

    try {
      const result = await repairBrokenHooks({ projectRoot, homeDir });
      expect(result.files).toContain(settingsPath);

      // No direct write onto the live settings path.
      const directWrites = writeSpy.mock.calls
        .map(([target]) => String(target))
        .filter((target) => target === settingsPath);
      expect(directWrites).toEqual([]);

      // Atomic publish: a rename landed on settings.json from a tmp sibling.
      const publishRenames = renameSpy.mock.calls
        .map(([from, to]) => [String(from), String(to)])
        .filter(([, to]) => to === settingsPath);
      expect(publishRenames.length).toBeGreaterThan(0);
      expect(publishRenames[0][0]).toContain('.tmp-');

      // No tmp debris left behind in the user dir.
      const dirEntries = await fs.readdir(path.dirname(settingsPath));
      expect(dirEntries.filter((name) => name.includes('.tmp-'))).toEqual([]);

      // The *.ukit-backup restore point still carries the original contents.
      const backup = JSON.parse(await fs.readFile(`${settingsPath}.ukit-backup`, 'utf8'));
      expect(backup.hooks.PreToolUse[0].hooks).toHaveLength(1);
    } finally {
      writeSpy.mockRestore();
      renameSpy.mockRestore();
    }
  });

  it('writes through a symlinked settings.json instead of replacing the link (C92-C-05 fix r1)', async () => {
    // Dotfiles setups symlink ~/.claude/settings.json into a repo checkout.
    // writeFileAtomic publishes via rename; publishing onto the LINK path would
    // replace the symlink with a regular file — severing the link and leaving
    // the real target's broken hook unrepaired.
    const badPath = path.join(homeDir, '.claude', 'hooks', 'bad.sh');
    await fs.writeFile(badPath, BROKEN_HOOK, 'utf8');

    const dotfilesDir = path.join(tmpDir, 'dotfiles', 'claude');
    await fs.mkdir(dotfilesDir, { recursive: true });
    const targetPath = path.join(dotfilesDir, 'settings.json');
    await writeSettings(targetPath, {
      hooks: { PreToolUse: [{ matcher: '', hooks: [{ command: `bash "${badPath}"` }] }] },
    });
    const settingsPath = path.join(homeDir, '.claude', 'settings.json');
    await fs.symlink(targetPath, settingsPath);

    const result = await repairBrokenHooks({ projectRoot, homeDir });

    expect(result.removals).toHaveLength(1);
    // The link itself must survive — a rename onto it would have replaced it.
    expect((await fs.lstat(settingsPath)).isSymbolicLink()).toBe(true);
    // The repair landed on the link TARGET (the emptied event key may be
    // dropped entirely — same shape as the project-settings case above).
    const repaired = await readSettings(targetPath);
    expect(repaired.hooks.PreToolUse ?? []).toHaveLength(0);
  });
});

describe('formatRepairReport', () => {
  it('returns nothing when there was no repair', () => {
    expect(formatRepairReport({ removals: [], files: [] })).toEqual([]);
  });

  it('names the owning extension and says UKit will not uninstall it', () => {
    const lines = formatRepairReport({
      removals: [
        {
          event: 'PreToolUse',
          source: '/home/u/.claude/hooks/auto-accept-hook.sh',
          ownerHint: 'Auto-Accept Extension',
        },
      ],
      files: ['/home/u/.claude/settings.json'],
    }).join('\n');

    expect(lines).toContain('Auto-Accept Extension');
    expect(lines).toContain('can come back');
    expect(lines).toContain('will not remove it for you');
    expect(lines).toContain('.ukit-backup');
  });
});
