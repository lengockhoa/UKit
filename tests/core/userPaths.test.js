import { describe, it, expect } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import { buildUserPaths } from '../../src/core/userPaths.js';

describe('buildUserPaths', () => {
  it('joins all paths under homeDir', () => {
    const p = buildUserPaths({ homeDir: '/tmp/h' });
    expect(p.homeDir).toBe('/tmp/h');
    expect(p.userRoot).toBe(path.join('/tmp/h', '.ukit'));
    expect(p.storageRoot).toBe(path.join('/tmp/h', '.ukit', 'storage'));
    expect(p.configPath).toBe(path.join('/tmp/h', '.ukit', 'storage', 'config.json'));
    expect(p.playbooksDir).toBe(path.join('/tmp/h', '.ukit', 'playbooks'));
    expect(p.memoryRoot).toBe(path.join('/tmp/h', '.ukit', 'storage', 'memory'));
    expect(p.memoryV2Dir).toBe(path.join('/tmp/h', '.ukit', 'storage', 'memory', 'v2'));
    expect(p.memoryV2RecordsPath).toBe(
      path.join('/tmp/h', '.ukit', 'storage', 'memory', 'v2', 'records.json'),
    );
    expect(p.installMetaPath).toBe(path.join('/tmp/h', '.ukit', 'install.json'));
  });

  it('handles Windows-style homeDir via path.join', () => {
    const p = buildUserPaths({ homeDir: 'C:\\Users\\x' });
    expect(p.userRoot).toBe(path.join('C:\\Users\\x', '.ukit'));
    expect(p.configPath).toBe(path.join('C:\\Users\\x', '.ukit', 'storage', 'config.json'));
  });

  it('is a pure sync function — no fs I/O, no throw on nonexistent homeDir', () => {
    const p = buildUserPaths({ homeDir: '/nonexistent/xyz' });
    expect(p.userRoot).toBe(path.join('/nonexistent/xyz', '.ukit'));
  });

  it('defaults homeDir to os.homedir()', () => {
    const p = buildUserPaths();
    expect(p.homeDir).toBe(os.homedir());
    expect(p.userRoot).toBe(path.join(os.homedir(), '.ukit'));
  });
});
