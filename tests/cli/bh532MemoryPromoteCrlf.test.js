// @test-size small
// `ukit memory promote` keeps the line endings of docs/MEMORY.md: a CRLF file gets a CRLF block, never a mixed file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runMemory } from '../../src/cli/commands/memory.js';

let tmpDir;
let homeDir;
const memoryMd = () => path.join(tmpDir, 'docs', 'MEMORY.md');
const counts = (text) => ({ crlf: (text.match(/\r\n/g) ?? []).length, lf: (text.match(/\n/g) ?? []).length });

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-promote-crlf-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-promote-crlf-home-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo-project' }));
  const v2 = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2, { recursive: true });
  await fs.writeFile(path.join(v2, 'records.json'), JSON.stringify({
    schemaVersion: 2,
    records: [{
      id: 'mem_aaaaaaaaaaaa', type: 'project_rule', scope: 'repo', text: 'Rule A', provenance: 'human-approval',
      source_fingerprint: null, confidence: 0.9, created_by: 'human-approval', created_at: 1713650000000,
      valid_until: null, status: 'active', project_id: 'demo-project', meta: {},
    }],
  }));
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ version: '1.4.0', agent: 'claude-code' }));
  await fs.mkdir(path.dirname(memoryMd()), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('memory promote line endings', () => {
  it('appends the block to a CRLF MEMORY.md with CRLF and rewrites it in place the same way', async () => {
    await fs.writeFile(memoryMd(), '# Mem\r\n\r\n- a\r\n- b\r\n');
    await runMemory({ projectRoot: tmpDir, homeDir, argv: ['promote'] });
    const first = await fs.readFile(memoryMd(), 'utf8');
    expect(first).toContain('Rule A');
    expect(counts(first).crlf).toBe(counts(first).lf);

    await runMemory({ projectRoot: tmpDir, homeDir, argv: ['promote'] });
    const second = await fs.readFile(memoryMd(), 'utf8');
    expect(second).toBe(first);
  });

  it('keeps an LF MEMORY.md LF', async () => {
    await fs.writeFile(memoryMd(), '# Mem\n\n- a\n');
    await runMemory({ projectRoot: tmpDir, homeDir, argv: ['promote'] });
    expect(counts(await fs.readFile(memoryMd(), 'utf8')).crlf).toBe(0);
  });
});
