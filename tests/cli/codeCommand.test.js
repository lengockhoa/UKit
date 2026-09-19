import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { validatePacket } from '../../src/core/codeintel/packet.js';
import { runCode, printCodeHelp } from '../../src/cli/commands/code.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-code-cmd-'));
  process.exitCode = undefined;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  process.exitCode = undefined;
});

async function seedIndex(rootDir) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, 'files.json'),
    JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [{ filePath: 'src/cli/index.js', mtimeMs: 1, size: 10 }],
    }),
  );
  await fs.writeFile(
    path.join(indexDir, 'symbols.json'),
    JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/cli/index.js', name: 'runCli', type: 'function', line: 10, signature: 'export async function runCli({ argv })' },
        { filePath: 'src/cli/index.js', name: 'helperX', type: 'function', line: 55, signature: 'function helperX()' },
      ],
    }),
  );
}

function captureLog() {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  return {
    spy,
    output: () => spy.mock.calls.map((call) => call.join(' ')).join('\n'),
    restore: () => spy.mockRestore(),
  };
}

describe('runCode peek', () => {
  it('prints packet text + file outline for an indexed file', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['peek', 'src/cli/index.js'] });
      const out = log.output();
      expect(out).toContain('## Context Packet');
      expect(out).toContain('task_type: peek');
      expect(out).toContain('## Outline (src/cli/index.js)');
      expect(out).toContain('runCli');
    } finally {
      log.restore();
    }
  });

  it('peek --json prints a packet that passes validatePacket', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['peek', 'src/cli/index.js', '--json'] });
      const packet = JSON.parse(log.output());
      expect(validatePacket(packet).ok).toBe(true);
      expect(packet.task_type).toBe('peek');
      expect(packet.evidence.every((e) => e.level === 'L0')).toBe(true);
    } finally {
      log.restore();
    }
  });
});

describe('runCode context without index', () => {
  it('prints packet with omitted index-missing reason and keeps exit clean', async () => {
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['context', 'update src/x.js'] });
      const out = log.output();
      expect(out).toContain('## Context Packet');
      expect(out).toContain('index-missing');
      expect(process.exitCode).toBeUndefined();
    } finally {
      log.restore();
    }
  });
});

describe('runCode search / impact', () => {
  it('search returns evidence for a matching symbol query', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['search', 'src/cli/index.js', '--json'] });
      const packet = JSON.parse(log.output());
      expect(validatePacket(packet).ok).toBe(true);
      expect(packet.evidence.length).toBeGreaterThan(0);
    } finally {
      log.restore();
    }
  });

  it('impact uses the impact retriever mode', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['impact', 'src/cli/index.js', '--json'] });
      const packet = JSON.parse(log.output());
      expect(packet.task_type).toBe('impact');
    } finally {
      log.restore();
    }
  });
});

describe('runCode help / unknown', () => {
  it('unknown subcommand prints help and exits non-zero', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['bogus'] });
      expect(log.output()).toContain('Usage: ukit code');
      expect(process.exitCode).toBe(1);
    } finally {
      errSpy.mockRestore();
      log.restore();
    }
  });

  it('missing subcommand prints help and exits non-zero', async () => {
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: [] });
      expect(log.output()).toContain('peek');
      expect(log.output()).toContain('impact');
      expect(process.exitCode).toBe(1);
    } finally {
      log.restore();
    }
  });

  it('printCodeHelp documents all subcommands', () => {
    const log = captureLog();
    try {
      printCodeHelp();
      const out = log.output();
      for (const word of ['peek', 'search', 'context', 'impact', '--json']) {
        expect(out).toContain(word);
      }
    } finally {
      log.restore();
    }
  });
});

describe('runCode impact --depth / context --diagnostics (TASK-206)', () => {
  it('impact --depth 3 forwards depth → multi-hop dependent edges via impactSet', async () => {
    await seedIndex(tmpDir);
    const indexDir = path.join(tmpDir, '.cache', 'index');
    // chain: consumer.js imports cli/index.js; top.js imports consumer.js
    await fs.writeFile(
      path.join(indexDir, 'imports.json'),
      JSON.stringify({
        schemaVersion: INDEX_SCHEMA_VERSION,
        items: [
          { from: 'src/consumer.js', to: './cli/index.js', kind: 'import' },
          { from: 'src/top.js', to: './consumer.js', kind: 'import' },
        ],
      }),
    );
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['impact', 'src/cli/index.js', '--depth', '3', '--json'] });
      const packet = JSON.parse(log.output());
      expect(validatePacket(packet).ok).toBe(true);
      const targets = packet.relations.map((r) => r.to);
      // depth>1 reaches the transitive dependent src/top.js
      expect(targets).toContain('src/top.js');
      expect(targets).toContain('src/consumer.js');
    } finally {
      log.restore();
    }
  });

  it('context --diagnostics emits object next_actions for dirty broken files', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'broken.js'), 'function (\n');
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(
      path.join(indexDir, 'dirty.json'),
      JSON.stringify({ schemaVersion: 1, paths: ['src/broken.js'], saturated: false, updatedAt: '2026-01-01T00:00:00Z' }),
    );
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['context', 'fix bug', '--diagnostics', '--json'] });
      const packet = JSON.parse(log.output());
      expect(validatePacket(packet).ok).toBe(true);
      expect(packet.next_actions.some((n) => n && n.kind === 'stale')).toBe(true);
      expect(packet.next_actions.some((n) => n && n.kind === 'diagnostic' && n.file === 'src/broken.js')).toBe(true);
    } finally {
      log.restore();
    }
  });
});
