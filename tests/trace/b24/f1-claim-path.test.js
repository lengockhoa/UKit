// @test-size small
// b24 fix F1: the lane-D --project claim comparison is Windows-safe (case-fold + separator-normalised on win32, exact on POSIX). 3 cases.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { samePath } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

describe('control claim path comparison', () => {
  it('[F1-win] win32 paths differing only by drive-letter case, case and separator compare equal', () => {
    // Pure string comparison (no filesystem access): win32 paths are built from parts, never touched on disk.
    const W = (drive, ...parts) => path.win32.join(`${drive}:\\`, ...parts);
    expect(samePath(W('C', 'Repo', 'App'), W('c', 'repo', 'app').replaceAll('\\', '/'), 'win32')).toBe(true);
    expect(samePath(W('C', 'Repo', 'App'), W('C', 'Repo', 'Other'), 'win32')).toBe(false);
  });
  it('[F1-posix] POSIX comparison stays case-sensitive', () => {
    expect(samePath('/tmp/Repo', '/tmp/repo', 'linux')).toBe(false);
    expect(samePath('/tmp/repo', '/tmp/repo', 'linux')).toBe(true);
  });
  it('[F1-default] the default platform is the host platform', () => {
    expect(samePath(process.cwd(), process.cwd())).toBe(true);
  });
});
