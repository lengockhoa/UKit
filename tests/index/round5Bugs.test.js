import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

import { resolveImportSpecifier } from '../../src/index/importResolution.js';
import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';
import { isSensitivePath } from '../../src/index/sensitivePath.js';
import { extractHistorySignals } from '../../src/index/sessionHistoryExtractor.js';

let tmpDir;
beforeEach(async () => { tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r5-')); });
afterEach(async () => { await fs.rm(tmpDir, { recursive: true, force: true }); });

describe('round5: import resolution', () => {
  const set = new Set(['src/foo.ts', 'src/bar.tsx', 'src/m.mts', 'src/real.js', 'src/real.ts']);
  const resolve = (specifier) => resolveImportSpecifier({ rootDir: '/r', fromFilePath: 'src/x.ts', specifier, indexedFileSet: set });

  it('maps TS-style ./foo.js to indexed foo.ts', () => { expect(resolve('./foo.js')).toBe('src/foo.ts'); });
  it('maps ./bar.js to bar.tsx and ./m.mjs to m.mts', () => {
    expect(resolve('./bar.js')).toBe('src/bar.tsx');
    expect(resolve('./m.mjs')).toBe('src/m.mts');
  });
  it('prefers an actual indexed .js file over the .ts mapping', () => { expect(resolve('./real.js')).toBe('src/real.js'); });
  it('does not resolve an alias whose prefix and suffix overlap the specifier', () => {
    const r = resolveImportSpecifier({
      rootDir: '/r', fromFilePath: 'src/x.ts', specifier: 'abc',
      indexedFileSet: new Set(['x']),
      aliasContext: { pathRules: [{ pattern: 'ab*bc', targets: ['x'], baseDir: '/r' }] },
    });
    expect(r).toBeNull();
  });
});

describe('round5: verification plan cache key', () => {
  it('does not reuse a plan cached without impactContext', async () => {
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest' } }));
    const contextResult = { taskType: 'simple', primaryTargets: ['src/a.js'], relatedTests: [] };
    const base = await deriveVerificationPlan({ rootDir: tmpDir, targetFile: 'src/a.js', contextResult });
    const withImpact = await deriveVerificationPlan({
      rootDir: tmpDir, targetFile: 'src/a.js', contextResult,
      impactContext: { recommendedTestFiles: ['tests/a.test.js'], requiresImpactCheck: true },
    });
    expect(base.mode).toBe('minimal');
    expect(withImpact.mode).toBe('impact-tests-first');
    expect(withImpact.commands.length).toBeGreaterThan(0);
  });
});

describe('round5: sensitive path', () => {
  it('flags .git-credentials', () => { expect(isSensitivePath('home/.git-credentials')).toBe(true); });
});

describe('round5: session history outcome', () => {
  const run = async (outcome) => {
    const t = path.join(tmpDir, 't.jsonl');
    await fs.writeFile(t, `${JSON.stringify({ requestKey: 'k', outcome })}\n`);
    return extractHistorySignals({ transcriptPath: t, requestKey: 'k' }).fixLoopCount;
  };
  it.each(['error-free', 'failure-free', 'unblocked', 'not failed', 'did not fail'])('treats "%s" as a pass', async (o) => {
    expect(await run(o)).toBe(0);
  });
  it('still counts real failures', async () => {
    expect(await run('failed')).toBe(1);
    expect(await run('error: timeout')).toBe(1);
  });
});

describe('round5: embed-index flag parsing', () => {
  it('does not take the next flag as the --root value', async () => {
    const script = path.resolve('template_project/.claude/ukit/index/embed-index.mjs');
    const r = spawnSync(process.execPath, [script, '--root', '--rebuild'], { cwd: tmpDir, encoding: 'utf8', env: { ...process.env, UKIT_INDEX_EMBED_URL: 'off' } });
    const entries = await fs.readdir(tmpDir);
    expect(entries).not.toContain('--rebuild');
    expect(r.status).not.toBeNull();
  });
});
