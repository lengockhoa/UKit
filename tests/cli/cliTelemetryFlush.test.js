import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

let tmpDir;
beforeEach(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-cli-flush-'));
  await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
  await fsp.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ observability: { stage: 'default' } }),
  );
});
afterEach(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true });
});

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [binPath, ...args], { cwd: tmpDir, stdio: 'pipe' });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, err }));
  });
}

async function segmentTypes() {
  const file = path.join(tmpDir, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  const raw = await fsp.readFile(file, 'utf8').catch(() => '');
  return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l).semantic_name);
}

describe('short-lived CLI telemetry flush', () => {
  it('memory recall leaves emitted events in the segment file', async () => {
    const started = Date.now();
    const { code } = await run(['memory', 'recall', 'test']);
    expect(code).toBe(0);
    expect(Date.now() - started).toBeLessThan(20_000);
    const types = await segmentTypes();
    expect(types.some((t) => t === 'retrieval.query' || t === 'memory.retrieved')).toBe(true);
  }, 30_000);

  it('flushAllRecorders persists a queued memory.write into a fresh project', async () => {
    const { emitMemoryWrite } = await import('../../src/core/memory/memoryEmit.js');
    const { flushAllRecorders, resetForTests } = await import(
      '../../src/core/observability/emit/lifecycle.js'
    );
    resetForTests();
    try {
      emitMemoryWrite({
        projectRoot: tmpDir,
        config: { observability: { stage: 'default' } },
        op: 'add',
        subject: 'mem_x',
        recordCount: 1,
        tombstoneCount: 0,
      });
      await flushAllRecorders({ deadlineMs: 2000 });
      expect(await segmentTypes()).toContain('memory.write');
    } finally {
      resetForTests();
    }
  }, 30_000);
});
