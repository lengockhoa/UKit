import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const realScript = path.join(repoRoot, 'scripts/bench/recorder-overhead.mjs');
const realCorpus = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

let tmpRoot;
let scriptPath;
let corpusPath;

function runBench() {
  return spawnSync(process.execPath, [scriptPath, '--json', '--reps', '1'], {
    encoding: 'utf8',
  });
}

// The script pins corpusPath + ../../src relative to its own location, so each
// test needs its own fixture copy — mutating the shared fixture races parallel
// vitest files (recorder.test.js spawns data-foundation.mjs on the same file).
// Mirror the layout in a tmp tree: copied script, symlinked src, private corpus.
beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bench-ro-'));
  fs.mkdirSync(path.join(tmpRoot, 'scripts/bench'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, 'tests/fixtures/observability'), { recursive: true });
  scriptPath = path.join(tmpRoot, 'scripts/bench/recorder-overhead.mjs');
  corpusPath = path.join(tmpRoot, 'tests/fixtures/observability/corpus.json');
  fs.copyFileSync(realScript, scriptPath);
  fs.symlinkSync(path.join(repoRoot, 'src'), path.join(tmpRoot, 'src'), 'dir');
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('recorder-overhead corpus load guard', () => {
  it('committed fixture intact → script completes with exit 0', () => {
    fs.copyFileSync(realCorpus, corpusPath);
    const res = runBench();
    expect(res.status).toBe(0);
  });

  it('corrupt fixture (merge-conflict markers) → diagnostic exit 1', () => {
    fs.writeFileSync(
      corpusPath,
      '<<<<<<< HEAD\n{"traces":[]}\n=======\n{"traces":[]}\n>>>>>>> branch\n',
    );
    const res = runBench();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/recorder-overhead: cannot load/);
  });

  it('fixture with non-array traces → diagnostic exit 1, no TypeError stack', () => {
    fs.writeFileSync(corpusPath, '{"traces":{}}\n');
    const res = runBench();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/recorder-overhead: cannot load/);
    expect(res.stderr).not.toMatch(/TypeError/);
  });

  it('regression: corrupt fixture no longer raw-crashes with a SyntaxError stack', () => {
    fs.writeFileSync(corpusPath, 'not json at all\n');
    const res = runBench();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/recorder-overhead: cannot load/);
    expect(res.stderr).not.toMatch(/SyntaxError/);
    expect(res.stderr).toMatch(/data-foundation\.mjs --fixture/);
  });
});
