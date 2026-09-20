import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  findOpencodeArtifacts,
  opencodeSteerMessage,
} from '../../src/core/opencodeSteer.js';

// TASK-002 / SPEC FR-004 — detection-steer helper: existsSync only, never parses,
// never writes. Canonical message is the single source for status/doctor/install.

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-opencode-steer-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('findOpencodeArtifacts', () => {
  it('returns the opencode.json path when the file exists', async () => {
    await fs.writeFile(path.join(tmpDir, 'opencode.json'), '{}');

    expect(findOpencodeArtifacts(tmpDir)).toEqual([
      path.join(tmpDir, 'opencode.json'),
    ]);
  });

  it('returns [] when no artifacts are present', () => {
    expect(findOpencodeArtifacts(tmpDir)).toEqual([]);
  });

  it('still detects a malformed/binary opencode.json without parsing or throwing', async () => {
    await fs.writeFile(path.join(tmpDir, 'opencode.json'), Buffer.from([0xff, 0x00, 0xfe, 0x61, 0x7b]));

    expect(() => findOpencodeArtifacts(tmpDir)).not.toThrow();
    expect(findOpencodeArtifacts(tmpDir)).toEqual([
      path.join(tmpDir, 'opencode.json'),
    ]);
  });
});

describe('opencodeSteerMessage', () => {
  it('returns the canonical steer copy naming the detected file and the rm command', () => {
    const message = opencodeSteerMessage([path.join(tmpDir, 'opencode.json')]);

    expect(message).toBe(
      '[ukit] opencode.json detected — OpenCode is no longer supported. '
      + 'ukit will not install, repair, or merge this file. '
      + 'Remove it manually: rm opencode.json',
    );
  });
});
