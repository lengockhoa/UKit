import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { spawnSync } from 'node:child_process';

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

  it('replaces a complete pre-fix hook block on upgrade instead of counting it unchanged', async () => {
    // C91-007 review fix: a hook block installed by the pre-C90-17 version is
    // COMPLETE (both markers present) but synchronous and deadline-free. A
    // marker-only completeness check counts it 'unchanged', so ukit install /
    // upgrade never delivers the deadline fix to existing users. Install must
    // compare the whole managed block and rewrite stale content.
    const staleBlock = [
      '# UKit index auto-refresh (begin)',
      'ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0',
      'SCRIPT="$ROOT/.claude/ukit/index/refresh-index.mjs"',
      '[ -f "$SCRIPT" ] || exit 0',
      'node "$SCRIPT" >/dev/null 2>&1 || true',
      '# UKit index auto-refresh (end)',
    ].join('\n');

    for (const hookName of ['post-commit', 'post-merge', 'post-checkout']) {
      await fs.writeFile(
        path.join(tmpDir, '.git', 'hooks', hookName),
        `#!/bin/sh\n\n${staleBlock}\n`,
        'utf8',
      );
    }

    const result = await installIndexRefreshHooks({ projectRoot: tmpDir });

    expect(result.installed).toBe(3);
    expect(result.unchanged).toBe(0);

    const content = await fs.readFile(path.join(tmpDir, '.git', 'hooks', 'post-commit'), 'utf8');
    expect(content).toContain('UKIT_HOOK_DEADLINE_MS');
    expect(content).toMatch(/node "\$SCRIPT"[^\n]*&/);
    expect((content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length).toBe(1);
  });

  it('repairs a partial managed block instead of appending a duplicate', async () => {
    // A line UKit wrote in an earlier version goes with the damaged block; a line it never wrote is the owner's.
    const ukitLine = 'ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0';
    const hookPath = path.join(tmpDir, '.git', 'hooks', 'post-commit');
    await fs.writeFile(
      hookPath,
      `#!/bin/sh\necho "before"\n# UKit index auto-refresh (begin)\n${ukitLine}\nROOT="owner"\n`,
      'utf8',
    );

    await installIndexRefreshHooks({ projectRoot: tmpDir });

    const content = await fs.readFile(hookPath, 'utf8');
    expect(content).toContain('echo "before"');
    expect((content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length).toBe(1);
    expect((content.match(/UKit index auto-refresh \(end\)/g) ?? []).length).toBe(1);
    expect(content).not.toContain(ukitLine);
    expect(content).toContain('ROOT="owner"');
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

  it('generates a bounded, backgrounded refresh block', async () => {
    await installIndexRefreshHooks({ projectRoot: tmpDir });

    const content = await fs.readFile(path.join(tmpDir, '.git', 'hooks', 'post-commit'), 'utf8');
    const block = content
      .split('# UKit index auto-refresh (begin)')[1]
      .split('# UKit index auto-refresh (end)')[0];

    // C90-17: the rebuild must not run synchronously inside git commit — the
    // node call is backgrounded (`&`) and a hard deadline (same
    // UKIT_HOOK_DEADLINE_MS convention as other UKit hooks) kills it if wedged.
    expect(block).toMatch(/node "\$SCRIPT"[^\n]*&/);
    expect(block).toContain('UKIT_HOOK_DEADLINE_MS');
    expect(block).toMatch(/kill/);
  });

  it('serializes concurrent install/remove so the hook file is never torn', async () => {
    const hookPath = path.join(tmpDir, '.git', 'hooks', 'post-commit');
    await fs.writeFile(hookPath, '#!/bin/sh\necho "custom"\n', 'utf8');

    // C90-20: overlapping ukit processes must serialize the read-modify-write —
    // whatever interleaving wins, the published file stays parseable and any
    // managed block stays complete (begin/end markers balanced).
    await Promise.all([
      installIndexRefreshHooks({ projectRoot: tmpDir }),
      installIndexRefreshHooks({ projectRoot: tmpDir }),
      removeIndexRefreshHooks({ projectRoot: tmpDir }),
      installIndexRefreshHooks({ projectRoot: tmpDir }),
    ]);

    const content = await fs.readFile(hookPath, 'utf8');
    const begins = (content.match(/UKit index auto-refresh \(begin\)/g) ?? []).length;
    const ends = (content.match(/UKit index auto-refresh \(end\)/g) ?? []).length;
    expect(begins).toBe(ends);
    expect(content.length).toBeGreaterThan(0);

    if (process.platform !== 'win32') {
      const check = spawnSync('sh', ['-n', hookPath], { encoding: 'utf8' });
      expect(check.status).toBe(0);
    }
  });

  it('installs and removes hooks inside a linked worktree', async () => {
    // C90-03: a linked worktree's `.git` is a FILE (`gitdir: <main>/.git/
    // worktrees/<name>`), so `<root>/.git/hooks` does not exist — resolution
    // must go through `git rev-parse --git-path hooks`.
    const mainRepo = path.join(tmpDir, 'main-repo');
    await fs.mkdir(mainRepo, { recursive: true });
    git(mainRepo, ['init', '-q']);
    git(mainRepo, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init', '--allow-empty']);
    const linked = path.join(tmpDir, 'linked');
    git(mainRepo, ['worktree', 'add', linked, '-q']);

    const result = await installIndexRefreshHooks({ projectRoot: linked });
    expect(result.installed).toBe(3);

    // Hooks land in the MAIN repo's git dir, not under the worktree.
    const realHooksDir = path.join(mainRepo, '.git', 'hooks');
    const content = await fs.readFile(path.join(realHooksDir, 'post-commit'), 'utf8');
    expect(content).toContain('# UKit index auto-refresh (begin)');
    expect(content).toContain('refresh-index.mjs');

    const removed = await removeIndexRefreshHooks({ projectRoot: linked });
    expect(removed.removed).toBe(3);
    const after = await fs.readFile(path.join(realHooksDir, 'post-commit'), 'utf8');
    expect(after).not.toContain('UKit index auto-refresh');
  });

  it('installs hooks into core.hooksPath when configured', async () => {
    // C90-03 boundary: `core.hooksPath` relocates the hooks dir entirely —
    // `--git-path hooks` returns it (relative to the repo root) and hooks must
    // land there, not in `.git/hooks`.
    const repo = path.join(tmpDir, 'hooks-path-repo');
    await fs.mkdir(repo, { recursive: true });
    git(repo, ['init', '-q']);
    const customHooks = path.join(repo, 'custom-hooks');
    await fs.mkdir(customHooks, { recursive: true });
    git(repo, ['config', 'core.hooksPath', 'custom-hooks']);

    const result = await installIndexRefreshHooks({ projectRoot: repo });
    expect(result.installed).toBe(3);

    const content = await fs.readFile(path.join(customHooks, 'post-commit'), 'utf8');
    expect(content).toContain('# UKit index auto-refresh (begin)');
    await expect(fs.stat(path.join(repo, '.git', 'hooks', 'post-commit'))).rejects.toThrow();

    const removed = await removeIndexRefreshHooks({ projectRoot: repo });
    expect(removed.removed).toBe(3);
  });
});

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr ?? result.error}`);
  }
  return result.stdout.trim();
}
