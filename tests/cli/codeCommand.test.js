import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { validatePacket } from '../../src/core/codeintel/packet.js';
import { runCode, printCodeHelp, extractFlag } from '../../src/cli/commands/code.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-code-cmd-'));
  process.exitCode = undefined;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  process.exitCode = undefined;
});

// `code peek` refuses a path that is not a file on disk, so an indexed file has to exist too.
async function writeSource(rootDir, rel) {
  await fs.mkdir(path.dirname(path.join(rootDir, rel)), { recursive: true });
  await fs.writeFile(path.join(rootDir, rel), 'export {};\n');
}

async function seedIndex(rootDir) {
  await writeSource(rootDir, 'src/cli/index.js');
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

describe('runCode --flag=value parsing (TASK-C92-013)', () => {
  it('peek --lines 1-5 keeps the space-separated form working', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['peek', '--lines', '1-5', 'src/cli/index.js'] });
      const out = log.output();
      expect(out).toContain('## Context Packet');
      expect(out).toContain('task_type: peek');
      expect(out).toContain('## Outline (src/cli/index.js)');
      expect(out).toContain('--lines 1-5 accepted');
    } finally {
      log.restore();
    }
  });

  it('peek --lines=1-5 names the real file, not the flag token (C92-G-02)', async () => {
    await seedIndex(tmpDir);
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['peek', '--lines=1-5', 'src/cli/index.js'] });
      const out = log.output();
      expect(out).toContain('## Context Packet');
      expect(out).toContain('task_type: peek');
      expect(out).toContain('## Outline (src/cli/index.js)');
      expect(out).toContain('--lines 1-5 accepted');
      expect(out).not.toContain('--lines=1-5');
    } finally {
      log.restore();
    }
  });

  it('search --limit=2 caps evidence at 2 and drops the rest as limit-omitted (C92-G-02)', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    const seededFiles = ['src/a.js', 'src/b.js', 'src/c.js'];
    await fs.writeFile(
      path.join(indexDir, 'files.json'),
      JSON.stringify({
        schemaVersion: INDEX_SCHEMA_VERSION,
        items: seededFiles.map((filePath) => ({ filePath, mtimeMs: 1, size: 10 })),
      }),
    );
    await fs.writeFile(
      path.join(indexDir, 'symbols.json'),
      JSON.stringify({
        schemaVersion: INDEX_SCHEMA_VERSION,
        items: seededFiles.map((filePath) => ({ filePath, name: 'sharedFn', type: 'function', line: 1 })),
      }),
    );
    const log = captureLog();
    try {
      await runCode({ projectRoot: tmpDir, argv: ['search', '--limit=2', 'sharedFn', '--json'] });
      const packet = JSON.parse(log.output());
      expect(packet.evidence.length).toBe(2);
      expect(packet.omitted.some((o) => o.why === 'limit')).toBe(true);
    } finally {
      log.restore();
    }
  });

  it('context --mode=targeted --budget=123 honours both values (C92-G-02)', async () => {
    const log = captureLog();
    try {
      // 'xyzzy plugh' carries no router keywords, so a swallowed flag pair would
      // leave the routed 'explore' fallback in task_type instead of 'targeted'.
      await runCode({ projectRoot: tmpDir, argv: ['context', '--mode=targeted', '--budget=123', 'xyzzy plugh', '--json'] });
      const packet = JSON.parse(log.output());
      expect(packet.task_type).toBe('targeted');
      expect(packet.budget.requested).toBe(123);
    } finally {
      log.restore();
    }
  });

  it('impact --depth=1 keeps the 1-hop lane instead of the default multi-hop (C92-G-02)', async () => {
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
      await runCode({ projectRoot: tmpDir, argv: ['impact', 'src/cli/index.js', '--depth=1', '--json'] });
      const packet = JSON.parse(log.output());
      // 1-hop impact lane: relations read {from: dependent, to: anchor}, so the
      // dependents sit in `from` and only the direct importer is listed.
      const dependents = packet.relations.map((r) => r.from);
      expect(dependents).toContain('src/consumer.js');
      expect(JSON.stringify(packet.relations)).not.toContain('src/top.js');
    } finally {
      log.restore();
    }
  });

  it('peek --lines= with an empty value exits non-zero naming --lines', async () => {
    await expect(
      runCode({ projectRoot: tmpDir, argv: ['peek', '--lines=', 'src/cli/index.js'] }),
    ).rejects.toThrow('Missing value for --lines.');
  });

  it('extractFlag keeps the full --flag=a=b value (splits on the first = only)', () => {
    expect(extractFlag(['--mode=a=b'], '--mode')).toEqual({ value: 'a=b', rest: [] });
  });

  it('extractFlag rejects --mode=--budget the same as the space form', () => {
    expect(() => extractFlag(['--mode=--budget'], '--mode')).toThrow('Missing value for --mode.');
  });

  it('peek --foo=bar exits non-zero naming the unknown option', async () => {
    await expect(
      runCode({ projectRoot: tmpDir, argv: ['peek', '--foo=bar', 'src/cli/index.js'] }),
    ).rejects.toThrow('Unknown option: --foo');
  });

  it('duplicate flag: first occurrence wins and the leftover is rejected as unknown', async () => {
    const parsed = extractFlag(['--lines', '1-5', '--lines=9-10'], '--lines');
    expect(parsed.value).toBe('1-5');
    expect(parsed.rest).toEqual(['--lines=9-10']);
    await expect(
      runCode({ projectRoot: tmpDir, argv: ['peek', '--lines', '1-5', '--lines=9-10', 'src/cli/index.js'] }),
    ).rejects.toThrow('Unknown option: --lines');
  });

  it('peek treats a positional path containing = as a path, not a flag', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(
      path.join(indexDir, 'files.json'),
      JSON.stringify({
        schemaVersion: INDEX_SCHEMA_VERSION,
        items: [{ filePath: 'src/a=b.js', mtimeMs: 1, size: 10 }],
      }),
    );
    await fs.writeFile(
      path.join(indexDir, 'symbols.json'),
      JSON.stringify({
        schemaVersion: INDEX_SCHEMA_VERSION,
        items: [{ filePath: 'src/a=b.js', name: 'eqFn', type: 'function', line: 3 }],
      }),
    );
    const log = captureLog();
    try {
      await writeSource(tmpDir, 'src/a=b.js');
      await runCode({ projectRoot: tmpDir, argv: ['peek', 'src/a=b.js'] });
      const out = log.output();
      expect(out).toContain('task_type: peek');
      expect(out).toContain('## Outline (src/a=b.js)');
      expect(out).toContain('eqFn');
    } finally {
      log.restore();
    }
  });
});
