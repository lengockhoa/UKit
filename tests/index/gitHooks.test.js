import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { installIndexRefreshHooks, removeIndexRefreshHooks } from '../../src/index/gitHooks.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-hooks-'));
  await fs.mkdir(path.join(tmpDir, '.git', 'hooks'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('index git hooks', () => {
  it('installs managed block into post-commit/post-merge/post-checkout', async () => {
    const result = await installIndexRefreshHooks({ projectRoot: tmpDir });

    expect(result.installed).toBe(3);
    expect(result.unchanged).toBe(0);

    for (const hookName of ['post-commit', 'post-merge', 'post-checkout']) {
      const content = await fs.readFile(path.join(tmpDir, '.git', 'hooks', hookName), 'utf8');
      expect(content).toContain('# UKit index auto-refresh (begin)');
      expect(content).toContain('refresh-index.mjs');
      expect(content).toContain('# UKit index auto-refresh (end)');
    }
  });

  it('is idempotent on second install', async () => {
    await installIndexRefreshHooks({ projectRoot: tmpDir });
    const second = await installIndexRefreshHooks({ projectRoot: tmpDir });

    expect(second.installed).toBe(0);
    expect(second.unchanged).toBe(3);

    const content = await fs.readFile(path.join(tmpDir, '.git', 'hooks', 'post-commit'), 'utf8');
    const count = (content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length;
    expect(count).toBe(1);
  });

  it('repairs a partial managed block instead of appending a duplicate', async () => {
    const hookPath = path.join(tmpDir, '.git', 'hooks', 'post-commit');
    await fs.writeFile(
      hookPath,
      '#!/bin/sh\necho "before"\n# UKit index auto-refresh (begin)\nROOT="broken"\n',
      'utf8',
    );

    await installIndexRefreshHooks({ projectRoot: tmpDir });

    const content = await fs.readFile(hookPath, 'utf8');
    expect(content).toContain('echo "before"');
    expect((content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length).toBe(1);
    expect((content.match(/UKit index auto-refresh \(end\)/g) ?? []).length).toBe(1);
    expect(content).not.toContain('ROOT="broken"');
  });

  it('repairs an end-before-begin managed block marker ordering', async () => {
    const hookPath = path.join(tmpDir, '.git', 'hooks', 'post-commit');
    await fs.writeFile(
      hookPath,
      '#!/bin/sh\n# UKit index auto-refresh (end)\necho "middle"\n# UKit index auto-refresh (begin)\nROOT="broken"\n',
      'utf8',
    );

    await installIndexRefreshHooks({ projectRoot: tmpDir });

    const content = await fs.readFile(hookPath, 'utf8');
    expect(content).toContain('echo "middle"');
    expect((content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length).toBe(1);
    expect((content.match(/UKit index auto-refresh \(end\)/g) ?? []).length).toBe(1);
  });

  it('removes only managed block and preserves custom hook content', async () => {
    const hookPath = path.join(tmpDir, '.git', 'hooks', 'post-commit');
    await fs.writeFile(
      hookPath,
      '#!/bin/sh\necho "custom"\n',
      'utf8',
    );

    await installIndexRefreshHooks({ projectRoot: tmpDir });
    const removed = await removeIndexRefreshHooks({ projectRoot: tmpDir });

    expect(removed.removed).toBe(3);

    const content = await fs.readFile(hookPath, 'utf8');
    expect(content).toContain('echo "custom"');
    expect(content).not.toContain('UKit index auto-refresh');
  });
});
