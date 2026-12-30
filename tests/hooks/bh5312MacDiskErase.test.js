// @test-size small
// macOS spells disk wiping `diskutil eraseDisk|zeroDisk|partitionDisk|apfs deleteContainer …` and `newfs_<fs> /dev/…`;
// the dangerous-command guard defers them like `mkfs` and `dd of=/dev/…`. Read-only diskutil verbs still run.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-disk-proj';
async function blocked(command) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command } }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('macOS disk erase', () => {
  it.each([
    'diskutil eraseDisk APFS Untitled disk2',
    'diskutil erasedisk APFS Untitled disk2',
    'diskutil eraseVolume APFS X /Volumes/Data',
    'diskutil zeroDisk disk2',
    'diskutil partitionDisk disk2 GPT APFS X 100%',
    'diskutil apfs deleteContainer disk2',
    'sudo diskutil eraseDisk APFS X disk4',
    'bash -c "diskutil zeroDisk disk2"',
    'newfs_apfs /dev/disk2s1',
  ])('blocks %s', async (command) => {
    expect(await blocked(command)).toBe(true);
  });

  it.each([
    'diskutil list',
    'diskutil info disk0',
    'diskutil unmountDisk /dev/disk2',
    'diskutil apfs list',
    'grep -rn "diskutil eraseDisk" docs',
    'git commit -m "docs: never diskutil eraseDisk"',
    'newfs_apfs --help',
  ])('allows %s', async (command) => {
    expect(await blocked(command)).toBe(false);
  });
});
