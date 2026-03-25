import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { queryCodeIndex } from '../../src/index/queryIndex.js';
import { triageBug } from '../../src/bug/triageBug.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-'));

  await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });

  await fs.writeFile(
    path.join(tmpDir, 'src/core/fileOps.js'),
    `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'src/core/applyPlan.js'),
    `import { writeFileAtomic } from './fileOps.js';\n\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'tests/core/applyPlan.test.js'),
    `import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'docs/BUG_INDEX.md'),
    `# BUG INDEX\n\n## 2026-03-22\n- Signature: writeFileAtomic EACCES\n- Files changed: src/core/fileOps.js, src/core/applyPlan.js\n`,
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('code index pipeline', () => {
  it('builds index artifacts under .cache/index', async () => {
    const summary = await buildCodeIndex({ rootDir: tmpDir });

    expect(summary.fileCount).toBeGreaterThan(0);
    expect(summary.symbolCount).toBeGreaterThan(0);

    const artifacts = [
      'files.json',
      'symbols.json',
      'imports.json',
      'tests-map.json',
      'hotspots.json',
    ];

    for (const artifact of artifacts) {
      const fullPath = path.join(tmpDir, '.cache/index', artifact);
      await expect(fs.access(fullPath)).resolves.toBeUndefined();
    }
  });

  it('returns ranked query results for symbol/signature search', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const results = await queryCodeIndex({
      rootDir: tmpDir,
      query: 'writeFileAtomic EACCES',
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toContain('src/core/fileOps.js');
    expect(results[0].score).toBeGreaterThan(0);
  });

  it('triages a bug signature with lane and suspects', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const triage = await triageBug({
      rootDir: tmpDir,
      signature: 'writeFileAtomic EACCES',
    });

    expect(triage.lane).toBe('fast');
    expect(triage.suspectFiles[0]).toContain('src/core/fileOps.js');
    expect(triage.recommendedTestCommand).toContain('applyPlan.test.js');
  });

  it('indexes dynamic project structures when src/tests/manifests are absent', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-dynamic-'));
    try {
      await fs.mkdir(path.join(appDir, 'pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'components'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'composables'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'composables', 'useAuth.ts'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'components', 'LoginForm.ts'),
        `import { useAuth } from '../composables/useAuth';\nexport function LoginForm() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'pages', 'index.ts'),
        `import { LoginForm } from '../components/LoginForm';\nexport default function page() { return LoginForm(); }\n`,
      );

      const summary = await buildCodeIndex({ rootDir: appDir });
      expect(summary.fileCount).toBeGreaterThan(0);
      expect(summary.symbolCount).toBeGreaterThan(0);

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'useAuth login',
        limit: 3,
      });
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((item) => item.filePath.includes('composables/useAuth.ts'))).toBe(true);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });
});
