import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import { buildCodeIndex } from '../../src/index/buildIndex.js';

// Regression guard for the blind spot that shipped three dead features.
//
// Discovery used to scan a fixed allowlist (`src`, `tests`, `test`, `specs`,
// `spec`, `__tests__`, `manifests`) and only fall back to the project root when
// NONE of them existed. A partial match was the trap: a repo with a top-level
// `tests/` but its real code elsewhere indexed `tests/` and silently nothing
// else. UKit's own repo hit exactly that, so `template_project/` -- everything the tool
// actually ships -- was never indexed, and the AI kept being routed to `src/`.

let tmpDir;

async function writeFile(relativePath, content) {
  const absolutePath = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, content);
}

function initGitRepo() {
  execFileSync('git', ['init', '-q'], { cwd: tmpDir });
}

async function indexedPaths() {
  await buildCodeIndex({ rootDir: tmpDir });
  const raw = await fs.readFile(path.join(tmpDir, '.cache/index/files.json'), 'utf8');
  return JSON.parse(raw).items.map((item) => item.filePath);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-scan-scope-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('index scan scope', () => {
  it('indexes code outside the old source-dir allowlist even when a listed dir exists', async () => {
    initGitRepo();
    // `tests/` is on the old allowlist, so the old logic stopped there and never
    // reached `packages/` or `template_project/`.
    await writeFile('tests/smoke.test.js', 'test("ok", () => {});\n');
    await writeFile('packages/api/server.js', 'export function serve() {}\n');
    await writeFile('template_project/skills/review/SKILL.md', '# Review skill\n');

    const paths = await indexedPaths();

    expect(paths).toContain('packages/api/server.js');
    expect(paths).toContain('template_project/skills/review/SKILL.md');
    expect(paths).toContain('tests/smoke.test.js');
  });

  it('indexes shell hooks, which are shipped assets but were never a tracked extension', async () => {
    initGitRepo();
    await writeFile('src/app.js', 'export const app = 1;\n');
    await writeFile('template_project/hooks/context-hardcap-gate.sh', '#!/usr/bin/env bash\nexit 0\n');

    expect(await indexedPaths()).toContain('template_project/hooks/context-hardcap-gate.sh');
  });

  it('takes scope from the project\'s own ignore rules instead of a layout guess', async () => {
    initGitRepo();
    await writeFile('.gitignore', '.claude/\nbuilt/\n');
    await writeFile('app/main.js', 'export const main = 1;\n');
    await writeFile('.claude/skills/installed/SKILL.md', '# installed by ukit\n');
    await writeFile('built/bundle.js', 'export const bundled = 1;\n');

    const paths = await indexedPaths();

    expect(paths).toContain('app/main.js');
    // UKit writes `.claude/` into every installed project's .gitignore, so its own
    // scaffolding must not crowd out the user's real code in query results.
    expect(paths).not.toContain('.claude/skills/installed/SKILL.md');
    expect(paths).not.toContain('built/bundle.js');
  });

  it('still indexes the whole project when git is unavailable', async () => {
    // No `git init` -- discovery must fall back to walking the root rather than
    // returning nothing or reverting to the allowlist.
    await writeFile('tests/smoke.test.js', 'test("ok", () => {});\n');
    await writeFile('packages/api/server.js', 'export function serve() {}\n');

    const paths = await indexedPaths();

    expect(paths).toContain('packages/api/server.js');
    expect(paths).toContain('tests/smoke.test.js');
  });
});

describe('shipped index bundle', () => {
  // `template_project/.claude/ukit/index/lib/index-core.mjs` is a hand-maintained copy of
  // the index engine, and it is the copy that every installed project actually
  // runs. A fix landed only in `src/` reaches no user -- the same dev-mirror
  // divergence behind the hooks, Pattern Learning and Interfaces bugs.
  const bundlePath = 'template_project/.claude/ukit/index/lib/index-core.mjs';

  it('carries the same discovery logic as src/index/buildIndex.js', async () => {
    const bundle = await fs.readFile(bundlePath, 'utf8');

    expect(bundle).toContain('discoverProjectFiles');
    expect(bundle).toContain('collectGitTrackedFiles');
    expect(bundle).not.toContain('SOURCE_DIRS');
    expect(bundle).toContain("'.sh'");
  });
});
